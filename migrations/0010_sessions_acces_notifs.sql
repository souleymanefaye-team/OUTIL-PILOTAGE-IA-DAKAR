-- Sessions actives détaillées, journal d'accès (connexions réussies et échouées), suivi des notifications envoyées
ALTER TABLE sessions ADD COLUMN created INTEGER;
ALTER TABLE sessions ADD COLUMN last_seen INTEGER;
ALTER TABLE sessions ADD COLUMN ip TEXT;
ALTER TABLE sessions ADD COLUMN ua TEXT;
CREATE TABLE acces (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  ts INTEGER NOT NULL,
  email TEXT NOT NULL,
  ok INTEGER NOT NULL,
  motif TEXT NOT NULL DEFAULT '',
  ip TEXT NOT NULL DEFAULT '',
  ua TEXT NOT NULL DEFAULT ''
);
CREATE INDEX idx_acces_ts ON acces(ts);
CREATE TABLE notifs (cle TEXT PRIMARY KEY, ts INTEGER NOT NULL, cible TEXT NOT NULL DEFAULT '');
