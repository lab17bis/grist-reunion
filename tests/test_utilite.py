"""« Cette réunion a-t-elle été utile ? » : réponse en un clic, sans nom, moyenne à partir de trois réponses, table à la demande.
PORT=… python3 tests/test_utilite.py"""
import os, json
from playwright.sync_api import sync_playwright
ok = ko = 0
def verifier(nom, cond, detail=''):
    global ok, ko
    print(('OK   ' if cond else 'ÉCHEC ') + nom + ('' if cond else ' — ' + str(detail))); ok += bool(cond); ko += (not cond)
ICI = os.path.dirname(os.path.abspath(__file__)); U = f'http://localhost:{os.environ.get("PORT", 8780)}/'
with sync_playwright() as p:
    b = p.chromium.launch(executable_path=os.environ.get('CHROME') or None, args=['--no-sandbox']); erreurs = []
    pg = b.new_page(viewport={'width': 1200, 'height': 900}); pg.on('pageerror', lambda e: erreurs.append(str(e)))
    pg.goto(U + 'index.html#/reunion/2/seance'); pg.wait_for_selector('.rn-utilite')
    verifier('cinq réponses, aucune cochée', pg.locator('[data-avis]').count() == 5 and pg.locator('[data-avis][aria-pressed=true]').count() == 0)
    verifier('tendance de la même instance', pg.locator('.rn-barres li').count() == 5 and '4,3' in pg.locator('.rn-barres__ici').inner_text(), pg.locator('.rn-barres').inner_text())
    pg.locator('[data-avis="2:1"]').click(); pg.wait_for_timeout(200)
    verifier('réponse enregistrée, foyer gardé', '5 réponses' in pg.locator('.rn-utilite').inner_text() and pg.evaluate('document.activeElement.getAttribute("data-avis")') == '2:1')
    pg.locator('[data-avis="2:5"]').click(); pg.wait_for_timeout(200)
    verifier('changer de réponse ne compte pas deux fois', '5 réponses' in pg.locator('.rn-utilite').inner_text() and '4,4' in pg.locator('.rn-barres__ici').inner_text())
    pg.goto(U + 'index.html#/reunion/3/seance'); pg.wait_for_timeout(300); verifier('réunion à venir : pas de question', pg.locator('.rn-utilite').count() == 0)
    pg.goto(U + 'index.html#/reunion/2/cr'); pg.wait_for_timeout(300); verifier('absente du compte rendu', 'utile pour vous' not in pg.inner_text('body'))
    pg.set_viewport_size({'width': 360, 'height': 800}); pg.goto(U + 'index.html#/reunion/2/seance'); pg.wait_for_timeout(300)
    verifier('téléphone sans débordement', pg.evaluate('document.documentElement.scrollWidth <= innerWidth')); pg.close()

    # Dans Grist : document existant, sans la table
    T = lambda lignes=None, **k: {'colonnes': {c: {'type': v} for c, v in k.items()}, 'lignes': lignes or []}
    R = [{'id': i, 'Titre': f'R{i}', 'Instance': 'Équipe', 'Date': 1760000000 + i * 604800, 'Statut': 'Tenue'} for i in (1, 2)]
    tables = {'Reunions': T(R, Titre='Text', Instance='Text', Date='Date', Heure='Text', Duree_prevue='Int', Lieu='Text', Animation='Text', Secretariat='Text', Participants='Text', Excuses='Text', Objectif='Text', Statut='Text'),
        'Points': T(Reunion='Ref:Reunions', Titre='Text', Description='Text', Type='Text', Duree='Int', Porteur='Text', Statut='Text', Ordre='Numeric', Notes='Text', Traite='Bool', Propose_par='Text', Propose_le='DateTime:Europe/Paris'),
        'Decisions': T(Reunion='Ref:Reunions', Point='Ref:Points', Texte='Text'), 'Actions_reunion': T(Reunion='Ref:Reunions', Point='Ref:Points', Intitule='Text', Responsable='Text', Echeance='Date', Etat='Text')}
    pg = b.new_page(viewport={'width': 1300, 'height': 1000}); pg.on('pageerror', lambda e: erreurs.append(str(e)))
    pg.route('**/grist-plugin-api.js', lambda r: r.fulfill(status=200, content_type='application/javascript', body=open(os.path.join(ICI, 'grist-mock.js')).read()))
    def ouvrir(tb):
        pg.goto(U + 'tests/hote.html'); pg.evaluate("([m, u]) => { window.MOCK = m; document.getElementById('w').src = u; }", [{'tables': tb, 'table': 'Reunions', 'utilisateur': {'email': 'a@exemple.fr', 'nom': 'A'}}, '../index.html#/reunion/2/seance']); pg.wait_for_timeout(2000); return pg.frames[1]
    f = ouvrir(tables); t = f.locator('body').inner_text()
    verifier('ancien document : rien de réclamé, pas de question', 'manquent' not in t and 'utile pour vous' not in t)
    f.locator('.cl-onglets button', has_text='Réglages').click(); f.locator('.cl-sous button', has_text='Fiche').click(); f.locator('[data-rn-avis]').click(); pg.wait_for_timeout(1000)
    a = pg.evaluate('MOCK.tables.Avis_reunion')
    verifier('table créée : réunion et note, sans nom', a and list(a['colonnes']) == ['Reunion', 'Note'], a)
    f.locator('.cl-onglets button', has_text='Aperçu').click(); pg.wait_for_timeout(400); f.locator('[data-avis="2:4"]').click(); pg.wait_for_timeout(600)
    verifier('réponse enregistrée sans nom', pg.evaluate('MOCK.tables.Avis_reunion.lignes.map(l => [l.Reunion, l.Note])') == [[2, 4]])
    t = f.locator('.rn-utilite').inner_text(); verifier('moins de trois réponses : pas de moyenne', 'ressentie :' not in t and '1 réponse' in t, t)
    f = ouvrir(pg.evaluate('MOCK.tables')); verifier('la réponse est retrouvée au retour', f.locator('[data-avis="2:4"]').get_attribute('aria-pressed') == 'true')
    verifier('aucune erreur JavaScript', not erreurs, erreurs); b.close()
print(f'\n{ok} réussis, {ko} échecs')
raise SystemExit(1 if ko else 0)
