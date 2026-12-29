#!/usr/bin/env python3
"""Collecteur BOAMP pour la page privée Opportunités EGC.

Interroge l'API open data du BOAMP (DILA, licence ouverte 2.0, sans clé), retient les avis
ouverts qui correspondent aux services d'Expert Géomatique Conseils (SIG, données, adressage,
cartographie, risques, formation…), les classe (zone, pertinence) et les publie CHIFFRÉS via
scripts/ajouter_lot.py.

Le dépôt et les journaux GitHub Actions sont publics : ce script n'affiche JAMAIS le contenu
des offres, seulement des compteurs.

Usage : python3 scripts/veille_boamp.py [--jours 45] [--test fichier.json]
"""
import argparse, datetime as dt, json, os, re, subprocess, sys, tempfile, unicodedata
import urllib.parse, urllib.request
from pathlib import Path
from zoneinfo import ZoneInfo

RACINE = Path(__file__).resolve().parent.parent
sys.path.insert(0, str(RACINE / 'scripts'))
from ajouter_lot import charger_manifeste, empreinte  # noqa: E402

API = 'https://boamp-datadila.opendatasoft.com/api/explore/v2.1/catalog/datasets/boamp/records'
PARIS = ZoneInfo('Europe/Paris')
BFC = {'21', '25', '39', '58', '70', '71', '89', '90'}
VOISINES = {'Grand Est', 'Auvergne-Rhône-Alpes', 'Centre-Val de Loire', 'Île-de-France'}

# ── Mots-clés : (expression cherchée dans l'objet, poids, thème) ──────────────────────────
MOTS = [
    ('système d\'information géographique', 5, 'SIG'), ('systeme d\'information geographique', 5, 'SIG'),
    ('SIG', 4, 'SIG'), ('géomatique', 5, 'Géomatique'), ('geomatique', 5, 'Géomatique'),
    ('WebSIG', 5, 'WebSIG'), ('QGIS', 5, 'QGIS'), ('géoportail', 4, 'WebSIG'),
    ('cartographie', 3, 'Cartographie'), ('cartographique', 3, 'Cartographie'),
    ('géolocalisation', 2, 'Géolocalisation'), ('géoréférencement', 2, 'Géolocalisation'),
    ('adressage', 5, 'Adressage'), ('base adresse', 5, 'Adressage'), ('adresses', 2, 'Adressage'),
    ('PCRS', 3, 'PCRS'), ('plan de corps de rue', 3, 'PCRS'),
    ('données géographiques', 5, 'Géodonnées'), ('géodonnées', 5, 'Géodonnées'),
    ('open data', 4, 'Open data'), ('données ouvertes', 4, 'Open data'),
    ('gouvernance des données', 5, 'Gouvernance des données'), ('stratégie de la donnée', 5, 'Gouvernance des données'),
    ('jumeau numérique', 5, 'Jumeau numérique'), ('observatoire', 3, 'Observatoire'),
    ('défense extérieure contre l\'incendie', 5, 'DECI'), ('DECI', 4, 'DECI'),
    ('plan communal de sauvegarde', 4, 'Risques et crise'), ('gestion de crise', 4, 'Risques et crise'),
    ('cartographie des risques', 5, 'Risques et crise'), ('inondation', 1, 'Risques et crise'),
    ('carte scolaire', 5, 'Carte scolaire'), ('sectorisation', 3, 'Analyse spatiale'),
    ('analyse spatiale', 5, 'Analyse spatiale'), ('accessibilité', 1, 'Analyse spatiale'),
    ('cadastre', 4, 'Cadastre'), ('cadastral', 4, 'Cadastre'), ('foncier', 1, 'Foncier'),
    ('Natura 2000', 2, 'Environnement'), ('habitats naturels', 2, 'Environnement'),
    ('géographique', 3, 'SIG'), ('géospatial', 4, 'Géodonnées'), ('géodécisionnel', 5, 'Géodonnées'),
    ('Lizmap', 5, 'WebSIG'), ('PostGIS', 5, 'SIG'), ('ArcGIS', 4, 'SIG'), ('base de données', 1, 'Données'),
    ('donnée', 1, 'Données'), ('données', 1, 'Données'), ('tableau de bord', 1, 'Données'),
    ('topographique', 1, 'Topographie'), ('topographie', 1, 'Topographie'), ('géomètre', 1, 'Topographie'),
    ('détection des réseaux', 1, 'Réseaux'), ('télédétection', 3, 'Télédétection'), ('orthophotographie', 2, 'Imagerie'),
]
# Thèmes qui, seuls, ne suffisent pas (métiers voisins mais pas le cœur d'EGC)
FAIBLES = {'Topographie', 'Réseaux', 'Géolocalisation', 'Imagerie', 'Données', 'Foncier', 'Environnement'}
BONUS = [('formation', 2), ('assistance à maîtrise d\'ouvrage', 2), ('AMO', 2), ('accompagnement', 1),
         ('étude', 1), ('diagnostic', 1), ('schéma directeur', 1), ('conseil', 1), ('mise en place', 1)]
