# Déploiement — liste de contrôle

1. **Toujours remplacer le projet entier** par le contenu du zip (et pas seulement quelques fichiers) : les fichiers dépendent les uns des autres
   (`functions/`, `src/`, `public/`, `migrations/`). Un fichier manquant dans `src/` fait échouer tout le déploiement.
2. Envoyer sur GitHub : `git add -A` → `git commit -m "..."` → `git push`. Attendre « Success » dans Cloudflare → Workers & Pages → Deployments.
3. Si de nouveaux fichiers existent dans `migrations/` : `npm run db:distante` (ou secrets GitHub pour le workflow).
4. Se connecter en administrateur → Paramètres → **Diagnostic** : tous les contrôles doivent être « OK ».
5. L'accueil est la « Vue d'ensemble » de `public/tableau-de-bord.html` (aucune dépendance externe hors police Inter et lecteur Excel à la demande).
   L'ancienne adresse `/accueil` redirige vers `/tableau-de-bord`.

Fichiers indispensables : `functions/accueil.js`, `functions/api/*.js`, `src/{config,crypto,dipe,quantum,phares}.js`,
`public/{index,tableau-de-bord}.html`, `public/_routes.json`, `public/logo-ia-dakar.jpg`, `wrangler.toml`.
IEF de l'Académie : Dakar-Plateau, Grand Dakar, Almadies, Parcelles Assainies (`src/config.js`).

Migrations récentes : `0006_etab_district_commune.sql` (import Excel) et `0007_etab_statut.sql` (statut public / privé / communautaire). Paramètres › Diagnostic indique celles qui manquent.

Migration `0008_droits_audit.sql` : droits par utilisateur, mot de passe provisoire obligatoire à changer, dernière connexion, journal d'activité et options générales (domaine e-mail, longueur du mot de passe, durée de session, année par défaut). À appliquer avec `npm run db:distante` ; sans elle, la plateforme continue de fonctionner avec les droits des profils et affiche un avertissement dans Paramètres.

Migration `0009_modeles_invitation_verrou.sql` : modèles de droits, invitations par lien (page `/invitation.html`), verrouillage des comptes. Appliquer avec `npm run db:distante`.

Envoi des invitations par e-mail (facultatif) : créer un compte chez Resend, vérifier le domaine d'envoi, puis ajouter la variable secrète `RESEND_API_KEY`
dans Cloudflare Pages (Settings > Variables and secrets) et renseigner l'adresse d'expédition dans Paramètres > Sécurité et sauvegarde.
Sans cette configuration, le lien d'activation s'affiche à l'écran et l'administrateur le transmet lui-même.
