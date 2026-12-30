-- Modèles de droits réutilisables, invitation par lien, verrouillage des comptes
CREATE TABLE modeles (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  nom TEXT NOT NULL COLLATE NOCASE UNIQUE,
  description TEXT NOT NULL DEFAULT '',
  droits TEXT NOT NULL DEFAULT '[]',
  created INTEGER NOT NULL
);
ALTER TABLE users ADD COLUMN modele_id INTEGER;
ALTER TABLE users ADD COLUMN invite_hash TEXT;
ALTER TABLE users ADD COLUMN invite_exp INTEGER;
ALTER TABLE users ADD COLUMN etat TEXT NOT NULL DEFAULT 'actif';
ALTER TABLE users ADD COLUMN echecs INTEGER NOT NULL DEFAULT 0;
ALTER TABLE users ADD COLUMN verrou_jusqua INTEGER NOT NULL DEFAULT 0;
CREATE INDEX idx_users_invite ON users(invite_hash);
