"""Suppression d'une décision : confirmation, annulation, focus. Mode démonstration. Serveur à lancer à la racine du dépôt : python3 -m http.server 8770"""
import os, sys
from playwright.sync_api import sync_playwright
BASE = f"http://localhost:{os.environ.get('PORT', '8770')}/"
CHROME = os.environ.get('CHROME') or ('/usr/bin/google-chrome' if os.path.exists('/usr/bin/google-chrome') else None)
res = []
def ok(nom, cond, detail=''): res.append(bool(cond)); print(('OK    ' if cond else 'ÉCHEC ') + nom + ('' if cond else ' : ' + str(detail)))
with sync_playwright() as p:
    b = p.chromium.launch(executable_path=CHROME, args=['--no-sandbox'])
    pg = b.new_page(viewport={'width': 1100, 'height': 900}); pg.goto(BASE + 'index.html?demo#/reunion/3/seance')
    pg.fill('#dec-8-t', 'Décision à supprimer'); pg.locator('form[data-form=decision][data-point="8"] button').click()
    ligne = pg.locator('#point-8 .rn-liste-simple li', has_text='Décision à supprimer'); ligne.wait_for()
    ligne.get_by_role('button', name='Supprimer').click()
    ok('la fenêtre cite la décision', 'Décision à supprimer' in pg.locator('dialog').inner_text())
    ok('« Annuler » a le focus', pg.evaluate("document.activeElement.textContent") == 'Annuler')
    pg.keyboard.press('Escape')
    ok('Échap ferme sans supprimer', pg.locator('dialog').count() == 0 and ligne.count() == 1)
    ok('le focus revient au bouton', pg.evaluate("document.activeElement.textContent") == 'Supprimer')
    ligne.get_by_role('button', name='Supprimer').click(); pg.locator('dialog [data-oui]').click(); pg.wait_for_timeout(400)
    ok('confirmer supprime', ligne.count() == 0)
    b.close()
print(res.count(True), 'réussis,', res.count(False), 'échoués'); sys.exit(0 if all(res) else 1)
