# Plateforme de pilotage et suivi – IA de Dakar (Cloudflare + GitHub + VS Code)

**Tout est chez Cloudflare** : le site (**Pages**), l'API (**Pages Functions**, dossier `functions/`) et la base de données (**D1**, SQLite). Le code vit sur **GitHub** ; chaque `git push` redéploie le site. Aucun serveur à gérer, aucune carte bancaire requise (offres gratuites à cette échelle).

```
public/             le site (index.html)
functions/api/      l'API : connexion, droits, données, comptes
src/                configuration partagée (IEF, communes, champs) et hachage des mots de passe
migrations/         structure de la base D1
scripts/            création du premier administrateur
wrangler.toml       liaison du site à la base D1
.github/workflows/  migrations automatiques (facultatif)
```
**À installer** : VS Code, Node.js (LTS), Git. **Comptes** : GitHub, Cloudflare (gratuit).

## 1. Préparer la base (VS Code → Terminal → Nouveau terminal)
Ouvrir le dossier du projet (Fichier → Ouvrir le dossier), puis :
```
npm install
npx wrangler login
npx wrangler d1 create ia-dakar
```
La dernière commande affiche un `database_id` : le copier dans `wrangler.toml` à la place de `REMPLACER-PAR-LID-DE-LA-BASE`. Puis créer les tables :
```
npm run db:distante
```

## 2. Créer le premier administrateur
```
npm run admin -- "votre.adresse@exemple.com" "UnMotDePasseSolide"
```
(Mettre les deux valeurs entre guillemets. Le mot de passe fait 8 caractères minimum.)

## 3. Tester en local (facultatif)
```
npm run db:locale
npm run admin -- "test@exemple.com" "MotDePasse1" --local
npm run dev
```
Ouvrir http://localhost:8788.

## 4. GitHub
Dans VS Code : **Contrôle de code source → Initialiser le dépôt → Valider → Publier sur GitHub** (choisir **dépôt privé**). Ou :
```
git init && git add . && git commit -m "version initiale" && git branch -M main
git remote add origin https://github.com/VOTRE-COMPTE/ia-dakar-pilotage.git && git push -u origin main
```

## 5. Cloudflare Pages
1. https://dash.cloudflare.com → **Workers & Pages → Create → Pages → Connect to Git** → autoriser GitHub → choisir le dépôt.
2. **Framework preset : None** · **Build command : (vide)** · **Build output directory : `public`** → **Save and Deploy**.
3. Le site est en ligne sur `https://<nom>.pages.dev` ; connectez-vous avec l'administrateur de l'étape 2.
4. Si la connexion répond « binding DB manquant » : projet Pages → **Settings → Bindings → Add → D1 database** → variable `DB`, base `ia-dakar` → enregistrer, puis relancer un déploiement (Deployments → Retry).
5. Nom de domaine personnalisé : onglet **Custom domains** du projet.

## Rubriques
| Rubrique (profil `b:`) | Contenu |
|---|---|
| DIPE (`b:dipe`) | Petite enfance, par commune |
| Élémentaire (`b:elem`) | Écoles, avec CFEE |
| **Moyen** (`b:cf`) | **Collèges uniquement, de la 6e à la 3e**, avec BFEM |
| **Moyen Secondaire** (`b:sec`) | **Lycées uniquement** : lycées à **cycle long** (6e à la Terminale) et à **cycle court** (2nde à la Terminale), avec baccalauréat. Le type se choisit à l'enregistrement du lycée dans le registre ; un filtre « Type de lycée » permet de les séparer |
| Daara / EBJA (`b:daara`) | Daaras modernes et centres EBJA, par commune |

