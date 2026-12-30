// Compare le dépôt local au contenu du zip livré (MANIFEST.json) : fichiers manquants ou différents.
// Usage : node scripts/verifier-depot.mjs
import { readFileSync, existsSync } from "node:fs";
import { createHash } from "node:crypto";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
const racine = join(dirname(fileURLToPath(import.meta.url)), "..");
const TEXTE = /\.(js|mjs|html|json|sql|toml|md|yml|css)$/i;
const empreinte = f => { let b = readFileSync(f); if (TEXTE.test(f)) b = Buffer.from(b.toString("utf8").replace(/\r\n/g, "\n")); return createHash("sha256").update(b).digest("hex"); };
if (!existsSync(join(racine, "MANIFEST.json"))) { console.error("MANIFEST.json introuvable à la racine du dépôt : copiez-le depuis le zip."); process.exit(2); }
const m = JSON.parse(readFileSync(join(racine, "MANIFEST.json"), "utf8")); let ko = 0;
for (const [f, h] of Object.entries(m.fichiers)) {
  const p = join(racine, f);
  if (!existsSync(p)) { console.log("MANQUANT   " + f); ko++; continue; }
  if (empreinte(p) !== h) { console.log("DIFFÉRENT  " + f); ko++; }
}
console.log(ko ? "\n" + ko + " fichier(s) à remplacer par ceux du zip (version " + m.version + "), puis git add -A, git commit, git push." : "Dépôt conforme au zip (version " + m.version + ", " + Object.keys(m.fichiers).length + " fichiers).");
process.exit(ko ? 1 : 0);
