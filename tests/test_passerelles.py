"""Test des passerelles avec les autres outils (API Grist simulée, tests/grist-mock.js) :
report d'une action de réunion dans le plan d'action du projet (table Actions de grist-projet),
proposition d'un signalement escaladé (table Signalements de grist-management) à l'ordre du jour,
et fonctionnement seul : sans ces tables, rien n'apparaît.
Lancer un serveur à la racine du dépôt (python3 -m http.server PORT), puis : PORT=… python3 tests/test_passerelles.py"""
import os, json, time
from playwright.sync_api import sync_playwright
ok = ko = 0
def verifier(nom, cond):
    global ok, ko
    print(('OK   ' if cond else 'ÉCHEC ') + nom); ok += bool(cond); ko += (not cond)
def ouvrir(b, mock, erreurs):
    pg = b.new_page(viewport={'width': 1280, 'height': 900})
    pg.on('pageerror', lambda e: erreurs.append(str(e)))
    mockjs = open(os.path.join(os.path.dirname(os.path.abspath(__file__)), 'grist-mock.js')).read()
    pg.route('https://docs.getgrist.com/grist-plugin-api.js', lambda r: r.fulfill(status=200, content_type='application/javascript', body=mockjs))
    pg.goto(f'http://localhost:{os.environ.get("PORT", 8782)}/tests/hote.html')
    pg.evaluate('m => { window.MOCK = m; charger(); }', mock)
    return pg, pg.frame_locator('#w')
def choix(l): return json.dumps({'choices': l})
ACL = {'_grist_ACLResources': {'colonnes': {'tableId': {'type': 'Text'}, 'colIds': {'type': 'Text'}}, 'lignes': []},
       '_grist_ACLRules': {'colonnes': {c: {'type': 'Any'} for c in ['resource', 'aclFormula', 'permissionsText', 'rulePos', 'memo', 'userAttributes']}, 'lignes': []}}
