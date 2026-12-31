-- Code des établissements (registre DIPE : code, IEF, établissement, statut, type EM / CTP / CPE)
ALTER TABLE etab ADD COLUMN code TEXT;
CREATE INDEX idx_etab_code ON etab(r, code);