EXCLUS = ['signalisation', 'signalétique', 'géothermie']  # faux amis possibles

DEPTS = {  # code: (nom, région)
 '01': ('Ain', 'Auvergne-Rhône-Alpes'), '02': ('Aisne', 'Hauts-de-France'), '03': ('Allier', 'Auvergne-Rhône-Alpes'),
 '04': ('Alpes-de-Haute-Provence', "Provence-Alpes-Côte d'Azur"), '05': ('Hautes-Alpes', "Provence-Alpes-Côte d'Azur"),
 '06': ('Alpes-Maritimes', "Provence-Alpes-Côte d'Azur"), '07': ('Ardèche', 'Auvergne-Rhône-Alpes'), '08': ('Ardennes', 'Grand Est'),
 '09': ('Ariège', 'Occitanie'), '10': ('Aube', 'Grand Est'), '11': ('Aude', 'Occitanie'), '12': ('Aveyron', 'Occitanie'),
 '13': ('Bouches-du-Rhône', "Provence-Alpes-Côte d'Azur"), '14': ('Calvados', 'Normandie'), '15': ('Cantal', 'Auvergne-Rhône-Alpes'),
 '16': ('Charente', 'Nouvelle-Aquitaine'), '17': ('Charente-Maritime', 'Nouvelle-Aquitaine'), '18': ('Cher', 'Centre-Val de Loire'),
 '19': ('Corrèze', 'Nouvelle-Aquitaine'), '2A': ('Corse-du-Sud', 'Corse'), '2B': ('Haute-Corse', 'Corse'),
 '21': ("Côte-d'Or", 'Bourgogne-Franche-Comté'), '22': ("Côtes-d'Armor", 'Bretagne'), '23': ('Creuse', 'Nouvelle-Aquitaine'),
 '24': ('Dordogne', 'Nouvelle-Aquitaine'), '25': ('Doubs', 'Bourgogne-Franche-Comté'), '26': ('Drôme', 'Auvergne-Rhône-Alpes'),
 '27': ('Eure', 'Normandie'), '28': ('Eure-et-Loir', 'Centre-Val de Loire'), '29': ('Finistère', 'Bretagne'), '30': ('Gard', 'Occitanie'),
 '31': ('Haute-Garonne', 'Occitanie'), '32': ('Gers', 'Occitanie'), '33': ('Gironde', 'Nouvelle-Aquitaine'), '34': ('Hérault', 'Occitanie'),
 '35': ('Ille-et-Vilaine', 'Bretagne'), '36': ('Indre', 'Centre-Val de Loire'), '37': ('Indre-et-Loire', 'Centre-Val de Loire'),
 '38': ('Isère', 'Auvergne-Rhône-Alpes'), '39': ('Jura', 'Bourgogne-Franche-Comté'), '40': ('Landes', 'Nouvelle-Aquitaine'),
 '41': ('Loir-et-Cher', 'Centre-Val de Loire'), '42': ('Loire', 'Auvergne-Rhône-Alpes'), '43': ('Haute-Loire', 'Auvergne-Rhône-Alpes'),
 '44': ('Loire-Atlantique', 'Pays de la Loire'), '45': ('Loiret', 'Centre-Val de Loire'), '46': ('Lot', 'Occitanie'),
 '47': ('Lot-et-Garonne', 'Nouvelle-Aquitaine'), '48': ('Lozère', 'Occitanie'), '49': ('Maine-et-Loire', 'Pays de la Loire'),
 '50': ('Manche', 'Normandie'), '51': ('Marne', 'Grand Est'), '52': ('Haute-Marne', 'Grand Est'), '53': ('Mayenne', 'Pays de la Loire'),
 '54': ('Meurthe-et-Moselle', 'Grand Est'), '55': ('Meuse', 'Grand Est'), '56': ('Morbihan', 'Bretagne'), '57': ('Moselle', 'Grand Est'),
 '58': ('Nièvre', 'Bourgogne-Franche-Comté'), '59': ('Nord', 'Hauts-de-France'), '60': ('Oise', 'Hauts-de-France'), '61': ('Orne', 'Normandie'),
 '62': ('Pas-de-Calais', 'Hauts-de-France'), '63': ('Puy-de-Dôme', 'Auvergne-Rhône-Alpes'), '64': ('Pyrénées-Atlantiques', 'Nouvelle-Aquitaine'),
 '65': ('Hautes-Pyrénées', 'Occitanie'), '66': ('Pyrénées-Orientales', 'Occitanie'), '67': ('Bas-Rhin', 'Grand Est'), '68': ('Haut-Rhin', 'Grand Est'),
 '69': ('Rhône', 'Auvergne-Rhône-Alpes'), '70': ('Haute-Saône', 'Bourgogne-Franche-Comté'), '71': ('Saône-et-Loire', 'Bourgogne-Franche-Comté'),
 '72': ('Sarthe', 'Pays de la Loire'), '73': ('Savoie', 'Auvergne-Rhône-Alpes'), '74': ('Haute-Savoie', 'Auvergne-Rhône-Alpes'),
 '75': ('Paris', 'Île-de-France'), '76': ('Seine-Maritime', 'Normandie'), '77': ('Seine-et-Marne', 'Île-de-France'), '78': ('Yvelines', 'Île-de-France'),
 '79': ('Deux-Sèvres', 'Nouvelle-Aquitaine'), '80': ('Somme', 'Hauts-de-France'), '81': ('Tarn', 'Occitanie'), '82': ('Tarn-et-Garonne', 'Occitanie'),
 '83': ('Var', "Provence-Alpes-Côte d'Azur"), '84': ('Vaucluse', "Provence-Alpes-Côte d'Azur"), '85': ('Vendée', 'Pays de la Loire'),
 '86': ('Vienne', 'Nouvelle-Aquitaine'), '87': ('Haute-Vienne', 'Nouvelle-Aquitaine'), '88': ('Vosges', 'Grand Est'), '89': ('Yonne', 'Bourgogne-Franche-Comté'),
 '90': ('Territoire de Belfort', 'Bourgogne-Franche-Comté'), '91': ('Essonne', 'Île-de-France'), '92': ('Hauts-de-Seine', 'Île-de-France'),
 '93': ('Seine-Saint-Denis', 'Île-de-France'), '94': ('Val-de-Marne', 'Île-de-France'), '95': ("Val-d'Oise", 'Île-de-France'),
 '971': ('Guadeloupe', 'Guadeloupe'), '972': ('Martinique', 'Martinique'), '973': ('Guyane', 'Guyane'), '974': ('La Réunion', 'La Réunion'), '976': ('Mayotte', 'Mayotte'),
}


