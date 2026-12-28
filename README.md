# Opportunités · Expert Géomatique Conseils (EGC)

Page de suivi des opportunités d'EGC (marchés publics, consultances, formations, AMI), en priorité en Bourgogne-Franche-Comté et en France, détectées par la veille hebdomadaire, avec suivi de positionnement et dossiers de réponse. Les offres destinées au CEGIT (cabinet) n'y figurent pas.

Adresse cible : **https://opportunites.expert-geomatique.fr**

## Ce que fait la page

| Vue | Usage |
|---|---|
| **Tableau de bord** | Indicateurs (ouvertes, échéances ≤ 7 j, en cours, soumises, retenues, taux de succès), prochaines échéances, pipeline, répartition par pays et par bailleur, pistes à surveiller |
| **Pipeline** | Colonnes par statut ; glisser-déposer une carte pour changer son statut |
| **Liste** | Tableau triable (échéance, pertinence, statut…) |
| **Échéancier** | Calendrier mensuel des dates limites |
| **Carte** | Opportunités par pays (Leaflet), couleur = statut le plus avancé |
| **Fiche** (clic sur une opportunité) | Où, quand, qui, quoi, référence, financement, points de vigilance ; statut, date de soumission, montant, notes ; check-list des pièces ; **dossier de réponse** (dépôt de fichiers ou liens Drive/OneDrive) ; historique |

Statuts : À étudier → Je compte me positionner → Dossier en préparation → Positionné / soumis → Retenu / Non retenu (ou Écarté).

Autres fonctions : ajout manuel d'une opportunité (contact direct, marché hors veille), filtres (zone BFC / France / International, type, pertinence, pays, statut), recherche (touche `/`), export CSV pour Excel, thème clair/sombre, lien direct vers une fiche (`#opp=<id>`).

## Organisation des fichiers

```
index.html              la page
config.js               connexion Supabase (vide = mode démonstration)
assets/app.js, app.css  application et styles (charte expert-geomatique.fr)
data/opportunites.json  données de la veille (mises à jour chaque lundi)
supabase/schema.sql     base de données, sécurité et stockage des dossiers
CNAME                   sous-domaine pour GitHub Pages
```

Les **offres** viennent de `data/opportunites.json` (veille). **Ton suivi** (statuts, notes, montants, fichiers) est stocké à part, dans Supabase : la veille ne l'écrase jamais.

## Mise en ligne, étape par étape

### 1. Dépôt GitHub (5 min)
1. Sur GitHub, crée le dépôt **`bathie18/opportunites`** (public, vide, sans README).
2. Dépose-y le contenu de ce dossier (bouton *uploading an existing file*, ou `git push`).
3. *Settings › Pages* : Source = *Deploy from a branch*, branche `main`, dossier `/ (root)`.
4. *Settings › Pages › Custom domain* : `opportunites.expert-geomatique.fr`, puis cocher *Enforce HTTPS* (quand c'est proposé).

> Le sous-domaine doit s'écrire **sans accent** (`opportunites`) : un nom avec « é » est converti en `xn--…` et pose des problèmes de certificat.

### 2. DNS chez ton registraire (5 min)
Ajoute un enregistrement :

| Type | Nom | Valeur |
|---|---|---|
| CNAME | `opportunites` | `bathie18.github.io.` |

La propagation prend de quelques minutes à quelques heures. Le site principal `expert-geomatique.fr` n'est pas modifié.

### 3. Supabase : base et dossiers privés (10 min)
1. Crée un compte sur https://supabase.com puis un projet (région *West EU – Paris* ou *Frankfurt*, offre gratuite).
2. *SQL Editor › New query* : colle tout `supabase/schema.sql`, puis *Run*.
3. *Authentication › Users › Add user* : crée ton compte (ton e-mail + mot de passe, coche *Auto confirm*).
4. *Authentication › Sign In / Providers* : **désactive « Allow new users to sign up »** (personne d'autre ne pourra créer de compte).
5. *Authentication › URL Configuration* : *Site URL* = `https://opportunites.expert-geomatique.fr`.
6. *Project Settings › API* : copie **Project URL** et la clé **anon / publishable** dans `config.js`, puis pousse le fichier sur GitHub.

La clé « anon » peut être visible dans le code : la sécurité repose sur la connexion et les règles RLS (chaque ligne et chaque fichier n'est lisible que par son propriétaire). **Ne mets jamais la clé `service_role` dans ce dépôt.**

### 4. Vérification
Ouvre https://opportunites.expert-geomatique.fr, connecte-toi, change le statut d'une offre, dépose un PDF, recharge la page : tout doit être conservé.

## Mode démonstration

Tant que `config.js` est vide, la page fonctionne sans compte : le suivi et les fichiers sont gardés dans le navigateur (localStorage et IndexedDB). C'est pratique pour tester en local (`python -m http.server` dans ce dossier, puis http://localhost:8000), mais ce n'est **pas** sauvegardé ailleurs.

## Alimentation par la veille

Chaque lundi, la veille automatique met à jour `data/opportunites.json` dans ce dépôt : offres nouvelles et mises à jour, `mis_a_jour_le`, liste `pistes` et objet `synthese` (`date`, `resume`, `a_traiter` : liste d'id, `remarques`), affiché en tête du tableau de bord. La page est le seul livrable de la veille : aucune notification n'est envoyée. Format d'une opportunité :

```json
{
  "id": "identifiant-stable-unique",
  "detecte_le": "2026-12-21",
  "titre": "…", "organisation": "…", "bailleur": "…",
  "pays": "France", "code_pays": "FR",
  "region": "Bourgogne-Franche-Comté", "departement": "Côte-d'Or (21)", "ville": "Dijon",
  "type": "mission | marche | formation | emploi | appel_projets | non_precise",
  "entite": "EGC",
  "reference": "…", "duree": "…",
  "date_limite": "2027-01-08T15:31",
  "lien": "https://…",
  "pertinence": "haute | moyenne | basse",
  "resume": "…", "points_bloquants": "…",
  "pieces": ["CV au format du donneur d'ordre", "Lettre de motivation"],
  "theme": ["Observatoire", "Gouvernance des données"]
}
```

L'`id` ne doit jamais changer pour une même offre : c'est lui qui relie l'offre à ton suivi et à tes dossiers.

## Bouton « Lancer la veille »

Le bouton en haut de la page relance la veille sans attendre lundi.

- **Sans Supabase** : il ouvre la liste de tes tâches dans Claude (claude.ai/code/routines) ; clique sur *Run now* sur la tâche « Veille hebdo opportunités EGC ».
- **Avec Supabase** : il lance la veille directement depuis la page, via la fonction `supabase/functions/lancer-veille`, qui garde le jeton secret côté serveur.
  1. Sur claude.ai/code/routines, ouvre la tâche, *Add another trigger* › **API** › *Generate token*. Note l'identifiant (`trig_…`) et le jeton (`sk-ant-oat01-…`). Ne les mets jamais dans ce dépôt.
  2. Dans Supabase › *Edge Functions*, crée la fonction `lancer-veille` et colle le contenu de `supabase/functions/lancer-veille/index.ts`.
  3. Dans les *Secrets* de la fonction, ajoute `ROUTINE_ID`, `ROUTINE_TOKEN` et `ALLOWED_EMAIL` (ton e-mail de connexion).

Après un lancement, la page vérifie toutes les 2 minutes si la veille a publié et se recharge toute seule. Chaque passage compte dans le quota quotidien de tâches de l'abonnement Claude ; une même tâche est limitée à 30 lancements par heure.
