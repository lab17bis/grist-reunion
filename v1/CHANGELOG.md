# Journal des modifications

Les adresses `/v1/` ne changent pas : chaque version ajoute ou corrige, sans retirer ce qui existe.


## 2026-12-24

- Formulaire de proposition dans un document où grist-consultation a déjà le sien : chacun a sa table (`Points_proposes` pour les points). Auparavant, le second formulaire remplaçait le questionnaire du premier.
- Questionnaire de proposition : rempli dès sa création, avant même de coller le lien du formulaire.
- Prêt pour une future version : quand le dépôt en annonce une, les propriétaires du document peuvent changer de version depuis l'éditeur, sans rien recopier. Rien ne s'affiche pour l'instant.
- « Cette réunion a-t-elle été utile pour vous ? » : réponse en un clic, sans nom, puis tendance d'une réunion à l'autre. Table `Avis_reunion` facultative, ajoutée depuis les réglages.
- Bandeau de chiffres harmonisé dans tous les widgets : même présentation, mêmes repères au téléphone et en thème sombre.

## 2026-12-23

- Les personnes qui ne sont pas propriétaires ne voient plus d'avertissement à tort (document à mettre à jour, colonnes manquantes, règles à installer) : Grist leur masque ces informations, le widget ne peut pas conclure.
- Tableau plus large que l'écran : il défile aussi au clavier dans Safari.
- Registre des décisions de toutes les réunions, avec recherche, filtres et export.
- Liste des réunions : recherche (sans tenir compte des accents) et filtre par période.
- Un champ obligatoire vide ou mal rempli est signalé sous le champ, et le curseur s'y place.
- Clavier et lecteurs d'écran : à chaque changement d'écran, le titre reçoit le focus ; il est repris dans le titre de l'onglet du navigateur. Seuls les messages courts sont annoncés, pas la page entière.
- Thème clair, sombre ou automatique : un seul choix dans le pied de page, commun à tous les widgets.
- « Ajouter à mon agenda » : fichier .ics avec le titre, la date, le lieu et l'objectif, sans nom de participant.
- Bouton « Exporter », le même dans tous les widgets : tableau (CSV), image, impression ou PDF, copie. Les fichiers sont fabriqués dans le navigateur, avec les filtres en cours.
- Pied de page : liens obligatoires (mentions légales, données personnelles, cookies) et déclaration d'accessibilité à renseigner dans « En-tête et pied » ; la déclaration suit le modèle officiel et s'affiche depuis la mention du pied de page. L'onglet Publication signale ce qui manque pour une page publique.
- Volets dépliants : présentation de l'accordéon du DSFR.
- Navigation principale et onglets du DSFR, sur une seule ligne, y compris sur téléphone ; les onglets s'utilisent avec les flèches du clavier et commencent sur la même ligne gauche que le titre.
- Éditeur : la barre et ses rubriques suivent le DSFR (navigation principale, puis onglets posés sur le panneau) ; « Enregistrer » est centré dans sa ligne ; sur un écran étroit, la navigation passe dessous et défile.
- Téléphone : la page d'une réunion tient dans l'écran ; les boutons d'un point passent sous son titre.
- Suivi des actions : mêmes largeurs de colonnes d'un tableau à l'autre, la réunion d'origine n'est plus coupée.
- Supprimer une décision ou une ligne de la séance demande une confirmation.
- Champs d'une même rangée alignés, quelle que soit la longueur des libellés et des aides.

