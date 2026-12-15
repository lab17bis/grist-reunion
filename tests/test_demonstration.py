"""Réglage « Document de démonstration » (lot commun, commun/demonstration.js) dans grist-reunion :
un point proposé porte une identité fictive au lieu du nom de la personne connectée.
API Grist simulée (tests/grist-mock.js, tests/hote.html). Lancer : PORT=… python3 tests/test_demonstration.py"""
import os, sys, json
from playwright.sync_api import sync_playwright
ok = ko = 0
def verifier(nom, cond, detail=''):
    global ok, ko
    print(('OK   ' if cond else 'ÉCHEC ') + nom + ('' if cond or not detail else ' — ' + str(detail))); ok += bool(cond); ko += (not cond)
def ouvrir(b, mock, erreurs, ancre=''):
    pg = b.new_page(viewport={'width': 1280, 'height': 900})
    pg.on('pageerror', lambda e: erreurs.append(str(e)))
    mockjs = open(os.path.join(os.path.dirname(os.path.abspath(__file__)), 'grist-mock.js')).read()
    pg.route('https://docs.getgrist.com/grist-plugin-api.js', lambda r: r.fulfill(status=200, content_type='application/javascript', body=mockjs))
    pg.goto(f'http://localhost:{os.environ.get("PORT", 8782)}/tests/hote.html')
    pg.evaluate('([m, a]) => { window.MOCK = m; document.getElementById("w").src = "../index.html" + a; }', [mock, ancre])
    return pg, pg.frame_locator('#w')
mock = lambda pg: pg.evaluate('window.MOCK')
def proposer(b, doc, erreurs, titre):
    pg, f = ouvrir(b, dict(m, tables=doc), erreurs)
    f.locator('.rn-cartes').first.wait_for()
    f.locator('.rn-cartes a').first.click()
    form = f.locator('form[data-form=point]').first; form.wait_for()
    form.locator('input[data-champ=Titre]').fill(titre); form.locator('button[type=submit]').click(); pg.wait_for_timeout(800)
    pts = [x for x in mock(pg)['tables']['Points']['lignes'] if x.get('Titre') == titre]
    texte = f.locator('body').inner_text(); d = mock(pg)['tables']; pg.close()
    return pts, texte, d
with sync_playwright() as p:
    b = p.chromium.launch(executable_path=os.environ.get('CHROME') or None, args=['--no-sandbox'])
    erreurs = []
    m = {'tables': {'Table1': {'colonnes': {'A': {'type': 'Text'}}, 'lignes': []}}, 'table': 'Table1', 'utilisateur': {'email': 'agent@exemple.fr', 'nom': 'Agent Test'}}
    pg, f = ouvrir(b, m, erreurs)
    f.locator('[data-installer=exemple]').click(); f.locator('.rn-cartes').first.wait_for()
    doc = mock(pg)['tables']; pg.close()
    pts, texte, doc = proposer(b, doc, erreurs, 'Point sans réglage')
    verifier('sans réglage : le point porte le nom de la personne connectée (inchangé)', len(pts) == 1 and pts[0].get('Propose_par') == 'Agent Test', pts)
    verifier('sans réglage : pas de bandeau', 'Document de démonstration' not in texte)
    col = doc['Reunions']['colonnes'].setdefault('Config_reunion', {'type': 'Text'})
    conf = json.loads(col.get('description') or '{}'); conf['demonstration'] = True; col['description'] = json.dumps(conf)
    pts, texte, doc = proposer(b, doc, erreurs, 'Point de démonstration')
    verifier('démonstration : le point porte l\'identité fictive', len(pts) == 1 and pts[0].get('Propose_par') == 'Démonstration', pts)
    verifier('démonstration : bandeau affiché', 'Document de démonstration' in texte)
    verifier('démonstration : aucune trace du nom réel dans le document', 'Agent Test' not in json.dumps([x for t in doc.values() for x in t['lignes'] if x.get('Titre') == 'Point de démonstration']))
    pg, f = ouvrir(b, dict(m, tables=doc), erreurs, '#reglages'); pg.wait_for_timeout(1500)
    verifier('réglages : case cochée', f.locator('#rg-demo').count() == 1 and f.locator('#rg-demo').is_checked())
    f.locator('label[for=rg-demo]').click(); f.get_by_role('button', name='Enregistrer').first.click(); pg.wait_for_timeout(1000)
    cfg = json.loads(mock(pg)['tables']['Reunions']['colonnes']['Config_reunion'].get('description') or '{}')
    verifier('réglages : décocher puis enregistrer retire le réglage', 'demonstration' not in cfg, cfg)
    pg.close()
    verifier('aucune erreur JavaScript', not erreurs, erreurs)
    b.close()
print(f'{ok} réussis, {ko} échoués'); sys.exit(1 if ko else 0)