def sans_accents(s):
    return ''.join(c for c in unicodedata.normalize('NFD', s or '') if unicodedata.category(c) != 'Mn').lower()


def contient(texte, mot):
    t, m = sans_accents(texte), sans_accents(mot)
    if len(m) <= 4 or m.isupper():  # sigles : mot entier
        return re.search(r'(^|[^a-z0-9])' + re.escape(m) + r'([^a-z0-9]|$)', t) is not None
    return m in t


def requete(where, limit=100, offset=0):
    params = {
        'where': where, 'limit': limit, 'offset': offset, 'order_by': 'dateparution desc',
        'select': 'idweb,objet,nomacheteur,dateparution,datelimitereponse,code_departement,type_marche,'
                  'nature_libelle,nature_categorise_libelle,procedure_libelle,famille_libelle,descripteur_libelle,url_avis',
    }
    url = API + '?' + urllib.parse.urlencode(params)
    req = urllib.request.Request(url, headers={'User-Agent': 'EGC-opportunites/1.0 (+https://expert-geomatique.fr)'})
    with urllib.request.urlopen(req, timeout=60) as r:
        return json.load(r).get('results', [])


def collecter(jours):
    depuis = (dt.date.today() - dt.timedelta(days=jours)).isoformat()
    aujourdhui = dt.date.today().isoformat()
    # Variantes du filtre, de la plus large à la plus sûre ; la première qui répond est retenue.
    variantes = [
        ('plein texte, avis sans date limite inclus',
         lambda x: f'dateparution >= date\'{depuis}\' and (datelimitereponse >= date\'{aujourdhui}\' or datelimitereponse is null) '
                   f'and nature_libelle = "Avis de marché" and (search(objet, "{x}") or search(descripteur_libelle, "{x}"))'),
        ('objet, avis sans date limite inclus',
         lambda x: f'dateparution >= date\'{depuis}\' and (datelimitereponse >= date\'{aujourdhui}\' or datelimitereponse is null) '
                   f'and nature_libelle = "Avis de marché" and search(objet, "{x}")'),
        ('objet, date limite future',
         lambda x: f'dateparution >= date\'{depuis}\' and datelimitereponse >= date\'{aujourdhui}\' '
                   f'and nature_libelle = "Avis de marché" and search(objet, "{x}")'),
    ]
    mots = [m.replace('"', '') for m, poids, theme in MOTS if theme not in ('Données', 'Foncier') and poids >= 2]
    for nom, filtre in variantes:
        vus, sortie, erreurs = set(), [], 0
        for expr in mots:
            try:
                res = requete(filtre(expr))
            except Exception:
                erreurs += 1
                continue
            for r in res:
                if r.get('idweb') and r['idweb'] not in vus:
                    vus.add(r['idweb']); sortie.append(r)
        print(f'  variante « {nom} » : {len(sortie)} avis, {erreurs} requête(s) en erreur')
        if sortie:
            return sortie
    return []