## 2026-12-22 (corrections issues de l'audit)
- Réglages : fermer ou recharger la page avec des réglages non enregistrés demande une confirmation. (Changer de page dans Grist retire le widget sans prévenir : aucun widget ne peut l'empêcher.)
- Accessibilité des réglages : la rubrique ouverte est annoncée comme titre et comme zone principale de la page.
- Téléphone : les sous-rubriques des réglages s'affichent sous les onglets, et non plus au-dessus ; plus de débordement en largeur.
- Pages publiques : un bandeau prévient quand le document affiché est hébergé sur un serveur qui n'est pas reconnu comme un serveur de l'administration (`commun/instances.js`). Rien n'est bloqué. Copie hébergée ailleurs : ajoutez votre serveur à la liste.
- Politique de sécurité : jsDelivr n'est plus autorisé.
- Publication : contrôle rapide des pages (`tests/test_fumee.py`), étiquette à chaque version stable (`outils/publier-version.sh`) et retour arrière (`outils/revenir-version.sh`).

## 2026-12-18 (détail du compteur de visites)
- `commun/configuration.js` recopié (option facultative `detail` de l'onglet Statistiques, sans effet sur cet outil).
- Compteur de visites : `commun/visites.js` recopié (nouvel appel facultatif `VisitesLab.evenement()` pour compter une action sur un élément ; colonnes `Action` et `Element` de la table `Visites`, ajoutées par le bouton *Activer le suivi détaillé* de l'onglet Statistiques ; un document sans ces colonnes continue de fonctionner tel quel). Cet outil ne compte aucun élément : rien ne change pour lui ; la case du détail se règle dans l'onglet Statistiques quand il en a un.

## 2026-12-15 (Correctif éditeur de page)
- Éditeur de page (bloc-marque, boutons, pied) : un clic sur un bouton n'est plus perdu quand un champ de saisie d'image vient de perdre le focus

## 2026-12-15 (réglages en sous-onglets)
- Réglages répartis en sous-onglets pour trouver la bonne rubrique plus vite. *Général* regroupe l'essentiel et le réglage *Document de démonstration* ; les autres sous-onglets portent chacun une famille de réglages. Aucun réglage n'est retiré ni renommé : les documents existants gardent leurs valeurs.

## 2026-12-15 (bloc-marque par défaut)
- Bloc-marque « République française » affiché par défaut dès l'installation (en-tête et pied de page). Il se modifie ou se retire dans *En-tête et pied*. Un bloc-marque déjà vidé volontairement reste vide.

## 2026-12-15 (document de démonstration)
- Réglage *Document de démonstration* (Réglages › Général) : quand il est coché, les lignes ajoutées par le widget portent une identité fictive (`demonstration@exemple.fr`, « Démonstration ») au lieu de l'adresse et du nom de la personne connectée. Un bandeau le rappelle. Décoché par défaut : rien ne change dans les documents existants. Même réglage et même bandeau que grist-projet, grist-annuaire et grist-consultation.
- Toutes les écritures passent par le lot commun (`commun/demonstration.js`), qui lit dans le document les colonnes remplies à la création avec la personne connectée.

## 2026-12-09 (espacement et débordements)
- Mise en page : correction d'un défaut qui collait ou faisait chevaucher les champs, cases à cocher et boutons. Dans un volet repliable (`<details>`), Chrome récent faisait déborder chaque champ de 2 rem sur son voisin ; les champs gardent maintenant leur largeur. Les cases à cocher qui se suivent, un champ suivi d'un bouton et les grilles de champs ont un espacement régulier (fichier partagé `commun/espacement.css`).
- Écrans étroits (520 px et moins) : plus de défilement horizontal de la page ; les onglets de la barre passent sur leur propre ligne et défilent, les tableaux défilent dans leur cadre.
- Réunion : espace sous l'en-tête d'un point (minuteur et type), tableaux d'actions contenus dans la page.


## 2026-12-03 (formulaire de proposition guidé)
- Réglages › Propositions sans compte : un bouton crée et publie le formulaire de proposition sur `Propositions_publiques` (questionnaire, réunion masquée et préremplie, page d'édition), puis demande de coller une fois son lien, vérifié avant d'être enregistré dans Publication. Un seul formulaire sert toutes les réunions. Plus de questionnaire à monter à la main. Saisir le lien ne rend plus les réglages « non enregistrés ». Le même bouton crée aussi la table `Propositions_publiques` (et la date limite) si elle manque.


## 2026-12-03 (statistiques de visite, émargement)
- Onglet *Statistiques* dans l'éditeur : visites des pages du document (pages publiques et vues dans Grist) par jour ou par mois, par heure et par page. Compteur commun à tous les widgets (`commun/visites.js`) : une table `Visites` et un formulaire publié (droit d'ajout seul), créés d'un clic ; rien qui identifie une personne (ni adresse, ni cookie) ; robots déclarés, navigateurs pilotés et pages restées moins de 3 secondes sans action non comptés. Facultatif : sans mise en route, rien ne change. Le formulaire technique créé porte un titre explicite (« Compteur de visites », à ne pas remplir).
- Onglet *Émargement* d'une réunion : Présent, Excusé ou Absent pour chaque personne attendue (participants et excusés, ou inscriptions confirmées à la séance), enregistré au clic dans la table `Presences` ; « Marquer présent » pour tous ; ajout d'une personne venue sans être prévue ; la table se crée depuis l'onglet si elle manque. Le compte rendu reprend l'émargement.
- README : la limite sur le responsable d'une action tenait compte d'avant les colonnes de lien ; corrigée.

## 2026-12-02 (passerelles entre outils)
- Passerelle vers grist-projet : une action décidée dans une réunion rattachée à un projet se reporte dans le plan d'action du projet (bouton « Reporter au plan d'action du projet », colonne `Action_projet` ajoutée au premier report) ; l'action affiche ensuite l'état suivi dans le projet.
- Passerelle depuis grist-management : les signalements escaladés et non résolus peuvent être proposés à l'ordre du jour (colonne latérale de l'ordre du jour).
- Colonnes de lien supplémentaires : `Reunions.Participants_fiches` et `Reunions.Excuses_fiches` (liste des fiches de l'annuaire).
- Rien ne change sans grist-projet ni grist-management dans le document.

## 2026-11-28 (ordre du jour participatif)
- Date limite des propositions de points (facultative, dans les informations de chaque réunion). Après la date, le formulaire « Proposer un point » est replié et Grist refuse les nouveaux points, sauf ceux de la personne qui anime. Le dernier point reçu est noté (`Cloture_points`) : un point antidaté est refusé aussi.
- Propositions sans compte Grist : table `Propositions_publiques` pour un questionnaire public, affichage à part (« Reçues par formulaire »), boutons Reprendre et Écarter, bouton « Copier le lien de proposition » (lien du questionnaire dans *Publication*). Alerte si un formulaire Grist est publié sur `Points`, qui laisserait n'importe qui inscrire un point à l'ordre du jour.
- Ordre du jour réservé à la personne qui anime (règles proposées, avec l'annuaire) : retenir, reporter, écarter, ordonner, reprendre une proposition publique, changer la date limite ou l'animation. Reconnaissance par l'adresse de `Personnes`, seulement si un seul nom correspond.
- Les informations d'une réunion n'envoient plus que les champs modifiés.
- Message de refus : l'outil affiche le motif probable de l'action refusée (Grist ne transmet pas le message des règles à un widget).
- Rien n'est retiré : les colonnes et la table sont ajoutées sur demande dans les documents existants ; un document installé à partir de cette version reçoit la date limite d'office.
- Vérifié dans Grist réel (document de test, *Voir en tant que* un agent et une animatrice) : propositions, refus de retenir ou d'ordonner, date limite et point antidaté refusés, passation de l'animation, propositions publiques recevables ou non selon la date et l'étape, reprise par le widget, texte HTML neutralisé.

## 2026-11-28 (fichier commun des données)
- `commun/donnees.js` mis à jour (identique dans grist-management, grist-reunion et grist-consultation) : sait remplacer les règles d'une version précédente d'un outil qui le demande et mettre à jour un attribut d'utilisateur. Rien ne change pour cet outil : ses règles restent reconnues comme avant.

## 2026-11-28 (fichier partagé des données)
- Fichier partagé `commun/donnees.js` mis à jour (identique dans grist-management, grist-reunion et grist-consultation) : il sait poser un attribut d'utilisateur (par exemple la fiche de la personne connectée) avec les règles d'accès proposées. Rien ne change pour cet outil.

## 2026-11-28 (statut de l'éditeur)
- Barre de l'éditeur : le statut affiche « Non enregistré » (au lieu de « Modifications non enregistrées »), plus court ; la barre ne passe plus sur deux lignes sur un écran étroit.

## 2026-11-27 (accès au document)
- Barre de l'éditeur : le nom du widget et son statut restent sur une ligne ; la barre ne change plus de hauteur quand le statut passe à « non enregistré ».
- Dans Grist, quand le widget ne peut pas lire le document (accès complet non accordé, ou compte sans droit de lecture), un message le dit et indique quoi faire, au lieu d'un outil vide ou d'un écran d'installation. Contrôle commun, dans `commun/barre.js`.

## 2026-11-27 (Réglages › Données)
- Nouvelle rubrique *Réglages › Données* (fichier partagé `commun/donnees.js`) : tables partagées avec les autres outils, état des règles d'accès, colonnes de lien.
- Règle d'accès proposée : `Points.Propose_par` et `Points.Propose_le` ne se modifient pas, sauf par les propriétaires. Posée à l'installation des tables ; bouton dans les documents existants. Aucune règle existante n'est modifiée.
- Colonnes de lien calculées, ajoutées sur demande : `Porteur_fiche`, `Responsable_fiche`, `Animation_fiche`, `Secretariat_fiche` (vers `Personnes`) et `Actions_reunion.Projet` (projet de la réunion). Le texte saisi est gardé.
- Vérifié dans Grist sur une copie de la démo espace-collaboratif : règle acceptée, liens calculés (y compris un nom écrit en majuscules), widget inchangé à l'usage.

## 2026-11-27 (barre commune de l'éditeur)
- Barre commune à tous les widgets (fichier partagé `commun/barre.js` et `commun/barre.css`) : nom du widget et statut à gauche, onglets Réglages, En-tête et pied, Aperçu, Publication au centre, Enregistrer à droite ; barre collante en haut de l'écran.
- L'outil n'a plus d'onglet à son nom : il s'utilise dans l'Aperçu, ouvert par défaut, avec l'en-tête et le pied de page (affichés une seule fois). Les rubriques propres à l'outil sont des sous-onglets de Réglages quand il y en a plusieurs.
- Liens et boutons « Réglages » ou « Configurer » de l'outil masqués : la barre suffit.
- Même lien, deux affichages : chaque vue Grist choisit, dans Publication, l'éditeur du widget ou la page d'usage (l'outil avec son en-tête et son pied, sans barre, avec un lien « Éditer le widget »). Le choix est une option de la vue Grist ; par défaut, l'éditeur s'affiche comme avant.
- Affichage de la vue : après « Appliquer à cette vue », un texte rappelle de cliquer sur Enregistrer en haut de la vue Grist pour garder le choix (vérifié dans Grist).

## 2026-11-27 (adresse refusée)
- Publication : une adresse de page contenant l'identifiant long du document est refusée avec un message qui explique quoi copier (Grist ignore la page dans ce cas).

## 2026-11-27 (barre stable)
- Barre de réglages : la place du bouton Enregistrer est réservée sur l'onglet de la vue, la barre ne saute plus d'un onglet à l'autre.

## 2026-11-27 (publication réservée)

### Ajouté

- Onglet Publication : section « Lien réservé aux personnes invitées » (collez l'adresse de la page Grist, le lien plein écran se construit, au choix en consultation seule ou avec saisie) et rappel de la différence entre page publique et lien réservé.

## 2026-11-27 (cohérence de la barre de réglages)

### Corrigé

- Le bouton Enregistrer est aligné sur la barre d'onglets, les onglets sont centrés et la pastille « Enregistré / Non enregistré » reste visible sur toutes les pages.

## 2026-11-26 (tables déjà présentes dans le document)

### Corrigé
- Si le document contient déjà une table du même nom que celles de l'outil (`Reunions`, `Points`, `Decisions`, `Actions_reunion`), créée à la main ou par un autre outil, le widget la croyait prête et n'ajoutait pas les colonnes qui lui manquent : les informations ne s'affichaient pas et les enregistrements échouaient, sans message. Le widget signale maintenant les colonnes manquantes et propose « Ajouter les colonnes manquantes ». L'installation complète aussi les tables déjà présentes. Rien n'est renommé ni supprimé.

### Ajouté
- Conseil affiché : si une de vos colonnes contient déjà l'information sous un autre nom, renommez-la dans Grist avec le nom attendu, ses données seront reprises.

## 2026-11-26 (style commun de configuration)

### Corrigé
- Configuration : sur l'onglet de l'outil, le style commun masquait par erreur tout champ dont l'identifiant finit par « -etat » (dans grist-projet : le filtre « État » de la banque et la liste « État » du formulaire de projet). Seul le badge « Enregistré » de la barre est maintenant masqué. Rien à refaire : rechargez la page.

## 2026-11-26 (réunion rattachée à un projet)

### Ajouté
- Si la table `Reunions` a une colonne `Projet` (référence à `Projets`, ajoutée par grist-projet) et que la table `Projets` existe, le formulaire d'une réunion propose « Projet lié » ; le compte rendu l'indique. Une colonne `Notes` éventuelle est proposée en saisie.
- Les réunions créées depuis l'onglet « Rendez-vous » d'un projet s'ouvrent ici comme les autres.

### Inchangé
- Sans ces colonnes, les formulaires et le compte rendu sont identiques à avant.

## 2026-11-26 (champs supplémentaires)

### Ajouté
- Champs supplémentaires des réunions (Configurer › Réglages) : texte court ou long, choix dans une liste, date ou nombre, obligatoires ou non. Chaque champ crée une colonne dans `Reunions` à l'enregistrement des réglages ; il apparaît dans le formulaire de la réunion et dans le compte rendu.

### Inchangé
- Sans champ supplémentaire, les formulaires et le compte rendu sont identiques à avant.

## 2026-11-26 (documentation)

### Corrigé
- README : la rubrique « Limites » affirmait qu'il n'y avait pas de page publique, alors que la page publique du compte rendu diffusé existe. Aucun changement de code.

## 2026-11-25 (mention de conception)

### Ajouté
- Mention discrète en pied de page, sur l'outil comme sur ses pages publiques : « Widget conçu par le Lab 17 bis, le laboratoire d'innovation publique de l'académie de Reims ».

## 2026-11-25 (aperçu réel)

### Amélioré
- Onglet « Aperçu » de la configuration : il montre maintenant l'outil de réunions elle-même, entre l'en-tête et le pied de page, au lieu d'un exemple fixe. Les réglages en cours de saisie, même non enregistrés, s'appliquent le temps de l'aperçu ; en quittant l'onglet, l'outil revient à ses réglages enregistrés.
- Dans l'aperçu, l'outil est réellement actif : ce que vous y faites s'applique au document. Un message le rappelle.

## 2026-11-25 (audit de sécurité)

### Sécurité
- Les liens venant des données ou des réglages sont vérifiés par le navigateur lui-même : une adresse déguisée (« java⇥script: » avec tabulation, retour à la ligne ou caractère de contrôle) n'est plus acceptée. Elle permettait, sur le portail, d'exécuter du script au clic depuis une adresse fabriquée.
- Politique de sécurité de contenu stricte : seuls les scripts du site, l'API Grist et les scripts de la page connus par leur empreinte peuvent s'exécuter. L'évaluation de texte (« unsafe-eval ») reste permise : l'API officielle de Grist en a besoin (sans elle, les widgets restaient bloqués sur « Chargement… » dans Grist le 25/11 au matin). Un script injecté (lien javascript:, attribut onerror…) est bloqué même si un filtre le laissait passer.
- Page publique : message clair si le document Grist est injoignable (au lieu de « Failed to fetch »).

## 2026-11-24 (durcissement)

### Sécurité
- Les pages ajoutent une politique de sécurité de contenu minimale (pas d'objets embarqués, pas de balise base).
- Les pages publiques n'acceptent plus qu'un lien de document Grist en https (http seulement pour localhost, en développement).

## 2026-11-24 (message de lecture publique)

### Corrigé
- Page publique : quand une table est masquée par les règles d'accès du document, le message nomme la table et explique la cause (erreur 403), au lieu de demander si le document est partagé. Comportement vérifié sur un vrai document Grist : une table refusée au public répond 403, une colonne refusée disparaît des lignes, les personnes connectées gardent leurs droits.

## 2026-11-24 (règles d'accès)

### Corrigé
- Page publique : une table ou une colonne masquée par les règles d'accès du document (par exemple les adresses de courriel) n'empêche plus d'afficher le reste de la page.

### Ajouté
- Documentation de la page publique (README) : réglages, ce qui est lu, ce qui reste caché, règles d'accès à poser.

## 2026-11-24 (page publique)

### Ajouté
- Page publique dédiée `public.html?doc=<lien du document Grist>` : prochaines réunions, réunions passées, filtre par instance, ordre du jour et compte rendu, en lecture seule.
- Ce qui est publié dépend de l'étape de la réunion : une réunion « En préparation » n'est jamais publiée ; l'ordre du jour apparaît dès l'étape suivante ; notes, décisions et actions seulement à la dernière étape (« Compte rendu diffusé »).
- Les participants et les excusés ne sont affichés que si la case correspondante est cochée dans l'onglet Publication.
- Module commun `commun/page-publique.js` pour les pages publiques dédiées.
- Module commun `commun/grist-public.js` (et `.css`) : lit le document par l'API REST de Grist, en lecture seule, sans compte.
- Onglet Publication : saisissez le lien du document Grist partagé en lecture publique, l'outil construit le lien de la page publique, à copier ou à ouvrir ; le lien est enregistré avec les réglages.
- Option `integre=1` : page sans en-tête ni pied propres, pour l'intégrer dans un autre site.

## 2026-11-24 (documentation)

### Modifié
- Documentation : l'outil de consultation s'appelle désormais `grist-consultation` (ancien nom `grist-decision`).

## 2026-11-24 (barre d'onglets permanente)

### Modifié
- Le widget s'ouvre désormais sur une barre d'onglets, comme le catalogue et le questionnaire : *Réunions*, puis les onglets de réglages, En-tête et pied, Aperçu, Publication. L'outil lui-même est le premier onglet.
- Le bouton « Configurer » laisse la place à la barre d'onglets ; les anciens liens et boutons « Réglages » restent actifs et ouvrent l'onglet Réglages.
- L'enregistrement des réglages reste dans la colonne de configuration existante : rien à migrer.

## 2026-11-24

### Ajouté
- Page de configuration unique, ouverte par le bouton « Configurer » (l'ancien lien « Réglages » en bas de page reste actif) : onglets Réglages, En-tête et pied, Aperçu, Publication.
- Onglet Aperçu : l'en-tête et le pied de page tels qu'ils seront affichés, avec les réglages en cours, même non enregistrés.
- Onglet Publication : explique que l'outil est réservé aux personnes connectées, comment inviter l'équipe, et donne l'adresse du widget à copier.
- Module commun `commun/configuration.js` et `commun/configuration.css`, partagé avec les autres widgets de la famille.

### Modifié
- Les réglages existants (listes de valeurs, durée par défaut, en-tête et pied) sont conservés tels quels et lus au même endroit : colonne `Config_reunion`.
- En mode démonstration, la page de configuration est visible mais n'enregistre rien.

## Versions antérieures

Voir l'historique des commits.
