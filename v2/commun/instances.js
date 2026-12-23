/*
 * Avertissement sur l'origine des données des pages publiques (widgets Grist du Lab 17 bis).
 * Fichier partagé : la même copie dans chaque dépôt (commun/instances.js), à modifier ici puis à recopier.
 *
 * Une page publique affiche le document Grist désigné dans son adresse (?doc=… ou ?grist=…). N'importe qui peut donc
 * fabriquer un lien vers un document à lui, qui s'affiche ici avec un en-tête officiel. Si le serveur Grist n'est pas
 * un serveur connu de l'administration, un bandeau le dit, en tête de page. Rien n'est bloqué : une instance Grist
 * légitime mais absente de la liste continue de fonctionner.
 *
 * Héberger votre copie : ajoutez votre serveur Grist à INSTANCES. Un serveur du même domaine que la page est accepté.
 */
(function (global) {
  "use strict";
  // Nom exact, ou « .domaine » pour un domaine réservé à l'administration et tous ses sous-domaines.
  var INSTANCES = [".gouv.fr", ".education.fr"];
  // Domaines des académies, un par un : « ac-quelquechose.fr » peut être acheté par n'importe qui.
  ("aix-marseille amiens besancon bordeaux clermont corse creteil dijon grenoble guadeloupe guyane lille limoges lyon martinique mayotte montpellier nancy-metz nantes nice normandie orleans-tours paris poitiers reims rennes reunion strasbourg toulouse versailles")
    .split(" ").forEach(function (a) { INSTANCES.push(".ac-" + a + ".fr"); });

  function hoteDe(lien) {
    try { return new URL(String(lien || "").trim()).hostname.toLowerCase(); } catch (e) { return ""; }
  }
  function connue(hote) {
    if (!hote) { return true; }
    if (hote === "localhost" || hote === "127.0.0.1" || hote === "[::1]" || hote === global.location.hostname) { return true; }
    return INSTANCES.some(function (i) { return i.charAt(0) === "." ? hote.slice(-i.length) === i : hote === i; });
  }
  function avertir(hote) {
    if (document.getElementById("lab-instance")) { return; }
    var d = document.createElement("div");
    d.id = "lab-instance";
    d.className = "fr-notice fr-notice--warning";
    d.setAttribute("role", "status");
    d.innerHTML = "<div class=\"fr-container\"><div class=\"fr-notice__body\"><p><span class=\"fr-notice__title\"></span> <span class=\"fr-notice__desc\"></span></p></div></div>";
    d.querySelector(".fr-notice__title").textContent = "Contenu hébergé sur " + hote + ".";
    d.querySelector(".fr-notice__desc").textContent = "Ce serveur n'est pas reconnu comme un serveur de l'administration. Vérifiez qui vous a transmis ce lien, et ne saisissez ni mot de passe ni donnée bancaire.";
    document.body.insertBefore(d, document.body.firstChild);
  }
  function verifier() {
    var P = new URLSearchParams(global.location.search);
    var hote = hoteDe(P.get("grist") || P.get("doc"));
    if (!connue(hote)) { avertir(hote); }
  }
  global.InstancesLab = { connue: connue, verifier: verifier };
  if (document.readyState === "loading") { document.addEventListener("DOMContentLoaded", verifier); } else { verifier(); }
})(typeof window !== "undefined" ? window : globalThis);