with sync_playwright() as p:
    b = p.chromium.launch(executable_path=os.environ.get('CHROME') or None, args=['--no-sandbox'])
    erreurs = []
    m = {'tables': dict(ACL, Table1={'colonnes': {'A': {'type': 'Text'}}, 'lignes': []}), 'table': 'Table1', 'utilisateur': {'email': 'agent@exemple.fr', 'nom': 'Agent Test'}}
    pg, f = ouvrir(b, m, erreurs)
    f.locator('[data-installer=vide]').click()
    pg.wait_for_timeout(2500)
    doc = pg.evaluate('window.MOCK')['tables']
    pg.close()
    demain = int(time.time()) + 86400 * 3
    doc['Reunions']['lignes'] = [{'id': 1, 'Titre': 'Comité de projet', 'Date': demain, 'Statut': 'En préparation'}]
    doc['Actions_reunion']['lignes'] = [{'id': 1, 'Reunion': 1, 'Intitule': 'Rédiger la note de cadrage', 'Responsable': 'Lou Petit', 'Echeance': demain + 86400 * 7, 'Etat': 'À faire'}]
    # 1. Seul : ni projet ni signalements dans le document.
    pg, f = ouvrir(b, dict(m, tables=doc), erreurs)
    pg.wait_for_timeout(1500)
    f.locator('body').evaluate('() => { location.hash = "#/actions"; }')
    pg.wait_for_timeout(800)
    verifier('seul : pas de bouton de report sans grist-projet', f.get_by_role('button', name='Reporter au plan d\'action du projet').count() == 0)
    f.locator('body').evaluate('() => { location.hash = "#/reunion/1/ordre"; }')
    pg.wait_for_timeout(800)
    verifier('seul : pas de signalements sans grist-management', f.get_by_text('Signalements escaladés').count() == 0)
    pg.close()
    # 2. Relié : projet, plan d'action, annuaire et signalements.
    doc['Personnes'] = {'colonnes': {'Nom': {'type': 'Text'}}, 'lignes': [{'id': 1, 'Nom': 'Lou Petit'}]}
    doc['Projets'] = {'colonnes': {'Titre': {'type': 'Text'}}, 'lignes': [{'id': 1, 'Titre': 'Projet A'}]}
    doc['Actions'] = {'colonnes': {'Intitule': {'type': 'Text'}, 'Projet': {'type': 'Ref:Projets'}, 'Fin': {'type': 'Date'}, 'Notes': {'type': 'Text'}, 'Type': {'type': 'Choice'},
                                   'Etat': {'type': 'Choice', 'widgetOptions': choix(['À faire', 'En cours', 'Fait', 'Abandonné'])}, 'Responsable': {'type': 'Ref:Personnes'}}, 'lignes': []}
    doc['Signalements'] = {'colonnes': {'Titre': {'type': 'Text'}, 'Description': {'type': 'Text'}, 'Gravite': {'type': 'Choice'}, 'Responsable': {'type': 'Text'}, 'Signale_le': {'type': 'Numeric'},
                                        'Escalade': {'type': 'Choice', 'widgetOptions': choix(['Équipe', 'Encadrement', 'Direction'])},
                                        'Statut': {'type': 'Choice', 'widgetOptions': choix(['Ouvert', 'En cours', 'Résolu'])}},
                           'lignes': [{'id': 1, 'Titre': 'Imprimante en panne', 'Escalade': 'Encadrement', 'Statut': 'Ouvert', 'Gravite': 'Bloquant', 'Responsable': 'Lou Petit'},
                                      {'id': 2, 'Titre': 'Clé perdue', 'Escalade': 'Direction', 'Statut': 'Résolu'},
                                      {'id': 3, 'Titre': 'Salle froide', 'Escalade': 'Équipe', 'Statut': 'Ouvert'}]}
    doc['Reunions']['colonnes']['Projet'] = {'type': 'Ref:Projets'}
    doc['Reunions']['lignes'][0]['Projet'] = 1
    pg, f = ouvrir(b, dict(m, tables=doc), erreurs)
    pg.wait_for_timeout(1500)
    f.locator('body').evaluate('() => { location.hash = "#/actions"; }')
    pg.wait_for_timeout(800)
    bouton = f.get_by_role('button', name='Reporter au plan d\'action du projet')
    verifier('relié : bouton de report proposé', bouton.count() == 1)
    bouton.click()
    pg.wait_for_timeout(1500)
    d = pg.evaluate('window.MOCK')['tables']
    a = d['Actions']['lignes']
    verifier('report : action créée dans le plan d\'action du projet', len(a) == 1 and a[0]['Intitule'] == 'Rédiger la note de cadrage' and a[0]['Projet'] == 1)
    verifier('report : échéance, état, responsable et origine repris', len(a) == 1 and a[0].get('Fin') == demain + 86400 * 7 and a[0].get('Etat') == 'À faire' and a[0].get('Responsable') == 1 and 'Comité de projet' in a[0].get('Notes', ''))
    verifier('report : colonne de lien ajoutée et renseignée', d['Actions_reunion']['colonnes'].get('Action_projet', {}).get('type') == 'Ref:Actions' and d['Actions_reunion']['lignes'][0].get('Action_projet') == a[0]['id'] if a else False)
    verifier('report : badge à la place du bouton', f.get_by_text('Au plan d\'action du projet').count() >= 1 and f.get_by_role('button', name='Reporter au plan d\'action du projet').count() == 0)
    f.locator('body').evaluate('() => { location.hash = "#/reunion/1/ordre"; }')
    pg.wait_for_timeout(800)
    x = f.locator('body').inner_text()
    verifier('signalements : seul le signalement escaladé et ouvert est proposé', 'Imprimante en panne' in x and 'Clé perdue' not in x and 'Salle froide' not in x)
    f.get_by_role('button', name='Proposer à l\'ordre du jour').click()
    pg.wait_for_timeout(1200)
    pts = pg.evaluate('window.MOCK')['tables']['Points']['lignes']
    verifier('signalements : point proposé à la réunion', any(p.get('Titre') == 'Signalement : Imprimante en panne' and p.get('Reunion') == 1 and p.get('Statut') == 'Proposé' for p in pts))
    verifier('signalements : plus proposé une fois au programme', f.get_by_role('button', name='Proposer à l\'ordre du jour').count() == 0)
    verifier('aucune erreur JavaScript', not erreurs)
    if erreurs: print(erreurs)
    b.close()
print(f'\n{ok} réussis, {ko} échoués')
