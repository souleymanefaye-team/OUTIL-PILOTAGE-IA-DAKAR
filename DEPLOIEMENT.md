# Déploiement — liste de contrôle

1. **Toujours remplacer le projet entier** par le contenu du zip (et pas seulement quelques fichiers) : les fichiers dépendent les uns des autres
   (`functions/`, `src/`, `public/`, `migrations/`). Un fichier manquant dans `src/` fait échouer tout le déploiement.
2. Envoyer sur GitHub : `git add -A` → `git commit -m "..."` → `git push`. Attendre « Success » dans Cloudflare → Workers & Pages → Deployments.
3. Si de nouveaux fichiers existent dans `migrations/` : `npm run db:distante` (ou secrets GitHub pour le workflow).
4. Se connecter en administrateur → Paramètres → **Diagnostic** : tous les contrôles doivent être « OK ».
5. L'accueil est la « Vue d'ensemble » de `public/tableau-de-bord.html` (aucune dépendance externe hors police Inter et lecteur Excel à la demande).
   L'ancienne adresse `/accueil` redirige vers `/tableau-de-bord`.

Worker Cloudflare existant : le build déploie avec `npx wrangler deploy -c wrangler.worker.toml`.
`src/index.js` envoie `/api/login` au handler de connexion dédié, les autres `/api/*` au handler API commun et les chemins restants vers les assets statiques.
Après publication, `/api/version` doit répondre `2027-01-06`.

Fichiers indispensables : `functions/accueil.js`, `functions/api/*.js`, `src/{config,crypto,dipe,quantum,phares}.js`,
`public/{index,tableau-de-bord}.html`, `public/_routes.json`, `public/logo-ia-dakar.jpg`, `wrangler.toml`.
IEF de l'Académie : Dakar-Plateau, Grand Dakar, Almadies, Parcelles Assainies (`src/config.js`).

Migrations récentes : `0006_etab_district_commune.sql` (import Excel) et `0007_etab_statut.sql` (statut public / privé / communautaire). Paramètres › Diagnostic indique celles qui manquent.

Migration `0008_droits_audit.sql` : droits par utilisateur, mot de passe provisoire obligatoire à changer, dernière connexion, journal d'activité et options générales (domaine e-mail, longueur du mot de passe, durée de session, année par défaut). À appliquer avec `npm run db:distante` ; sans elle, la plateforme continue de fonctionner avec les droits des profils et affiche un avertissement dans Paramètres.

Migration `0009_modeles_invitation_verrou.sql` : modèles de droits, invitations par lien (page `/invitation.html`), verrouillage des comptes. Appliquer avec `npm run db:distante`.

Envoi des invitations par e-mail (facultatif) : créer un compte chez Resend, vérifier le domaine d'envoi, puis ajouter la variable secrète `RESEND_API_KEY`
dans Cloudflare Pages (Settings > Variables and secrets) et renseigner l'adresse d'expédition dans Paramètres > Sécurité et sauvegarde.
Sans cette configuration, le lien d'activation s'affiche à l'écran et l'administrateur le transmet lui-même.

Migration `0010_sessions_acces_notifs.sql` : sessions actives détaillées (appareil, IP, dernière activité), journal d'accès (connexions réussies et échouées, purgé après 90 jours) et suivi des notifications envoyées. À appliquer avec `npm run db:distante`.

Notifications automatiques : définir la variable secrète `CRON_SECRET` dans Cloudflare Pages, puis déployer le Worker du dossier `cron/`
(`cd cron && npx wrangler deploy && npx wrangler secret put CRON_SECRET`, en adaptant `SITE_URL` dans `cron/wrangler.toml`).
Les e-mails nécessitent aussi `RESEND_API_KEY` (voir plus haut). Paramètres > Notifications permet de prévisualiser et de lancer l'envoi à la main.

