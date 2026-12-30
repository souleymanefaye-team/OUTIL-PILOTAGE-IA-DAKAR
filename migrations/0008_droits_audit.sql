-- Droits supplémentaires par utilisateur, changement de mot de passe obligatoire, dernière connexion, journal d'activité
ALTER TABLE users ADD COLUMN droits TEXT NOT NULL DEFAULT '[]';
ALTER TABLE users ADD COLUMN must_change INTEGER NOT NULL DEFAULT 0;
ALTER TABLE users ADD COLUMN last_login INTEGER;
CREATE TABLE audit (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  ts INTEGER NOT NULL,
  actor TEXT NOT NULL,
  action TEXT NOT NULL,
  cible TEXT NOT NULL DEFAULT '',
  detail TEXT NOT NULL DEFAULT ''
);
CREATE INDEX idx_audit_ts ON audit(ts);
CREATE TABLE settings (k TEXT PRIMARY KEY, v TEXT NOT NULL);
