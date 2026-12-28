#!/usr/bin/env python3
"""Chiffre un lot d'opportunités pour la page privée Opportunités EGC.

Usage :
  python3 scripts/ajouter_lot.py /tmp/lot.json        chiffre le lot et l'ajoute à data/lots/ + data/manifest.json
  python3 scripts/ajouter_lot.py --deja-vu <lien|id>   indique si une offre a déjà été publiée (0 = oui, 1 = non)

Le lot en clair (à garder HORS du dépôt, par exemple dans /tmp) a la forme :
  {"date": "AAAA-MM-JJ", "opportunites": [...], "pistes": [...], "synthese": {...}}

Le chiffrement est hybride : une clé AES-256-GCM aléatoire chiffre le lot, puis cette clé est
chiffrée avec la clé publique RSA-OAEP (SHA-256) de data/cle.json. Seule la phrase secrète de
Bathie, saisie dans la page, permet de retrouver la clé privée et donc de lire les offres.
"""
import base64, hashlib, json, os, subprocess, sys
from pathlib import Path

try:
    from cryptography.hazmat.primitives import hashes, serialization
    from cryptography.hazmat.primitives.asymmetric import padding
    from cryptography.hazmat.primitives.ciphers.aead import AESGCM
except ImportError:
    subprocess.check_call([sys.executable, '-m', 'pip', 'install', '-q', '--break-system-packages', 'cryptography'])
    from cryptography.hazmat.primitives import hashes, serialization
    from cryptography.hazmat.primitives.asymmetric import padding
    from cryptography.hazmat.primitives.ciphers.aead import AESGCM

RACINE = Path(__file__).resolve().parent.parent
DATA = RACINE / 'data'
b64 = lambda b: base64.b64encode(b).decode()


def empreinte(valeur: str) -> str:
    """Empreinte non réversible d'un lien ou d'un id (sert au dédoublonnage sans révéler l'offre)."""
    v = (valeur or '').strip().lower().rstrip('/')
    return hashlib.sha256(('egc-opportunites:' + v).encode()).hexdigest()[:32]


def charger_manifeste():
    p = DATA / 'manifest.json'
    if p.exists():
        return json.loads(p.read_text(encoding='utf-8'))
    return {'version': 1, 'lots': [], 'empreintes': [], 'mis_a_jour_le': ''}


def deja_vu(valeur: str) -> int:
    m = charger_manifeste()
    print('oui' if empreinte(valeur) in set(m['empreintes']) else 'non')
    return 0 if empreinte(valeur) in set(m['empreintes']) else 1


def ajouter(chemin_lot: str) -> None:
    lot = json.loads(Path(chemin_lot).read_text(encoding='utf-8'))
    if not isinstance(lot.get('opportunites'), list):
        sys.exit('Le lot doit contenir une liste "opportunites".')
    for o in lot['opportunites']:
        if not o.get('id'):
            sys.exit('Chaque opportunité doit avoir un "id".')
        o.setdefault('entite', 'EGC')
    cle = json.loads((DATA / 'cle.json').read_text(encoding='utf-8'))
    publique = serialization.load_der_public_key(base64.b64decode(cle['publique']))

    clair = json.dumps(lot, ensure_ascii=False).encode('utf-8')
    k = AESGCM.generate_key(bit_length=256)
    iv = os.urandom(12)
    chiffre = AESGCM(k).encrypt(iv, clair, None)
    k_chiffree = publique.encrypt(k, padding.OAEP(mgf=padding.MGF1(algorithm=hashes.SHA256()), algorithm=hashes.SHA256(), label=None))

    date = lot.get('date') or ''
    (DATA / 'lots').mkdir(exist_ok=True)
    m = charger_manifeste()
    n = 1 + sum(1 for x in m['lots'] if x.startswith(date))
    nom = f'{date}-{n}.json'
    (DATA / 'lots' / nom).write_text(json.dumps({
        'version': 1, 'alg': 'RSA-OAEP-256+AES-256-GCM',
        'cle': b64(k_chiffree), 'iv': b64(iv), 'donnees': b64(chiffre)
    }), encoding='utf-8')

    vues = set(m['empreintes'])
    for o in lot['opportunites']:
        vues.add(empreinte(o['id']))
        if o.get('lien'):
            vues.add(empreinte(o['lien']))
    m['lots'].append(nom)
    m['empreintes'] = sorted(vues)
    m['mis_a_jour_le'] = date or m.get('mis_a_jour_le', '')
    (DATA / 'manifest.json').write_text(json.dumps(m, ensure_ascii=False, indent=1), encoding='utf-8')
    print(f'Lot chiffré : data/lots/{nom} ({len(lot["opportunites"])} offres). Manifeste mis à jour.')


if __name__ == '__main__':
    if len(sys.argv) == 3 and sys.argv[1] == '--deja-vu':
        sys.exit(deja_vu(sys.argv[2]))
    if len(sys.argv) != 2:
        sys.exit(__doc__)
    ajouter(sys.argv[1])