Migration `0011_double_authentification.sql` : double authentification TOTP (application d'authentification + codes de secours). À appliquer avec `npm run db:distante`.
Variable secrète facultative `MFA_KEY` (Cloudflare Pages) : chiffre en base les clés de double authentification (AES-GCM). À définir avant les premières activations ; si elle est perdue, les comptes concernés doivent être réinitialisés depuis Paramètres > Utilisateurs.
Restauration : Paramètres > Sécurité et sauvegarde. Une sauvegarde de sécurité de l'état actuel est téléchargée automatiquement avant toute modification ; la restauration se fait par lots et peut être relancée sans doublons.

Contrôle rapide après déploiement : ouvrir `https://<votre-site>/api/version`. La réponse doit être `{"version":"2026-12-31"}`.
Si elle indique « Route API inconnue » ou une erreur 404, le dossier `functions/` (et `src/`) du dépôt n'est pas à jour ou le déploiement des Functions a échoué : consulter le journal de build dans Cloudflare Pages.

Vérifier que le dépôt correspond bien au zip : `npm run verifier` (compare chaque fichier de `functions/`, `src/`, `public/` et `migrations/` à `MANIFEST.json`).
Si le bandeau « Le serveur déployé ne correspond pas à l'interface » persiste : 1) `npm run verifier` ; 2) Cloudflare > Workers & Pages > projet > Deployments : le dernier déploiement doit être « Success » et provenir du dernier commit (onglet Functions visible) ; 3) ouvrir `/api/version` ; 4) Paramètres > Diagnostic > « Tester les routes de l'API ».

Migration `0012_etab_code.sql` : code des structures du préscolaire (DIPE). Importer > rubrique « DIPE » : colonnes CODE, IEF, ETABLISSEMENT, STATUT (public, privé ou communautaire) et TYPE (EM, CTP ou CPE).
Cloisonnement : un agent ou un inspecteur d'IEF ne reçoit que les structures DIPE de son IEF (filtrage côté serveur). L'administrateur, l'Inspection d'Académie, les planificateurs et le chargé de bureau DIPE voient toutes les structures.
Version 2027-01-01 : après déploiement, `/api/version` doit répondre `2027-01-01` et la liste des fonctions doit contenir `dipe-registre`.

Version 2027-01-02 : menu « Recrutement CI » (Phase 1 et Phase 2). Aucune migration ni dépendance supplémentaire : les fiches sont stockées dans la table existante `fiches` (r = 'ci'). Droits : `w:ci` / `v:ci`, profil « Chargé de bureau — Recrutement CI » (`b:ci`). API : `/api/ci`. Après déploiement, `/api/version` doit répondre `2027-01-02` et lister `recrutement-ci`.

Version 2027-01-03 : page « Bilan global » du Recrutement CI (phase 1 + phase 2, `#/ci/bilan`). Le tableau des 4 IEF n'est visible que par l'administrateur, l'Inspection d'Académie, les planificateurs et le chargé de bureau du Recrutement CI (`b:ci`, ou droit `w:ci` / `v:ci` hors IEF) ; un agent ou un inspecteur d'IEF ne reçoit que les données de son IEF (filtrage côté serveur). L'objectif planifié n'est saisi qu'en phase 1. Aucune migration.

Version 2027-01-04 : section « Évaluations » (menu latéral) : Pré-test et Post-test (Lecture, Mathématiques) ; 1ère, 2ème et 3ème évaluation (Langue et communication, Mathématiques, IST). Une page par évaluation : tableaux récapitulatifs des 4 IEF (par discipline, filtrables par statut), fiche de saisie par IEF, export CSV détaillé et PDF. API : `/api/ev`. Droits : `w:ev` / `v:ev`, profil « Chargé de bureau — Évaluations » (`b:ev`). Même cloisonnement que le Recrutement CI. Aucune migration : fiches stockées dans la table `fiches` (r = 'ev').

Version 2027-01-05 : page « Effectif et groupe pédagogique » (`#/gp`), sous « Élémentaire » dans le menu, avec le sous-titre « École publique uniquement » (pièce périodique n°4). Par IEF : liste des écoles élémentaires publiques (code administratif, langue nationale, directeur, téléphone, groupes pédagogiques et effectifs de CI à CM2), import du fichier Excel de la pièce n°4, tableau de synthèse des 4 IEF et tableau global de l'Académie. API : `/api/gp`. Droits de la rubrique Élémentaire (`b:elem`, `w:elem`, `v:elem`) ; même cloisonnement que le Recrutement CI. Aucune migration : fiches stockées dans la table `fiches` (r = 'gp').

Menu latéral (interface seule, version inchangée 2027-01-05) : groupes repliables mémorisés, favoris (étoile), mode réduit (icônes), recherche avec surlignage, navigation au clavier, fil d'Ariane. Aucune modification du serveur ni de la base.

Comptes de test : `npm run comptes-test -- ["MotDePasse"] [--local] [--avec-agents]` crée (ou réinitialise) test.ia@education.sn (Inspection d'Académie) et un inspecteur par IEF (test.plateau, test.granddakar, test.parcelles, test.almadies @education.sn) ; mot de passe par défaut Test#Dakar2027. Sans accès à la ligne de commande, exécuter `comptes-test.sql` dans la console D1. À supprimer ou désactiver avant la mise en service réelle.

Vue d'ensemble (interface seule, version inchangée 2027-01-05) : effectifs d'élèves et d'enseignants, établissements publics / privés / communautaires, totaux par section, état de la collecte, suivi des pièces périodiques (n°1, 2, 4, 5, 7 et évaluations), PDF officiel complété. Aucune modification du serveur ni de la base.

Vue d'ensemble : filtre par IEF (indicateurs, totaux par section, statuts, état de la collecte, pièces périodiques, alertes PHARES, exports PDF et Excel). Interface seule, version 2027-01-05.

Vue d'ensemble : comparaison graphique entre les IEF (élèves par section, enseignants, établissements par statut, complétude et pièces périodiques), incluse dans le PDF officiel. Interface seule, version 2027-01-05.

Vue d'ensemble : bascule Barres / Circulaire pour la comparaison entre IEF (choix mémorisé, repris dans le PDF). Interface seule, version 2027-01-05.

Vue d'ensemble : année scolaire sélectionnable sur la page, comparaison par année, export des graphiques en PNG/SVG, tri des légendes, données brutes sous chaque graphique, masquage d'IEF, camembert classique en plus de l'anneau. Interface seule, version 2027-01-05.

Vue d'ensemble réorganisée en 6 sections numérotées (indicateurs, effectifs, établissements, collecte, pièces périodiques, alertes PHARES) avec navigation rapide, titres explicites pour chaque tableau et graphiques placés à côté du tableau correspondant ; PDF officiel aligné sur le même plan. Interface seule, version 2027-01-05.

Barre de navigation de la Vue d'ensemble personnalisable : style (pilules, plein, souligné, discret), couleur d'accent, fond, taille, alignement, angles, numéros, icônes, barre fixe ou non ; choix mémorisés ; section active surlignée au défilement. Interface seule, version 2027-01-05.

Version 2027-01-06 : style de la barre de navigation de la Vue d'ensemble enregistré pour tous les utilisateurs (paramètre `nav_style`, aucune migration), bouton « Personnaliser » réservé à l'administrateur, 9 thèmes prêts à l'emploi. Déployer le serveur ET l'interface : `functions/api/[[path]].js` et `public/tableau-de-bord.html`.
