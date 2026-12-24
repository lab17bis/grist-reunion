/*
 * grist-reunion – préparer, tenir et restituer des réunions, widget-outil Grist au DSFR.
 *
 * Avant : l'équipe propose des points, l'animateur arrête l'ordre du jour.
 * Pendant : notes, décisions et actions par point, minuteur.
 * Après : compte rendu mis en page, imprimable, et suivi des actions.
 *
 * Le widget lit et écrit dans le document Grist avec les droits de la personne
 * connectée. Hors de Grist (page ouverte directement), il charge des données
 * fictives et simule les écritures en mémoire.
 */
(function () {
  'use strict';
  // Écritures dans Grist : passent par le lot commun, qui remplace l'identité de la personne connectée dans un document de démonstration.
  function appliquerDoc(a) { return window.DemoLab ? window.DemoLab.appliquer(a) : grist.docApi.applyUserActions(a); }

  // ---------------------------------------------------------------------------
  // Référentiels par défaut (remplaçables dans les réglages)
  // ---------------------------------------------------------------------------

  var DEFAUTS = {
    instances: ["Réunion d'équipe", 'Comité de pilotage', 'Comité technique', 'Point projet', 'Séminaire'],
    statutsReunion: ['En préparation', 'Ordre du jour arrêté', 'Tenue', 'Compte rendu diffusé'],
    typesPoint: ['Information', 'Échange', 'Décision'],
    etatsAction: ['À faire', 'En cours', 'Fait', 'Abandonné']
  };
  var STATUTS_POINT = ['Proposé', 'Retenu', 'Reporté', 'Écarté'];
  var COULEUR_TYPE = { 'Information': 'info', 'Échange': 'new', 'Décision': 'warning' };
  var COULEUR_ETAT = { 'À faire': '', 'En cours': 'info', 'Fait': 'success', 'Abandonné': '' };
  var COULEUR_STATUT = { 'En préparation': 'new', 'Ordre du jour arrêté': 'info', 'Tenue': 'warning', 'Compte rendu diffusé': 'success' };

  var NOM_COLONNE_CONFIG = 'Config_reunion';
  var TABLES = ['Reunions', 'Points', 'Decisions', 'Actions_reunion'];
  // Nom distinct de la table Actions de grist-projet : les deux outils peuvent partager un document.
  var T_ACTIONS = 'Actions_reunion';
  // Ordre du jour participatif (facultatif, installé depuis Réglages) : date limite des propositions et propositions
  // reçues par un formulaire public. Un formulaire Grist publié écrit toutes les colonnes de sa table sans tenir compte
  // des règles d'accès : il est branché sur une table à part, jamais sur Points.
  // Points proposés par le formulaire public. grist-consultation utilise le même nom pour ses dépôts : quand la table présente
  // dans le document est la sienne (pas de colonne Reunion), les points proposés vont dans une table à part, voir nommerPublics().
  var PUBLICS_NOM = 'Propositions_publiques', PUBLICS_AUTRE = 'Points_proposes', T_PUBLICS = PUBLICS_NOM;
  // « Cette réunion a-t-elle été utile ? » : table facultative, une ligne par réponse, sans nom.
  var T_AVIS = 'Avis_reunion';
  var REPONSES_UTILITE = ['Pas du tout', 'Peu', 'Moyennement', 'Utile', 'Très utile'], MINI_AVIS = 3;
  var F_HORS_DELAI = 'r = $Reunion\nif not r:\n  return False\nif r.Cloture_points and $id > r.Cloture_points:\n  return True\n' +
    'return bool(r.Fin_propositions and $Propose_le and $Propose_le.date() > r.Fin_propositions)';
  var F_RECEVABLE = 'r = $Reunion\nif not r or not ($Titre or "").strip():\n  return False\nif r.Cloture_publiques and $id > r.Cloture_publiques:\n  return False\n' +
    'return not (r.Fin_propositions and $Envoye_le and $Envoye_le.date() > r.Fin_propositions)';
  // Adresse de la personne qui anime : retenue seulement si un seul nom de Personnes correspond (un homonyme ajouté
  // exprès rend l'adresse vide, et la personne n'est alors plus reconnue).
  var F_EMAIL_ANIMATION = 'nom = ($Animation or "").strip().lower()\nif not nom:\n  return ""\n' +
    'l = [p for p in Personnes.all if (p.Nom or "").strip().lower() == nom]\nreturn (l[0].Email or "").strip() if len(l) == 1 else ""';
  var L = {};            // listes en vigueur
  var reglages = {};
  var DUREE_DEFAUT = 10;

  function appliquerReglages(r) {
    reglages = r || {};
    if (window.DemoLab) window.DemoLab.regler(!DEMO && reglages.demonstration === true);
    var l = reglages.listes || {};
    Object.keys(DEFAUTS).forEach(function (k) { L[k] = Array.isArray(l[k]) && l[k].length ? l[k] : DEFAUTS[k]; });
    DUREE_DEFAUT = Number(reglages.dureeDefaut) > 0 ? Number(reglages.dureeDefaut) : 10;
    var page = Object.assign({ marque: 'République\nfrançaise', titre: 'Réunions', pied: { accessibilite: '' } }, reglages.page || {});
    if (window.PageDSFR) {
      var cible = window.PageDSFR.appliquer(page, { entete: document.getElementById('entete'), pied: document.getElementById('pied'), accueil: '#/' });
      cible.entete.id = 'entete';
      cible.pied.id = 'pied';
    }
  }

  // ---------------------------------------------------------------------------
  // État
  // ---------------------------------------------------------------------------

  var DEMO = window.self === window.top;
  var meta = { colonnes: [], tables: [], colConfig: false };
  var data = {}, idx = {};
  var etat = {
    alerte: null,
    brouillons: {},
    suppression: null,
    filtreInstance: '',
    filtreResponsable: '',
    filtrePeriode: '',
    recherche: '',
    rechercheDecision: '',
    passees: false,
    chrono: null,          // { point, debut } : minuteur du point en cours
    rendreApresSaisie: false
  };
  var app = document.getElementById('rn-app');

  // ---------------------------------------------------------------------------
  // Utilitaires
  // ---------------------------------------------------------------------------

  function esc(v) {
    return String(v === null || v === undefined ? '' : v)
      .replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;')
      .replace(/"/g, '&quot;').replace(/'/g, '&#39;');
  }
  function num(v) { var n = parseInt(v, 10); return isNaN(n) ? 0 : n; }
  function texteMultiligne(t) { return esc(t).replace(/\n/g, '<br>'); }

  // Les colonnes Date de Grist sont des secondes depuis 1970, à minuit UTC.
  function dateTexte(sec, long) {
    if (!sec) return '';
    return new Date(sec * 1000).toLocaleDateString('fr-FR', long ? { timeZone: 'UTC', weekday: 'long', day: 'numeric', month: 'long', year: 'numeric' } : { timeZone: 'UTC' });
  }
  function dateVersSaisie(sec) { return sec ? new Date(sec * 1000).toISOString().slice(0, 10) : ''; }
  function saisieVersDate(txt) {
    var p = String(txt || '').split('-');
    return p.length === 3 ? Date.UTC(+p[0], +p[1] - 1, +p[2]) / 1000 : null;
  }
  function aujourdhui() { var d = new Date(); return Date.UTC(d.getFullYear(), d.getMonth(), d.getDate()) / 1000; }
  function minutesVersHeure(m) { m = ((m % 1440) + 1440) % 1440; return String(Math.floor(m / 60)).padStart(2, '0') + ':' + String(m % 60).padStart(2, '0'); }
  function heureVersMinutes(h) { var m = String(h || '').match(/^(\d{1,2})[:h](\d{2})?$/); return m ? (+m[1]) * 60 + (+(m[2] || 0)) : null; }
  function dureeTexte(min) { min = num(min); if (!min) return ''; return min < 60 ? min + ' min' : Math.floor(min / 60) + ' h' + (min % 60 ? ' ' + String(min % 60).padStart(2, '0') : ''); }

  function badge(texte, couleur) {
    if (!texte) return '';
    return '<span class="fr-badge fr-badge--sm fr-badge--no-icon' + (couleur ? ' fr-badge--' + couleur : '') + '">' + esc(texte) + '</span>';
  }
  function lignesDepuisColonnes(cols) {
    var ids = cols.id || [], cles = Object.keys(cols), res = [];
    for (var i = 0; i < ids.length; i++) { var l = {}; cles.forEach(function (k) { l[k] = cols[k][i]; }); res.push(l); }
    return res;
  }
  function brouillon(cle) { return (etat.brouillons[cle] = etat.brouillons[cle] || {}); }

  // ---------------------------------------------------------------------------
  // Données
  // ---------------------------------------------------------------------------

  function chargerDemo() {
    appliquerReglages({ page: { titre: 'Réunions', sousTitre: 'Démonstration' } });
    return fetch('exemples/demo.json').then(function (r) { return r.json(); }).then(function (json) {
      // Dates relatives (« J+7 ») pour que la démonstration reste à jour.
      var auj = aujourdhui();
      TABLES.forEach(function (t) {
        data[t] = (json[t] || []).map(function (l) {
          var c = Object.assign({}, l);
          ['Date', 'Echeance', 'Fin_propositions'].forEach(function (k) {
            if (typeof c[k] === 'string') { var m = c[k].match(/^J([+-]\d+)$/); c[k] = m ? auj + 86400 * (+m[1]) : saisieVersDate(c[k]); }
          });
          return c;
        });
      });
      data.Personnes = json.Personnes || [];
      data.Projets = json.Projets || [];
      data[T_PUBLICS] = (json[T_PUBLICS] || []).map(function (l) { return Object.assign({}, l); });
      data.Presences = (json.Presences || []).map(function (l) { return Object.assign({}, l); });
      data[T_AVIS] = (json[T_AVIS] || []).map(function (l) { return Object.assign({}, l); });
      data.Inscriptions = null;
    });
  }

  function chargerGrist() {
    var config = Promise.all([grist.docApi.fetchTable('_grist_Tables'), grist.docApi.fetchTable('_grist_Tables_column')])
      .then(function (m) {
        var tables = lignesDepuisColonnes(m[0]), cols = lignesDepuisColonnes(m[1]);
        var t = tables.filter(function (x) { return x.tableId === 'Reunions'; })[0];
        meta.tables = tables; meta.colonnes = cols; nommerPublics();
        var c = t && cols.filter(function (x) { return x.parentId === t.id && x.colId === NOM_COLONNE_CONFIG; })[0];
        meta.colConfig = !!c;
        var r = {};
        try { r = c && c.description ? JSON.parse(c.description) : {}; } catch (e) { r = {}; }
        appliquerReglages(r);
      }).catch(function () { appliquerReglages({}); });
    // Table Personnes partagée avec les autres outils (facultative) : ses noms sont proposés à la saisie.
    var personnes = grist.docApi.fetchTable('Personnes').then(function (c) { data.Personnes = lignesDepuisColonnes(c); }).catch(function () { data.Personnes = []; });
    // Table Projets de l'outil de suivi de projets (facultative) : proposée pour rattacher une réunion à un projet.
    var projets = grist.docApi.fetchTable('Projets').then(function (c) { data.Projets = lignesDepuisColonnes(c); }).catch(function () { data.Projets = []; });
    // Signalements du management visuel (table Signalements de grist-management, facultative) : un signalement escaladé
    // peut être proposé à l'ordre du jour.
    var signalements = grist.docApi.fetchTable('Signalements').then(function (c) { data.Signalements = lignesDepuisColonnes(c); }).catch(function () { data.Signalements = []; });
    // Plan d'action des projets (table Actions de grist-projet, facultative) : une action de réunion peut y être reportée.
    var actionsProjet = grist.docApi.fetchTable('Actions').then(function (c) { data.Actions = lignesDepuisColonnes(c); }).catch(function () { data.Actions = []; });
    // Propositions reçues par formulaire public (facultatives) et sections Grist (formulaire publié sur Points ?).
    var publics = config.then(function () { return grist.docApi.fetchTable(T_PUBLICS); }).then(function (c) { data[T_PUBLICS] = lignesDepuisColonnes(c); }).catch(function () { data[T_PUBLICS] = []; });
    // Émargement (table Presences, facultative) ; inscriptions d'un événement (table Inscriptions, facultative).
    var presences = grist.docApi.fetchTable('Presences').then(function (c) { data.Presences = lignesDepuisColonnes(c); }).catch(function () { data.Presences = null; });
    var inscriptions = grist.docApi.fetchTable('Inscriptions').then(function (c) { data.Inscriptions = lignesDepuisColonnes(c); }).catch(function () { data.Inscriptions = null; });
    var nomDoc = Promise.resolve(grist.docApi.getDocName ? grist.docApi.getDocName() : '').then(function (n) { etat.nomDoc = n; }).catch(function () { etat.nomDoc = ''; });
    var avis = grist.docApi.fetchTable(T_AVIS).then(function (c) { data[T_AVIS] = lignesDepuisColonnes(c); }).catch(function () { data[T_AVIS] = null; });
    var sections = grist.docApi.fetchTable('_grist_Views_section').then(function (v) { meta.sections = lignesDepuisColonnes(v); }).catch(function () { meta.sections = null; });
    return Promise.all([config, personnes, projets, actionsProjet, signalements, publics, sections, presences, inscriptions, avis, nomDoc].concat(TABLES.map(function (t) {
      return grist.docApi.fetchTable(t).then(function (c) { data[t] = lignesDepuisColonnes(c); }).catch(function () { data[t] = []; });
    })));
  }

  function charger() {
    return (DEMO ? chargerDemo() : chargerGrist()).then(indexer).then(function () { if (!DEMO) gelerPropositions(); });
  }
  // Date limite des propositions. Quand elle est passée, l'outil note le numéro du dernier point (et de la dernière
  // proposition reçue par formulaire) : Grist refuse ensuite tout point plus récent (colonne Hors_delai, règle d'accès),
  // même avec une date falsifiée. Les propositions par formulaire se ferment aussi quand la réunion quitte sa première
  // étape. Repousser la date rouvre. Écrit par qui en a le droit (règles posées : l'animation et les propriétaires).
  function gelerPropositions() {
    if (!aColonne('Reunions', 'Cloture_points')) return;
    var auj = aujourdhui(), acts = [];
    var dernier = function (l) { return (l || []).reduce(function (m, x) { return Math.max(m, num(x.id)); }, 0) || -1; };
    var dp = dernier(data.Points), dpub = dernier(data[T_PUBLICS]), avecPub = aColonne('Reunions', 'Cloture_publiques') && aTablePublics();
    (data.Reunions || []).forEach(function (r) {
      var fin = num(r.Fin_propositions), ferme = !!fin && auj > fin, champs = {};
      if (ferme && !num(r.Cloture_points)) champs.Cloture_points = dp;
      else if (!ferme && num(r.Cloture_points)) champs.Cloture_points = 0;
      if (avecPub) {
        var fermePub = ferme || ((r.Statut || L.statutsReunion[0]) !== L.statutsReunion[0]);
        if (fermePub && !num(r.Cloture_publiques)) champs.Cloture_publiques = dpub;
        else if (!fermePub && num(r.Cloture_publiques)) champs.Cloture_publiques = 0;
      }
      if (Object.keys(champs).length) { acts.push(['UpdateRecord', 'Reunions', r.id, champs]); Object.assign(r, champs); }
    });
    if (acts.length) appliquerDoc(acts).catch(function () { /* sans droit : le gel attendra l'animation */ });
  }
  function propositionsOuvertes(r) { var fin = num(r && r.Fin_propositions); return !fin || aujourdhui() <= fin; }
  function propositionsPubliques(rid) {
    return (data[T_PUBLICS] || []).filter(function (x) { return num(x.Reunion) === rid && x.Recevable && !x.Suite; })
      .sort(function (a, b) { return a.id - b.id; });
  }
  function lienProposition(r) {
    var u = reglages.publication && reglages.publication.lienProposition;
    if (!u || !r) return '';
    u = String(u).replace(/\{reunion\}/g, r.id);
    var base = window.PageDSFR && window.PageDSFR.adresseSure ? window.PageDSFR.adresseSure(u) : '';
    if (!base) return '';
    try { var x = new URL(base); if (!x.searchParams.has('pre_Reunion')) x.searchParams.set('pre_Reunion', r.id); return x.href; } catch (e) { return ''; }
  }
  function indexer() {
    idx = {};
    TABLES.concat([T_PUBLICS, 'Actions', 'Signalements', 'Presences', T_AVIS]).forEach(function (t) { idx[t] = {}; (data[t] || []).forEach(function (l) { idx[t][l.id] = l; }); });
  }

  function pointsDe(rid, statut) {
    return data.Points.filter(function (p) { return num(p.Reunion) === rid && (!statut || (p.Statut || 'Proposé') === statut); })
      .sort(function (a, b) { return (a.Ordre || 0) - (b.Ordre || 0) || a.id - b.id; });
  }
  function decisionsDe(rid, pid) { return data.Decisions.filter(function (d) { return num(d.Reunion) === rid && (pid === undefined || num(d.Point) === pid); }); }
  function actionsDe(rid, pid) { return data[T_ACTIONS].filter(function (a) { return num(a.Reunion) === rid && (pid === undefined || num(a.Point) === pid); }); }
  function actionOuverte(a) { return a.Etat !== 'Fait' && a.Etat !== 'Abandonné'; }

  // Actions encore ouvertes des réunions précédentes de la même instance.
  function actionsPrecedentes(r) {
    var avant = data.Reunions.filter(function (x) {
      return x.id !== r.id && (x.Instance || '') === (r.Instance || '') && (x.Date || 0) <= (r.Date || 9e12);
    }).map(function (x) { return x.id; });
    return data[T_ACTIONS].filter(function (a) { return avant.indexOf(num(a.Reunion)) >= 0 && actionOuverte(a); })
      .sort(function (a, b) { return (a.Echeance || 9e12) - (b.Echeance || 9e12); });
  }

  // Recherche et période : mêmes filtres dans la liste des réunions et dans le registre des décisions.
  function contient(q, texte) {
    var mots = window.ErgoLab.normal(q).split(/\s+/).filter(Boolean), t = window.ErgoLab.normal(texte);
    return mots.every(function (m) { return t.indexOf(m) >= 0; });
  }
  function texteReunion(r) {
    if (!etat.recherche) return '';
    return [r.Titre, r.Lieu, r.Objectif, r.Instance].concat(pointsDe(r.id).map(function (p) { return p.Titre; }), decisionsDe(r.id).map(function (d) { return d.Texte; })).join(' ');
  }
  function anneeDe(sec) { return sec ? new Date(sec * 1000).getUTCFullYear() : 0; }
  function dansPeriode(r) {
    if (!etat.filtrePeriode) return true;
    if (!r || !r.Date) return false;
    return etat.filtrePeriode === 'm3' ? r.Date >= aujourdhui() - 92 * 86400 : String(anneeDe(r.Date)) === etat.filtrePeriode;
  }
  function selectPeriode(id) {
    var an = {}; data.Reunions.forEach(function (r) { if (r.Date) an[anneeDe(r.Date)] = 1; });
    var o = [['', 'Toutes les dates'], ['m3', 'Depuis trois mois']].concat(Object.keys(an).sort().reverse().map(function (a) { return [a, a]; }));
    return '<div class="fr-select-group"><label class="fr-label" for="' + id + '">Période</label><select class="fr-select" id="' + id + '" data-filtre="periode">' +
      o.map(function (x) { return '<option value="' + x[0] + '"' + (x[0] === etat.filtrePeriode ? ' selected' : '') + '>' + x[1] + '</option>'; }).join('') + '</select></div>';
  }
  function champRecherche(id, cle, aide) {
    return '<div class="fr-input-group"><label class="fr-label" for="' + id + '">Rechercher</label><input class="fr-input" type="search" id="' + id + '" data-recherche="' + cle + '" value="' + esc(etat[cle]) + '" placeholder="' + esc(aide) + '"></div>';
  }
  function instancesConnues() {
    var l = L.instances.slice();
    data.Reunions.forEach(function (r) { if (r.Instance && l.indexOf(r.Instance) < 0) l.push(r.Instance); });
    return l;
  }

  function reunionsTriees(passees) {
    var auj = aujourdhui();
    return data.Reunions.filter(function (r) {
      var finie = (r.Date && r.Date < auj) || r.Statut === 'Compte rendu diffusé';
      if (etat.filtreInstance && (r.Instance || '') !== etat.filtreInstance) return false;
      if (!dansPeriode(r) || !contient(etat.recherche, texteReunion(r))) return false;
      return passees ? finie : !finie;
    }).sort(function (a, b) { return passees ? (b.Date || 0) - (a.Date || 0) : (a.Date || 9e12) - (b.Date || 9e12); });
  }

  // ---------------------------------------------------------------------------
  // Écritures
  // ---------------------------------------------------------------------------

  function ecrire(actions) {
    if (!DEMO) return appliquerDoc(actions);
    var ret = [];
    actions.forEach(function (a) {
      var t = a[1];
      if (a[0] === 'AddRecord') {
        var id = data[t].reduce(function (m, l) { return Math.max(m, l.id); }, 0) + 1;
        var l = Object.assign({ id: id }, a[3]);
        if (t === 'Points') { l.Propose_par = 'Vous (démonstration)'; l.Propose_le = Date.now() / 1000; }
        data[t].push(l); ret.push(id);
      } else if (a[0] === 'UpdateRecord') {
        Object.assign(idx[t][a[2]], a[3]); ret.push(null);
      } else if (a[0] === 'RemoveRecord') {
        data[t] = data[t].filter(function (l) { return l.id !== a[2]; }); ret.push(null);
      }
      indexer();
    });
    return Promise.resolve({ retValues: ret });
  }

  function executer(actions, message, apres, motif) {
    return ecrire(actions).then(function (res) {
      if (apres) apres(res);
      etat.alerte = message ? { type: 'success', texte: message } : null;
      return DEMO ? null : charger();
    }).then(rendre).catch(function (err) { refus(err, motif); });
  }
  // Refus d'une règle d'accès. Dans un widget, Grist ne transmet pas le message de la règle (memo) : l'action
  // fournit son motif probable (motif), affiché à la place du détail technique.
  function refus(err, motif) {
    var memos = ((err && err.details && err.details.memos) || []).map(function (m) { return typeof m === 'string' ? m : (m && m.text) || ''; })
      .filter(function (m, i, l) { return m && l.indexOf(m) === i; });
    var msg = String((err && err.message) || err);
    etat.alerte = { type: 'error', texte: memos.length ? 'Enregistrement refusé : ' + memos.join(' ') :
      /access rules/i.test(msg) ? 'Enregistrement refusé par les règles d\'accès du document.' + (motif ? ' ' + motif : '') :
      'Enregistrement refusé par Grist. Vérifiez vos droits sur le document. (' + msg + ')' };
    rendre();
  }

  // ---------------------------------------------------------------------------
  // Routage
  // ---------------------------------------------------------------------------

  function route() {
    var h = location.hash.replace(/^#\/?/, '').split('/');
    if (h[0] === 'reunion' && num(h[1])) return { vue: 'reunion', id: num(h[1]), onglet: h[2] || 'ordre' };
    if (h[0] === 'nouvelle') return { vue: 'nouvelle', depuis: num(h[1]) };
    if (h[0] === 'actions') return { vue: 'actions' };
    if (h[0] === 'decisions') return { vue: 'decisions' };
    if (h[0] === 'reglages') return { vue: 'reglages' };
    return { vue: 'accueil' };
  }

  function rendre() {
    var r = route(), html;
    monterCoque();
    if (!DEMO && tablesManquantes().length) { app.innerHTML = vueInstallation(); return; }
    if (r.vue === 'reunion') html = vueReunion(r.id, r.onglet);
    else if (r.vue === 'nouvelle') html = vueNouvelle(r.depuis);
    else if (r.vue === 'actions') html = vueActions();
    else if (r.vue === 'decisions') html = vueDecisions();
    else html = vueAccueil();
    // Une seule liste de suggestions de noms par écran.
    if (html.indexOf('list="rn-personnes"') >= 0 && html.indexOf('id="rn-personnes"') < 0) html += datalistPersonnes(r.id ? (idx.Reunions || {})[r.id] : null);
    app.innerHTML = blocColonnesManquantes() + html;
    majChrono();
  }

  function navigation(active) {
    var liens = [['#/', 'Réunions', 'accueil'], ['#/actions', 'Suivi des actions', 'actions'], ['#/decisions', 'Décisions', 'decisions']];
    return window.NavLab.nav(liens.map(function (l) {
      return { libelle: l[1], href: l[0], actif: l[2] === active };
    }), { libelle: 'Navigation des réunions', classe: 'rn-nav' });
  }

  // Bandeau du document de démonstration, puis l'alerte en cours.
  function blocAlerte() { return (window.DemoLab ? window.DemoLab.bandeau() : '') + blocAlerteSeule(); }
  function blocAlerteSeule() {
    if (!etat.alerte) return '';
    return '<div class="fr-alert fr-alert--sm fr-alert--' + etat.alerte.type + ' rn-alerte" role="' + (etat.alerte.type === 'error' ? 'alert' : 'status') + '"><p>' + esc(etat.alerte.texte) + '</p></div>';
  }

  function champ(id, lib, val, o) {
    o = o || {};
    var attrs = (o.attrs || '') + (o.requis ? ' required' : '');
    var aide = o.aide ? '<span class="fr-hint-text">' + esc(o.aide) + '</span>' : '';
    var saisie = o.multiligne ?
      '<textarea class="fr-input" id="' + id + '" rows="' + (o.lignes || 3) + '" ' + attrs + '>' + esc(val) + '</textarea>' :
      '<input class="fr-input" id="' + id + '" type="' + (o.type || 'text') + '" value="' + esc(val) + '" ' + attrs + '>';
    return '<div class="fr-input-group' + (o.classe ? ' ' + o.classe : '') + '"><label class="fr-label" for="' + id + '">' + esc(lib) + (o.requis ? ' <span class="rn-requis">(obligatoire)</span>' : '') + aide + '</label>' + saisie + '</div>';
  }
  function select(id, lib, val, options, attrs, vide) {
    var h = '<div class="fr-select-group"><label class="fr-label" for="' + id + '">' + esc(lib) + '</label><select class="fr-select" id="' + id + '" ' + (attrs || '') + '>';
    if (vide !== undefined) h += '<option value="">' + esc(vide) + '</option>';
    options.forEach(function (o) { h += '<option value="' + esc(o) + '"' + (o === val ? ' selected' : '') + '>' + esc(o) + '</option>'; });
    return h + '</select></div>';
  }

  // ---------------------------------------------------------------------------
  // Vue : liste des réunions
  // ---------------------------------------------------------------------------

  function carteReunion(r) {
    var retenus = pointsDe(r.id, 'Retenu'), proposes = pointsDe(r.id, 'Proposé');
    var duree = retenus.reduce(function (s, p) { return s + num(p.Duree); }, 0);
    var ouvertes = actionsDe(r.id).filter(actionOuverte).length;
    return '<div class="fr-card fr-enlarge-link fr-card--sm"><div class="fr-card__body"><div class="fr-card__content">' +
      '<h3 class="fr-card__title"><a href="#/reunion/' + r.id + '">' + esc(r.Titre || 'Réunion sans titre') + '</a></h3>' +
      '<p class="fr-card__desc">' + esc(dateTexte(r.Date, true)) + (r.Heure ? ' à ' + esc(r.Heure) : '') + (r.Lieu ? ' · ' + esc(r.Lieu) : '') + '</p>' +
      '<div class="fr-card__start"><ul class="rn-badges">' + '<li>' + badge(r.Statut || L.statutsReunion[0], COULEUR_STATUT[r.Statut || L.statutsReunion[0]]) + '</li>' +
      (r.Instance ? '<li>' + badge(r.Instance) + '</li>' : '') + '</ul></div>' +
      '<div class="fr-card__end"><p class="fr-card__detail">' + retenus.length + ' point' + (retenus.length > 1 ? 's' : '') + ' à l\'ordre du jour' + (duree ? ' (' + dureeTexte(duree) + ')' : '') +
      (proposes.length ? ' · ' + proposes.length + ' proposition' + (proposes.length > 1 ? 's' : '') + ' à examiner' : '') +
      (ouvertes ? ' · ' + ouvertes + ' action' + (ouvertes > 1 ? 's' : '') + ' ouverte' + (ouvertes > 1 ? 's' : '') : '') + '</p></div>' +
      '</div></div></div>';
  }

  function vueAccueil() {
    var avenir = reunionsTriees(false), passees = reunionsTriees(true), filtre = !!(etat.recherche.trim() || etat.filtrePeriode || etat.filtreInstance);
    var h = navigation('accueil') + '<div class="rn-titre-ligne"><h1 class="fr-h3">Réunions</h1>' +
      '<a class="fr-btn fr-icon-add-line fr-btn--icon-left" href="#/nouvelle">Nouvelle réunion</a></div>' + blocAlerte() +
      '<div class="rn-filtres">' + champRecherche('f-recherche', 'recherche', 'Titre, lieu, sujet…') + select('f-instance', 'Instance', etat.filtreInstance, instancesConnues(), 'data-filtre="instance"', 'Toutes les instances') + selectPeriode('f-periode') + '</div>';
    if (filtre && !avenir.length && !passees.length) return h + '<p role="status">Aucune réunion ne correspond à ces filtres.</p>';
    h +=
      '<h2 class="fr-h5">À venir et en cours</h2>' +
      (avenir.length ? '<div class="rn-cartes">' + avenir.map(carteReunion).join('') + '</div>' :
        filtre ? '<p>Aucune réunion à venir avec ces filtres.</p>' : '<p>Aucune réunion à venir. <a href="#/nouvelle">Préparer une réunion</a>.</p>') +
      '<h2 class="fr-h5 fr-mt-4w">Réunions passées <span class="rn-compte">(' + passees.length + ')</span></h2>';
    if (passees.length) {
      var visibles = etat.passees || etat.recherche.trim() ? passees : passees.slice(0, 6);
      h += '<div class="rn-cartes">' + visibles.map(carteReunion).join('') + '</div>';
      if (passees.length > 6 && !etat.recherche.trim()) h += '<button type="button" class="fr-btn fr-btn--tertiary fr-btn--sm fr-mt-2w" data-action="voir-passees">' + (etat.passees ? 'Afficher moins' : 'Afficher toutes les réunions passées') + '</button>';
    } else h += filtre ? '<p>Aucune réunion passée avec ces filtres.</p>' : '<p>Aucune réunion passée.</p>';
    return h;
  }

  // ---------------------------------------------------------------------------
  // Vue : nouvelle réunion (vide ou suite d'une réunion)
  // ---------------------------------------------------------------------------

  function vueNouvelle(depuis) {
    var src = depuis ? idx.Reunions[depuis] : null;
    var b = brouillon('nouvelle-' + (depuis || 0));
    if (!b._init) {
      Object.assign(b, { _init: true, Titre: src ? src.Titre : '', Instance: src ? src.Instance : '', Date: '', Heure: src ? src.Heure : '', Duree_prevue: src ? src.Duree_prevue : '',
        Lieu: src ? src.Lieu : '', Animation: src ? src.Animation : '', Secretariat: src ? src.Secretariat : '', Participants: src ? src.Participants : '', Objectif: '' });
    }
    var reportes = src ? pointsDe(src.id, 'Reporté') : [];
    var h = navigation('') + '<div class="rn-titre-ligne"><h1 class="fr-h3">' + (src ? 'Préparer la réunion suivante' : 'Nouvelle réunion') + '</h1><a class="fr-link fr-icon-arrow-left-line fr-link--icon-left" href="' + (src ? '#/reunion/' + src.id : '#/') + '">Retour</a></div>' + blocAlerte();
    if (src) h += '<p>Les informations pratiques reprennent celles de « ' + esc(src.Titre) + ' ». ' +
      (reportes.length ? reportes.length + ' point(s) reporté(s) seront proposés à l\'ordre du jour.' : '') + '</p>';
    h += '<form data-form="nouvelle" data-depuis="' + (depuis || 0) + '" class="rn-form">' + formulaireReunion('n', b, 'data-brouillon="nouvelle-' + (depuis || 0) + '"') +
      '<ul class="fr-btns-group fr-btns-group--inline-md"><li><button class="fr-btn" type="submit">Créer la réunion</button></li></ul></form>';
    return h;
  }

  function formulaireReunion(p, b, attrs) {
    var instances = L.instances.slice();
    if (b.Instance && instances.indexOf(b.Instance) < 0) instances.push(b.Instance);
    function a(c) { return attrs + ' data-champ="' + c + '"'; }
    return '<div class="rn-grille">' +
      champ(p + '-titre', 'Titre', b.Titre, { requis: true, attrs: a('Titre'), classe: 'rn-large' }) +
      select(p + '-instance', 'Instance', b.Instance || '', instances, a('Instance'), '— Aucune —') +
      champ(p + '-date', 'Date', b.Date ? (typeof b.Date === 'number' ? dateVersSaisie(b.Date) : b.Date) : '', { type: 'date', attrs: a('Date') }) +
      champ(p + '-heure', 'Heure de début', b.Heure, { type: 'time', attrs: a('Heure') }) +
      champ(p + '-duree', 'Durée prévue (minutes)', b.Duree_prevue || '', { type: 'number', attrs: a('Duree_prevue') + ' min="0" step="5"' }) +
      champ(p + '-lieu', 'Lieu ou lien de visioconférence', b.Lieu, { attrs: a('Lieu') }) +
      champ(p + '-anim', 'Animation', b.Animation, { attrs: a('Animation') + ' list="rn-personnes"' }) +
      champ(p + '-secr', 'Secrétariat de séance', b.Secretariat, { attrs: a('Secretariat') + ' list="rn-personnes"' }) +
      (DEMO || aColonne('Reunions', 'Fin_propositions') ? champ(p + '-finprop', 'Date limite des propositions de points', b.Fin_propositions ? (typeof b.Fin_propositions === 'number' ? dateVersSaisie(b.Fin_propositions) : b.Fin_propositions) : '',
        { type: 'date', aide: 'Facultatif. Le dernier jour compris. Ensuite, seule la personne qui anime ajoute des points (si les règles d\'accès proposées sont posées).', attrs: a('Fin_propositions') }) : '') +
      champ(p + '-obj', 'Objectif de la réunion', b.Objectif, { multiligne: true, lignes: 2, attrs: a('Objectif'), classe: 'rn-large' }) +
      champ(p + '-part', 'Participants', b.Participants, { multiligne: true, lignes: 2, aide: 'Noms séparés par des virgules ou des retours à la ligne.', attrs: a('Participants'), classe: 'rn-large' }) +
      ajoutParticipants(p) +
      (p === 'i' ? champ(p + '-exc', 'Excusés', b.Excuses, { multiligne: true, lignes: 2, attrs: a('Excuses'), classe: 'rn-large' }) : '') +
      champProjetLie(p, b, a) +
      (aColonne('Reunions', 'Notes') ? champ(p + '-notes', 'Notes', b.Notes || '', { multiligne: true, lignes: 3, attrs: a('Notes'), classe: 'rn-large' }) : '') +
      champsPersoFormulaire(p, b, attrs) +
      '</div>';
  }

  // Colonne Projet de la table Reunions, partagée avec l'outil de suivi de projets : une réunion peut être rattachée à un projet.
  function nomProjet(r) {
    var x = r && r.Projet ? (data.Projets || []).filter(function (y) { return y.id === num(r.Projet); })[0] : null;
    return x ? String(x.Titre || '').trim() : '';
  }
  // Passerelle vers grist-projet : une action décidée dans une réunion rattachée à un projet peut être reportée dans le
  // plan d'action de ce projet (table Actions). L'action de réunion garde un lien (colonne Action_projet, ajoutée au premier
  // report) et affiche ensuite l'état suivi dans le projet. Sans grist-projet dans le document, rien n'apparaît.
  function passerelleProjet() { return !DEMO && aColonne('Reunions', 'Projet') && aColonne('Actions', 'Intitule') && aColonne('Actions', 'Projet'); }
  function actionProjetDe(a) { return a && a.Action_projet ? (idx.Actions || {})[num(a.Action_projet)] || null : null; }
  function celluleReport(a) {
    if (!passerelleProjet()) return '';
    var r = idx.Reunions[num(a.Reunion)], ap = actionProjetDe(a);
    if (ap) return '<br><span class="fr-badge fr-badge--sm fr-badge--info fr-badge--no-icon">Au plan d\'action du projet : ' + esc(ap.Etat || 'à faire') + '</span>';
    if (!r || !num(r.Projet)) return '';
    return '<br><button type="button" class="fr-btn fr-btn--sm fr-btn--tertiary-no-outline fr-icon-arrow-right-line fr-btn--icon-left" data-reporter-action="' + a.id + '">Reporter au plan d\'action du projet</button>';
  }
  function choixColonne(table, col) {
    var t = meta.tables.filter(function (x) { return x.tableId === table; })[0];
    var c = t && meta.colonnes.filter(function (x) { return x.parentId === t.id && x.colId === col; })[0];
    try { return (JSON.parse((c && c.widgetOptions) || '{}').choices) || []; } catch (e) { return []; }
  }
  function personneUnique(nom) {
    nom = String(nom || '').trim().toLowerCase();
    var l = nom ? (data.Personnes || []).filter(function (p) { return String(p.Nom || '').trim().toLowerCase() === nom; }) : [];
    return l.length === 1 ? l[0] : null;
  }
  function reporterAction(aid) {
    var a = idx[T_ACTIONS][aid], r = a && idx.Reunions[num(a.Reunion)];
    if (!a || !r || !num(r.Projet) || actionProjetDe(a)) return;
    var champs = { Intitule: String(a.Intitule || '').trim(), Projet: num(r.Projet) };
    if (aColonne('Actions', 'Fin') && a.Echeance) champs.Fin = a.Echeance;
    if (aColonne('Actions', 'Etat')) champs.Etat = choixColonne('Actions', 'Etat')[0] || 'À faire';
    if (aColonne('Actions', 'Type')) champs.Type = 'Action';
    if (aColonne('Actions', 'Notes')) champs.Notes = 'Décidée en réunion : ' + String(r.Titre || '').trim() + (r.Date ? ' (' + dateTexte(r.Date) + ')' : '') + '.';
    var p = personneUnique(a.Responsable);
    if (p && aColonne('Actions', 'Responsable')) champs.Responsable = p.id;
    var avant = aColonne(T_ACTIONS, 'Action_projet') ? Promise.resolve() :
      appliquerDoc([['AddColumn', T_ACTIONS, 'Action_projet', { type: 'Ref:Actions', label: 'Action_projet' }]]).then(function () { return afficherIntitule(); });
    avant.then(function () { return appliquerDoc([['AddRecord', 'Actions', null, champs]]); }).then(function (res) {
      var nid = res && res.retValues ? res.retValues[res.retValues.length - 1] : null;
      return executer([['UpdateRecord', T_ACTIONS, aid, { Action_projet: nid }]], 'Action reportée dans le plan d\'action du projet' + (p ? '' : a.Responsable ? ' (responsable à choisir dans le projet : le nom ne correspond pas à une seule fiche de l\'annuaire)' : '') + '.');
    }).catch(function (err) { refus(err, 'Le plan d\'action du projet n\'accepte que les personnes qui y contribuent.'); });
  }
  // Passerelle depuis grist-management : signalements escaladés au-delà du premier niveau et pas encore résolus,
  // qui ne sont pas déjà un point de cette réunion. Sans la table Signalements, rien n'apparaît.
  function signalementsEscalades(r) {
    if (DEMO || !aColonne('Signalements', 'Titre') || !aColonne('Signalements', 'Escalade')) return [];
    var niveaux = choixColonne('Signalements', 'Escalade'), statuts = choixColonne('Signalements', 'Statut');
    var fini = statuts.length ? statuts[statuts.length - 1] : 'Résolu';
    var titres = pointsDe(r.id).map(function (p) { return String(p.Titre || '').trim().toLowerCase(); });
    return (data.Signalements || []).filter(function (x) {
      return x.Escalade && x.Escalade !== niveaux[0] && x.Statut !== fini &&
        titres.indexOf(('Signalement : ' + String(x.Titre || '').trim()).toLowerCase()) < 0;
    }).sort(function (a, b) { return (b.Signale_le || 0) - (a.Signale_le || 0); }).slice(0, 10);
  }
  function proposerSignalement(sid, rid) {
    var x = idx.Signalements[sid];
    if (!x) return;
    var champs = { Reunion: rid, Titre: 'Signalement : ' + String(x.Titre || '').trim(), Description: [x.Description, x.Gravite ? 'Gravité : ' + x.Gravite : '', 'Escaladé à : ' + x.Escalade].filter(Boolean).join('\n'),
      Type: L.typesPoint[0], Duree: DUREE_DEFAUT, Porteur: String(x.Responsable || '').trim(), Statut: 'Proposé' };
    if (aColonne('Points', 'Origine')) champs.Origine = 'Signalement escaladé';
    executer([['AddRecord', 'Points', null, champs]], 'Signalement proposé à l\'ordre du jour.');
  }
  // La colonne Action_projet affiche l'intitulé de l'action plutôt que son numéro.
  function afficherIntitule() {
    return Promise.all([grist.docApi.fetchTable('_grist_Tables'), grist.docApi.fetchTable('_grist_Tables_column')]).then(function (m) {
      meta.tables = lignesDepuisColonnes(m[0]); meta.colonnes = lignesDepuisColonnes(m[1]);
      var col = function (t, c) { var tb = meta.tables.filter(function (x) { return x.tableId === t; })[0]; return tb && meta.colonnes.filter(function (x) { return x.parentId === tb.id && x.colId === c; })[0]; };
      var c = col(T_ACTIONS, 'Action_projet'), v = col('Actions', 'Intitule');
      return c && v ? appliquerDoc([['ModifyColumn', T_ACTIONS, 'Action_projet', { visibleCol: v.id }], ['SetDisplayFormula', T_ACTIONS, null, c.id, '$Action_projet.Intitule']]) : null;
    }).catch(function () { return null; });
  }
  function champProjetLie(p, b, a) {
    var projets = aColonne('Reunions', 'Projet') ? (data.Projets || []).filter(function (x) { return String(x.Titre || '').trim(); }) : [];
    if (!projets.length) return '';
    return '<div class="fr-select-group rn-large"><label class="fr-label" for="' + p + '-projet">Projet lié<span class="fr-hint-text">Facultatif. La réunion apparaît alors dans l\'onglet Rendez-vous du projet.</span></label>' +
      '<select class="fr-select" id="' + p + '-projet" ' + a('Projet') + '><option value="">— Aucun —</option>' +
      projets.map(function (x) { return '<option value="' + x.id + '"' + (num(b.Projet) === x.id ? ' selected' : '') + '>' + esc(x.Titre) + '</option>'; }).join('') + '</select></div>';
  }

  // Liste déroulante qui ajoute une personne de la table Personnes au champ Participants.
  function ajoutParticipants(p) {
    var noms = nomsPersonnes();
    if (!noms.length) return '';
    return '<div class="fr-select-group rn-large fr-mb-3w"><label class="fr-label" for="' + p + '-ajout">Ajouter une personne de la table Personnes</label>' +
      '<select class="fr-select" id="' + p + '-ajout" data-ajout-participant="' + p + '-part"><option value="">Choisir une personne</option>' +
      noms.map(function (n) { return '<option value="' + esc(n) + '">' + esc(n) + '</option>'; }).join('') + '</select></div>';
  }

  function manquesPerso(b) { return champsPerso().filter(function (c) { return c.requis && (b[c.id] === undefined || b[c.id] === null || String(b[c.id]).trim() === ''); }).map(function (c) { return '« ' + c.label + ' »'; }); }
  function champsReunion(b) {
    var plus = {};
    if (aColonne('Reunions', 'Projet')) plus.Projet = num(b.Projet) || 0;
    if (aColonne('Reunions', 'Notes')) plus.Notes = b.Notes || '';
    if (DEMO || aColonne('Reunions', 'Fin_propositions')) plus.Fin_propositions = typeof b.Fin_propositions === 'number' ? b.Fin_propositions : (saisieVersDate(b.Fin_propositions) || null);
    return Object.assign(plus, { Titre: String(b.Titre || '').trim(), Instance: b.Instance || '', Date: typeof b.Date === 'number' ? b.Date : saisieVersDate(b.Date),
      Heure: b.Heure || '', Duree_prevue: num(b.Duree_prevue) || null, Lieu: b.Lieu || '', Animation: b.Animation || '', Secretariat: b.Secretariat || '',
      Participants: b.Participants || '', Objectif: b.Objectif || '', Excuses: b.Excuses || '' });
  }
  function champsReunionComplets(b) {
    return Object.assign(champsReunion(b), champsPersoValeurs(b));
  }

  // ---------------------------------------------------------------------------
  // Vue : une réunion
  // ---------------------------------------------------------------------------

  var ONGLETS = [['ordre', "Ordre du jour"], ['seance', 'Séance'], ['emargement', 'Émargement'], ['cr', 'Compte rendu'], ['infos', 'Informations']];

  function vueReunion(id, onglet) {
    var r = idx.Reunions[id];
    if (!r) return navigation('') + '<div class="fr-alert fr-alert--error"><p>Réunion introuvable. <a href="#/">Retour à la liste</a></p></div>';
    var statut = r.Statut || L.statutsReunion[0];
    var liens = ONGLETS.filter(function (o) { return o[0] !== 'emargement' || !(window.GristPublic && window.GristPublic.actif); }).map(function (o) {
      return { libelle: o[1], href: '#/reunion/' + id + '/' + o[0], actif: o[0] === onglet };
    });
    var h = navigation('') + '<div class="rn-titre-ligne rn-ecran"><div><h1 class="fr-h3">' + esc(r.Titre || 'Réunion sans titre') + '</h1>' +
      '<p class="rn-meta">' + esc(dateTexte(r.Date, true)) + (r.Heure ? ' à ' + esc(r.Heure) : '') + (r.Lieu ? ' · ' + esc(r.Lieu) : '') + '</p>' +
      '<ul class="rn-badges"><li>' + badge(statut, COULEUR_STATUT[statut]) + '</li>' + (r.Instance ? '<li>' + badge(r.Instance) + '</li>' : '') + '</ul>' +
      '<div class="lab-gestes rn-gestes">' + (r.Date ? '<button type="button" class="fr-btn fr-btn--sm fr-btn--tertiary fr-icon-calendar-line fr-btn--icon-left" data-agenda="' + r.id + '">Ajouter à mon agenda</button>' : '') +
      window.ExportLab.bouton('reunion', { imprimer: 'Compte rendu (PDF)', csv: actionsDe(r.id).length ? 'Actions (CSV)' : false, copier: 'Copier le compte rendu' }, { petit: true, gauche: true }) + '</div></div>' +
      '<div class="rn-statut">' + select('r-statut', 'Étape', statut, L.statutsReunion, 'data-statut="' + r.id + '"') + '</div></div>' +
      window.NavLab.onglets(liens, { libelle: 'Sections de la réunion', id: 'rn-o', classe: 'rn-onglets rn-ecran' });
    var contenu = onglet === 'seance' ? ongletSeance(r) : onglet === 'cr' ? ongletCompteRendu(r) : onglet === 'emargement' ? ongletEmargement(r) : onglet === 'infos' ? ongletInfos(r) : ongletOrdre(r);
    return h + window.NavLab.panneau('rn-o', liens, '<div class="rn-ecran">' + blocAlerte() + '</div>' + contenu);
  }

  // --- Ordre du jour ---------------------------------------------------------

  function horaires(r, points) {
    var debut = heureVersMinutes(r.Heure), t = debut;
    return points.map(function (p) { var s = t; if (t !== null) t += num(p.Duree); return s === null ? '' : minutesVersHeure(s); });
  }

  function ongletOrdre(r) {
    var retenus = pointsDe(r.id, 'Retenu'), proposes = pointsDe(r.id, 'Proposé');
    var autres = pointsDe(r.id).filter(function (p) { return p.Statut === 'Reporté' || p.Statut === 'Écarté'; });
    var total = retenus.reduce(function (s, p) { return s + num(p.Duree); }, 0);
    var hor = horaires(r, retenus);
    var h = '';
    if (r.Objectif) h += '<p class="rn-objectif"><strong>Objectif :</strong> ' + esc(r.Objectif) + '</p>';
    h += '<div class="rn-colonnes"><section class="rn-col-principale"><h2 class="fr-h5">Ordre du jour</h2>';
    h += '<p class="rn-total">' + retenus.length + ' point' + (retenus.length > 1 ? 's' : '') + ' · ' + (dureeTexte(total) || '0 min') +
      (r.Duree_prevue ? ' sur ' + dureeTexte(r.Duree_prevue) + ' prévues' : '') + '</p>';
    if (r.Duree_prevue && total > num(r.Duree_prevue)) {
      h += '<div class="fr-alert fr-alert--warning fr-alert--sm fr-mb-2w"><p>L\'ordre du jour dépasse la durée prévue de ' + dureeTexte(total - num(r.Duree_prevue)) + '.</p></div>';
    }
    if (!retenus.length) h += '<p>Aucun point retenu. Retenez des propositions ou ajoutez un point.</p>';
    else {
      h += '<ol class="rn-odj">';
      retenus.forEach(function (p, i) {
        h += '<li class="rn-point"><div class="rn-point__tete"><span class="rn-point__heure">' + esc(hor[i]) + '</span>' +
          '<div class="rn-point__corps"><p class="rn-point__titre">' + esc(p.Titre) + '</p>' +
          '<p class="rn-point__meta">' + badge(p.Type, COULEUR_TYPE[p.Type]) + ' ' + esc(dureeTexte(p.Duree)) + (p.Porteur ? ' · porté par ' + esc(p.Porteur) : '') + '</p>' +
          (p.Description ? '<p class="rn-point__desc">' + texteMultiligne(p.Description) + '</p>' : '') + '</div>' +
          '<ul class="rn-point__outils">' +
          '<li><button type="button" class="fr-btn fr-btn--sm fr-btn--tertiary-no-outline fr-icon-arrow-up-line" title="Monter" data-deplacer="' + p.id + '" data-sens="-1"' + (i === 0 ? ' disabled' : '') + '>Monter</button></li>' +
          '<li><button type="button" class="fr-btn fr-btn--sm fr-btn--tertiary-no-outline fr-icon-arrow-down-line" title="Descendre" data-deplacer="' + p.id + '" data-sens="1"' + (i === retenus.length - 1 ? ' disabled' : '') + '>Descendre</button></li>' +
          '<li><button type="button" class="fr-btn fr-btn--sm fr-btn--tertiary-no-outline" data-point-statut="' + p.id + '" data-valeur="Proposé">Retirer</button></li></ul></div></li>';
      });
      h += '</ol>';
    }
    // Suivi des actions des réunions précédentes de la même instance.
    var prec = actionsPrecedentes(r);
    if (prec.length) {
      h += '<h3 class="fr-h6 fr-mt-3w">Actions en cours des réunions précédentes</h3>' + tableauActions(prec, true);
    }
    h += '</section><aside class="rn-col-laterale">';
    var pubs = propositionsPubliques(r.id), ouvert = propositionsOuvertes(r), lp = lienProposition(r);
    h += '<h2 class="fr-h5">Propositions <span class="rn-compte">(' + (proposes.length + pubs.length) + ')</span></h2>';
    if (num(r.Fin_propositions)) h += '<p class="fr-text--sm rn-limite">' + (ouvert ? 'Propositions ouvertes jusqu\'au ' + esc(dateTexte(r.Fin_propositions, true)) + ' inclus.' :
      'Date limite des propositions passée (' + esc(dateTexte(r.Fin_propositions, true)) + ').') + '</p>';
    if (lp && ouvert && (r.Statut || L.statutsReunion[0]) === L.statutsReunion[0]) h += '<p><button type="button" class="fr-btn fr-btn--sm fr-btn--tertiary fr-icon-links-line fr-btn--icon-left" data-action="copier-lien-proposition" data-lien="' + esc(lp) + '">Copier le lien de proposition</button></p>';
    if (!proposes.length && !pubs.length) h += '<p class="fr-text--sm">Aucune proposition en attente.</p>';
    proposes.forEach(function (p) {
      h += '<div class="rn-proposition"><p class="rn-point__titre">' + esc(p.Titre) + '</p>' +
        '<p class="rn-point__meta">' + badge(p.Type, COULEUR_TYPE[p.Type]) + ' ' + esc(dureeTexte(p.Duree)) +
          (p.Origine ? ' · ' + esc(p.Origine) + (p.Propose_par ? ', repris par ' + esc(p.Propose_par) : '') : (p.Propose_par ? ' · proposé par ' + esc(p.Propose_par) : '')) + '</p>' +
        (p.Description ? '<p class="fr-text--sm fr-mb-1w">' + texteMultiligne(p.Description) + '</p>' : '') +
        '<ul class="fr-btns-group fr-btns-group--inline fr-btns-group--sm">' +
        '<li><button type="button" class="fr-btn" data-point-statut="' + p.id + '" data-valeur="Retenu">Retenir</button></li>' +
        '<li><button type="button" class="fr-btn fr-btn--secondary" data-point-statut="' + p.id + '" data-valeur="Reporté">Reporter</button></li>' +
        '<li><button type="button" class="fr-btn fr-btn--tertiary" data-point-statut="' + p.id + '" data-valeur="Écarté">Écarter</button></li></ul></div>';
    });
    if (pubs.length) {
      h += '<h3 class="fr-h6 fr-mt-2w">Reçues par formulaire <span class="rn-compte">(' + pubs.length + ')</span></h3>' +
        '<p class="fr-text--xs">Envoyées sans compte Grist : le nom est celui que la personne a déclaré, il n\'est pas vérifié.</p>';
      pubs.forEach(function (x) {
        h += '<div class="rn-proposition rn-proposition--publique"><p class="rn-point__titre">' + esc(x.Titre) + '</p>' +
          '<p class="rn-point__meta">' + badge(x.Type, COULEUR_TYPE[x.Type]) + ' ' + esc(dureeTexte(x.Duree)) + ' · envoyé par ' + esc(String(x.Nom || '').trim() || 'une personne sans nom') + '</p>' +
          (x.Description ? '<p class="fr-text--sm fr-mb-1w">' + texteMultiligne(x.Description) + '</p>' : '') +
          '<ul class="fr-btns-group fr-btns-group--inline fr-btns-group--sm">' +
          '<li><button type="button" class="fr-btn fr-btn--secondary" data-publique="' + x.id + '" data-valeur="Reprise">Reprendre dans les propositions</button></li>' +
          '<li><button type="button" class="fr-btn fr-btn--tertiary" data-publique="' + x.id + '" data-valeur="Écartée">Écarter</button></li></ul></div>';
      });
    }
    var sigs = signalementsEscalades(r);
    if (sigs.length) {
      h += '<h3 class="fr-h6 fr-mt-2w">Signalements escaladés <span class="rn-compte">(' + sigs.length + ')</span></h3>' +
        '<p class="fr-text--xs">Remontés par le management visuel et pas encore résolus.</p>';
      sigs.forEach(function (x) {
        h += '<div class="rn-proposition"><p class="rn-point__titre">' + esc(x.Titre) + '</p>' +
          '<p class="rn-point__meta">Escaladé à : ' + esc(x.Escalade) + (x.Gravite ? ' · ' + esc(x.Gravite) : '') + (x.Equipe ? ' · ' + esc(x.Equipe) : '') + '</p>' +
          '<ul class="fr-btns-group fr-btns-group--inline fr-btns-group--sm"><li><button type="button" class="fr-btn fr-btn--secondary" data-signalement-point="' + x.id + '" data-reunion="' + r.id + '">Proposer à l\'ordre du jour</button></li></ul></div>';
      });
    }
    var b = brouillon('point-' + r.id);
    var a = 'data-brouillon="point-' + r.id + '"';
    if (!ouvert) h += '<h2 class="fr-h5 fr-mt-3w">Proposer un point</h2><p class="fr-text--sm">La date limite est passée : seule la personne qui anime ajoute encore des points.</p>' +
      '<details class="rn-hors-delai"><summary>Ajouter un point (animation)</summary>';
    h += (ouvert ? '<h2 class="fr-h5 fr-mt-3w">Proposer un point</h2>' : '') + '<form data-form="point" data-reunion="' + r.id + '">' +
      champ('p-titre-' + r.id, 'Sujet', b.Titre || '', { requis: true, attrs: a + ' data-champ="Titre"' }) +
      champ('p-desc-' + r.id, 'Précisions', b.Description || '', { multiligne: true, lignes: 2, attrs: a + ' data-champ="Description"' }) +
      select('p-type-' + r.id, 'Type de point', b.Type || L.typesPoint[0], L.typesPoint, a + ' data-champ="Type"') +
      champ('p-duree-' + r.id, 'Durée souhaitée (minutes)', b.Duree || DUREE_DEFAUT, { type: 'number', attrs: a + ' data-champ="Duree" min="1"' }) +
      champ('p-porteur-' + r.id, 'Qui présente ?', b.Porteur || '', { attrs: a + ' data-champ="Porteur" list="rn-personnes"' }) +
      '<button class="fr-btn fr-btn--secondary" type="submit">Proposer ce point</button></form>' + (ouvert ? '' : '</details>');
    if (autres.length) {
      h += '<h2 class="fr-h6 fr-mt-3w">Reportés ou écartés</h2><ul class="rn-liste-simple">' + autres.map(function (p) {
        return '<li>' + esc(p.Titre) + ' ' + badge(p.Statut) + ' <button type="button" class="fr-btn fr-btn--sm fr-btn--tertiary-no-outline" data-point-statut="' + p.id + '" data-valeur="Proposé">Remettre en proposition</button></li>';
      }).join('') + '</ul>';
    }
    h += '</aside></div>';
    return h;
  }

  // --- Séance ----------------------------------------------------------------

  function ongletSeance(r) {
    var retenus = pointsDe(r.id, 'Retenu');
    var hor = horaires(r, retenus);
    var h = '<p class="fr-text--sm">Les notes sont enregistrées quand vous quittez le champ. Décisions et actions alimentent le compte rendu et le suivi des actions.</p>';
    var prec = actionsPrecedentes(r);
    if (prec.length) h += '<section class="rn-seance-point"><h2 class="fr-h5">Revue des actions précédentes</h2>' + tableauActions(prec, true) + '</section>';
    if (!retenus.length) h += '<p>L\'ordre du jour est vide. <a href="#/reunion/' + r.id + '/ordre">Composer l\'ordre du jour</a>.</p>';
    retenus.forEach(function (p, i) {
      var actif = etat.chrono && etat.chrono.point === p.id;
      var decs = decisionsDe(r.id, p.id), acts = actionsDe(r.id, p.id);
      var bd = brouillon('dec-' + p.id), ba = brouillon('act-' + p.id);
      h += '<section class="rn-seance-point' + (p.Traite ? ' rn-traite' : '') + (actif ? ' rn-actif' : '') + '" id="point-' + p.id + '">' +
        '<div class="rn-seance-point__tete"><h2 class="fr-h5">' + (i + 1) + '. ' + esc(p.Titre) + '</h2>' +
        '<div class="rn-chrono">' + (actif ? '<p class="rn-chrono__temps" data-chrono="' + p.id + '" data-duree="' + num(p.Duree) + '" aria-live="off"></p>' +
          '<button type="button" class="fr-btn fr-btn--sm fr-btn--secondary" data-action="arreter-chrono">Arrêter le minuteur</button>' :
          '<button type="button" class="fr-btn fr-btn--sm fr-btn--tertiary fr-icon-timer-line fr-btn--icon-left" data-chrono-demarrer="' + p.id + '">Démarrer (' + esc(dureeTexte(p.Duree) || 'sans durée') + ')</button>') + '</div></div>' +
        '<p class="rn-point__meta">' + esc(hor[i]) + ' ' + badge(p.Type, COULEUR_TYPE[p.Type]) + (p.Porteur ? ' porté par ' + esc(p.Porteur) : '') + '</p>' +
        champ('notes-' + p.id, 'Notes', p.Notes || '', { multiligne: true, lignes: 4, attrs: 'data-notes="' + p.id + '"' }) +
        '<div class="rn-seance-grille"><div><h3 class="fr-h6">Décisions</h3>' +
        (decs.length ? '<ul class="rn-liste-simple">' + decs.map(function (d) { return '<li>' + esc(d.Texte) + ' <button type="button" class="fr-btn fr-btn--sm fr-btn--tertiary-no-outline" data-supprimer="Decisions:' + d.id + '">Supprimer</button></li>'; }).join('') + '</ul>' : '') +
        '<form data-form="decision" data-reunion="' + r.id + '" data-point="' + p.id + '" class="rn-ajout">' +
        champ('dec-' + p.id + '-t', 'Nouvelle décision', bd.Texte || '', { attrs: 'data-brouillon="dec-' + p.id + '" data-champ="Texte"' }) +
        '<button class="fr-btn fr-btn--sm fr-btn--secondary" type="submit">Ajouter la décision</button></form></div>' +
        '<div><h3 class="fr-h6">Actions</h3>' + (acts.length ? tableauActions(acts, false) : '') +
        '<form data-form="action" data-reunion="' + r.id + '" data-point="' + p.id + '" class="rn-ajout rn-ajout--action">' +
        champ('act-' + p.id + '-i', 'Action à mener', ba.Intitule || '', { attrs: 'data-brouillon="act-' + p.id + '" data-champ="Intitule"' }) +
        champ('act-' + p.id + '-r', 'Responsable', ba.Responsable || '', { attrs: 'data-brouillon="act-' + p.id + '" data-champ="Responsable" list="rn-personnes"' }) +
        champ('act-' + p.id + '-e', 'Échéance', ba.Echeance || '', { type: 'date', attrs: 'data-brouillon="act-' + p.id + '" data-champ="Echeance"' }) +
        '<button class="fr-btn fr-btn--sm fr-btn--secondary" type="submit">Ajouter l\'action</button></form></div></div>' +
        '<div class="rn-seance-point__pied"><div class="fr-checkbox-group fr-checkbox-group--sm"><input type="checkbox" id="traite-' + p.id + '" data-traite="' + p.id + '"' + (p.Traite ? ' checked' : '') + '>' +
        '<label class="fr-label" for="traite-' + p.id + '">Point traité</label></div>' +
        '<button type="button" class="fr-btn fr-btn--sm fr-btn--tertiary" data-point-statut="' + p.id + '" data-valeur="Reporté">Reporter à une prochaine réunion</button></div></section>';
    });
    h += datalistPersonnes(r) + blocUtilite(r);
    return h;
  }

  // --- Émargement ------------------------------------------------------------
  // Table Presences (partagée avec les espaces) : une ligne par personne et par réunion, avec une colonne de choix
  // (Présent, Excusé, Absent…). Le widget repère ses colonnes : une référence vers Reunions, une référence vers
  // Personnes (ou vers Inscriptions, pour un événement), et la colonne de choix Presence. Sans table, il propose de la créer.

  function colonnesDe(table) {
    var t = meta.tables.filter(function (x) { return x.tableId === table; })[0];
    return t ? meta.colonnes.filter(function (c) { return c.parentId === t.id; }) : [];
  }
  function schemaPresences() {
    if (DEMO) return data.Presences ? { reunion: 'Reunion', cible: 'Personne', table: 'Personnes', presence: 'Presence', choix: ['Présent', 'Excusé', 'Absent'] } : null;
    if (!data.Presences) return null;
    var cols = colonnesDe('Presences');
    var ref = function (t) { return cols.filter(function (c) { return c.type === 'Ref:' + t; })[0]; };
    var r = ref('Reunions'), p = ref('Personnes') || ref('Inscriptions');
    var pr = cols.filter(function (c) { return c.colId === 'Presence'; })[0] || cols.filter(function (c) { return c.type === 'Choice'; })[0];
    if (!r || !p || !pr) return { incomplet: true };
    var choix = [];
    try { choix = JSON.parse(pr.widgetOptions || '{}').choices || []; } catch (e) { choix = []; }
    return { reunion: r.colId, cible: p.colId, table: p.type.split(':')[1], presence: pr.colId, choix: choix.length ? choix : ['Présent', 'Absent'] };
  }
  function nomCible(sc, id) {
    var l = (sc.table === 'Inscriptions' ? data.Inscriptions : data.Personnes) || [];
    var x = l.filter(function (y) { return y.id === id; })[0];
    if (!x) return '(ligne ' + id + ')';
    return String(x.Nom || x.Prenom_nom || x.Courriel || x.Email || ('ligne ' + id)).trim();
  }
  function idsListe(v) { return Array.isArray(v) ? (v[0] === 'L' ? v.slice(1) : v).map(num).filter(Boolean) : []; }
  // Personnes attendues : participants et excusés de la réunion (fiches de l'annuaire, sinon noms reconnus),
  // ou inscriptions confirmées à cette séance ; plus toute personne déjà émargée.
  function attendus(r, sc) {
    var out = [], vus = {};
    function aj(id, defaut) { if (id && !vus[id]) { vus[id] = 1; out.push({ id: id, defaut: defaut || '' }); } }
    if (sc.table === 'Inscriptions') {
      (data.Inscriptions || []).forEach(function (i) {
        var seances = idsListe(i.Seances).concat(num(i.Seance) ? [num(i.Seance)] : []);
        if (seances.indexOf(r.id) < 0 || i.En_attente || /annul/i.test(String(i.Statut || ''))) return;
        aj(i.id);
      });
    } else {
      var excuse = sc.choix.filter(function (c) { return /excus/i.test(c); })[0] || '';
      var fiches = idsListe(r.Participants_fiches), exc = idsListe(r.Excuses_fiches);
      if (!fiches.length) String(r.Participants || '').split(/[,\n;]+/).forEach(function (n) { var p = personneUnique(n); if (p) fiches.push(p.id); });
      if (!exc.length) String(r.Excuses || '').split(/[,\n;]+/).forEach(function (n) { var p = personneUnique(n); if (p) exc.push(p.id); });
      fiches.forEach(function (id) { aj(id); });
      exc.forEach(function (id) { aj(id, excuse); });
    }
    (data.Presences || []).forEach(function (l) { if (num(l[sc.reunion]) === r.id) aj(num(l[sc.cible])); });
    return out.sort(function (a, b) { return nomCible(sc, a.id).localeCompare(nomCible(sc, b.id), 'fr'); });
  }
  function ligneEmargement(sc, rid, cid) {
    return (data.Presences || []).filter(function (l) { return num(l[sc.reunion]) === rid && num(l[sc.cible]) === cid; })[0] || null;
  }

  function ongletEmargement(r) {
    var sc = schemaPresences();
    if (!sc) {
      return '<section class="rn-emargement"><h2 class="fr-h5">Émargement</h2>' +
        '<p>Cochez les présents depuis la séance : chaque personne a une ligne par réunion dans une table <code>Presences</code>, que d\'autres outils peuvent compter (taux de présence, assiduité).</p>' +
        (aTable('Personnes') ? '<p class="fr-text--sm">Les personnes viennent de l\'annuaire (table Personnes) : les participants de la réunion sont proposés d\'office.</p>' :
          '<p class="fr-text--sm">Il faut une table <code>Personnes</code> (l\'annuaire, par exemple grist-annuaire) : l\'émargement relie chaque présence à une fiche.</p>') +
        (aTable('Personnes') ? '<button type="button" class="fr-btn" data-action="creer-presences">Créer la table des présences</button>' : '') + '</section>';
    }
    if (sc.incomplet) return '<div class="fr-alert fr-alert--warning fr-alert--sm"><p>La table Presences existe mais il lui manque une colonne : une référence vers Reunions, une référence vers Personnes (ou Inscriptions) et une colonne de choix Presence.</p></div>';
    var liste = attendus(r, sc);
    var compte = {}; sc.choix.forEach(function (c) { compte[c] = 0; });
    var nonEmarges = 0;
    liste.forEach(function (p) { var l = ligneEmargement(sc, r.id, p.id); if (l && l[sc.presence]) compte[l[sc.presence]] = (compte[l[sc.presence]] || 0) + 1; else nonEmarges++; });
    var h = '<section class="rn-emargement"><div class="rn-titre-ligne"><h2 class="fr-h5">Émargement</h2>' +
      (nonEmarges ? '<button type="button" class="fr-btn fr-btn--sm fr-btn--secondary" data-action="tous-presents" data-reunion="' + r.id + '">Marquer « ' + esc(sc.choix[0]) + ' » les ' + nonEmarges + ' personne' + (nonEmarges > 1 ? 's' : '') + ' non émargée' + (nonEmarges > 1 ? 's' : '') + '</button>' : '') + '</div>' +
      '<p class="rn-meta" aria-live="polite">' + sc.choix.map(function (c) { return esc(c) + ' : ' + (compte[c] || 0); }).join(' · ') + (nonEmarges ? ' · Non émargé : ' + nonEmarges : '') + '</p>';
    if (!liste.length) h += '<p>Aucune personne attendue. ' + (sc.table === 'Inscriptions' ? 'Les inscriptions confirmées à cette séance s\'affichent ici.' : 'Renseignez les participants dans l\'onglet Informations, ou ajoutez une personne ci-dessous.') + '</p>';
    else h += '<div class="fr-table fr-table--sm rn-table-emargement"><table><caption class="fr-sr-only">Émargement de la réunion</caption><thead><tr><th scope="col">' + (sc.table === 'Inscriptions' ? 'Inscription' : 'Personne') + '</th><th scope="col">Présence</th></tr></thead><tbody>' +
      liste.map(function (p, i) {
        var l = ligneEmargement(sc, r.id, p.id), v = l ? l[sc.presence] : '';
        var nom = nomCible(sc, p.id);
        return '<tr><th scope="row">' + esc(nom) + (!l && p.defaut ? ' <span class="fr-text--xs">(annoncé : ' + esc(p.defaut.toLowerCase()) + ')</span>' : '') + '</th><td>' +
          '<fieldset class="fr-segmented fr-segmented--sm"><legend class="fr-segmented__legend fr-sr-only">Présence de ' + esc(nom) + '</legend><div class="fr-segmented__elements">' +
          sc.choix.map(function (c, k) {
            var idr = 'em-' + r.id + '-' + p.id + '-' + k;
            return '<div class="fr-segmented__element"><input type="radio" id="' + idr + '" name="em-' + r.id + '-' + p.id + '" value="' + esc(c) + '"' + (v === c ? ' checked' : '') +
              ' data-emarger="' + r.id + ':' + p.id + '"><label class="fr-label" for="' + idr + '">' + esc(c) + '</label></div>';
          }).join('') + '</div></fieldset></td></tr>';
      }).join('') + '</tbody></table></div>';
    if (sc.table === 'Personnes') {
      var deja = {}; liste.forEach(function (p) { deja[p.id] = 1; });
      var autres = (data.Personnes || []).filter(function (p) { return !deja[p.id] && String(p.Nom || '').trim(); })
        .sort(function (a, b) { return String(a.Nom).localeCompare(String(b.Nom), 'fr'); });
      if (autres.length) h += '<div class="fr-select-group rn-large"><label class="fr-label" for="em-ajout-' + r.id + '">Ajouter une personne présente<span class="fr-hint-text">Venue sans être prévue : elle est ajoutée comme « ' + esc(sc.choix[0]) + ' ».</span></label>' +
        '<select class="fr-select" id="em-ajout-' + r.id + '" data-emarger-ajout="' + r.id + '"><option value="">Choisir dans l\'annuaire</option>' +
        autres.map(function (p) { return '<option value="' + p.id + '">' + esc(p.Nom) + '</option>'; }).join('') + '</select></div>';
    }
    return h + '</section>';
  }
  // « Présent : A, B ; Excusé : C » d'après la table Presences (vide si personne n'est émargé).
  function resumeEmargement(r) {
    var sc = schemaPresences();
    if (!sc || sc.incomplet) return '';
    var par = {};
    (data.Presences || []).forEach(function (l) { if (num(l[sc.reunion]) === r.id && l[sc.presence]) { (par[l[sc.presence]] = par[l[sc.presence]] || []).push(nomCible(sc, num(l[sc.cible]))); } });
    return sc.choix.filter(function (c) { return par[c]; }).map(function (c) { return c + ' (' + par[c].length + ') : ' + par[c].sort(function (a, b) { return a.localeCompare(b, 'fr'); }).join(', '); }).join(' ; ');
  }
  function aTable(t) { return DEMO ? t === 'Personnes' : !!meta.tables.filter(function (x) { return x.tableId === t; })[0]; }

  function emarger(rid, cid, valeur) {
    var sc = schemaPresences();
    if (!sc || sc.incomplet) return;
    var l = ligneEmargement(sc, rid, cid);
    var champs = {}; champs[sc.presence] = valeur;
    if (l) { if (l[sc.presence] !== valeur) executer([['UpdateRecord', 'Presences', l.id, champs]], null, null, M_EMARGEMENT); return; }
    champs[sc.reunion] = rid; champs[sc.cible] = cid;
    executer([['AddRecord', 'Presences', null, champs]], null, null, M_EMARGEMENT);
  }
  var M_EMARGEMENT = 'Il faut le droit de modifier la table Presences.';
  function tousPresents(rid) {
    var sc = schemaPresences(), r = idx.Reunions[rid];
    if (!sc || sc.incomplet || !r) return;
    var acts = attendus(r, sc).filter(function (p) { return !ligneEmargement(sc, rid, p.id); }).map(function (p) {
      var c = {}; c[sc.reunion] = rid; c[sc.cible] = p.id; c[sc.presence] = sc.choix[0]; return ['AddRecord', 'Presences', null, c];
    });
    if (acts.length) executer(acts, acts.length + ' personne' + (acts.length > 1 ? 's' : '') + ' émargée' + (acts.length > 1 ? 's' : '') + '.', null, M_EMARGEMENT);
  }
  function creerPresences() {
    if (DEMO) { data.Presences = []; rendre(); return; }
    var acts = [['AddTable', 'Presences', [
      { id: 'Reunion', type: 'Ref:Reunions', label: 'Réunion' }, { id: 'Personne', type: 'Ref:Personnes', label: 'Personne' },
      { id: 'Presence', type: 'Choice', label: 'Présence', widgetOptions: JSON.stringify({ choices: ['Présent', 'Excusé', 'Absent'] }) }]]];
    appliquerDoc(acts).then(function () {
      return Promise.all([grist.docApi.fetchTable('_grist_Tables'), grist.docApi.fetchTable('_grist_Tables_column')]);
    }).then(function (m) {
      var tables = lignesDepuisColonnes(m[0]), cols = lignesDepuisColonnes(m[1]);
      var id = function (t, c) { var x = tables.filter(function (y) { return y.tableId === t; })[0]; var k = x && cols.filter(function (y) { return y.parentId === x.id && y.colId === c; })[0]; return k ? k.id : 0; };
      var aff = [];
      if (id('Reunions', 'Titre')) aff.push(['ModifyColumn', 'Presences', 'Reunion', { visibleCol: id('Reunions', 'Titre') }], ['SetDisplayFormula', 'Presences', null, id('Presences', 'Reunion'), '$Reunion.Titre']);
      if (id('Personnes', 'Nom')) aff.push(['ModifyColumn', 'Presences', 'Personne', { visibleCol: id('Personnes', 'Nom') }], ['SetDisplayFormula', 'Presences', null, id('Presences', 'Personne'), '$Personne.Nom']);
      return aff.length ? appliquerDoc(aff) : null;
    }).then(function () { etat.alerte = { type: 'success', texte: 'Table des présences créée.' }; return charger(); }).then(rendre)
      .catch(function (err) { refus(err, 'Il faut être propriétaire du document pour créer une table.'); });
  }

  // --- Utilité ressentie ----------------------------------------------------------
  // Une question en un clic à la fin de la réunion, puis la tendance d'une réunion à l'autre de la même instance.
  // La table ne garde ni nom ni adresse. Le navigateur retient le numéro de la ligne, pour changer d'avis sans répondre deux fois.

  function avisPrets() { return DEMO || !!(data[T_AVIS] && aColonne(T_AVIS, 'Reunion') && aColonne(T_AVIS, 'Note')); }
  function avisDe(rid) { return (data[T_AVIS] || []).filter(function (a) { return num(a.Reunion) === rid && a.Note >= 1 && a.Note <= 5; }); }
  function moyenneAvis(rid) { var l = avisDe(rid); return l.length < MINI_AVIS ? null : l.reduce(function (s, a) { return s + a.Note; }, 0) / l.length; }
  function noteTexte(n) { return (Math.round(n * 10) / 10).toLocaleString('fr-FR', { minimumFractionDigits: 1 }); }
  var mesAvis = null;
  function cleAvis() { return 'reunion-avis-' + ((meta.tables.filter(function (t) { return t.tableId === T_AVIS; })[0] || {}).id || 0) + '-' + (etat.nomDoc || ''); }
  function monAvis(rid) {
    if (!mesAvis) { try { mesAvis = DEMO ? {} : JSON.parse(localStorage.getItem(cleAvis()) || '{}'); } catch (e) { mesAvis = {}; } }
    return (idx[T_AVIS] || {})[num(mesAvis[rid])] || null;
  }
  function donnerAvis(rid, note) {
    var a = monAvis(rid);
    if (a && a.Note === note) return;
    var garder = function () { var b = document.querySelector('[data-avis="' + rid + ':' + note + '"]'); if (b) b.focus(); };
    executer([a ? ['UpdateRecord', T_AVIS, a.id, { Note: note }] : ['AddRecord', T_AVIS, null, { Reunion: rid, Note: note }]], null, function (res) {
      if (a) return;
      mesAvis[rid] = res.retValues[0];
      if (!DEMO) { try { localStorage.setItem(cleAvis(), JSON.stringify(mesAvis)); } catch (e) { /* stockage indisponible : la réponse est gardée dans Grist */ } }
    }, 'Il faut le droit de modifier la table Avis_reunion.').then(garder);
  }
  function blocUtilite(r) {
    if (!avisPrets() || !r.Date || r.Date > aujourdhui()) return '';
    var l = avisDe(r.id), moi = monAvis(r.id), sc = schemaPresences(), presents = 0;
    if (sc && !sc.incomplet) presents = (data.Presences || []).filter(function (p) { return num(p[sc.reunion]) === r.id && p[sc.presence] === sc.choix[0]; }).length;
    var compte = l.length ? l.length + (l.length > 1 ? ' réponses' : ' réponse') + (presents >= l.length ? ' sur ' + presents + (presents > 1 ? ' personnes présentes' : ' personne présente') : '') + '.' : 'Aucune réponse pour l\'instant.';
    var h = '<section class="rn-utilite rn-ecran"><div class="rn-utilite__question"><h2 class="fr-h5" id="rn-utile">Cette réunion a-t-elle été utile pour vous ?</h2>' +
      '<p class="fr-hint-text">Votre nom n\'est pas enregistré et vos collègues ne le voient pas. L\'historique du document, lui, peut le montrer à un propriétaire. ' + compte + '</p>' +
      '<div class="rn-utilite__reponses" role="group" aria-labelledby="rn-utile">' + REPONSES_UTILITE.map(function (t, i) {
        var oui = !!moi && moi.Note === i + 1;
        return '<button type="button" class="fr-btn' + (oui ? '' : ' fr-btn--secondary') + '" aria-pressed="' + oui + '" data-avis="' + r.id + ':' + (i + 1) + '">' + t + '</button>';
      }).join('') + '</div>' + (moi ? '<p class="fr-text--sm fr-mt-1w fr-mb-0" role="status">Merci, votre réponse est enregistrée. Vous pouvez la changer.</p>' : '') + '</div>';
    var suite = !r.Instance ? [] : data.Reunions.filter(function (x) { return x.Instance === r.Instance && x.Date && x.Date <= r.Date && moyenneAvis(x.id) !== null; })
      .sort(function (a, b) { return a.Date - b.Date || a.id - b.id; }).slice(-8);
    if (suite.length > 1) {
      h += '<h3 class="fr-h6">Utilité ressentie, réunion après réunion</h3><ol class="rn-barres" style="--n:' + suite.length + '">' + suite.map(function (x) {
        var m = moyenneAvis(x.id), jour = new Date(x.Date * 1000).toLocaleDateString('fr-FR', { day: 'numeric', month: 'short', timeZone: 'UTC' });
        return '<li' + (x.id === r.id ? ' class="rn-barres__ici"' : '') + '><span class="rn-barres__piste"><span class="rn-barres__valeur" style="bottom:' + (m / 5 * 100).toFixed(1) + '%">' + noteTexte(m) + '<span class="fr-sr-only"> sur 5</span></span><span class="rn-barres__barre" style="height:' + (m / 5 * 100).toFixed(1) + '%"></span></span><span class="rn-barres__date">' + esc(jour) + '</span></li>';
      }).join('') + '</ol>';
    } else if (moyenneAvis(r.id) !== null) h += '<p>Utilité ressentie : <strong>' + noteTexte(moyenneAvis(r.id)) + ' sur 5</strong>.</p>';
    return h + '<p class="fr-text--xs rn-meta">' + (suite.length > 1 ? 'Moyenne de 1 (pas du tout) à 5 (très utile), « ' + esc(r.Instance) + ' ». ' : '') + 'Une moyenne s\'affiche à partir de ' + MINI_AVIS + ' réponses.</p></section>';
  }
  function creerAvis() {
    if (DEMO) { if (configLab) configLab.message('info', 'Mode démonstration : la question est déjà affichée dans l\'onglet Séance d\'une réunion passée.'); return; }
    appliquerDoc([['AddTable', T_AVIS, [{ id: 'Reunion', type: 'Ref:Reunions', label: 'Réunion', isFormula: false }, { id: 'Note', type: 'Int', label: 'Utilité (1 à 5)', isFormula: false }]]]).then(function () {
      return Promise.all([grist.docApi.fetchTable('_grist_Tables'), grist.docApi.fetchTable('_grist_Tables_column')]);
    }).then(function (m) {
      var tabs = lignesDepuisColonnes(m[0]), cols = lignesDepuisColonnes(m[1]);
      var col = function (t, c) { var x = tabs.filter(function (y) { return y.tableId === t; })[0]; return x && cols.filter(function (y) { return y.parentId === x.id && y.colId === c; })[0]; };
      var c = col(T_AVIS, 'Reunion'), v = col('Reunions', 'Titre');
      return c && v ? appliquerDoc([['ModifyColumn', T_AVIS, 'Reunion', { visibleCol: v.id }], ['SetDisplayFormula', T_AVIS, null, c.id, '$Reunion.Titre']]) : null;
    }).then(charger).then(function () {
      return window.DonneesLab ? DonneesLab.lire().then(function (acl) { return DonneesLab.installerRegles(acl, meta, reglesAcces().filter(function (x) { return x.table === T_AVIS; }), []); }) : null;
    }).then(function () { aclDonnees = null; return charger(); }).then(function () {
      if (configLab) { configLab.message('success', 'Table ' + T_AVIS + ' créée. La question s\'affiche en bas de l\'onglet Séance, dès le jour de la réunion.'); rafraichirReglages(); }
      rendre();
    }).catch(function (err) { if (configLab) configLab.message('error', 'Ajout impossible : seuls les propriétaires du document peuvent créer une table. (' + ((err && err.message) || err) + ')'); });
  }
  function blocReglageAvis() {
    return '<h2 class="fr-h5">Question de fin de réunion</h2><p class="fr-text--sm">« Cette réunion a-t-elle été utile pour vous ? » : une réponse en un clic en bas de l\'onglet Séance, puis la moyenne d\'une réunion à l\'autre de la même instance. La table <code>' + T_AVIS + '</code> garde la réunion et la note, sans nom. L\'historique de Grist peut montrer à un propriétaire qui a répondu : la question le dit.</p>' +
      (!DEMO && avisPrets() ? '<p class="fr-text--sm">En place. Pour l\'arrêter, supprimez la table <code>' + T_AVIS + '</code> dans Grist.</p>' : '<button type="button" class="fr-btn fr-btn--sm fr-btn--secondary" data-rn-avis>Ajouter la question</button>');
  }

  function nomsPersonnes() {
    return (data.Personnes || []).map(function (p) { return String(p.Nom || '').trim(); }).filter(Boolean).sort(function (a, b) { return a.localeCompare(b, 'fr'); });
  }
  function datalistPersonnes(r) {
    var noms = {};
    nomsPersonnes().forEach(function (n) { noms[n] = 1; });
    String((r && r.Participants) || '').split(/[,\n;]+/).forEach(function (n) { n = n.trim(); if (n) noms[n] = 1; });
    data[T_ACTIONS].forEach(function (a) { if (a.Responsable) noms[a.Responsable] = 1; });
    return '<datalist id="rn-personnes">' + Object.keys(noms).sort().map(function (n) { return '<option value="' + esc(n) + '">'; }).join('') + '</datalist>';
  }

  // Demande de confirmation avant une suppression définitive : fenêtre modale du DSFR, portée par l'élément <dialog> du
  // navigateur (focus gardé dans la fenêtre, touche Échap, retour au bouton d'origine). « Annuler » reçoit le focus.
  function confirmer(titre, texte, bouton, suite) {
    var origine = document.activeElement, d = document.createElement('dialog');
    d.className = 'fr-modal fr-modal--opened'; d.setAttribute('aria-labelledby', 'rn-modale-titre');
    d.innerHTML = '<div class="fr-container fr-container--fluid fr-container-md"><div class="fr-grid-row fr-grid-row--center"><div class="fr-col-12 fr-col-md-8 fr-col-lg-6"><div class="fr-modal__body">' +
      '<div class="fr-modal__header"><button type="button" class="fr-btn--close fr-btn" data-non>Fermer</button></div>' +
      '<div class="fr-modal__content"><h1 class="fr-modal__title" id="rn-modale-titre">' + esc(titre) + '</h1><p>' + esc(texte) + '</p></div>' +
      '<div class="fr-modal__footer"><ul class="fr-btns-group fr-btns-group--right fr-btns-group--inline-reverse fr-btns-group--inline-lg"><li><button type="button" class="fr-btn" data-oui>' + esc(bouton) + '</button></li>' +
      '<li><button type="button" class="fr-btn fr-btn--secondary" data-non autofocus>Annuler</button></li></ul></div></div></div></div></div>';
    d.addEventListener('click', function (e) {
      if (e.target === d || e.target.closest('[data-non]')) d.close();
      else if (e.target.closest('[data-oui]')) { d.close(); suite(); }
    });
    d.addEventListener('close', function () { d.remove(); if (origine && document.contains(origine)) origine.focus(); });
    document.body.appendChild(d); d.showModal();
  }

  function tableauActions(acts, avecOrigine) {
    var auj = aujourdhui();
    return '<div class="fr-table fr-table--sm fr-table--no-caption rn-table"><div class="fr-table__wrapper"><div class="fr-table__container"><div class="fr-table__content"><table><caption>Actions</caption><colgroup>' +
      (avecOrigine ? [28, 15, 20, 18, 19] : [38, 20, 22, 20]).map(function (l) { return '<col style="width:' + l + '%">'; }).join('') + '</colgroup><thead><tr>' +
      '<th scope="col">Action</th><th scope="col">Responsable</th><th scope="col">Échéance</th><th scope="col">État</th>' + (avecOrigine ? '<th scope="col">Réunion</th>' : '') + '</tr></thead><tbody>' +
      acts.map(function (a) {
        var retard = a.Echeance && a.Echeance < auj && actionOuverte(a);
        var r = idx.Reunions[num(a.Reunion)];
        return '<tr><td>' + esc(a.Intitule) + celluleReport(a) + '</td><td>' + esc(a.Responsable) + '</td><td>' + esc(dateTexte(a.Echeance)) + (retard ? ' ' + badge('En retard', 'error') : '') + '</td>' +
          '<td><label class="fr-sr-only" for="ea-' + a.id + '">État de « ' + esc(a.Intitule) + ' »</label><select class="fr-select rn-select-etat" id="ea-' + a.id + '" data-etat-action="' + a.id + '">' +
          L.etatsAction.map(function (e) { return '<option' + ((a.Etat || L.etatsAction[0]) === e ? ' selected' : '') + '>' + esc(e) + '</option>'; }).join('') + '</select></td>' +
          (avecOrigine ? '<td>' + (r ? '<a href="#/reunion/' + r.id + '/cr">' + esc(r.Titre) + '</a> <span class="rn-meta">' + esc(dateTexte(r.Date)) + '</span>' : '') + '</td>' : '') + '</tr>';
      }).join('') + '</tbody></table></div></div></div></div>';
  }

  // --- Compte rendu ----------------------------------------------------------

  function ongletCompteRendu(r) {
    var retenus = pointsDe(r.id, 'Retenu');
    var acts = actionsDe(r.id);
    var h = r.Statut !== 'Compte rendu diffusé' ? '<p class="rn-ecran rn-outils-cr"><button type="button" class="fr-btn fr-btn--sm fr-btn--secondary" data-diffuser="' + r.id + '">Marquer comme diffusé</button></p>' : '';
    h += '<article class="rn-cr"><h2 class="fr-h4">Compte rendu – ' + esc(r.Titre) + '</h2>' +
      '<dl class="rn-cr__infos"><div><dt>Date</dt><dd>' + esc(dateTexte(r.Date, true)) + (r.Heure ? ' à ' + esc(r.Heure) : '') + '</dd></div>' +
      (r.Lieu ? '<div><dt>Lieu</dt><dd>' + esc(r.Lieu) + '</dd></div>' : '') +
      (nomProjet(r) ? '<div><dt>Projet</dt><dd>' + esc(nomProjet(r)) + '</dd></div>' : '') +
      (r.Animation ? '<div><dt>Animation</dt><dd>' + esc(r.Animation) + '</dd></div>' : '') +
      (r.Secretariat ? '<div><dt>Secrétariat</dt><dd>' + esc(r.Secretariat) + '</dd></div>' : '') +
      (r.Participants ? '<div><dt>Participants</dt><dd>' + texteMultiligne(r.Participants) + '</dd></div>' : '') +
      (r.Excuses ? '<div><dt>Excusés</dt><dd>' + texteMultiligne(r.Excuses) + '</dd></div>' : '') +
      (resumeEmargement(r) ? '<div><dt>Émargement</dt><dd>' + esc(resumeEmargement(r)) + '</dd></div>' : '') +
      champsPerso().map(function (c) { var v = valeurPerso(c, r); return v ? '<div><dt>' + esc(c.label) + '</dt><dd>' + esc(v) + '</dd></div>' : ''; }).join('') + '</dl>' +
      (r.Objectif ? '<p><strong>Objectif :</strong> ' + esc(r.Objectif) + '</p>' : '');
    if (!retenus.length) h += '<p>Aucun point à l\'ordre du jour.</p>';
    retenus.forEach(function (p, i) {
      var decs = decisionsDe(r.id, p.id);
      h += '<section class="rn-cr__point"><h3 class="fr-h6">' + (i + 1) + '. ' + esc(p.Titre) + (p.Porteur ? ' <span class="rn-meta">(' + esc(p.Porteur) + ')</span>' : '') + '</h3>' +
        (p.Notes ? '<p>' + texteMultiligne(p.Notes) + '</p>' : '<p class="rn-meta">Pas de notes.</p>') +
        (decs.length ? '<p class="fr-text--bold fr-mb-1v">Décision' + (decs.length > 1 ? 's' : '') + '</p><ul>' + decs.map(function (d) { return '<li>' + esc(d.Texte) + '</li>'; }).join('') + '</ul>' : '') + '</section>';
    });
    if (acts.length) {
      h += '<h3 class="fr-h5">Relevé des actions</h3><div class="fr-table fr-table--sm"><div class="fr-table__wrapper"><div class="fr-table__container"><div class="fr-table__content"><table><caption>Actions décidées en séance</caption><thead><tr><th scope="col">Action</th><th scope="col">Responsable</th><th scope="col">Échéance</th><th scope="col">État</th></tr></thead><tbody>' +
        acts.map(function (a) { return '<tr><td>' + esc(a.Intitule) + '</td><td>' + esc(a.Responsable) + '</td><td>' + esc(dateTexte(a.Echeance)) + '</td><td>' + esc(a.Etat || L.etatsAction[0]) + '</td></tr>'; }).join('') +
        '</tbody></table></div></div></div></div>';
    }
    var reportes = pointsDe(r.id, 'Reporté');
    if (reportes.length) h += '<p><strong>Points reportés :</strong> ' + reportes.map(function (p) { return esc(p.Titre); }).join(', ') + '.</p>';
    h += '</article>';
    h += '<div class="rn-ecran fr-mt-4w"><a class="fr-btn fr-btn--secondary fr-icon-calendar-line fr-btn--icon-left" href="#/nouvelle/' + r.id + '">Préparer la réunion suivante</a></div>';
    return h;
  }

  // Exports d'une réunion, sur tous ses onglets.
  function reunionOuverte() { return idx.Reunions[route().id]; }
  window.ExportLab.definir('reunion', {
    csv: function () {
      var r = reunionOuverte();
      return window.ExportLab.csv('actions ' + (r.Titre || 'reunion'), [['Action', 'Responsable', 'Échéance', 'État']].concat(actionsDe(r.id).map(function (a) { return [a.Intitule || '', a.Responsable || '', dateTexte(a.Echeance), a.Etat || L.etatsAction[0]]; })));
    },
    copier: function () { return window.ExportLab.copier(texteCompteRendu(reunionOuverte())).then(function () { return 'Compte rendu copié.'; }); },
    imprimer: function () {
      var r = reunionOuverte();
      if (route().onglet === 'cr') { window.print(); return; }
      // Le compte rendu s'affiche d'abord, puis la fenêtre d'impression s'ouvre.
      location.hash = '#/reunion/' + r.id + '/cr';
      return new Promise(function (ok) { setTimeout(function () { window.print(); ok(''); }, 300); });
    }
  });

  // Fichier d'agenda (format iCalendar, lu par les agendas courants) : titre, date, lieu et objectif. Aucun nom de participant.
  function ajouterAgenda(r) {
    function texte(s) { return String(s || '').replace(/\\/g, '\\\\').replace(/;/g, '\\;').replace(/,/g, '\\,').replace(/\r?\n/g, '\\n'); }
    function deux(n) { return String(n).padStart(2, '0'); }
    function jour(d) { return d.getUTCFullYear() + deux(d.getUTCMonth() + 1) + deux(d.getUTCDate()); }
    function moment(sec) { var d = new Date(sec * 1000); return jour(d) + 'T' + deux(d.getUTCHours()) + deux(d.getUTCMinutes()) + '00'; }
    // Une ligne dépasse rarement 75 octets : au-delà, le format demande de la replier.
    function plier(l) { var o = [], c = '', n = 0; Array.from(l).forEach(function (x) { var t = new TextEncoder().encode(x).length; if (n + t > 73) { o.push(c); c = ' '; n = 1; } c += x; n += t; }); o.push(c); return o.join('\r\n'); }
    var min = heureVersMinutes(r.Heure), lignes = ['BEGIN:VCALENDAR', 'VERSION:2.0', 'PRODID:-//grist-reunion//FR', 'BEGIN:VEVENT',
      'UID:reunion-' + r.id + '-' + r.Date + '@grist-reunion', 'DTSTAMP:' + moment(Math.floor(Date.now() / 1000)) + 'Z'];
    // Heure locale, sans fuseau : la réunion s'affiche à l'heure écrite dans sa fiche.
    if (min === null) lignes.push('DTSTART;VALUE=DATE:' + jour(new Date(r.Date * 1000)), 'DTEND;VALUE=DATE:' + jour(new Date((r.Date + 86400) * 1000)));
    else lignes.push('DTSTART:' + moment(r.Date + min * 60), 'DTEND:' + moment(r.Date + (min + (num(r.Duree_prevue) || 60)) * 60));
    lignes.push('SUMMARY:' + texte(r.Titre || 'Réunion'));
    if (r.Lieu) lignes.push('LOCATION:' + texte(r.Lieu));
    if (r.Objectif) lignes.push('DESCRIPTION:' + texte(r.Objectif));
    lignes.push('END:VEVENT', 'END:VCALENDAR');
    window.ExportLab.fichier(window.ExportLab.nomFichier(r.Titre || 'reunion') + '.ics', lignes.map(plier).join('\r\n') + '\r\n', 'text/calendar;charset=utf-8');
  }

  function texteCompteRendu(r) {
    var t = 'Compte rendu – ' + r.Titre + '\n' + dateTexte(r.Date, true) + (r.Heure ? ' à ' + r.Heure : '') + (r.Lieu ? ' – ' + r.Lieu : '') + '\n';
    if (r.Participants) t += 'Participants : ' + String(r.Participants).replace(/\n/g, ', ') + '\n';
    if (r.Excuses) t += 'Excusés : ' + String(r.Excuses).replace(/\n/g, ', ') + '\n';
    if (resumeEmargement(r)) t += 'Émargement : ' + resumeEmargement(r) + '\n';
    pointsDe(r.id, 'Retenu').forEach(function (p, i) {
      t += '\n' + (i + 1) + '. ' + p.Titre + '\n' + (p.Notes ? p.Notes + '\n' : '');
      decisionsDe(r.id, p.id).forEach(function (d) { t += 'Décision : ' + d.Texte + '\n'; });
    });
    var acts = actionsDe(r.id);
    if (acts.length) {
      t += '\nActions\n';
      acts.forEach(function (a) { t += '- ' + a.Intitule + (a.Responsable ? ' (' + a.Responsable + ')' : '') + (a.Echeance ? ', pour le ' + dateTexte(a.Echeance) : '') + '\n'; });
    }
    return t;
  }

  // --- Informations ----------------------------------------------------------

  function ongletInfos(r) {
    var cle = 'infos-' + r.id, b = brouillon(cle);
    if (!b._init) { Object.assign(b, r, { _init: true }); }
    var h = '<form data-form="infos" data-reunion="' + r.id + '" class="rn-form">' + formulaireReunion('i', b, 'data-brouillon="' + cle + '"') +
      '<ul class="fr-btns-group fr-btns-group--inline-md"><li><button class="fr-btn" type="submit">Enregistrer</button></li>' +
      '<li><a class="fr-btn fr-btn--secondary" href="#/nouvelle/' + r.id + '">Préparer la réunion suivante</a></li></ul></form>';
    if (etat.suppression === 'Reunions:' + r.id) {
      h += '<div class="fr-alert fr-alert--warning fr-mt-3w"><p>Supprimer cette réunion, ses points, décisions et actions ? Cette suppression est définitive.</p>' +
        '<ul class="fr-btns-group fr-btns-group--inline fr-btns-group--sm fr-mt-1w"><li><button type="button" class="fr-btn" data-confirmer-reunion="' + r.id + '">Supprimer définitivement</button></li>' +
        '<li><button type="button" class="fr-btn fr-btn--secondary" data-action="annuler-suppression">Annuler</button></li></ul></div>';
    } else {
      h += '<button type="button" class="fr-btn fr-btn--tertiary fr-btn--sm fr-mt-3w fr-icon-delete-line fr-btn--icon-left" data-demander-suppression="Reunions:' + r.id + '">Supprimer la réunion</button>';
    }
    return h;
  }

  // ---------------------------------------------------------------------------
  // Vue : suivi des actions
  // ---------------------------------------------------------------------------

  // Registre des décisions : toutes les décisions au même endroit, la plus récente en premier.
  function decisionsFiltrees() {
    return data.Decisions.map(function (d) { return { d: d, r: idx.Reunions[num(d.Reunion)], p: idx.Points[num(d.Point)] }; }).filter(function (x) {
      if (!String(x.d.Texte || '').trim()) return false;
      if (etat.filtreInstance && (!x.r || (x.r.Instance || '') !== etat.filtreInstance)) return false;
      return dansPeriode(x.r) && contient(etat.rechercheDecision, [x.d.Texte, x.p && x.p.Titre, x.r && x.r.Titre].join(' '));
    }).sort(function (a, b) { return ((b.r && b.r.Date) || 0) - ((a.r && a.r.Date) || 0) || a.d.id - b.d.id; });
  }
  function vueDecisions() {
    var ds = decisionsFiltrees(), n = data.Decisions.length;
    var h = navigation('decisions') + '<div class="rn-titre-ligne"><h1 class="fr-h3">Décisions</h1>' + (ds.length ? '<div class="lab-gestes">' + window.ExportLab.bouton('decisions', { csv: true, imprimer: true, copier: 'Copier la liste' }) + '</div>' : '') + '</div>' + blocAlerte();
    if (!n) return h + '<p>Aucune décision pour l\'instant. Les décisions notées en séance s\'ajoutent ici d\'elles-mêmes.</p>';
    h += '<div class="rn-filtres">' + champRecherche('f-rech-dec', 'rechercheDecision', 'Décision, sujet, réunion…') +
      select('f-inst-dec', 'Instance', etat.filtreInstance, instancesConnues(), 'data-filtre="instance"', 'Toutes les instances') + selectPeriode('f-periode-dec') + '</div>' +
      '<p role="status"><strong>' + (ds.length ? ds.length + ' décision' + (ds.length > 1 ? 's' : '') : 'Aucune décision ne correspond à ces filtres') + '</strong></p>';
    if (!ds.length) return h;
    return h + '<div class="fr-table fr-table--sm fr-table--no-caption rn-table rn-table--decisions"><div class="fr-table__wrapper"><div class="fr-table__container"><div class="fr-table__content"><table><caption>Décisions</caption><colgroup>' +
      [13, 42, 21, 24].map(function (l) { return '<col style="width:' + l + '%">'; }).join('') + '</colgroup><thead><tr><th scope="col">Date</th><th scope="col">Décision</th><th scope="col">Point</th><th scope="col">Réunion</th></tr></thead><tbody>' +
      ds.map(function (x) {
        return '<tr><td>' + esc(x.r ? dateTexte(x.r.Date) : '') + '</td><td>' + texteMultiligne(x.d.Texte) + '</td><td>' + esc(x.p ? x.p.Titre : '') + '</td><td>' + (x.r ? '<a href="#/reunion/' + x.r.id + '/cr">' + esc(x.r.Titre || 'Réunion sans titre') + '</a>' : '') + '</td></tr>';
      }).join('') + '</tbody></table></div></div></div></div>';
  }
  window.ExportLab.definir('decisions', {
    imprimer: function () { window.print(); },
    csv: function () { return window.ExportLab.csv('decisions', [['Date', 'Décision', 'Point', 'Réunion', 'Instance']].concat(decisionsFiltrees().map(function (x) { return [x.r ? dateTexte(x.r.Date) : '', x.d.Texte, x.p ? x.p.Titre : '', x.r ? x.r.Titre : '', (x.r && x.r.Instance) || '']; }))); },
    copier: function () { return window.ExportLab.copier(decisionsFiltrees().map(function (x) { return (x.r && x.r.Date ? dateTexte(x.r.Date) + ' : ' : '') + x.d.Texte; }).join('\n')).then(function () { return 'Liste copiée.'; }); }
  });

  function vueActions() {
    var auj = aujourdhui(), semaine = auj + 7 * 86400;
    var responsables = {};
    data[T_ACTIONS].forEach(function (a) { if (a.Responsable) responsables[a.Responsable] = 1; });
    var ouvertes = data[T_ACTIONS].filter(function (a) {
      var r = idx.Reunions[num(a.Reunion)];
      if (!actionOuverte(a)) return false;
      if (etat.filtreResponsable && a.Responsable !== etat.filtreResponsable) return false;
      if (etat.filtreInstance && (!r || (r.Instance || '') !== etat.filtreInstance)) return false;
      return true;
    }).sort(function (a, b) { return (a.Echeance || 9e12) - (b.Echeance || 9e12); });
    var groupes = [
      ['En retard', ouvertes.filter(function (a) { return a.Echeance && a.Echeance < auj; })],
      ['Dans les 7 jours', ouvertes.filter(function (a) { return a.Echeance && a.Echeance >= auj && a.Echeance <= semaine; })],
      ['Plus tard', ouvertes.filter(function (a) { return a.Echeance && a.Echeance > semaine; })],
      ['Sans échéance', ouvertes.filter(function (a) { return !a.Echeance; })]
    ];
    var instances = L.instances.slice();
    var h = navigation('actions') + '<h1 class="fr-h3">Suivi des actions</h1>' + blocAlerte() +
      '<div class="rn-filtres">' + select('f-resp', 'Responsable', etat.filtreResponsable, Object.keys(responsables).sort(), 'data-filtre="responsable"', 'Tout le monde') +
      select('f-inst', 'Instance', etat.filtreInstance, instances, 'data-filtre="instance"', 'Toutes les instances') + '</div>' +
      window.NavLab.chiffres(groupes.map(function (g, i) { return { n: g[1].length, lib: g[0].toLowerCase(), etat: i === 0 && g[1].length ? 'rouge' : '' }; }));
    if (!ouvertes.length) h += '<p>Aucune action ouverte.</p>';
    groupes.forEach(function (g) { if (g[1].length) h += '<h2 class="fr-h5 fr-mt-3w">' + g[0] + ' <span class="rn-compte">(' + g[1].length + ')</span></h2>' + tableauActions(g[1], true); });
    return h;
  }

  // ---------------------------------------------------------------------------
  // Réglages
  // ---------------------------------------------------------------------------

  var brouillonReglages = null;
  var LISTES_REGLABLES = [
    ['instances', 'Instances (types de réunion)', 'Reunions', 'Instance'],
    ['statutsReunion', 'Étapes d\'une réunion', 'Reunions', 'Statut'],
    ['typesPoint', 'Types de points', 'Points', 'Type'],
    ['etatsAction', 'États des actions', 'Actions_reunion', 'Etat']
  ];


  // ---------------------------------------------------------------------------
  // Champs supplémentaires des réunions (colonnes ajoutées à la table Reunions)
  // ---------------------------------------------------------------------------

  var TYPES_CHAMP = [['court', 'Texte court'], ['long', 'Texte long'], ['choix', 'Choix dans une liste'], ['date', 'Date'], ['nombre', 'Nombre']];
  var nouveauChamp = { label: '', type: 'court', choix: '', requis: false };
  function aColonne(table, col) {
    var t = meta.tables.filter(function (x) { return x.tableId === table; })[0];
    return !!(t && meta.colonnes.filter(function (x) { return x.parentId === t.id && x.colId === col; })[0]);
  }
  // Champs dont la colonne existe dans la table Reunions.
  function champsPerso() {
    return (Array.isArray(reglages.champsPerso) ? reglages.champsPerso : []).filter(function (c) {
      return c && /^[A-Za-z][A-Za-z0-9_]*$/.test(c.id || '') && c.label && (DEMO || aColonne('Reunions', c.id));
    });
  }
  function identifiantChamp(lib) {
    var id = String(lib || '').normalize('NFD').replace(/[̀-ͯ]/g, '').replace(/[^A-Za-z0-9]+/g, '_').replace(/^_+|_+$/g, '');
    if (!id) return '';
    id = id.charAt(0).toUpperCase() + id.slice(1);
    return /^[0-9]/.test(id) ? 'C_' + id : id;
  }
  function valeurPerso(c, r) {
    var v = r[c.id];
    if (v === null || v === undefined || v === '') return '';
    return c.type === 'date' ? dateTexte(v, true) : String(v);
  }
  function champsPersoFormulaire(p, b, attrs) {
    return champsPerso().map(function (c) {
      var id = p + '-' + c.id, a = attrs + ' data-champ="' + c.id + '"', v = b[c.id] === null || b[c.id] === undefined ? '' : b[c.id];
      if (c.type === 'choix') return select(id, c.label + (c.requis ? ' (obligatoire)' : ''), v, c.choix || [], a + (c.requis ? ' required' : ''), 'Choisir…');
      if (c.type === 'date') return champ(id, c.label, v ? (typeof v === 'number' ? dateVersSaisie(v) : v) : '', { type: 'date', attrs: a, requis: !!c.requis });
      if (c.type === 'nombre') return champ(id, c.label, v, { type: 'number', attrs: a, requis: !!c.requis });
      if (c.type === 'long') return champ(id, c.label, v, { multiligne: true, lignes: 3, attrs: a, classe: 'rn-large', requis: !!c.requis });
      return champ(id, c.label, v, { attrs: a, requis: !!c.requis });
    }).join('');
  }
  function champsPersoValeurs(b) {
    var o = {};
    champsPerso().forEach(function (c) {
      var v = b[c.id];
      if (c.type === 'date') o[c.id] = typeof v === 'number' ? v : saisieVersDate(v);
      else if (c.type === 'nombre') o[c.id] = v === '' || v === undefined || v === null || isNaN(Number(v)) ? null : Number(v);
      else o[c.id] = v === undefined || v === null ? '' : String(v);
    });
    return o;
  }
  function blocChampsPerso() {
    var b = brouillonReglages; b.champsPerso = b.champsPerso || [];
    var h = '<h2 class="fr-h5 fr-mt-4w">Champs supplémentaires des réunions</h2>' +
      '<p class="fr-text--sm">Ajoutez vos propres champs à la fiche d\'une réunion (par exemple « Salle » ou « Budget »). Chaque champ devient une colonne de la table <code>Reunions</code>, créée à l\'enregistrement des réglages ; il apparaît dans le formulaire de la réunion et dans le compte rendu. Retirer un champ des réglages ne supprime ni la colonne ni ses données.</p>';
    if (!b.champsPerso.length) h += '<p class="fr-text--sm"><em>Aucun champ supplémentaire.</em></p>';
    b.champsPerso.forEach(function (c) {
      var t = TYPES_CHAMP.filter(function (x) { return x[0] === c.type; })[0];
      h += '<div class="rn-champ-perso"><p class="fr-mb-1v"><strong>' + esc(c.label) + '</strong> · ' + esc(t ? t[1] : c.type) + ' · colonne <code>' + esc(c.id) + '</code>' +
        (DEMO || aColonne('Reunions', c.id) ? '' : ' <span class="fr-badge fr-badge--sm fr-badge--info">Créée à l\'enregistrement</span>') + '</p>' +
        '<div class="fr-checkbox-group fr-checkbox-group--sm"><input type="checkbox" id="cp-req-' + esc(c.id) + '" data-cp-requis="' + esc(c.id) + '"' + (c.requis ? ' checked' : '') + '><label class="fr-label" for="cp-req-' + esc(c.id) + '">Obligatoire</label></div>' +
        '<button type="button" class="fr-btn fr-btn--sm fr-btn--tertiary" data-cp="retirer" data-id="' + esc(c.id) + '">Retirer des réglages</button></div>';
    });
    var n = nouveauChamp;
    h += '<h3 class="fr-h6 fr-mt-2w">Ajouter un champ</h3><div class="rn-champ-perso">' +
      '<div class="fr-input-group"><label class="fr-label" for="nc-label">Libellé</label><input class="fr-input" id="nc-label" data-nc="label" value="' + esc(n.label) + '"></div>' +
      '<div class="fr-select-group"><label class="fr-label" for="nc-type">Type</label><select class="fr-select" id="nc-type" data-nc="type">' +
      TYPES_CHAMP.map(function (t) { return '<option value="' + t[0] + '"' + (t[0] === n.type ? ' selected' : '') + '>' + t[1] + '</option>'; }).join('') + '</select></div>' +
      (n.type === 'choix' ? '<div class="fr-input-group"><label class="fr-label" for="nc-choix">Valeurs possibles<span class="fr-hint-text">Une par ligne.</span></label><textarea class="fr-input" rows="3" id="nc-choix" data-nc="choix">' + esc(n.choix) + '</textarea></div>' : '') +
      '<div class="fr-checkbox-group fr-checkbox-group--sm"><input type="checkbox" id="nc-requis" data-nc="requis"' + (n.requis ? ' checked' : '') + '><label class="fr-label" for="nc-requis">Obligatoire</label></div>' +
      '<button type="button" class="fr-btn fr-btn--sm fr-mt-1w" data-cp="ajouter">Ajouter ce champ</button></div>';
    return h;
  }
  var zonesReglages = {};
  // Les listes de valeurs sont lues dans le DOM à l'enregistrement : on les range dans le brouillon avant de redessiner.
  function redessinerReglages() {
    if (!Object.keys(zonesReglages).length) return;
    LISTES_REGLABLES.forEach(function (l) {
      var n = document.getElementById('rg-' + l[0]); if (!n) return;
      brouillonReglages.listes = brouillonReglages.listes || {};
      var v = n.value.split('\n').map(function (x) { return x.trim(); }).filter(Boolean);
      if (v.length) brouillonReglages.listes[l[0]] = v;
    });
    var d = document.getElementById('rg-duree'); if (d) brouillonReglages.dureeDefaut = num(d.value) || 10;
    Object.keys(zonesReglages).forEach(function (i) { zonesReglages[i].innerHTML = RENDUS_REGLAGES[i](); });
  }
  function brancherReglages(zone, quoi) {
    zonesReglages[quoi || 'reglages'] = zone;
    if (zone.__brancheRN) return;
    zone.__brancheRN = true;
    zone.addEventListener('change', function (e) {
      var t = e.target;
      if (t.hasAttribute('data-nc')) {
        nouveauChamp[t.getAttribute('data-nc')] = t.type === 'checkbox' ? t.checked : t.value;
        if (t.getAttribute('data-nc') === 'type') redessinerReglages();
        return;
      }
      if (t.hasAttribute('data-cp-requis')) {
        var cp = (brouillonReglages.champsPerso || []).filter(function (x) { return x.id === t.getAttribute('data-cp-requis'); })[0];
        if (cp) { cp.requis = t.checked; if (configLab) configLab.modifie(true); }
      }
    });
    zone.addEventListener('input', function (e) { var t = e.target; if (t.hasAttribute('data-nc') && t.type !== 'checkbox' && t.tagName !== 'SELECT') nouveauChamp[t.getAttribute('data-nc')] = t.value; });
    zone.addEventListener('click', function (e) {
      var bf = e.target.closest('button[data-rn-formulaire]');
      if (bf && !bf.disabled) { bf.disabled = true; var cl = document.getElementById('rn-lien-proposition'); actionFormulaireProposition(bf.getAttribute('data-rn-formulaire') === 'creer' ? 'creer' : 'lien', cl ? cl.value : ''); return; }
      var bp = e.target.closest('button[data-rn-participatif]');
      if (bp) { bp.disabled = true; installerParticipatif(bp.getAttribute('data-rn-participatif') === 'publics'); return; }
      var ba = e.target.closest('button[data-rn-avis]');
      if (ba) { ba.disabled = !DEMO; creerAvis(); return; }
      var b = e.target.closest('button[data-cp]'); if (!b) return;
      if (b.getAttribute('data-cp') === 'ajouter') ajouterChampPerso();
      else { brouillonReglages.champsPerso = (brouillonReglages.champsPerso || []).filter(function (x) { return x.id !== b.getAttribute('data-id'); }); if (configLab) configLab.modifie(true); redessinerReglages(); }
    });
  }
  function ajouterChampPerso() {
    var b = brouillonReglages; b.champsPerso = b.champsPerso || [];
    var n = nouveauChamp, label = String(n.label || '').trim();
    function refus(t) { if (configLab) configLab.message('error', t); }
    if (!label) { refus('Indiquez le libellé du champ.'); return; }
    var id = identifiantChamp(label);
    if (!id) { refus('Le libellé doit contenir au moins une lettre ou un chiffre.'); return; }
    if (aColonne('Reunions', id) || b.champsPerso.some(function (c) { return c.id === id; })) { refus('Le nom de colonne « ' + id + ' » est déjà pris : choisissez un autre libellé.'); return; }
    var choix = String(n.choix || '').split('\n').map(function (x) { return x.trim(); }).filter(Boolean);
    if (n.type === 'choix' && !choix.length) { refus('Indiquez au moins une valeur possible pour un champ « Choix ».'); return; }
    b.champsPerso.push({ id: id, label: label, type: n.type, requis: !!n.requis, choix: n.type === 'choix' ? choix : [] });
    nouveauChamp = { label: '', type: 'court', choix: '', requis: false };
    if (configLab) { configLab.modifie(true); configLab.message('info', 'Champ « ' + label + ' » ajouté. Enregistrez les réglages pour créer la colonne dans Grist.'); }
    redessinerReglages();
  }
  function colonnesChampsPerso(b) {
    var acts = [];
    (b.champsPerso || []).forEach(function (c) {
      if (!c || !/^[A-Za-z][A-Za-z0-9_]*$/.test(c.id || '') || aColonne('Reunions', c.id)) return;
      var d = { type: c.type === 'date' ? 'Date' : c.type === 'nombre' ? 'Numeric' : c.type === 'choix' ? 'Choice' : 'Text', label: c.label };
      if (c.type === 'choix') d.widgetOptions = JSON.stringify({ choices: c.choix || [] });
      acts.push(['AddColumn', 'Reunions', c.id, d]);
    });
    return acts;
  }

  function reglagesPropres() {
    var b = brouillonReglages; b.listes = b.listes || {};
    return '<div class="cl-panneau"><p class="fr-text--sm">Réservé aux propriétaires du document. Les réglages sont enregistrés dans la description de la colonne <code>' + NOM_COLONNE_CONFIG + '</code> de la table Reunions. Les autres sous-onglets règlent l\'ordre du jour, la fiche d\'une réunion et les listes de valeurs.</p>' +
      '<h2 class="fr-h5">Autres réglages</h2>' + champ('rg-duree', 'Durée proposée par défaut pour un point (minutes)', b.dureeDefaut || 10, { type: 'number', attrs: 'min="1"' }) +
      (window.DemoLab ? window.DemoLab.section(b.demonstration) : '') + '</div>';
  }
  // Sous-onglets des réglages.
  function reglagesOrdre() { return '<div class="cl-panneau">' + blocParticipatif() + '</div>'; }
  function reglagesFiche() { return '<div class="cl-panneau">' + blocReglageAvis() + blocChampsPerso() + '</div>'; }
  function reglagesListes() {
    var b = brouillonReglages; b.listes = b.listes || {};
    var h = '<div class="cl-panneau"><h2 class="fr-h5">Listes de valeurs</h2><p class="fr-text--sm">Une valeur par ligne. Les listes de choix des colonnes Grist sont mises à jour à l\'enregistrement. La première étape d\'une réunion est celle des réunions nouvelles.</p>';
    LISTES_REGLABLES.forEach(function (l) {
      h += '<div class="fr-input-group"><label class="fr-label" for="rg-' + l[0] + '">' + esc(l[1]) + '<span class="fr-hint-text">Colonne ' + l[2] + '.' + l[3] + '</span></label>' +
        '<textarea class="fr-input" rows="4" id="rg-' + l[0] + '">' + esc((b.listes[l[0]] && b.listes[l[0]].length ? b.listes[l[0]] : DEFAUTS[l[0]]).join('\n')) + '</textarea></div>';
    });
    return h + '</div>';
  }
  var RENDUS_REGLAGES = { reglages: reglagesPropres, ordre: reglagesOrdre, fiche: reglagesFiche, listes: reglagesListes };
  function rafraichirReglages() { if (configLab) Object.keys(RENDUS_REGLAGES).forEach(function (i) { configLab.rafraichir(i); }); }
  // Réglages › Données (commun/donnees.js) : tables partagées, règles d'accès proposées, colonnes de lien.
  // Rien n'est modifié sans un clic d'un propriétaire.
  var PARTAGE = [['Reunions', 'suivi de projets (rendez-vous d\'un projet, colonne Projet)', 'réunions'],
    [T_ACTIONS, 'management visuel (lit les actions, change leur état)', 'actions décidées en réunion'],
    ['Personnes', 'annuaire (outil de référence), suivi de projets', 'noms proposés à la saisie, en lecture seule'],
    ['Projets', 'suivi de projets (outil de référence)', 'rattacher une réunion à un projet, en lecture seule'],
    ['Actions', 'suivi de projets (outil de référence)', 'facultative : une action décidée dans une réunion rattachée à un projet peut être reportée dans son plan d\'action (colonne Action_projet ajoutée au premier report)'],
    [T_AVIS, 'tableaux de bord (lecture)', 'facultative : utilité ressentie, une note par réponse, sans nom'],
    ['Signalements', 'management visuel (outil de référence)', 'facultative, en lecture seule : un signalement escaladé peut être proposé à l\'ordre du jour']];
  // Pas de restriction de suppression des réunions : le suivi de projets crée et supprime aussi des lignes de Reunions (rendez-vous).
  var REGLES_ACCES = [{ table: 'Points', cols: 'Propose_par,Propose_le', formule: 'user.Access != OWNER', droits: '-U',
    memo: 'L’auteur et la date d’une proposition de point ne se modifient pas.', effet: 'l\'auteur et la date d\'une proposition ne se modifient pas (traçabilité de l\'ordre du jour)' }];
  var NP = 'user.Access != OWNER';
  var ANIME = function (x) { return '(' + x + '.Animation_email and user.Email and ' + x + '.Animation_email.lower() == user.Email.lower())'; };
  var M_STATUT = 'Seule la personne qui anime retient, reporte, écarte ou ordonne les points.';
  var M_HORS = 'La date limite des propositions de points est passée.';
  var M_HORS_ANIM = 'La date limite des propositions de points est passée : seule la personne qui anime ajoute encore des points.';
  var M_ANIM = 'Seule la personne qui anime (ou un propriétaire) change l\'animation, la date limite et la clôture des propositions.';
  // Règles de cet outil d'une version à l'autre : remplacées par la version actuelle quand on met à jour.
  var ANCIENS_MEMOS = [M_STATUT, M_HORS, M_HORS_ANIM, M_ANIM];
  function reglesAcces() {
    var r = REGLES_ACCES.slice();
    var anim = aColonne('Points', 'Animation_email') && aColonne('Reunions', 'Animation_email');
    if (anim) {
      r.push({ table: 'Points', cols: 'Statut,Ordre', formule: NP + ' and not ' + ANIME('rec'), droits: '-U', memo: M_STATUT,
        effet: 'seule la personne qui anime la réunion retient, reporte, écarte ou ordonne les points (reconnue par son adresse dans Personnes)' });
      r.push({ table: 'Points', cols: '*', formule: NP + ' and newRec.Statut and newRec.Statut != "Proposé" and not ' + ANIME('newRec'), droits: '-C', memo: M_STATUT,
        effet: 'les autres personnes ajoutent des points seulement comme propositions' });
    }
    if (aColonne('Points', 'Hors_delai')) r.push({ table: 'Points', cols: '*', formule: NP + ' and newRec.Hors_delai' + (anim ? ' and not ' + ANIME('newRec') : ''), droits: '-C',
      memo: anim ? M_HORS_ANIM : M_HORS, effet: anim ? 'après la date limite, seule la personne qui anime ajoute des points' : 'après la date limite, seuls les propriétaires ajoutent des points' });
    if (anim && ['Fin_propositions', 'Cloture_points', 'Cloture_publiques'].every(function (c) { return aColonne('Reunions', c); })) {
      r.push({ table: 'Reunions', cols: 'Animation,Fin_propositions,Cloture_points,Cloture_publiques', formule: NP + ' and not ' + ANIME('rec'), droits: '-U', memo: M_ANIM,
        effet: 'personne ne se désigne animateur d\'une réunion existante, ni ne change la date limite ou ne rouvre les propositions, sauf la personne qui anime et les propriétaires' });
    }
    if (aTablePublics()) {
      r.push({ table: T_PUBLICS, cols: 'Reunion,Titre,Description,Type,Duree,Porteur,Nom,Envoye_le', formule: NP, droits: '-U',
        memo: 'Le contenu d\'une proposition reçue par formulaire ne se modifie pas.', effet: 'le contenu d\'une proposition reçue par formulaire ne se modifie pas (sauf propriétaires)' });
      if (aColonne(T_PUBLICS, 'Animation_email')) r.push({ table: T_PUBLICS, cols: 'Suite,Point', formule: NP + ' and not ' + ANIME('rec'), droits: '-U',
        memo: 'Seule la personne qui anime reprend ou écarte une proposition reçue par formulaire.', effet: 'seule la personne qui anime reprend ou écarte une proposition reçue par formulaire' });
      r.push({ table: T_PUBLICS, cols: '*', formule: NP, droits: '-D', memo: 'Seuls les propriétaires retirent une proposition reçue par formulaire.',
        effet: 'seuls les propriétaires retirent une proposition reçue par formulaire' });
      r.push({ table: T_PUBLICS, cols: '*', formule: 'not user.IsLoggedIn', droits: '-R', memo: 'Les propositions reçues par formulaire ne sont pas lisibles sans compte.',
        effet: 'les propositions reçues par formulaire (et les noms déclarés) ne sont pas lisibles sans compte (document public)' });
    }
    if (!DEMO && data[T_AVIS] && aColonne(T_AVIS, 'Note')) {
      r.push({ table: T_AVIS, cols: 'Reunion', formule: NP, droits: '-U', memo: 'Une réponse ne change pas de réunion.', effet: 'une réponse sur l\'utilité ne change pas de réunion' });
      r.push({ table: T_AVIS, cols: '*', formule: NP, droits: '-D', memo: 'Seuls les propriétaires suppriment une réponse sur l\'utilité.', effet: 'seuls les propriétaires suppriment une réponse sur l\'utilité' });
      r.push({ table: T_AVIS, cols: '*', formule: 'not user.IsLoggedIn', droits: '-R', memo: 'Les réponses sur l\'utilité ne sont pas lisibles sans compte.', effet: 'les réponses sur l\'utilité ne sont pas lisibles sans compte (document public)' });
    }
    return r;
  }
  var NOTE_REGLES = 'Réserver l\'ordre du jour à la personne qui anime demande la table <code>Personnes</code> (annuaire) avec la colonne <code>Email</code>, puis les colonnes de lien <code>Animation_email</code> ci-dessous : la personne est reconnue par son nom dans Animation, s\'il ne correspond qu\'à une seule fiche. Cette protection vaut ce que valent les règles de la table Personnes : si un éditeur peut modifier l\'adresse d\'une autre fiche, il peut prendre sa place. Un formulaire public se publie sur <code>' + T_PUBLICS + '</code>, jamais sur <code>Points</code>. Après la pose des règles, vérifiez avec <strong>Voir en tant que</strong>.';
  var LIENS = [window.DonneesLab ? DonneesLab.lienPersonne('Points', 'Porteur', 'relie la personne qui présente le point à sa fiche') : null,
    window.DonneesLab ? DonneesLab.lienPersonne(T_ACTIONS, 'Responsable', 'relie la personne responsable de l\'action à sa fiche') : null,
    window.DonneesLab ? DonneesLab.lienPersonne('Reunions', 'Animation', 'relie la personne qui anime à sa fiche') : null,
    window.DonneesLab ? DonneesLab.lienPersonne('Reunions', 'Secretariat', 'relie le secrétariat de séance à sa fiche') : null,
    window.DonneesLab && DonneesLab.lienListePersonnes ? DonneesLab.lienListePersonnes('Reunions', 'Participants', 'relie chaque participant à sa fiche (liste de noms séparés par une virgule ou un retour à la ligne)') : null,
    window.DonneesLab && DonneesLab.lienListePersonnes ? DonneesLab.lienListePersonnes('Reunions', 'Excuses', 'relie chaque personne excusée à sa fiche') : null,
    { table: T_ACTIONS, col: 'Projet', type: 'Ref:Projets', cible: 'Projets', affichage: 'Titre', source: 'Reunion', requis: [['Reunions', 'Projet']],
      formule: '$Reunion.Projet', effet: 'reprend le projet de la réunion : l\'action se rattache au même projet' },
    { table: 'Reunions', col: 'Animation_email', type: 'Text', cible: 'Personnes', source: 'Animation', requis: [['Personnes', 'Email']],
      formule: F_EMAIL_ANIMATION, effet: 'adresse de la personne qui anime, si son nom ne correspond qu\'à une seule fiche : sert aux règles qui lui réservent l\'ordre du jour' },
    { table: 'Points', col: 'Animation_email', type: 'Text', cible: 'Personnes', source: 'Reunion', requis: [['Personnes', 'Email']],
      formule: 'return $Reunion.Animation_email if $Reunion else ""', effet: 'reprend l\'adresse de la personne qui anime la réunion du point (pour les règles d\'accès)' },
    { table: T_PUBLICS, col: 'Animation_email', type: 'Text', cible: 'Personnes', source: 'Reunion', requis: [['Personnes', 'Email']],
      formule: 'return $Reunion.Animation_email if $Reunion else ""', effet: 'reprend l\'adresse de la personne qui anime la réunion visée par une proposition reçue par formulaire (pour les règles d\'accès)' }].filter(Boolean);
  var aclDonnees = null;
  function optionsDonnees() { return { demo: DEMO, tables: TABLES.concat(aTablePublics() ? [T_PUBLICS] : []), partage: PARTAGE, regles: reglesAcces(), anciens: ANCIENS_MEMOS, liens: LIENS, noteRegles: NOTE_REGLES }; }
  function rendreDonnees(zone) {
    if (!window.DonneesLab) { zone.innerHTML = ''; return; }
    if (!DEMO && !aclDonnees) DonneesLab.lire().then(function (a) { aclDonnees = a; if (configLab) configLab.rafraichir('donnees'); });
    zone.innerHTML = DonneesLab.html(aclDonnees, meta, optionsDonnees());
    if (zone.getAttribute('data-branche')) return;
    zone.setAttribute('data-branche', '1');
    zone.addEventListener('click', function (e) {
      var b = e.target.closest('[data-donnees]');
      if (!b || b.disabled) return;
      b.disabled = true;
      var regles = b.getAttribute('data-donnees') === 'regles';
      (regles ? DonneesLab.installerRegles(aclDonnees, meta, reglesAcces(), ANCIENS_MEMOS) : DonneesLab.ajouterLiens(meta, LIENS)).then(function (n) {
        aclDonnees = null;
        if (configLab) configLab.message('success', regles ? n + ' règle(s) d\'accès installée(s). Grist recharge le document.' : n + ' colonne(s) de lien ajoutée(s).');
        return charger();
      }).then(function () { rendre(); if (configLab) configLab.rafraichir('donnees'); }).catch(function (err) {
        b.disabled = false;
        if (configLab) configLab.message('error', 'Modification refusée par Grist : seuls les propriétaires du document le peuvent. (' + ((err && err.message) || err) + ')');
      });
    });
  }

  var configLab = null, avantApercu = null;
  function monterCoque() {
    var z = document.getElementById('rn-coque');
    if (configLab || !z || !window.ConfigLab) return;
    brouillonReglages = JSON.parse(JSON.stringify(reglages || {}));
    brouillonReglages.page = brouillonReglages.page || { marque: 'République\nfrançaise', titre: 'Réunions', pied: { accessibilite: '' } };
    configLab = window.ConfigLab.monter(z, {
      nom: 'Widget réunion',
      vue: { libelle: 'Réunions', element: app },
      ongletInitial: route().vue === 'reglages' ? 'reglages' : 'vue',
      page: brouillonReglages.page,
      onglets: [{ id: 'reglages', libelle: 'Général', rendre: function (zone) { zone.innerHTML = reglagesPropres(); brancherReglages(zone, 'reglages'); } },
        { id: 'ordre', libelle: 'Ordre du jour', rendre: function (zone) { zone.innerHTML = reglagesOrdre(); brancherReglages(zone, 'ordre'); } },
        { id: 'fiche', libelle: 'Fiche réunion', rendre: function (zone) { zone.innerHTML = reglagesFiche(); brancherReglages(zone, 'fiche'); } },
        { id: 'listes', libelle: 'Listes', rendre: function (zone) { zone.innerHTML = reglagesListes(); brancherReglages(zone, 'listes'); } },
        { id: 'donnees', libelle: 'Données', rendre: rendreDonnees }],
      // Aperçu réel : l'outil lui-même s'affiche sous l'en-tête, avec les listes en cours de saisie (même non enregistrées).
      surApercu: function (ouvert) {
        if (ouvert && configLab && configLab.estModifie() && brouillonReglages) {
          avantApercu = reglages;
          var d = JSON.parse(JSON.stringify(brouillonReglages)); d.listes = d.listes || {};
          LISTES_REGLABLES.forEach(function (l) {
            var n = document.getElementById('rg-' + l[0]); if (!n) return;
            var v = n.value.split('\n').map(function (x) { return x.trim(); }).filter(Boolean);
            if (!v.length || v.join('|') === DEFAUTS[l[0]].join('|')) delete d.listes[l[0]]; else d.listes[l[0]] = v;
          });
          d.dureeDefaut = num(document.getElementById('rg-duree').value) || 10;
          appliquerReglages(d); rendre();
        } else if (!ouvert && avantApercu) { appliquerReglages(avantApercu); avantApercu = null; rendre(); }
      },
      publication: { mode: 'connecte', adresseWidget: location.href.split('#')[0].split('?')[0],
        publier: {
          lienDoc: (brouillonReglages.publication && brouillonReglages.publication.lienDoc) || '',
          texte: 'Page publique en lecture seule : prochaines réunions, instances, ordre du jour, puis compte rendu une fois la réunion à la dernière étape (« Compte rendu diffusé »). Une réunion « En préparation » n\'est jamais publiée.',
          champs: [{ type: 'case', libelle: 'Afficher les participants et les excusés', aide: 'Désactivé par défaut : ce sont des noms de personnes.', valeur: !!(brouillonReglages.publication && brouillonReglages.publication.participants) },
            { libelle: 'Lien du questionnaire de proposition de points (facultatif)', aide: 'Questionnaire grist-questionnaire branché sur la table ' + T_PUBLICS + ' (jamais sur Points). Chaque réunion en préparation propose alors « Copier le lien de proposition », avec la réunion déjà choisie : {reunion} est remplacé par son numéro, sinon pre_Reunion est ajouté au lien.',
              exemple: 'https://lab17bis.github.io/grist-questionnaire/v1/formulaire.html?grist=…&pre_Reunion={reunion}', valeur: (brouillonReglages.publication && brouillonReglages.publication.lienProposition) || '' }],
          construire: function (l) { return window.GristPublic ? window.GristPublic.lien(location.href.split('#')[0].split('?')[0].replace(/[^\/]*$/, 'public.html'), { doc: l }) : null; },
          surChangement: function (l, champs) { brouillonReglages.publication = { lienDoc: l, participants: !!(champs && champs[0] && champs[0].valeur), lienProposition: String((champs && champs[1] && champs[1].valeur) || '').trim() }; }
        } },
      surEnregistrer: enregistrerReglages
    });
  }
  function enregistrerReglages() {
    var b = brouillonReglages;
    if (DEMO) { if (configLab) configLab.message('info', 'Mode démonstration : rien n\'est enregistré. Dans Grist, les réglages sont enregistrés dans le document.'); return; }
    LISTES_REGLABLES.forEach(function (l) {
      var v = document.getElementById('rg-' + l[0]).value.split('\n').map(function (x) { return x.trim(); }).filter(Boolean);
      if (!v.length || v.join('|') === DEFAUTS[l[0]].join('|')) delete b.listes[l[0]]; else b.listes[l[0]] = v;
    });
    b.dureeDefaut = num(document.getElementById('rg-duree').value) || 10;
    if (window.DemoLab) window.DemoLab.lire(b);
    var actions = colonnesChampsPerso(b);
    if (!meta.colConfig) actions.push(['AddColumn', 'Reunions', NOM_COLONNE_CONFIG, { type: 'Text', label: NOM_COLONNE_CONFIG }]);
    actions.push(['ModifyColumn', 'Reunions', NOM_COLONNE_CONFIG, { description: JSON.stringify(b) }]);
    LISTES_REGLABLES.forEach(function (l) {
      var liste = b.listes[l[0]] || DEFAUTS[l[0]];
      var t = meta.tables.filter(function (x) { return x.tableId === l[2]; })[0];
      var c = t && meta.colonnes.filter(function (x) { return x.parentId === t.id && x.colId === l[3]; })[0];
      if (!c || !/^Choice/.test(c.type)) return;
      var o = {}; try { o = JSON.parse(c.widgetOptions || '{}'); } catch (e) { o = {}; }
      o.choices = liste;
      actions.push(['ModifyColumn', l[2], l[3], { widgetOptions: JSON.stringify(o) }]);
    });
    appliquerDoc(actions).then(function () {
      return Promise.all([grist.docApi.fetchTable('_grist_Tables'), grist.docApi.fetchTable('_grist_Tables_column')]).then(function (m) { meta.tables = lignesDepuisColonnes(m[0]); meta.colonnes = lignesDepuisColonnes(m[1]); });
    }).then(function () {
      meta.colConfig = true; appliquerReglages(b);
      if (configLab) { configLab.enregistre(); configLab.message('success', 'Réglages enregistrés.'); }
      rendre();
    }).catch(function (err) {
      if (configLab) configLab.message('error', 'Enregistrement impossible : seuls les propriétaires du document peuvent modifier les réglages. (' + ((err && err.message) || err) + ')');
    });
  }


  // ---------------------------------------------------------------------------
  // Installation dans un document vide : création des tables, exemple facultatif
  // ---------------------------------------------------------------------------

  function choix(l) { return { type: 'Choice', widgetOptions: JSON.stringify({ choices: l }) }; }
  function schema() {
    return {
      Reunions: [['Titre', { type: 'Text' }], ['Instance', choix(L.instances)], ['Date', { type: 'Date' }], ['Heure', { type: 'Text' }],
        ['Duree_prevue', { type: 'Int' }], ['Lieu', { type: 'Text' }], ['Animation', { type: 'Text' }], ['Secretariat', { type: 'Text' }],
        ['Participants', { type: 'Text' }], ['Excuses', { type: 'Text' }], ['Objectif', { type: 'Text' }], ['Statut', choix(L.statutsReunion)],
        [NOM_COLONNE_CONFIG, { type: 'Text' }]],
      Points: [['Reunion', { type: 'Ref:Reunions' }], ['Titre', { type: 'Text' }], ['Description', { type: 'Text' }], ['Type', choix(L.typesPoint)],
        ['Duree', { type: 'Int' }], ['Porteur', { type: 'Text' }], ['Statut', choix(STATUTS_POINT)], ['Ordre', { type: 'Numeric' }],
        ['Notes', { type: 'Text' }], ['Traite', { type: 'Bool' }],
        ['Propose_par', { type: 'Text', isFormula: false, formula: 'user.Name' }],
        ['Propose_le', { type: 'DateTime:Europe/Paris', isFormula: false, formula: 'NOW()' }]],
      Decisions: [['Reunion', { type: 'Ref:Reunions' }], ['Point', { type: 'Ref:Points' }], ['Texte', { type: 'Text' }]],
      Actions_reunion: [['Reunion', { type: 'Ref:Reunions' }], ['Point', { type: 'Ref:Points' }], ['Intitule', { type: 'Text' }], ['Responsable', { type: 'Text' }],
        ['Echeance', { type: 'Date' }], ['Etat', choix(L.etatsAction)]]
    };
  }
  // Ordre du jour participatif : colonnes et table facultatives, ajoutées à l'installation ou depuis Réglages.
  function donneeCol(def) { return Object.assign({ isFormula: false }, def); }
  function schemaParticipatif() {
    return {
      Reunions: [['Fin_propositions', donneeCol({ type: 'Date' })], ['Cloture_points', donneeCol({ type: 'Int' })], ['Cloture_publiques', donneeCol({ type: 'Int' })]],
      Points: [['Origine', donneeCol({ type: 'Text' })], ['Hors_delai', { type: 'Bool', isFormula: true, formula: F_HORS_DELAI }]]
    };
  }
  function schemaPublics() {
    return [['Reunion', donneeCol({ type: 'Ref:Reunions' })], ['Titre', donneeCol({ type: 'Text' })], ['Description', donneeCol({ type: 'Text' })],
      ['Type', donneeCol(choix(L.typesPoint))], ['Duree', donneeCol({ type: 'Int' })], ['Porteur', donneeCol({ type: 'Text' })], ['Nom', donneeCol({ type: 'Text' })],
      ['Envoye_le', { type: 'DateTime:Europe/Paris', isFormula: false, formula: 'NOW()' }],
      ['Recevable', { type: 'Bool', isFormula: true, formula: F_RECEVABLE }],
      ['Suite', donneeCol(choix(['Reprise', 'Écartée']))], ['Point', donneeCol({ type: 'Ref:Points' })]];
  }
  function nommerPublics() {
    var a = function (t) { return meta.tables.some(function (x) { return x.tableId === t; }); };
    var aPart = (a(PUBLICS_AUTRE) && aColonne(PUBLICS_AUTRE, 'Reunion')) || (a(PUBLICS_NOM) && !aColonne(PUBLICS_NOM, 'Reunion') && aColonne(PUBLICS_NOM, 'Consultation'));
    T_PUBLICS = aPart ? PUBLICS_AUTRE : PUBLICS_NOM;
  }
  function aTablePublics() { return !!meta.tables.filter(function (x) { return x.tableId === T_PUBLICS; })[0]; }
  function participatifPret() {
    var sc = schemaParticipatif();
    return Object.keys(sc).every(function (t) { return sc[t].every(function (c) { return aColonne(t, c[0]); }); });
  }
  function publicsPrets() { return aTablePublics() && schemaPublics().every(function (c) { return aColonne(T_PUBLICS, c[0]); }); }
  function actionsParticipatif(avecPublics) {
    var sc = schemaParticipatif(), a = [];
    Object.keys(sc).forEach(function (t) { sc[t].forEach(function (c) { if (!aColonne(t, c[0])) a.push(['AddColumn', t, c[0], Object.assign({}, c[1])]); }); });
    if (avecPublics) {
      if (!aTablePublics()) a.push(['AddTable', T_PUBLICS, schemaPublics().map(function (c) { return Object.assign({ id: c[0] }, c[1]); })]);
      else schemaPublics().forEach(function (c) { if (!aColonne(T_PUBLICS, c[0])) a.push(['AddColumn', T_PUBLICS, c[0], Object.assign({}, c[1])]); });
    }
    return a;
  }
  // Libellés lisibles des références de la table des propositions publiques.
  function affichagePublics() {
    return Promise.all([grist.docApi.fetchTable('_grist_Tables'), grist.docApi.fetchTable('_grist_Tables_column')]).then(function (m) {
      var tabs = lignesDepuisColonnes(m[0]), cols = lignesDepuisColonnes(m[1]);
      function col(t, c) { var tb = tabs.filter(function (x) { return x.tableId === t; })[0]; return tb && cols.filter(function (x) { return x.parentId === tb.id && x.colId === c; })[0]; }
      var aff = [];
      [[T_PUBLICS, 'Reunion', 'Reunions', 'Titre'], [T_PUBLICS, 'Point', 'Points', 'Titre']].forEach(function (r) {
        var c = col(r[0], r[1]), v = col(r[2], r[3]);
        if (c && v && !c.visibleCol) { aff.push(['ModifyColumn', r[0], r[1], { visibleCol: v.id }]); aff.push(['SetDisplayFormula', r[0], null, c.id, '$' + r[1] + '.' + r[3]]); }
      });
      return aff.length ? appliquerDoc(aff) : null;
    });
  }
  function installerParticipatif(avecPublics) {
    if (DEMO) { if (configLab) configLab.message('info', 'Mode démonstration : dans Grist, ce bouton ajoute les colonnes et la table au document.'); return; }
    // Relu maintenant : un autre widget a pu créer sa table depuis l'ouverture de cette page.
    Promise.all([grist.docApi.fetchTable('_grist_Tables'), grist.docApi.fetchTable('_grist_Tables_column')]).then(function (m) {
      meta.tables = lignesDepuisColonnes(m[0]); meta.colonnes = lignesDepuisColonnes(m[1]); nommerPublics();
      var a = actionsParticipatif(avecPublics);
      return a.length ? appliquerDoc(a) : null;
    }).then(function () { return avecPublics ? affichagePublics() : null; }).then(function () { return charger(); }).then(function () {
      if (configLab) { configLab.message('success', avecPublics ? 'Table ' + T_PUBLICS + ' créée. Publiez le questionnaire de proposition sur cette table, puis posez les règles d\'accès (Réglages › Données).' :
        'Date limite des propositions ajoutée : réglez-la dans les informations de chaque réunion. Posez ensuite les règles d\'accès (Réglages › Données).'); rafraichirReglages(); }
      rendre();
    }).catch(function (err) {
      if (configLab) configLab.message('error', 'Ajout impossible : seuls les propriétaires du document peuvent ajouter des colonnes et des tables. (' + ((err && err.message) || err) + ')');
    });
  }
  // Un formulaire Grist publié sur Points permet d'y écrire toutes les colonnes (Statut, Ordre, auteur) : à signaler.
  function formulairePublieSurPoints() {
    var t = meta.tables.filter(function (x) { return x.tableId === 'Points'; })[0];
    if (!t || !meta.sections) return false;
    return meta.sections.some(function (sec) {
      if (sec.tableRef !== t.id || sec.parentKey !== 'form') return false;
      try { var o = JSON.parse(sec.shareOptions || '{}'); return !!(o.publish && o.form); } catch (e) { return false; }
    });
  }
  // --- Formulaire de proposition (sans compte Grist) : formulaire Grist publié sur Propositions_publiques + questionnaire ---
  var URL_QUESTIONNAIRE = 'https://lab17bis.github.io/grist-questionnaire/v1/';
  var fp = { message: null, etapeLien: false };
  function idAleatoire() { return Math.random().toString(36).slice(2, 10); }
  function configQuestionnaireProposition(lienGrist) {
    var page = Object.assign({ marque: 'République\nfrançaise', titre: '', sousTitre: '', boutons: [], pied: { accessibilite: 'non conforme' } }, JSON.parse(JSON.stringify(reglages.page || {})));
    page.boutons = []; page.sousTitre = '';
    var elements = [
      { id: 'q_reu', genre: 'question', colonne: 'Reunion', type: 'Ref:Reunions', libelle: 'Réunion', aide: '', obligatoire: true, prerempli: 'masquee' },
      { id: 'q_titre', genre: 'question', colonne: 'Titre', type: 'Text', libelle: 'Le point que vous proposez', aide: 'Un titre court.', obligatoire: true },
      { id: 'q_desc', genre: 'question', colonne: 'Description', type: 'Text', libelle: 'Précisions', aide: 'Ce qu\'il y a à décider, partager ou discuter.', obligatoire: false, affichage: 'long' },
      { id: 'q_type', genre: 'question', colonne: 'Type', type: 'Choice', choix: (L.typesPoint || []).slice(), libelle: 'Nature du point', aide: '', obligatoire: false, affichage: 'liste' },
      { id: 'q_duree', genre: 'question', colonne: 'Duree', type: 'Int', libelle: 'Durée souhaitée (minutes)', aide: '', obligatoire: false },
      { id: 'q_porteur', genre: 'question', colonne: 'Porteur', type: 'Text', libelle: 'Qui présentera ce point ?', aide: '', obligatoire: false },
      { id: 'q_nom', genre: 'question', colonne: 'Nom', type: 'Text', libelle: 'Votre nom', aide: '', obligatoire: false }];
    return { version: 1, titre: 'Proposer un point', introduction: 'Votre proposition sera examinée par la personne qui anime la réunion.', page: page,
      envoi: { bouton: 'Proposer', titreConfirmation: 'Votre proposition a bien été envoyée', messageConfirmation: 'Merci. La personne qui anime la réunion la retiendra, la reportera ou l\'écartera.', autreReponse: true },
      mentionObligatoire: 'asterisque', mentionsDonnees: '',
      etapes: [{ id: 'e1', titre: '', description: '', condition: null, elements: elements }],
      publication: lienGrist ? { lienGrist: lienGrist } : {}, majLe: new Date().toISOString() };
  }
  function lienGristEnregistre() {
    try { return new URL((reglages.publication && reglages.publication.lienProposition || '').replace(/\{reunion\}/g, '0')).searchParams.get('grist') || ''; } catch (e) { return ''; }
  }
  function formulairePropositionPublie() {
    var t = meta.tables.filter(function (x) { return x.tableId === T_PUBLICS; })[0];
    return !!(t && meta.sections && meta.sections.filter(function (x) { return x.tableRef === t.id && x.parentKey === 'form'; })[0]);
  }
  async function creerFormulairePropositionAsync() {
    var G = grist.docApi;
    function lg(t) { return G.fetchTable(t).then(lignesDepuisColonnes); }
    var tp = (await lg('_grist_Tables')).filter(function (x) { return x.tableId === T_PUBLICS; })[0];
    if (!tp) throw new Error('la table ' + T_PUBLICS + ' manque : créez-la d\'abord');
    var sections = await lg('_grist_Views_section');
    var form = sections.filter(function (x) { return x.tableRef === tp.id && x.parentKey === 'form'; })[0];
    var vueId, secId;
    if (form) { vueId = form.parentId; secId = form.id; }
    else {
      var v = (await G.applyUserActions([['CreateViewSection', tp.id, 0, 'form', null, null]])).retValues[0];
      vueId = v.viewRef; secId = v.sectionRef;
      await G.applyUserActions([['UpdateRecord', '_grist_Views', vueId, { name: 'Formulaire de proposition' }], ['UpdateRecord', '_grist_Views_section', secId, { title: 'Proposer un point' }]]);
    }
    var cols = (await lg('_grist_Tables_column')).filter(function (c) { return c.parentId === tp.id; });
    function ref(id) { return (cols.filter(function (c) { return c.colId === id; })[0] || {}).id; }
    var utiles = ['Reunion', 'Titre', 'Description', 'Type', 'Duree', 'Porteur', 'Nom'];
    var champs = (await lg('_grist_Views_section_field')).filter(function (f) { return f.parentId === secId; });
    var acts = [];
    // Seuls les champs de saisie : ni date d'envoi, ni suite, ni point repris (réservés à la personne qui anime).
    if (!form) champs.forEach(function (f) { if (utiles.every(function (c) { return ref(c) !== f.colRef; })) acts.push(['RemoveRecord', '_grist_Views_section_field', f.id]); });
    utiles.forEach(function (c, k) { if (ref(c) && !champs.some(function (f) { return f.colRef === ref(c); })) acts.push(['AddRecord', '_grist_Views_section_field', null, { parentId: secId, colRef: ref(c), parentPos: 100 + k }]); });
    if (acts.length) await G.applyUserActions(acts);
    if (!form) {
      champs = (await lg('_grist_Views_section_field')).filter(function (f) { return f.parentId === secId; });
      var feuilles = champs.filter(function (f) { return utiles.some(function (c) { return ref(c) === f.colRef; }); }).map(function (f) { return { id: idAleatoire(), type: 'Field', leaf: f.id }; });
      await G.applyUserActions([['UpdateRecord', '_grist_Views_section', secId, { layoutSpec: JSON.stringify({ id: idAleatoire(), type: 'Layout', children: [
        { id: idAleatoire(), type: 'Paragraph', text: '# **Formulaire de proposition**', alignment: 'center' },
        { id: idAleatoire(), type: 'Paragraph', text: 'Formulaire technique : la page au design de l\'État y envoie les propositions de points. Utilisez plutôt le lien de la réunion.', alignment: 'center' },
        { id: idAleatoire(), type: 'Section', children: [{ id: idAleatoire(), type: 'Paragraph', text: '## **Proposer un point**' }].concat(feuilles) },
        { id: idAleatoire(), type: 'Submit' }] }) }]]);
    }
    var page = (await lg('_grist_Pages')).filter(function (p) { return p.viewRef === vueId; })[0];
    var partage = page && page.shareRef ? (await lg('_grist_Shares')).filter(function (x) { return x.id === page.shareRef; })[0] : null;
    if (!partage) {
      var lienId = (window.crypto && window.crypto.randomUUID) ? window.crypto.randomUUID() : String(Date.now()) + Math.random().toString(16).slice(2);
      var sid = (await G.applyUserActions([['AddRecord', '_grist_Shares', null, { linkId: lienId, options: JSON.stringify({ publish: true }) }]])).retValues[0];
      await G.applyUserActions([['UpdateRecord', '_grist_Pages', page.id, { shareRef: sid }], ['UpdateRecord', '_grist_Views_section', secId, { shareOptions: JSON.stringify({ form: true, publish: true }) }]]);
    }
    var ancien = lienGristEnregistre();
    var desc = JSON.stringify(configQuestionnaireProposition(ancien));
    var colConfig = cols.filter(function (c) { return c.colId === 'Config_questionnaire'; })[0];
    await G.applyUserActions((colConfig ? [] : [['AddColumn', T_PUBLICS, 'Config_questionnaire', { type: 'Text', label: 'Config_questionnaire' }]]).concat([['ModifyColumn', T_PUBLICS, 'Config_questionnaire', { description: desc }]]));
    cols = (await lg('_grist_Tables_column')).filter(function (c) { return c.parentId === tp.id; });
    champs = (await lg('_grist_Views_section_field')).filter(function (f) { return f.parentId === secId; });
    if (!champs.some(function (f) { return f.colRef === ref('Config_questionnaire'); })) await G.applyUserActions([['AddRecord', '_grist_Views_section_field', null, { parentId: secId, colRef: ref('Config_questionnaire'), parentPos: 999 }]]);
    var customs = sections.filter(function (x) { return x.tableRef === tp.id && x.parentKey === 'custom' && /editeur\.html/.test(x.options || ''); });
    if (!customs.length) {
      var ev = (await G.applyUserActions([['CreateViewSection', tp.id, 0, 'custom', null, null]])).retValues[0];
      await G.applyUserActions([['UpdateRecord', '_grist_Views', ev.viewRef, { name: 'Éditeur du formulaire de proposition' }],
        ['UpdateRecord', '_grist_Views_section', ev.sectionRef, { title: 'Éditeur du widget', options: JSON.stringify({ customView: JSON.stringify({ mode: 'url', url: URL_QUESTIONNAIRE + 'editeur.html', access: 'full', pluginId: '', sectionId: '', widgetDef: null, renderAfterReady: false, widgetId: null, widgetOptions: null, columnsMapping: null }) }) }]]);
    }
    var mm = await Promise.all([G.fetchTable('_grist_Tables'), G.fetchTable('_grist_Tables_column'), G.fetchTable('_grist_Views_section')]);
    meta.tables = lignesDepuisColonnes(mm[0]); meta.colonnes = lignesDepuisColonnes(mm[1]); meta.sections = lignesDepuisColonnes(mm[2]);
    return ancien;
  }
  // Étape 2 : la personne colle le lien du formulaire publié ; vérifié, puis enregistré (bouton de la page publique).
  async function brancherFormulaireProposition(lien) {
    var m = /^(https?:\/\/[^/]+)(\/o\/[^/]+)?\/forms\/([^/?#]+)\/(\d+)/.exec(String(lien || '').trim());
    if (!m) throw new Error('ce n\'est pas un lien de formulaire Grist publié (il doit contenir « /forms/ »)');
    var G = grist.docApi;
    function lg(t) { return G.fetchTable(t).then(lignesDepuisColonnes); }
    var tp = (await lg('_grist_Tables')).filter(function (x) { return x.tableId === T_PUBLICS; })[0];
    var form = tp && (await lg('_grist_Views_section')).filter(function (x) { return x.tableRef === tp.id && x.parentKey === 'form'; })[0];
    if (!form) throw new Error('créez d\'abord le formulaire de proposition');
    if (form.id !== Number(m[4])) throw new Error('ce lien mène à un autre formulaire que celui de la table ' + T_PUBLICS + ' (page « Formulaire de proposition »)');
    var base = m[1] + (m[2] || '');
    var rep = await fetch(base + '/api/s/' + m[3] + '/forms/' + m[4]);
    if (!rep.ok) throw new Error('le formulaire n\'est pas lisible publiquement (erreur ' + rep.status + ') : vérifiez qu\'il est publié et que le lien vient du bouton « Partager »');
    var lienGrist = base + '/forms/' + m[3] + '/' + m[4];
    await G.applyUserActions([['ModifyColumn', T_PUBLICS, 'Config_questionnaire', { description: JSON.stringify(configQuestionnaireProposition(lienGrist)) }]]);
    var nouveau = URL_QUESTIONNAIRE + 'formulaire.html?grist=' + encodeURIComponent(lienGrist) + '&pre_Reunion={reunion}';
    var r = JSON.parse(JSON.stringify(reglages || {}));
    r.publication = Object.assign({}, r.publication, { lienProposition: nouveau });
    await G.applyUserActions((meta.colConfig ? [] : [['AddColumn', 'Reunions', NOM_COLONNE_CONFIG, { type: 'Text', label: NOM_COLONNE_CONFIG }]]).concat([['ModifyColumn', 'Reunions', NOM_COLONNE_CONFIG, { description: JSON.stringify(r) }]]));
    meta.colConfig = true;
    appliquerReglages(r);
    if (brouillonReglages) brouillonReglages.publication = Object.assign({}, brouillonReglages.publication, { lienProposition: nouveau });
    return nouveau;
  }
  function majFormulaireProposition(msg) {
    fp.message = msg || null;
    return charger().then(function () { if (configLab) rafraichirReglages(); rendre(); });
  }
  function actionFormulaireProposition(action, champ) {
    var tache;
    if (action === 'creer') {
      fp.message = 'Création du formulaire de proposition…';
      var prepare = publicsPrets() ? Promise.resolve() : appliquerDoc(actionsParticipatif(true)).then(function () { return affichagePublics(); });
      tache = prepare.then(function () { return creerFormulairePropositionAsync(); }).then(function (ancien) { fp.etapeLien = !ancien; return majFormulaireProposition(ancien ? 'Formulaire de proposition mis à jour.' : 'Formulaire créé et publié. Dernière étape : copiez son lien et collez-le ci-dessous.'); });
    } else {
      fp.message = 'Vérification du lien…';
      tache = brancherFormulaireProposition(champ).then(function () { fp.etapeLien = false; return majFormulaireProposition('Lien enregistré : la page publique de chaque réunion propose le bouton de proposition.'); });
    }
    if (configLab) rafraichirReglages();
    tache.catch(function (err) { return majFormulaireProposition((action === 'creer' ? 'Création impossible : ' : 'Lien refusé : ') + ((err && err.message) || err) + ' (réservé aux propriétaires du document).'); });
  }
  function etapesFormulaireProposition() {
    var existe = formulairePropositionPublie(), enPlace = existe && !!(reglages.publication && reglages.publication.lienProposition);
    var h = '';
    if (!existe) h += '<div class="fr-callout fr-mb-2w"><p class="fr-callout__text fr-text--sm">Un clic crée le formulaire de proposition : formulaire Grist publié sur <code>' + T_PUBLICS + '</code> et questionnaire au design de l\'État (réunion déjà choisie). Il restera à copier son lien, une seule fois.</p></div>' +
      '<button type="button" class="fr-btn fr-btn--sm" data-rn-formulaire="creer">Créer le formulaire de proposition</button>';
    else if (!enPlace || fp.etapeLien) h += '<div class="fr-callout fr-mb-2w"><p class="fr-callout__text fr-text--sm"><strong>Dernière étape.</strong> Dans Grist, ouvrez la page « Formulaire de proposition », cliquez sur <em>Partager</em> puis <em>Copier le lien</em> (Grist ne le donne pas aux widgets), et collez-le ci-dessous.</p></div>' +
      '<div class="fr-input-group"><label class="fr-label" for="rn-lien-proposition">Lien du formulaire publié<span class="fr-hint-text">Exemple : https://grist.numerique.gouv.fr/o/organisation/forms/…/12</span></label><input class="fr-input" type="text" id="rn-lien-proposition"></div>' +
      '<button type="button" class="fr-btn fr-btn--sm" data-rn-formulaire="lien">Vérifier et enregistrer</button>';
    else h += '<p class="fr-text--sm">Le formulaire de proposition est en place : la page publique de chaque réunion propose un bouton vers le questionnaire.</p>' +
      '<button type="button" class="fr-btn fr-btn--sm fr-btn--secondary" data-rn-formulaire="creer">Mettre à jour le formulaire de proposition</button>' +
      '<details class="fr-mt-2w"><summary class="fr-text--sm">Remplacer le lien du formulaire publié</summary><div class="fr-input-group fr-mt-1w"><label class="fr-label" for="rn-lien-proposition">Lien du formulaire publié</label><input class="fr-input" type="text" id="rn-lien-proposition"></div><button type="button" class="fr-btn fr-btn--sm fr-btn--secondary" data-rn-formulaire="lien">Vérifier et enregistrer</button></details>';
    if (fp.message) h += '<p class="fr-text--sm" role="status">' + esc(fp.message) + '</p>';
    return '<div data-cl-hors-reglages>' + h + '</div>';
  }
  function blocParticipatif() {
    var h = '<h2 class="fr-h5 fr-mt-3w">Ordre du jour participatif</h2>' +
      '<p class="fr-text--sm">L\'équipe propose des points ; la personne qui anime les retient, les reporte ou les écarte. Deux compléments facultatifs :</p>';
    if (formulairePublieSurPoints()) h += '<div class="fr-alert fr-alert--warning fr-alert--sm fr-mb-2w"><p>Un formulaire Grist est publié sur la table <code>Points</code>. Grist laisse un formulaire publié écrire toutes les colonnes de sa table, y compris le statut et l\'auteur : n\'importe qui peut alors inscrire un point directement à l\'ordre du jour. Dépubliez-le et publiez le formulaire sur <code>' + T_PUBLICS + '</code>.</p></div>';
    h += '<h3 class="fr-h6">Date limite des propositions</h3>';
    if (DEMO || participatifPret()) h += '<p class="fr-text--sm">En place : la date se règle dans les informations de chaque réunion. Une fois passée, seule la personne qui anime ajoute des points (règles d\'accès posées depuis Réglages › Données).</p>';
    else h += '<p class="fr-text--sm">Ajoute les colonnes <code>Fin_propositions</code>, <code>Cloture_points</code> et <code>Cloture_publiques</code> à Reunions, <code>Origine</code> et <code>Hors_delai</code> (calculée) à Points. Rien n\'est renommé ni supprimé.</p>' +
      '<button type="button" class="fr-btn fr-btn--sm fr-btn--secondary" data-rn-participatif="colonnes">Ajouter la date limite des propositions</button>';
    h += '<h3 class="fr-h6 fr-mt-2w">Propositions sans compte Grist</h3>';
    if (DEMO) h += '<p class="fr-text--sm">Dans Grist, un clic crée la table <code>' + T_PUBLICS + '</code>, puis le formulaire de proposition (publié, avec son questionnaire).</p>';
    else if (publicsPrets()) h += '<p class="fr-text--sm">Table <code>' + T_PUBLICS + '</code> en place. Le formulaire de proposition écrit dans cette table, jamais dans <code>Points</code> ; un formulaire de dépôt ne touche pas à l\'ordre du jour.</p>' + etapesFormulaireProposition();
    else h += '<p class="fr-text--sm">Un clic crée la table <code>' + T_PUBLICS + '</code> (où un formulaire public dépose les propositions sans toucher à l\'ordre du jour, avec la date limite si elle manque), puis le formulaire de proposition publié et son questionnaire. Il restera à copier son lien, une seule fois.</p>' +
      '<button type="button" class="fr-btn fr-btn--sm" data-rn-formulaire="creer">Créer la table et le formulaire de proposition</button>' +
      (fp.message ? '<p class="fr-text--sm" role="status">' + esc(fp.message) + '</p>' : '');
    return h;
  }
  function tablesManquantes() {
    var ids = meta.tables.map(function (t) { return t.tableId; });
    return TABLES.filter(function (t) { return ids.indexOf(t) < 0; });
  }

  // Tables du même nom déjà présentes (créées à la main ou par un autre outil) :
  // le widget les garde et leur ajoute seulement les colonnes qui leur manquent.
  // La colonne des réglages n'en fait pas partie : elle est créée au premier enregistrement.
  function colonnesManquantes() {
    if (DEMO || !meta.tables.length) return [];
    // Colonnes que la personne n'a pas le droit de lire : Grist en masque le nom, on ne peut pas dire ce qui manque.
    if ((meta.colonnes || []).some(function (c) { return !c.colId; })) return [];
    var sch = schema(), absentes = tablesManquantes(), r = [];
    TABLES.forEach(function (t) {
      if (absentes.indexOf(t) >= 0) return;
      sch[t].forEach(function (c) { if (c[0] !== NOM_COLONNE_CONFIG && !aColonne(t, c[0])) r.push({ table: t, id: c[0], def: c[1] }); });
    });
    return r;
  }
  var CONSEIL_RENOMMER = 'Si l\'une de vos colonnes contient déjà cette information sous un autre nom (par exemple <code>Objet</code> au lieu de <code>Titre</code>), renommez-la d\'abord dans Grist avec le nom attendu : ses données seront reprises.';
  function blocColonnesManquantes() {
    var m = colonnesManquantes();
    if (!m.length) return '';
    return '<div class="fr-alert fr-alert--warning fr-mb-3w"><h2 class="fr-alert__title">Des colonnes attendues manquent dans vos tables</h2>' +
      '<p>' + m.map(function (c) { return '<code>' + esc(c.table + '.' + c.id) + '</code>'; }).join(', ') + '. Sans elles, le widget ne peut ni afficher ni enregistrer ces informations.</p>' +
      '<p class="fr-text--sm">' + CONSEIL_RENOMMER + ' Sinon, ajoutez-les : rien n\'est renommé ni supprimé. À faire par un propriétaire du document.</p>' +
      '<button type="button" class="fr-btn fr-btn--sm" data-action="completer-colonnes">Ajouter les colonnes manquantes</button></div>';
  }
  function actionsColonnesManquantes() {
    return colonnesManquantes().map(function (c) { return ['AddColumn', c.table, c.id, Object.assign({}, c.def)]; });
  }
  function completerColonnes() {
    var a = actionsColonnesManquantes();
    if (!a.length) return;
    appliquerDoc(a).then(function () {
      etat.alerte = { type: 'success', texte: a.length + ' colonne(s) ajoutée(s).' };
      return charger();
    }).then(rendre).catch(function (err) {
      etat.alerte = { type: 'error', texte: 'Ajout impossible : seuls les propriétaires du document peuvent ajouter des colonnes. (' + ((err && err.message) || err) + ')' };
      rendre();
    });
  }

  function vueInstallation() {
    var manquantes = tablesManquantes(), presentes = TABLES.filter(function (t) { return manquantes.indexOf(t) < 0; });
    return '<h1 class="fr-h3">Installer l\'outil de réunion dans ce document</h1>' + blocAlerte() +
      '<p>Le widget a besoin des tables ' + manquantes.map(function (t) { return '<code>' + t + '</code>'; }).join(', ') + '. Il peut les créer pour vous.' +
      (presentes.length ? ' Les tables déjà présentes (' + presentes.map(function (t) { return '<code>' + t + '</code>'; }).join(', ') + ') sont gardées : le widget leur ajoute seulement les colonnes qui leur manquent, rien n\'est renommé ni supprimé.</p><p class="fr-text--sm">' + CONSEIL_RENOMMER + '</p>' : ' Les tables existantes ne sont pas modifiées.</p>') +
      '<p class="fr-text--sm">À faire par un propriétaire du document. Le widget doit avoir l\'accès complet au document.</p>' +
      '<ul class="fr-btns-group fr-btns-group--inline-md"><li><button type="button" class="fr-btn" data-installer="vide">Créer les tables</button></li>' +
      '<li><button type="button" class="fr-btn fr-btn--secondary" data-installer="exemple">Créer les tables avec un exemple fictif</button></li></ul>';
  }

  function installer(avecExemple) {
    var sch = schema(), actions = [];
    tablesManquantes().forEach(function (t) {
      actions.push(['AddTable', t, sch[t].map(function (c) { return Object.assign({ id: c[0] }, c[1]); })]);
    });
    actions = actions.concat(actionsColonnesManquantes());
    // Date limite des propositions : colonnes ajoutées après la création des tables (la formule Hors_delai lit Reunions).
    var sp = schemaParticipatif();
    Object.keys(sp).forEach(function (t) { sp[t].forEach(function (c) { if (tablesManquantes().indexOf(t) >= 0 || !aColonne(t, c[0])) actions.push(['AddColumn', t, c[0], Object.assign({}, c[1])]); }); });
    return appliquerDoc(actions).then(function () {
      // Les références affichent un libellé lisible plutôt qu'un numéro.
      return Promise.all([grist.docApi.fetchTable('_grist_Tables'), grist.docApi.fetchTable('_grist_Tables_column')]).then(function (m) {
        var tabs = lignesDepuisColonnes(m[0]), cols = lignesDepuisColonnes(m[1]);
        function col(t, c) { var tb = tabs.filter(function (x) { return x.tableId === t; })[0]; return tb && cols.filter(function (x) { return x.parentId === tb.id && x.colId === c; })[0]; }
        var aff = [];
        [['Points', 'Reunion', 'Reunions', 'Titre'], ['Decisions', 'Reunion', 'Reunions', 'Titre'], ['Decisions', 'Point', 'Points', 'Titre'],
          [T_ACTIONS, 'Reunion', 'Reunions', 'Titre'], [T_ACTIONS, 'Point', 'Points', 'Titre']].forEach(function (r) {
          var c = col(r[0], r[1]), v = col(r[2], r[3]);
          if (c && v && !c.visibleCol) {
            aff.push(['ModifyColumn', r[0], r[1], { visibleCol: v.id }]);
            aff.push(['SetDisplayFormula', r[0], null, c.id, '$' + r[1] + '.' + r[3]]);
          }
        });
        return aff.length ? appliquerDoc(aff) : null;
      });
    }).then(function () {
      return avecExemple ? fetch('exemples/demo.json').then(function (r) { return r.json(); }).then(function (json) {
        var auj = aujourdhui(), ex = [];
        TABLES.forEach(function (t) {
          var lignes = json[t] || [];
          if (!lignes.length) return;
          var cols = {};
          sch[t].forEach(function (c) { if (c[0] !== NOM_COLONNE_CONFIG && !/^Propose_le$/.test(c[0])) cols[c[0]] = []; });
          lignes.forEach(function (l) {
            Object.keys(cols).forEach(function (k) {
              var v = l[k];
              if (typeof v === 'string' && /^J[+-]\d+$/.test(v)) v = auj + 86400 * (+v.slice(1));
              if (v === undefined) v = sch[t].filter(function (c) { return c[0] === k; })[0][1].type === 'Bool' ? false : null;
              cols[k].push(v);
            });
          });
          ex.push(['BulkAddRecord', t, lignes.map(function (l) { return l.id; }), cols]);
        });
        return appliquerDoc(ex);
      }) : null;
    }).then(function () {
      etat.alerte = { type: 'success', texte: 'Outil installé.' + (avecExemple ? ' L\'exemple fictif est chargé : supprimez ses lignes quand vous voulez.' : '') + ' Les règles d\'accès proposées sont posées en même temps : vérifiez-les dans Réglages › Données.' };
      return charger();
    }).then(function () {
      // Règles d'accès proposées, posées en dernier : Grist recharge le document dès qu'elles changent.
      if (DEMO || !window.DonneesLab) return null;
      return DonneesLab.lire().then(function (acl) { return DonneesLab.installerRegles(acl, meta, REGLES_ACCES); }).catch(function () { return null; });
    }).then(rendre).catch(function (err) {
      etat.alerte = { type: 'error', texte: 'Installation impossible : seuls les propriétaires du document peuvent créer des tables. (' + ((err && err.message) || err) + ')' };
      rendre();
    });
  }

  // ---------------------------------------------------------------------------
  // Minuteur
  // ---------------------------------------------------------------------------

  var tic = null;
  function majChrono() {
    clearInterval(tic);
    var z = app.querySelector('[data-chrono]');
    if (!z || !etat.chrono) return;
    function maj() {
      var ecoule = Math.floor((Date.now() - etat.chrono.debut) / 1000), prevu = num(z.getAttribute('data-duree')) * 60;
      var reste = prevu - ecoule, s = Math.abs(reste);
      z.textContent = (reste < 0 ? 'Dépassement : +' : prevu ? 'Reste ' : 'Écoulé ') + Math.floor((prevu ? s : ecoule) / 60) + ' min ' + String((prevu ? s : ecoule) % 60).padStart(2, '0') + ' s';
      z.classList.toggle('rn-chrono__temps--depasse', prevu > 0 && reste < 0);
    }
    maj(); tic = setInterval(maj, 1000);
  }

  // ---------------------------------------------------------------------------
  // Événements
  // ---------------------------------------------------------------------------

  function maxOrdre(rid) { return pointsDe(rid).reduce(function (m, p) { return Math.max(m, p.Ordre || 0); }, 0); }

  app.addEventListener('click', function (e) {
    var el = e.target.closest('button');
    if (!el) return;
    var a = el.getAttribute('data-action');
    if (a === 'voir-passees') { etat.passees = !etat.passees; rendre(); return; }
    if (el.hasAttribute('data-agenda')) { ajouterAgenda(idx.Reunions[num(el.getAttribute('data-agenda'))]); return; }
    if (a === 'completer-colonnes') { el.disabled = true; completerColonnes(); return; }
    if (a === 'copier-lien-proposition') {
      var lien = el.getAttribute('data-lien');
      (navigator.clipboard ? navigator.clipboard.writeText(lien) : Promise.reject()).then(function () {
        etat.alerte = { type: 'success', texte: 'Lien de proposition copié : envoyez-le aux personnes sans compte Grist. La réunion y est déjà choisie.' }; rendre();
      }).catch(function () { etat.alerte = { type: 'info', texte: 'Copie impossible depuis ce navigateur. Lien de proposition : ' + lien }; rendre(); });
      return;
    }
    if (a === 'arreter-chrono') { etat.chrono = null; rendre(); return; }
    if (el.hasAttribute('data-avis')) { var av = el.getAttribute('data-avis').split(':'); donnerAvis(num(av[0]), num(av[1])); return; }
    if (a === 'creer-presences') { el.disabled = true; creerPresences(); return; }
    if (a === 'tous-presents') { el.disabled = true; tousPresents(num(el.getAttribute('data-reunion'))); return; }
    if (a === 'enregistrer-reglages') { enregistrerReglages(); return; }
    if (a === 'annuler-reglages') { brouillonReglages = null; location.hash = '#/'; return; }
    if (a === 'annuler-suppression') { etat.suppression = null; rendre(); return; }
    if (el.hasAttribute('data-installer')) { el.disabled = true; installer(el.getAttribute('data-installer') === 'exemple'); return; }
    if (el.hasAttribute('data-chrono-demarrer')) { etat.chrono = { point: num(el.getAttribute('data-chrono-demarrer')), debut: Date.now() }; rendre(); return; }
    if (el.hasAttribute('data-demander-suppression')) { etat.suppression = el.getAttribute('data-demander-suppression'); rendre(); return; }
    if (el.hasAttribute('data-point-statut')) {
      var pid = num(el.getAttribute('data-point-statut')), v = el.getAttribute('data-valeur'), p = idx.Points[pid];
      var champs = { Statut: v };
      if (v === 'Retenu') champs.Ordre = maxOrdre(num(p.Reunion)) + 1;
      executer([['UpdateRecord', 'Points', pid, champs]], { Retenu: 'Point ajouté à l\'ordre du jour.', 'Reporté': 'Point reporté : il sera proposé à la réunion suivante.', 'Écarté': 'Proposition écartée.', 'Proposé': 'Point remis en proposition.' }[v], null, M_STATUT);
      return;
    }
    if (el.hasAttribute('data-publique')) {
      var x = idx[T_PUBLICS][num(el.getAttribute('data-publique'))], suite = el.getAttribute('data-valeur');
      if (!x) return;
      var mp = 'Seule la personne qui anime reprend ou écarte une proposition reçue par formulaire.';
      if (suite !== 'Reprise') { executer([['UpdateRecord', T_PUBLICS, x.id, { Suite: suite }]], 'Proposition écartée.', null, mp); return; }
      var origine = 'formulaire public : ' + (String(x.Nom || '').trim() || 'sans nom') + ' (nom déclaré)';
      var champsP = { Reunion: num(x.Reunion), Titre: String(x.Titre || '').trim(), Description: x.Description || '',
        Type: L.typesPoint.indexOf(x.Type) >= 0 ? x.Type : L.typesPoint[0], Duree: num(x.Duree) > 0 ? Math.min(num(x.Duree), 600) : DUREE_DEFAUT,
        Porteur: String(x.Porteur || '').trim(), Statut: 'Proposé' };
      if (DEMO || aColonne('Points', 'Origine')) champsP.Origine = origine;
      else champsP.Description = (champsP.Description ? champsP.Description + '\n\n' : '') + 'Reçu par ' + origine + '.';
      el.disabled = true;
      ecrire([['AddRecord', 'Points', null, champsP]]).then(function (res) {
        var nid = Array.isArray(res) ? res[0] : (res && res.retValues ? res.retValues[0] : null);
        return executer([['UpdateRecord', T_PUBLICS, x.id, nid ? { Suite: 'Reprise', Point: nid } : { Suite: 'Reprise' }]], 'Proposition reprise : elle figure dans les propositions, à retenir ou non.', null, mp);
      }).catch(function (err) { refus(err, propositionsOuvertes(idx.Reunions[num(x.Reunion)]) ? mp : M_HORS_ANIM); });
      return;
    }
    if (el.hasAttribute('data-deplacer')) {
      var p1 = idx.Points[num(el.getAttribute('data-deplacer'))], sens = num(el.getAttribute('data-sens'));
      var liste = pointsDe(num(p1.Reunion), 'Retenu'), i = liste.indexOf(p1), p2 = liste[i + sens];
      if (!p2) return;
      // Renumérote pour éviter les égalités d'ordre.
      var actions = [];
      liste.splice(i, 1); liste.splice(i + sens, 0, p1);
      liste.forEach(function (x, k) { if (x.Ordre !== k + 1) actions.push(['UpdateRecord', 'Points', x.id, { Ordre: k + 1 }]); });
      executer(actions, null, null, M_STATUT);
      return;
    }
    if (el.hasAttribute('data-supprimer')) {
      var s = el.getAttribute('data-supprimer').split(':');
      var ligneS = (data[s[0]] || []).filter(function (l) { return l.id === num(s[1]); })[0] || {};
      confirmer(s[0] === 'Decisions' ? 'Supprimer cette décision ?' : 'Supprimer cette ligne ?',
        '« ' + (ligneS.Texte || ligneS.Intitule || ligneS.Titre || 'Sans titre') + ' » sera retirée de la séance et du compte rendu. Cette suppression est définitive.',
        'Supprimer', function () { executer([['RemoveRecord', s[0], num(s[1])]], 'Supprimé.'); });
      return;
    }
    if (el.hasAttribute('data-signalement-point')) { el.disabled = true; proposerSignalement(num(el.getAttribute('data-signalement-point')), num(el.getAttribute('data-reunion'))); return; }
    if (el.hasAttribute('data-reporter-action')) { el.disabled = true; reporterAction(num(el.getAttribute('data-reporter-action'))); return; }
    if (el.hasAttribute('data-diffuser')) {
      var statuts = L.statutsReunion;
      executer([['UpdateRecord', 'Reunions', num(el.getAttribute('data-diffuser')), { Statut: statuts[statuts.length - 1] }]], 'Compte rendu marqué comme diffusé.');
      return;
    }
    if (el.hasAttribute('data-confirmer-reunion')) {
      var rid = num(el.getAttribute('data-confirmer-reunion'));
      var acts = [];
      ['Decisions', T_ACTIONS, 'Points'].forEach(function (t) { data[t].forEach(function (l) { if (num(l.Reunion) === rid) acts.push(['RemoveRecord', t, l.id]); }); });
      (data[T_AVIS] || []).forEach(function (l) { if (num(l.Reunion) === rid) acts.push(['RemoveRecord', T_AVIS, l.id]); });
      acts.push(['RemoveRecord', 'Reunions', rid]);
      etat.suppression = null;
      executer(acts, 'Réunion supprimée.', function () { location.hash = '#/'; });
    }
  });

  app.addEventListener('input', function (e) {
    var el = e.target;
    if (el.hasAttribute('data-recherche')) { etat[el.getAttribute('data-recherche')] = el.value; window.ErgoLab.redessiner(rendre); return; }
    if (el.hasAttribute('data-brouillon')) brouillon(el.getAttribute('data-brouillon'))[el.getAttribute('data-champ')] = el.value;
  });

  app.addEventListener('change', function (e) {
    var el = e.target;
    if (el.hasAttribute('data-filtre')) {
      etat[{ instance: 'filtreInstance', periode: 'filtrePeriode' }[el.getAttribute('data-filtre')] || 'filtreResponsable'] = el.value;
      window.ErgoLab.redessiner(rendre); return;
    }
    if (el.hasAttribute('data-notes')) {
      var pid = num(el.getAttribute('data-notes'));
      if ((idx.Points[pid].Notes || '') !== el.value) executer([['UpdateRecord', 'Points', pid, { Notes: el.value }]], 'Notes enregistrées.');
      return;
    }
    if (el.hasAttribute('data-ajout-participant')) {
      var zone = document.getElementById(el.getAttribute('data-ajout-participant')), nom = el.value;
      el.value = '';
      if (!zone || !nom) return;
      var deja = zone.value.split(/[,\n;]+/).map(function (x) { return x.trim(); });
      if (deja.indexOf(nom) < 0) { zone.value = zone.value.replace(/\s+$/, '') + (zone.value.trim() ? '\n' : '') + nom; zone.dispatchEvent(new Event('input', { bubbles: true })); }
      zone.focus();
      return;
    }
    if (el.hasAttribute('data-emarger')) { var em = el.getAttribute('data-emarger').split(':'); emarger(num(em[0]), num(em[1]), el.value); return; }
    if (el.hasAttribute('data-emarger-ajout')) { if (el.value) emarger(num(el.getAttribute('data-emarger-ajout')), num(el.value), (schemaPresences() || { choix: ['Présent'] }).choix[0]); return; }
    if (el.hasAttribute('data-traite')) { executer([['UpdateRecord', 'Points', num(el.getAttribute('data-traite')), { Traite: el.checked }]]); return; }
    if (el.hasAttribute('data-etat-action')) { executer([['UpdateRecord', T_ACTIONS, num(el.getAttribute('data-etat-action')), { Etat: el.value }]], 'État de l\'action mis à jour.'); return; }
    if (el.hasAttribute('data-statut')) { executer([['UpdateRecord', 'Reunions', num(el.getAttribute('data-statut')), { Statut: el.value }]], 'Étape mise à jour.'); }
  });

  app.addEventListener('submit', function (e) {
    e.preventDefault();
    var f = e.target, type = f.getAttribute('data-form');
    var rid = num(f.getAttribute('data-reunion')), pid = num(f.getAttribute('data-point'));
    var cle, b;
    if (type === 'nouvelle') {
      var depuis = num(f.getAttribute('data-depuis'));
      cle = 'nouvelle-' + depuis; b = brouillon(cle);
      if (!String(b.Titre || '').trim()) { etat.alerte = { type: 'error', texte: 'Indiquez un titre.' }; rendre(); return; }
      var manq = manquesPerso(b);
      if (manq.length) { etat.alerte = { type: 'error', texte: 'Renseignez : ' + manq.join(', ') + '.' }; rendre(); return; }
      var champs = Object.assign(champsReunionComplets(b), { Statut: L.statutsReunion[0] });
      ecrire([['AddRecord', 'Reunions', null, champs]]).then(function (res) {
        var nid = res.retValues[0];
        // Les points reportés de la réunion d'origine sont proposés à la nouvelle.
        var reportes = depuis ? pointsDe(depuis, 'Reporté') : [];
        var acts = reportes.map(function (p) {
          return ['AddRecord', 'Points', null, { Reunion: nid, Titre: p.Titre, Description: p.Description || '', Type: p.Type || '', Duree: p.Duree || null, Porteur: p.Porteur || '', Statut: 'Proposé' }];
        });
        return (acts.length ? ecrire(acts) : Promise.resolve()).then(function () { return nid; });
      }).then(function (nid) {
        delete etat.brouillons[cle];
        etat.alerte = { type: 'success', texte: 'Réunion créée. L\'équipe peut maintenant proposer des points.' };
        return (DEMO ? Promise.resolve() : charger()).then(function () { etat.garderAlerte = true; location.hash = '#/reunion/' + nid; });
      }).catch(function (err) { etat.alerte = { type: 'error', texte: 'Création refusée par Grist. (' + ((err && err.message) || err) + ')' }; rendre(); });
      return;
    }
    if (type === 'infos') {
      b = brouillon('infos-' + rid);
      if (!String(b.Titre || '').trim()) { etat.alerte = { type: 'error', texte: 'Indiquez un titre.' }; rendre(); return; }
      var manq2 = manquesPerso(b);
      if (manq2.length) { etat.alerte = { type: 'error', texte: 'Renseignez : ' + manq2.join(', ') + '.' }; rendre(); return; }
      // Seuls les champs modifiés sont envoyés : une règle sur un champ inchangé (animation, date limite) ne bloque pas les autres.
      var avant = idx.Reunions[rid] || {}, nouveaux = champsReunionComplets(b), modifs = {};
      Object.keys(nouveaux).forEach(function (k) { var x = avant[k], y = nouveaux[k]; if (!((x === y) || ((x === null || x === undefined || x === '' || x === 0) && (y === null || y === undefined || y === '' || y === 0)))) modifs[k] = y; });
      if (!Object.keys(modifs).length) { etat.alerte = { type: 'info', texte: 'Aucune modification à enregistrer.' }; delete etat.brouillons['infos-' + rid]; rendre(); return; }
      executer([['UpdateRecord', 'Reunions', rid, modifs]], 'Informations enregistrées.', function () { delete etat.brouillons['infos-' + rid]; }, M_ANIM);
      return;
    }
    if (type === 'point') {
      cle = 'point-' + rid; b = brouillon(cle);
      if (!String(b.Titre || '').trim()) { etat.alerte = { type: 'error', texte: 'Indiquez le sujet du point.' }; rendre(); return; }
      executer([['AddRecord', 'Points', null, { Reunion: rid, Titre: String(b.Titre).trim(), Description: b.Description || '', Type: b.Type || L.typesPoint[0],
        Duree: num(b.Duree) || DUREE_DEFAUT, Porteur: b.Porteur || '', Statut: 'Proposé' }]], 'Point proposé. Il apparaît dans les propositions.', function () { delete etat.brouillons[cle]; },
        propositionsOuvertes(idx.Reunions[rid]) ? null : M_HORS_ANIM);
      return;
    }
    if (type === 'decision') {
      cle = 'dec-' + pid; b = brouillon(cle);
      if (!String(b.Texte || '').trim()) return;
      executer([['AddRecord', 'Decisions', null, { Reunion: rid, Point: pid, Texte: String(b.Texte).trim() }]], 'Décision ajoutée.', function () { delete etat.brouillons[cle]; });
      return;
    }
    if (type === 'action') {
      cle = 'act-' + pid; b = brouillon(cle);
      if (!String(b.Intitule || '').trim()) { etat.alerte = { type: 'error', texte: 'Décrivez l\'action à mener.' }; rendre(); return; }
      executer([['AddRecord', T_ACTIONS, null, { Reunion: rid, Point: pid, Intitule: String(b.Intitule).trim(), Responsable: b.Responsable || '',
        Echeance: saisieVersDate(b.Echeance), Etat: L.etatsAction[0] }]], 'Action ajoutée.', function () { delete etat.brouillons[cle]; });
    }
  });

  window.addEventListener('hashchange', function () {
    if (etat.garderAlerte) etat.garderAlerte = false; else etat.alerte = null;
    etat.suppression = null;
    if (configLab && configLab.ongletActif() !== 'apercu') configLab.onglet(route().vue === 'reglages' ? 'reglages' : 'vue');
    rendre(); window.scrollTo(0, 0);
  });

  // Une mise à jour venue de Grist pendant une saisie attend la fin de la saisie.
  app.addEventListener('focusout', function () {
    if (etat.rendreApresSaisie) { etat.rendreApresSaisie = false; setTimeout(rendre, 0); }
  });
  function rendreSiLibre() {
    var a = document.activeElement;
    if (a && app.contains(a) && /^(INPUT|TEXTAREA)$/.test(a.tagName)) { etat.rendreApresSaisie = true; return; }
    rendre();
  }

  // ---------------------------------------------------------------------------
  // Thème
  // ---------------------------------------------------------------------------

  // Commun à tous les widgets (commun/theme.js) ; le choix est dans le pied de page.
  function appliquerTheme() { window.ThemeLab.appliquer(); }

  // ---------------------------------------------------------------------------
  // Démarrage
  // ---------------------------------------------------------------------------

  appliquerTheme();
  function erreurChargement(err) {
    app.innerHTML = '<div class="fr-alert fr-alert--error"><h2 class="fr-alert__title">Chargement impossible</h2>' +
      '<p>Vérifiez que le widget a l\'accès « Accès complet au document » et que les tables Reunions, Points, Decisions et Actions_reunion existent. Détail : ' + esc((err && err.message) || err) + '</p></div>';
  }
  document.getElementById('rn-actualiser').addEventListener('click', function () { charger().then(rendre).catch(erreurChargement); });

  if (DEMO) {
    document.getElementById('rn-demo').hidden = false;
    charger().then(rendre).catch(erreurChargement);
  } else {
    grist.ready({ requiredAccess: 'full', allowSelectBy: false });
    var attente = null;
    grist.onRecords(function () {
      clearTimeout(attente);
      attente = setTimeout(function () { charger().then(function () { appliquerTheme(); rendreSiLibre(); }).catch(erreurChargement); }, 150);
    });
    // Les propositions des collègues arrivent dans d'autres tables : relecture régulière.
    setInterval(function () { if (!document.hidden) charger().then(rendreSiLibre).catch(function () {}); }, 60000);
  }
})();
