-- Import des établissements : district et commune
ALTER TABLE etab ADD COLUMN district TEXT;
ALTER TABLE etab ADD COLUMN commune TEXT;