def evaluer(r):
    objet = (r.get('objet') or '') + ' | ' + ' '.join(x for x in (r.get('descripteur_libelle') or []) if x)
    if any(contient(objet, x) for x in EXCLUS) and not contient(objet, 'système d\'information géographique'):
        return None
    score, themes = 0, []
    for mot, poids, theme in MOTS:
        if contient(objet, mot):
            score += poids
            if theme not in themes:
                themes.append(theme)
    if not themes:
        return None
    forts = [t for t in themes if t not in FAIBLES]
    if not forts and score < 3:
        return None  # uniquement des métiers voisins (topographie, détection de réseaux…)
    for mot, poids in BONUS:
        if contient(objet, mot):
            score += poids
    types = [t.upper() for t in (r.get('type_marche') or [])]
    if 'TRAVAUX' in types and 'SERVICES' not in types:
        score -= 3
    if 'FOURNITURES' in types and 'SERVICES' not in types:
        score -= 1
    depts = [str(d) for d in (r.get('code_departement') or [])]
    if any(d in BFC for d in depts):
        score += 3
    elif any(DEPTS.get(d, ('', ''))[1] in VOISINES for d in depts):
        score += 1
    pert = 'haute' if score >= 8 else 'moyenne' if score >= 5 else 'basse'
    return score, pert, themes


def heure_locale(iso):
    if not iso:
        return ''
    try:
        d = dt.datetime.fromisoformat(iso.replace('Z', '+00:00')).astimezone(PARIS)
        return d.strftime('%Y-%m-%dT%H:%M')
    except ValueError:
        return iso[:16]


def vers_opportunite(r, pert, themes, score):
    depts = [str(d) for d in (r.get('code_departement') or [])]
    d0 = next((d for d in depts if d in BFC), depts[0] if depts else '')
    nom, region = DEPTS.get(d0, ('', ''))
    types = ', '.join(t.capitalize() for t in (r.get('type_marche') or []))
    proc = r.get('procedure_libelle') or ''
    fam = r.get('famille_libelle') or ''
    descr = [x for x in (r.get('descripteur_libelle') or []) if x][:3]
    bloquants = []
    if 'TRAVAUX' in [t.upper() for t in (r.get('type_marche') or [])]:
        bloquants.append('Marché de travaux : vérifier la part études/SIG')
    if not r.get('datelimitereponse'):
        bloquants.append('Date limite à vérifier dans l’avis')
    if 'europ' in fam.lower():
        bloquants.append('Procédure européenne : capacités et références exigées à vérifier')
    return {
        'id': f'boamp-{r["idweb"]}', 'detecte_le': dt.date.today().isoformat(), 'source': 'BOAMP',
        'titre': (r.get('objet') or '').strip()[:300], 'organisation': r.get('nomacheteur') or '', 'bailleur': '',
        'pays': 'France', 'code_pays': 'FR', 'region': region, 'departement': f'{nom} ({d0})' if nom else '', 'ville': '',
        'type': 'marche', 'entite': 'EGC', 'reference': f'BOAMP {r["idweb"]}', 'duree': '',
        'date_limite': heure_locale(r.get('datelimitereponse')), 'lien': r.get('url_avis') or f'https://www.boamp.fr/pages/avis/?q=idweb:{r["idweb"]}',
        'pertinence': pert,
        **({} if r.get('datelimitereponse') else {'remarque_date': 'Date limite non renseignée dans le BOAMP : la vérifier dans l’avis'}),
        'resume': f'{r.get("nature_libelle") or "Avis de marché"}{" – " + proc if proc else ""}{" – " + types if types else ""}. '
                  f'Correspondance avec EGC : {", ".join(themes)} (score {score}).',
        'points_bloquants': ' ; '.join(bloquants),
        'pieces': ['DCE à télécharger sur le profil acheteur (lien dans l’avis)'],
        'theme': (themes + descr)[:4],
    }