## 6. Profils et droits (gérés par l'administrateur)
Tuile **Administration** de l'accueil : l'administrateur crée les comptes, **fixe les mots de passe** (aucun utilisateur ne peut s'inscrire ni créer de compte), attribue le profil, désactive, réactive ou supprime un compte.

| Profil | Rôle | Droits |
|---|---|---|
| `admin` | Administrateur | Tous les droits + gestion des comptes |
| `ia` | Inspection d'Académie | Consultation de tout, pilotage, calendrier de collecte |
| `pl` | Planificateur | Idem `ia` |
| `i:<IEF>` | Inspecteur de l'IEF | Saisie, **validation**, suppression, registre des établissements de son IEF |
| `a:<IEF>` | Agent de l'IEF | Saisie et modification (fiches non validées) pour son IEF |
| `b:<rubrique>` | Chargé de bureau | Saisie, validation, suppression, registre de sa rubrique, pour toutes les IEF |

Circuit : l'agent saisit (« Saisi ») → l'inspecteur ou le chargé de bureau **valide** (« Validé », verrouillée pour les agents). L'administrateur ne peut pas modifier son propre profil ni sa propre activation (créer un second administrateur).

## 7. Exploitation
- **Mise à jour du site** : modifier dans VS Code → valider → synchroniser (push) : Cloudflare redéploie seul.
- **Évolution de la base** : ajouter un fichier `migrations/0002_….sql` puis `npm run db:distante`, ou automatiquement via GitHub (secrets `CLOUDFLARE_API_TOKEN` et `CLOUDFLARE_ACCOUNT_ID`, jeton avec la permission « D1 : Edit »).
- **Sauvegarde** : `npm run sauvegarde` (fichier `sauvegarde.sql`, non versionné). Cloudflare D1 propose aussi la restauration à un instant donné (Time Travel).
- **Si vous modifiez les rubriques ou champs** dans `public/index.html`, mettez à jour `src/config.js` (même liste) : l'API refuse les données absentes de cette liste.

## Sécurité et limites
- Mots de passe hachés (PBKDF2-SHA256), sessions de 12 h en cookie `HttpOnly`/`Secure`/`SameSite=Strict`, blocage après 10 échecs de connexion, droits et validations vérifiés **côté serveur**. Tout compte autorisé peut lire l'ensemble des données ; seule l'écriture dépend du profil.
- Dépôt GitHub **privé** recommandé. Aucun secret n'est stocké dans le dépôt.
- Si la connexion renvoie l'erreur **1102** (dépassement du temps de calcul de l'offre gratuite lors du hachage du mot de passe), passer à l'offre Workers payante (environ 5 $/mois) : le reste de l'application fonctionne dans l'offre gratuite.

## Page de connexion
- Deux panneaux : à gauche (vert), en haut au centre « République du Sénégal », le drapeau, la devise, « Ministère de l'Éducation nationale du Sénégal » et « Inspection d'Académie de Dakar » ; au milieu « Outil de suivi et collecte IA Dakar – Plateforme de pilotage » ; en bas l'heure et la date du jour (fuseau de Dakar). À droite, le formulaire de connexion.
- Identifiant : **e-mail ou nom d'utilisateur** (au choix de l'administrateur à la création du compte). **Se souvenir de moi** : session de 30 jours au lieu de 12 heures.
- Pas de « mot de passe oublié », de connexion Google ni d'inscription : les comptes et mots de passe sont gérés uniquement par l'administrateur (écran Administration).
- Une fois connecté, le drapeau figure dans l'en-tête et la date/heure reste affichée en bas de l'écran.

## Interface de l'application
- **En-tête à deux barres** : mentions officielles et drapeau, année scolaire (pour tout le site), date du jour, « Portail institutionnel » ; puis le nom « IA Dakar – Pilotage & suivi », la navigation, l'utilisateur connecté avec son profil et « Déconnexion ».
- **Onglets** : *Vue d'ensemble* (tableau de bord à tuiles), *Établissements* (liste des écoles, collèges et lycées avec l'état de leur fiche), *Synthèse DIPE*, *Importer*, *Rapports & Exports*, et le menu *Outils* (pilotage et calendrier de collecte, mode démonstration, administration des comptes pour l'administrateur).
- **Exporter Excel .xlsx** : classeur avec une feuille d'indicateurs et une feuille par rubrique (la bibliothèque SheetJS est chargée depuis cdnjs au moment de l'export ; connexion internet requise).
- **Générer PDF officiel** : rapport imprimable (effectifs, indicateurs clés, suivi de collecte, signature) ; dans la fenêtre d'impression, choisir « Enregistrer au format PDF ».
- **Importer** : liste d'établissements (noms, un par ligne ou fichier .csv/.txt) et fiches de collecte (CSV au format exporté par la plateforme ; modèle téléchargeable). Les droits du profil s'appliquent à chaque ligne ; les lignes refusées sont listées avec la raison.
