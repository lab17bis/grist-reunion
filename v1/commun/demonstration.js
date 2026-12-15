/*
 * Lot commun – document de démonstration.
 * Quand le réglage « Ce document sert de démonstration » est coché, les lignes ajoutées par le widget
 * ne gardent ni l'adresse ni le nom de la personne connectée : chaque colonne remplie par Grist à la création
 * avec user.Email ou user.Name reçoit une identité fictive, si le widget ne la fournit pas lui-même.
 * Les colonnes concernées sont lues dans le document (formules de création), rien n'est écrit en dur.
 *
 * Usage :
 *   DemoLab.regler(reglages.demonstration === true);
 *   grist.docApi.applyUserActions(actions)  ->  DemoLab.appliquer(actions)
 *   DemoLab.bandeau()           : bandeau DSFR à afficher quand le réglage est actif ('' sinon)
 *   DemoLab.section(coche)      : rubrique de réglages (case #rg-demo)
 *   DemoLab.lire(reglages)      : reporte l'état de la case #rg-demo dans l'objet de réglages
 */
(function (global) {
  'use strict';
  var EMAIL = 'demonstration@exemple.fr', NOM = 'Démonstration';
  var actif = false, colonnes = null;

  function regler(oui) { actif = !!oui; }
  function estActif() { return actif; }

  function lignes(c) {
    var ids = c.id || [], r = [];
    for (var i = 0; i < ids.length; i++) { var o = {}; for (var k in c) { if (Object.prototype.hasOwnProperty.call(c, k)) o[k] = c[k][i]; } r.push(o); }
    return r;
  }
  // { table: { colonne: valeur fictive } } pour les colonnes de saisie remplies par user.Email ou user.Name à la création.
  function chargerColonnes() {
    if (colonnes) return Promise.resolve(colonnes);
    return Promise.all([global.grist.docApi.fetchTable('_grist_Tables'), global.grist.docApi.fetchTable('_grist_Tables_column')]).then(function (m) {
      var tables = {}; lignes(m[0]).forEach(function (t) { tables[t.id] = t.tableId; });
      colonnes = {};
      lignes(m[1]).forEach(function (c) {
        if (c.isFormula || !c.formula || !tables[c.parentId]) return;
        var v = /user\.Email/.test(c.formula) ? EMAIL : /user\.Name/.test(c.formula) ? NOM : null;
        if (v === null) return;
        (colonnes[tables[c.parentId]] = colonnes[tables[c.parentId]] || {})[c.colId] = v;
      });
      return colonnes;
    }).catch(function () { colonnes = {}; return colonnes; });
  }
  // Après une modification de structure (création de tables ou de colonnes), relire les colonnes.
  function oublier() { colonnes = null; }

  function anonymiser(actions, cols) {
    return actions.map(function (a) {
      var f = cols[a[1]];
      if (!f) return a;
      if (a[0] === 'AddRecord') {
        var v = Object.assign({}, a[3] || {});
        Object.keys(f).forEach(function (k) { if (v[k] == null || v[k] === '') v[k] = f[k]; });
        return [a[0], a[1], a[2], v];
      }
      if (a[0] === 'BulkAddRecord') {
        var n = a[2].length, c = Object.assign({}, a[3] || {});
        Object.keys(f).forEach(function (k) {
          var src = c[k] || [], out = [];
          for (var i = 0; i < n; i++) out.push(src[i] == null || src[i] === '' ? f[k] : src[i]);
          c[k] = out;
        });
        return [a[0], a[1], a[2], c];
      }
      return a;
    });
  }

  function appliquer(actions) {
    var structure = actions.some(function (a) { return /^(AddTable|AddColumn|ModifyColumn|RenameColumn|RemoveColumn|AddEmptyTable)$/.test(a[0]); });
    var suite = function (r) { if (structure) oublier(); return r; };
    if (!actif) return global.grist.docApi.applyUserActions(actions).then(suite);
    return chargerColonnes().then(function (cols) { return global.grist.docApi.applyUserActions(anonymiser(actions, cols)); }).then(suite);
  }

  function esc(s) { return String(s).replace(/[&<>"']/g, function (x) { return { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[x]; }); }
  function bandeau() {
    return actif ? '<div class="fr-notice fr-notice--info fr-mb-2w"><div class="fr-container"><div class="fr-notice__body"><p class="fr-notice__title">Document de démonstration : votre adresse et votre nom ne sont pas enregistrés, ce que vous ajoutez porte une identité fictive.</p></div></div></div>' : '';
  }
  function section(coche) {
    return '<h2 class="fr-h5 fr-mt-4w">Document de démonstration</h2>' +
      '<div class="fr-checkbox-group"><input type="checkbox" id="rg-demo"' + (coche ? ' checked' : '') + '>' +
      '<label class="fr-label" for="rg-demo">Ce document sert de démonstration<span class="fr-hint-text">Ce que vous ajoutez porte une identité fictive (' + esc(EMAIL) + ') au lieu de votre adresse et de votre nom. À cocher pour un document montré à d\'autres, jamais pour un usage réel.</span></label></div>';
  }
  function lire(r) {
    var c = global.document && global.document.getElementById('rg-demo');
    if (c && r) { if (c.checked) r.demonstration = true; else delete r.demonstration; }
    return r;
  }

  global.DemoLab = { EMAIL: EMAIL, NOM: NOM, regler: regler, actif: estActif, appliquer: appliquer, anonymiser: anonymiser, oublier: oublier, bandeau: bandeau, section: section, lire: lire };
})(typeof window !== 'undefined' ? window : globalThis);
