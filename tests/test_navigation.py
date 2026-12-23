"""Navigation et onglets communs (commun/navigation.js) : clavier, focus, alignement à gauche, téléphone.
Lancer depuis la racine du dépôt, avec un serveur local : python3 -m http.server 8797
"""
import sys
from playwright.sync_api import sync_playwright

URL = 'http://localhost:8797/index.html?demo'
bilan = []


def verifier(nom, ok):
    bilan.append(ok)
    print(('ok  ' if ok else 'NON ') + nom)


with sync_playwright() as p:
    nav = p.chromium.launch(executable_path='/usr/bin/google-chrome', args=['--no-sandbox'])
    pg = nav.new_page(viewport={'width': 1200, 'height': 900})
    pg.route('**/grist-plugin-api.js', lambda r: r.fulfill(status=200, content_type='application/javascript', body=''))
    pg.goto(URL + '#/reunion/1/ordre'); pg.wait_for_selector('.rn-onglets')
    verifier('navigation principale : trois liens', pg.locator('.rn-nav a').count() == 3)
    verifier('un seul onglet ouvert et atteignable au clavier', pg.locator('.rn-onglets [aria-selected=true]').count() == 1 and pg.locator('.rn-onglets [tabindex="0"]').count() == 1)
    pg.locator('.rn-onglets [aria-selected=true]').focus()
    pg.keyboard.press('ArrowRight'); pg.wait_for_timeout(500)
    verifier('flèche droite : onglet suivant ouvert', pg.url.endswith('/seance'))
    verifier('le focus reste sur l\'onglet ouvert', pg.evaluate("document.activeElement.getAttribute('aria-selected')") == 'true')
    pg.keyboard.press('End'); pg.wait_for_timeout(500)
    verifier('touche Fin : dernier onglet', pg.url.endswith('/infos'))
    pg.keyboard.press('ArrowRight'); pg.wait_for_timeout(500)
    verifier('après le dernier, on revient au premier', pg.url.endswith('/ordre'))
    verifier('panneau relié à son onglet', pg.evaluate("(()=>{const o=document.querySelector('.rn-onglets [aria-selected=true]'),p=document.getElementById(o.getAttribute('aria-controls'));return !!p&&p.getAttribute('aria-labelledby')===o.id})()"))
    g = pg.evaluate("['.rn-nav a','.rn-titre-ligne h1','.rn-badges','.rn-onglets [role=tab]','.lab-panneau h2'].map(s=>{const e=document.querySelector(s);return Math.round(e.getBoundingClientRect().left)})")
    verifier('tout commence sur la même ligne gauche ' + str(g), max(g) - min(g) <= 1)

    tel = nav.new_page(viewport={'width': 390, 'height': 800})
    tel.route('**/grist-plugin-api.js', lambda r: r.fulfill(status=200, content_type='application/javascript', body=''))
    tel.goto(URL + '#/reunion/1/infos'); tel.wait_for_selector('.rn-onglets'); tel.wait_for_timeout(400)
    verifier('téléphone : la page ne déborde pas', tel.evaluate('document.documentElement.scrollWidth') <= 390)
    r = tel.locator('.rn-onglets [aria-selected=true]').bounding_box()
    verifier('téléphone : l\'onglet ouvert est visible', r['x'] >= 0 and r['x'] + r['width'] <= 390)
    verifier('téléphone : onglets sur une seule ligne', tel.evaluate("new Set([...document.querySelectorAll('.rn-onglets [role=tab]')].map(e=>Math.round(e.getBoundingClientRect().top))).size") == 1)
    nav.close()

print(str(sum(bilan)) + ' réussis, ' + str(len(bilan) - sum(bilan)) + ' échoués')
sys.exit(0 if all(bilan) else 1)
