// Crée (ou réinitialise) des comptes de TEST : 1 Inspection d'Académie et 1 inspecteur par IEF (+ 1 agent par IEF avec --avec-agents).
// Usage : npm run comptes-test -- ["MotDePasse"] [--local] [--avec-agents]
// Mot de passe par défaut : Test#Dakar2027. À SUPPRIMER OU DÉSACTIVER avant la mise en service réelle.
import { pbkdf2Sync, randomBytes } from "node:crypto";
import { writeFileSync, unlinkSync } from "node:fs";
import { execFileSync } from "node:child_process";
const args = process.argv.slice(2), local = args.includes("--local"), agents = args.includes("--avec-agents");
const pw = args.find(a => !a.startsWith("--")) || "Test#Dakar2027";
if (pw.length < 8) { console.error("Mot de passe : 8 caractères minimum"); process.exit(1); }
const IEF = [["plateau", "Dakar-Plateau"], ["granddakar", "Grand Dakar"], ["parcelles", "Parcelles Assainies"], ["almadies", "Almadies"]];
const comptes = [["test.ia@education.sn", "ia", "Test", "Inspection d'Académie"]];
for (const [k, n] of IEF) comptes.push([`test.${k}@education.sn`, `i:${n}`, "Test", `Inspecteur ${n}`]);
if (agents) for (const [k, n] of IEF) comptes.push([`test.agent${k}@education.sn`, `a:${n}`, "Test", `Agent ${n}`]);
const q = s => String(s).replace(/'/g, "''"), it = 100000;
const hash = () => { const salt = randomBytes(16); return `pbkdf2$${it}$${salt.toString("base64")}$${pbkdf2Sync(pw, salt, it, 32, "sha256").toString("base64")}`; };
const sql = comptes.map(([e, p, pr, nm]) => `INSERT INTO users(email, profil, hash, actif, created, prenom, nom, droits, must_change, etat, echecs, verrou_jusqua) VALUES('${q(e)}', '${q(p)}', '${hash()}', 1, ${Date.now()}, '${q(pr)}', '${q(nm)}', '[]', 0, 'actif', 0, 0) ON CONFLICT(email) DO UPDATE SET profil = excluded.profil, hash = excluded.hash, actif = 1, prenom = excluded.prenom, nom = excluded.nom, must_change = 0, etat = 'actif', echecs = 0, verrou_jusqua = 0;`).join("\n");
writeFileSync("tmp-comptes-test.sql", sql);
try { execFileSync("npx", ["wrangler", "d1", "execute", "ia-dakar", local ? "--local" : "--remote", "--file=tmp-comptes-test.sql"], { stdio: "inherit", shell: process.platform === "win32" }); }
finally { unlinkSync("tmp-comptes-test.sql"); }
console.log("\nComptes de test prêts (mot de passe : " + pw + ") :");
for (const [e, p] of comptes) console.log("  " + e.padEnd(36) + p);