def main():
    ap = argparse.ArgumentParser()
    ap.add_argument('--jours', type=int, default=45, help='fenêtre de publication (jours)')
    ap.add_argument('--test', help='fichier JSON de résultats simulés (au lieu de l’API)')
    a = ap.parse_args()

    if not (RACINE / 'data' / 'cle.json').exists():
        sys.exit('Clé absente (data/cle.json) : rien à publier.')
    bruts = json.loads(Path(a.test).read_text()) if a.test else collecter(a.jours)
    vus = set(charger_manifeste()['empreintes'])
    nouvelles = []
    for r in bruts:
        if not r.get('idweb') or empreinte(f'boamp-{r["idweb"]}') in vus:
            continue
        ev = evaluer(r)
        if ev:
            score, pert, themes = ev
            en_bfc = any(str(d) in BFC for d in (r.get('code_departement') or []))
            if pert == 'basse' and not en_bfc:
                continue  # hors BFC, on ne garde que les pertinences moyenne et haute
            nouvelles.append((score, vers_opportunite(r, pert, themes, score)))
    nouvelles.sort(key=lambda x: (-x[0], x[1]['date_limite'] or '9'))
    opps = [o for _, o in nouvelles][:60]

    zone = lambda o: 'BFC' if o['region'] == 'Bourgogne-Franche-Comté' else 'France'
    n_bfc = sum(1 for o in opps if zone(o) == 'BFC')
    n_h = sum(1 for o in opps if o['pertinence'] == 'haute')
    print(f'Avis examinés : {len(bruts)} ; nouvelles opportunités retenues : {len(opps)} (BFC : {n_bfc}, pertinence haute : {n_h})')
    if not opps:
        print('Rien de nouveau : aucun lot publié.')
        return
    a_traiter = [o['id'] for o in sorted(opps, key=lambda o: (o['pertinence'] != 'haute', zone(o) != 'BFC', o['date_limite'] or '9'))[:3]]
    lot = {
        'date': dt.date.today().isoformat(), 'opportunites': opps,
        'synthese': {
            'date': dt.date.today().isoformat(),
            'resume': f'Veille BOAMP : {len(opps)} nouvelle(s) consultation(s) correspondant aux services d’EGC, '
                      f'dont {n_bfc} en Bourgogne-Franche-Comté et {n_h} de pertinence haute. '
                      f'Le classement est automatique (mots-clés et zone) : vérifie l’avis et le DCE avant de te positionner.',
            'a_traiter': a_traiter,
            'remarques': ['Source : API open data du BOAMP (DILA). Les plateformes Ternum BFC et France Marchés ne sont pas '
                          'interrogeables automatiquement : leurs alertes e-mail restent recommandées.'],
        },
    }
    with tempfile.NamedTemporaryFile('w', suffix='.clair.json', delete=False, encoding='utf-8') as f:
        json.dump(lot, f, ensure_ascii=False)
        chemin = f.name
    try:
        r = subprocess.run([sys.executable, str(RACINE / 'scripts' / 'ajouter_lot.py'), chemin], capture_output=True, text=True)
        if r.returncode != 0:
            sys.exit('Échec du chiffrement.')
        print('Lot chiffré publié.')
    finally:
        os.remove(chemin)


if __name__ == '__main__':
    main()
