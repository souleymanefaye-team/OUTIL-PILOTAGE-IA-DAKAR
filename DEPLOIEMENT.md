# Déploiement — liste de contrôle

1. **Toujours remplacer le projet entier** par le contenu du zip (et pas seulement quelques fichiers) : les fichiers dépendent les uns des autres
   (`functions/`, `src/`, `public/`, `migrations/`). Un fichier manquant dans `src/` fait échouer tout le déploiement.
2. Envoyer sur GitHub : `git add -A` → `git commit -m "..."` → `git push`. Attendre « Success » dans Cloudflare → Workers & Pages → Deployments.
3. Si de nouveaux fichiers existent dans `migrations/` : `npm run db:distante` (ou secrets GitHub pour le workflow).
4. Se connecter en administrateur → Paramètres → **Diagnostic** : tous les contrôles doivent être « OK ».
5. Si la nouvelle vue d'accueil est indisponible (réseau bloquant les CDN, erreur D1, fichier manquant), le site affiche automatiquement
   la vue de secours : `https://<site>/tableau-de-bord?legacy=1`.

Fichiers indispensables : `functions/accueil.js`, `functions/api/*.js`, `src/{config,crypto,dipe,session,dashboard}.js`,
`public/{index,tableau-de-bord}.html`, `public/_routes.json`, `public/logo-ia-dakar.jpg`, `wrangler.toml`.

`src/quantum.js` est aussi indispensable (Quantum horaire). Aucune migration supplémentaire n'est nécessaire pour cette rubrique.

`src/phares.js` est également indispensable (PHARES). Aucune migration supplémentaire n'est nécessaire.
