wrangler d1 execute ia-dakar --remote --file migrations/0006_etab_district_commune.sql
wrangler d1 execute ia-dakar --remote --file migrations/0007_modeles_droits.sql
wrangler d1 execute ia-dakar --remote --file migrations/0008_sessions_acces_notifs.sql
wrangler d1 execute ia-dakar --remote --file migrations/0009_settings.sql
wrangler d1 execute ia-dakar --remote --file migrations/0010_users_droits_mfa.sql
npm run deploy
