"""Test du bloc « Propositions sans compte » (Réglages) de grist-reunion : table créée, bouton de création du formulaire,
message clair quand le formulaire ne peut pas être créé, étape du lien collé. API Grist simulée (tests/grist-mock.js).
Le mock n'a pas les tables de formulaire de Grist : la création réelle du formulaire n'est pas testée ici.
Lancer un serveur à la racine du dépôt (python3 -m http.server PORT), puis : PORT=… python3 tests/test_formulaire_proposition.py"""
import os, json
from playwright.sync_api import sync_playwright
ok = ko = 0
def verifier(nom, cond):
    global ok, ko
    print(('OK   ' if cond else 'ÉCHEC ') + nom); ok += bool(cond); ko += (not cond)
def ouvrir(b, mock, erreurs):
    pg = b.new_page(viewport={'width': 1280, 'height': 860})
    pg.on('pageerror', lambda e: erreurs.append(str(e)))
    mockjs = open(os.path.join(os.path.dirname(os.path.abspath(__file__)), 'grist-mock.js')).read()
    pg.route('https://docs.getgrist.com/grist-plugin-api.js', lambda r: r.fulfill(status=200, content_type='application/javascript', body=mockjs))
    pg.goto(f'http://localhost:{os.environ.get("PORT", 8782)}/tests/hote.html')
    pg.evaluate('m => { window.MOCK = m; charger(); }', mock)
    return pg, pg.frame_locator('#w')
mock = lambda pg: pg.evaluate('window.MOCK')
with sync_playwright() as p:
    b = p.chromium.launch(executable_path=os.environ.get('CHROME') or None, args=['--no-sandbox'])
    erreurs = []
    m = {'tables': {'Table1': {'colonnes': {'A': {'type': 'Text'}}, 'lignes': []}}, 'table': 'Table1', 'utilisateur': {'email': 'agent@exemple.fr', 'nom': 'Agent Test'}}
    pg, f = ouvrir(b, m, erreurs)
    f.locator('[data-installer=exemple]').click(); f.locator('.rn-cartes').first.wait_for()
    f.locator('.cl-barre .cl-onglets label', has_text='Réglages').click()
    f.locator('[data-rn-participatif=publics]').wait_for()
    verifier('sans table : pas de bouton du formulaire', f.locator('[data-rn-formulaire]').count() == 0)
    f.locator('[data-rn-participatif=publics]').click()
    f.locator('[data-rn-formulaire=creer]').wait_for()
    doc = mock(pg)['tables']
    verifier('table Propositions_publiques créée', 'Propositions_publiques' in doc)
    verifier('bouton « Créer le formulaire de proposition » proposé', f.locator('[data-rn-formulaire=creer]').count() == 1)
    verifier('plus de consigne manuelle « Collez son lien dans Publication »', 'Collez son lien dans Publication' not in f.locator('body').inner_text())
    f.locator('[data-rn-formulaire=creer]').click()
    f.get_by_text('Création impossible').wait_for(timeout=8000)
    verifier('échec de création : message clair, pas de plantage', f.get_by_text('Création impossible').count() >= 1)
    verifier('aucune erreur JavaScript', not erreurs)
    if erreurs: print(erreurs[:3])
    b.close()
print(f'{ok} OK, {ko} échec(s)')
