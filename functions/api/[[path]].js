// API de la plateforme (Cloudflare Pages Functions + base D1). Authentification, droits et validation côté serveur.
import C from "../../src/config.js";
import { KEYS as DK, dipeCheck } from "../../src/dipe.js";
import { INTS as QI, HOURS as QH, TEXTS as QT, TRIM } from "../../src/quantum.js";
import { NKEYS as PN, PKEYS as PP, TEXTS as PT, TRIM as PTRIM, NIVEAUX as PNIV, pharesCheck } from "../../src/phares.js";
import { hashPw, checkPw, token, sha256 } from "../../src/crypto.js";
import { newSecret, totpCheck, otpauth, newRecoveryCodes, hashCode, sealSecret, openSecret } from "../../src/totp.js";

const J = (o, s = 200, h = {}) => new Response(JSON.stringify(o), { status: s, headers: { "Content-Type": "application/json", "Cache-Control": "no-store", ...h } });
const E = (s, m) => J({ error: m }, s);
const now = () => Date.now(), RUB = [...Object.keys(C.F), "qh", "ph", "ci", "ev"];
// Les sessions peuvent stocker leur expiration en millisecondes (login actuel) ou en secondes (ancien cookie) :
// on normalise toujours la comparaison.
const expMs = e => (+e || 0) < 1e11 ? (+e || 0) * 1000 : (+e || 0);
const okProfil = p => ["admin", "ia", "pl"].includes(p) || (typeof p === "string" && ((p.startsWith("b:") && RUB.includes(p.slice(2))) || (/^[ia]:/.test(p) && C.IEF.includes(p.slice(2)))));
const txt = v => String(v == null ? "" : v).trim().slice(0, 80);
const STATUTS = ["public", "prive", "communautaire"];
const MIG12 = "Migration 0012 non appliquée sur la base D1 (colonne code des établissements).";
const CODE_RE = /^[A-Za-z0-9][A-Za-z0-9._\/-]{0,29}$/;
const etIdD = (ief, code) => ["dipe", C.IEF.indexOf(ief), C.hs(String(code).toUpperCase())].join("_");
// Cloisonnement : un agent ou un inspecteur d'IEF (a: / i:) ne reçoit que les structures DIPE de son IEF.
const scopedIef = u => { const m = /^[ia]:(.+)$/.exec(u.profil); return m ? m[1] : null; };
const adm = u => u.profil === "admin";
// Droits supplémentaires par utilisateur (migration 0008) : "w:<rubrique>" saisir, "v:<rubrique>" valider/supprimer, "cal" calendrier.
// Un compte rattaché à une IEF (a: / i:) n'exerce ses droits supplémentaires que dans son IEF ; les autres, dans toute l'Académie.
const DR_R = [...Object.keys(C.F), "qh", "ph", "ci", "ev"];
const DROITS = [...DR_R.flatMap(r => ["w:" + r, "v:" + r]), "cal"];
const okDroits = d => Array.isArray(d) && d.length <= 40 && d.every(x => DROITS.includes(x));
const hasDr = (u, c) => Array.isArray(u.dr) && u.dr.includes(c);
const hasR = (u, r) => hasDr(u, "w:" + r) || hasDr(u, "v:" + r);
const seeAllDipe = u => ["admin", "ia", "pl", "b:dipe"].includes(u.profil) || (!scopedIef(u) && hasR(u, "dipe"));
const canSeeEtab = (u, r, ief) => r !== "dipe" || seeAllDipe(u) || scopedIef(u) === ief;
const canSeeEtabId = (u, id) => { const m = /^dipe_(\d+)_/.exec(String(id)); return !m || seeAllDipe(u) || C.IEF[+m[1]] === scopedIef(u); };
const inScope = (u, i) => { const m = /^[ia]:(.+)$/.exec(u.profil); return !m || m[1] === i; };
const vr = (u, r, i) => adm(u) || u.profil === "i:" + i || u.profil === "b:" + r || (hasDr(u, "v:" + r) && inScope(u, i));        // valide, supprime, gère le registre
const wr = (u, r, i) => vr(u, r, i) || u.profil === "a:" + i || (hasDr(u, "w:" + r) && inScope(u, i));                             // saisit
const planif = u => ["admin", "ia", "pl"].includes(u.profil) || hasDr(u, "cal");
const DEF = { mail_domain: C.MAIL_DOMAIN, annee_defaut: "", session_h: 8, remember_j: 30, pw_min: 10, nom_ia: "Inspection d'Académie de Dakar", lock_on: 1, lock_max: 5, lock_min: 15, invite_h: 72, mail_from: "", backup_derniere: "", notif_on: 1, relance_jours: "7,3,1", notif_admin: 1, notif_derniere: "", mfa_obligatoire: 0, nav_style: "" };
let SETC = null;
async function getSetC(db) { if (SETC && Date.now() - SETC.t < 30000) return SETC.v; const v = await getSet(db); SETC = { t: Date.now(), v }; return v; }
const mailRe = d => new RegExp("^[a-z0-9]+([._-][a-z0-9]+)*@" + String(d).replace(/\./g, "\\.") + "$");
async function getSet(db) { const o = { ...DEF }; try { const { results } = await db.prepare("SELECT k, v FROM settings").all(); for (const r of results) if (r.k in DEF) o[r.k] = typeof DEF[r.k] === "number" ? +r.v : r.v; } catch (e) { /* migration 0008 non appliquée : valeurs par défaut */ } return o; }
const NAV_ENUM = { st: ["pills", "underline", "solid", "minimal"], bg: ["white", "tint", "dark", "transparent"], sz: ["s", "m", "l"], al: ["left", "center", "between"], rd: ["sm", "md", "full"] };
const navStyleOk = v => {
  if (v === "") return true; if (typeof v !== "string" || v.length > 400) return false;
  let o; try { o = JSON.parse(v); } catch (e) { return false; }
  if (!o || typeof o !== "object" || Array.isArray(o)) return false;
  const ks = Object.keys(o); if (!ks.length || ks.some(k => ![...Object.keys(NAV_ENUM), "ac", "num", "ic", "stick", "th"].includes(k))) return false;
  for (const k of Object.keys(NAV_ENUM)) if (k in o && !NAV_ENUM[k].includes(o[k])) return false;
  if ("ac" in o && !(typeof o.ac === "string" && /^#[0-9a-fA-F]{6}$/.test(o.ac))) return false;
  for (const k of ["num", "ic", "stick"]) if (k in o && typeof o[k] !== "boolean") return false;
  if ("th" in o && !(typeof o.th === "string" && /^[a-z0-9-]{1,30}$/.test(o.th))) return false;
  return true;
};
const SETCHK = { nav_style: navStyleOk, mail_domain: v => /^[a-z0-9]+([.-][a-z0-9]+)*\.[a-z]{2,}$/.test(v), annee_defaut: v => v === "" || /^\d{4}-\d{4}$/.test(v), session_h: v => Number.isInteger(+v) && +v >= 1 && +v <= 24, remember_j: v => Number.isInteger(+v) && +v >= 1 && +v <= 90, pw_min: v => Number.isInteger(+v) && +v >= 8 && +v <= 32, nom_ia: v => typeof v === "string" && v.trim().length >= 3 && v.length <= 80, lock_on: v => +v === 0 || +v === 1, lock_max: v => Number.isInteger(+v) && +v >= 3 && +v <= 20, lock_min: v => Number.isInteger(+v) && +v >= 0 && +v <= 1440, invite_h: v => Number.isInteger(+v) && +v >= 1 && +v <= 720, mfa_obligatoire: v => [0, 1, 2].includes(+v), notif_on: v => +v === 0 || +v === 1, notif_admin: v => +v === 0 || +v === 1, relance_jours: v => /^\d{1,2}(,\d{1,2}){0,5}$/.test(String(v).replace(/\s/g, "")), mail_from: v => v === "" || /^[^\s<>@]+@[^\s<>@]+\.[a-z]{2,}$/i.test(v) || /^[^<>@]{2,60}<[^\s<>@]+@[^\s<>@]+\.[a-z]{2,}>$/i.test(v) };
const parseDr = v => { try { const a = JSON.parse(v || "[]"); return okDroits(a) ? a : []; } catch (e) { return []; } };
const tempPw = () => { const al = "abcdefghjkmnpqrstuvwxyzABCDEFGHJKMNPQRSTUVWXYZ23456789"; for (;;) { const p = [...crypto.getRandomValues(new Uint8Array(12))].map(x => al[x % al.length]).join(""); if (/\d/.test(p) && /[a-z]/.test(p) && /[A-Z]/.test(p)) return p; } };
const nameOf = em => { const l = em.split("@")[0], [p, ...n] = l.split(/[._]/); const cap = w => w.split("-").map(x => x.charAt(0).toUpperCase() + x.slice(1)).join("-"); return n.length ? { prenom: cap(p), nom: n.map(cap).join(" ") } : { prenom: "", nom: cap(p) }; };
let LVL = 2, LVLT = 0;   // niveau de schéma détecté : 0 = base, 1 = migration 0008, 2 = migration 0009
async function audit(db, actor, action, cible, detail) { try { await db.prepare("INSERT INTO audit(ts, actor, action, cible, detail) VALUES(?, ?, ?, ?, ?)").bind(Date.now(), actor || "", action, cible || "", detail || "").run(); } catch (e) { /* journal indisponible : migration 0008 non appliquée */ } }
const num = v => Number.isInteger(v) && v >= 0 && v <= 1e7;
const idOf = (r, an, i, c) => C.U[r] ? [r, an, C.IEF.indexOf(i), C.hs(c)].join("_") : [r, an, C.IEF.indexOf(i), C.GEO[i].indexOf(c)].join("_");
const etId = (r, i, n) => [r, C.IEF.indexOf(i), C.hs(n)].join("_");
const cookie = (v, age, url, name = "sid") => `${name}=${v}; HttpOnly; SameSite=Strict; Path=/; Max-Age=${age}` + (url.protocol === "https:" ? "; Secure" : "");
// Réponse avec plusieurs en-têtes Set-Cookie (déconnexion : on efface les deux cookies de session possibles).
const Jc = (o, s, cookies) => { const h = new Headers({ "Content-Type": "application/json", "Cache-Control": "no-store" }); for (const c of cookies) h.append("Set-Cookie", c); return new Response(JSON.stringify(o), { status: s, headers: h }); };

let NEW10;   // migration 0010 (sessions détaillées, journal d'accès, notifications) : inconnu / oui / non
async function session(db, request) {
  // Accepte le cookie du login actuel (sid) et l'ancien (ief_session) ; l'expiration est vérifiée dans les deux cas.
  const ck = (request.headers.get("Cookie") || "").split(";").map(s => s.trim());
  const nw = ck.find(s => s.startsWith("ief_session=")), ol = ck.find(s => s.startsWith("sid="));
  const tk = nw ? nw.slice(12) : ol ? ol.slice(4) : null; if (!tk) return null;
  const th = await sha256(tk);
  const sel = ["u.id, u.email, u.profil, s.exp AS exp", "u.id, u.email, u.profil, u.droits, u.must_change, s.exp AS exp", "u.id, u.email, u.profil, u.droits, u.must_change, (SELECT m.droits FROM modeles m WHERE m.id = u.modele_id) AS mdroits, s.exp AS exp"];
  const from = " FROM sessions s JOIN users u ON u.id = s.user_id WHERE s.token_hash = ? AND u.actif = 1";
  let u, lvl = LVL < 2 && Date.now() - LVLT > 60000 ? 2 : LVL;
  for (; lvl >= 0; lvl--) {
    try { u = await db.prepare("SELECT " + sel[lvl] + from).bind(th).first(); break; }
    catch (e) { if (!/droits|must_change|modele|no such/i.test(String(e && e.message))) throw e; }
  }
  if (lvl < 0) lvl = 0;
  if (lvl !== LVL) { LVL = lvl; LVLT = Date.now(); }
  if (!u || expMs(u.exp) <= now()) return null;
  if (NEW10 !== false) { try { await db.prepare("UPDATE sessions SET last_seen = ? WHERE token_hash = ? AND (last_seen IS NULL OR last_seen < ?)").bind(now(), th, now() - 300000).run(); NEW10 = true; } catch (e) { if (/last_seen/i.test(String(e && e.message))) NEW10 = false; } }
  return { ...u, th, dr: [...new Set([...parseDr(u.droits), ...parseDr(u.mdroits)])], mc: !!u.must_change };
}
async function login(db, request, body, url) {
  const ip = request.headers.get("CF-Connecting-IP") || "?", t = now();
  const r = await db.prepare("SELECT n, t FROM essais WHERE ip = ?").bind(ip).first();
  if (r && t - r.t <= 9e5 && r.n >= 10) return E(429, "Trop de tentatives, réessayez dans quelques minutes.");
  const email = String(body.email || body.identifiant || "").trim().toLowerCase(), pw = String(body.password || "");
  const u = email ? await db.prepare("SELECT id, email, profil, hash, actif FROM users WHERE email = ?").bind(email).first() : null;
  const ok = u && u.actif === 1 ? await checkPw(pw, u.hash) : (await hashPw(pw), false);
  if (!ok) {
    await db.prepare("INSERT INTO essais(ip, n, t) VALUES(?, 1, ?) ON CONFLICT(ip) DO UPDATE SET n = CASE WHEN ? - t > 900000 THEN 1 ELSE n + 1 END, t = CASE WHEN ? - t > 900000 THEN ? ELSE t END").bind(ip, t, t, t, t).run();
    return E(401, "Identifiant ou mot de passe incorrect.");
  }
  const dur = body.remember === true ? 30 * 24 * 36e5 : 12 * 36e5, tok = token();
  await db.batch([
    db.prepare("DELETE FROM essais WHERE ip = ?").bind(ip),
    db.prepare("DELETE FROM sessions WHERE exp < ?").bind(t),
    db.prepare("INSERT INTO sessions(token_hash, user_id, exp) VALUES(?, ?, ?)").bind(await sha256(tok), u.id, t + dur)]);
  return J({ id: u.id, email: u.email, profil: u.profil }, 200, { "Set-Cookie": cookie(tok, dur / 1000, url) });
}

async function putFiche(db, u, id, b) {
  const { r, an, ief, com } = b;
  if (!C.F[r] || !C.IEF.includes(ief) || !/^\d{4}-\d{4}$/.test(an) || typeof com !== "string" || !com || com.length > 150) return E(400, "Données invalides");
  if (!C.U[r] && !C.GEO[ief].includes(com)) return E(400, "Données invalides");
  const st = b.st === "valide" ? "valide" : "saisi";
  if (!(st === "valide" ? vr(u, r, ief) : wr(u, r, ief))) return E(403, "Droits insuffisants");
  if (idOf(r, an, ief, com) !== id) return E(400, "Identifiant incohérent");
  const ex = await db.prepare("SELECT st, deleted FROM fiches WHERE id = ?").bind(id).first();
  if (ex && !ex.deleted && ex.st === "valide" && !vr(u, r, ief)) return E(403, "Fiche validée : modification réservée à l'inspecteur ou au chargé de bureau");
  if (C.U[r]) { const e = await db.prepare("SELECT deleted FROM etab WHERE id = ?").bind(etId(r, ief, com)).first(); if (!e || e.deleted) return E(400, "Établissement non enregistré"); }
  const d = {}; for (const k of C.F[r]) { if (!num(b[k])) return E(400, "Valeur invalide : " + k); d[k] = b[k]; }
  await db.prepare("INSERT INTO fiches(id, r, an, ief, com, st, data, par, ts, deleted) VALUES(?, ?, ?, ?, ?, ?, ?, ?, ?, 0) ON CONFLICT(id) DO UPDATE SET r = excluded.r, an = excluded.an, ief = excluded.ief, com = excluded.com, st = excluded.st, data = excluded.data, par = excluded.par, ts = excluded.ts, deleted = 0")
    .bind(id, r, an, ief, com, st, JSON.stringify(d), u.email, now()).run();
  return J({ ok: 1 });
}

const INVITE_SQL_ERR = /modele_id|etat|echecs|verrou_jusqua|invite_hash|invite_exp|modeles/i;
const MIG9 = "Migration 0009 non appliquée sur la base D1 (invitations, modèles de droits, verrouillage).";
const MIG11 = "Migration 0011 non appliquée sur la base D1 (double authentification).";
const userRow = async (db, id) => { try { return await db.prepare("SELECT email, profil, actif, etat FROM users WHERE id = ?").bind(id).first(); } catch (e) { return await db.prepare("SELECT email, profil, actif FROM users WHERE id = ?").bind(id).first(); } };

async function sendMail(env, set, to, sujet, texte, html) {
  const key = env && env.RESEND_API_KEY, from = set.mail_from || (env && env.MAIL_FROM) || "";
  if (!key || !from) return { ok: false, raison: "non_configure" };
  try {
    const r = await fetch("https://api.resend.com/emails", { method: "POST", headers: { "Authorization": "Bearer " + key, "Content-Type": "application/json" }, body: JSON.stringify({ from, to: [to], subject: sujet, text: texte, html }) });
    if (!r.ok) { let d = ""; try { d = (await r.json()).message || ""; } catch (e) {} return { ok: false, raison: "echec", detail: d || ("HTTP " + r.status) }; }
    return { ok: true };
  } catch (e) { return { ok: false, raison: "echec", detail: String(e && e.message || e) }; }
}
async function invite(db, env, set, url, id, email, prenom) {
  const tk = token(), exp = now() + (+set.invite_h || 72) * 3600000;
  await db.prepare("UPDATE users SET invite_hash = ?, invite_exp = ?, etat = 'invite', actif = 0 WHERE id = ?").bind(await sha256(tk), exp, id).run();
  const link = url.origin + "/invitation.html?t=" + tk, ia = set.nom_ia;
  const texte = "Bonjour" + (prenom ? " " + prenom : "") + ",\n\nUn compte vous a été créé sur la plateforme de pilotage de l'" + ia + ".\n\nPour activer votre accès, ouvrez le lien ci-dessous et choisissez votre mot de passe (lien valable " + (+set.invite_h || 72) + " h) :\n" + link + "\n\nVotre accès sera ensuite validé par l'administrateur.\n\n" + ia;
  const html = "<p>Bonjour" + (prenom ? " " + prenom : "") + ",</p><p>Un compte vous a été créé sur la plateforme de pilotage de l'" + ia + ".</p><p><a href=\"" + link + "\" style=\"background:#006837;color:#fff;padding:10px 18px;border-radius:8px;text-decoration:none;display:inline-block\">Activer mon compte</a></p><p style=\"color:#475569\">Lien valable " + (+set.invite_h || 72) + " h. Après avoir choisi votre mot de passe, votre accès sera validé par l'administrateur.</p><p style=\"color:#64748B;font-size:12px\">Si le bouton ne fonctionne pas : " + link + "</p>";
  const mail = await sendMail(env, set, email, "Activation de votre compte — " + ia, texte, html);
  return { link, mail, expire: exp };
}

async function users(db, u, m, b, body, env, url) {
  if (!adm(u)) return E(403, "Réservé à l'administrateur");
  const SET = await getSet(db);
  const sels = ["SELECT id, email, profil, actif, prenom, nom, telephone, droits, must_change, last_login, modele_id, etat, echecs, verrou_jusqua FROM users ORDER BY email", "SELECT id, email, profil, actif, prenom, nom, telephone, droits, must_change, last_login FROM users ORDER BY email", "SELECT id, email, profil, actif, prenom, nom, telephone FROM users ORDER BY email"];
  if (!b && m === "GET") {
    let rows, lv = 0; for (; lv < 3; lv++) { try { rows = (await db.prepare(sels[lv]).all()).results; break; } catch (e) { if (lv === 2) throw e; } }
    const t = now(); let mf = {}; try { (await db.prepare("SELECT id, totp_on FROM users").all()).results.forEach(x => { mf[x.id] = +x.totp_on === 1; }); } catch (e) { /* migration 0011 */ }
    // lv = 0 : schéma complet · lv = 1 : migration 0009 manquante · lv = 2 : migration 0008 manquante
    return J({ users: rows.map(x => ({ mfa: !!mf[x.id], id: x.id, email: x.email, profil: x.profil, actif: !!x.actif, prenom: x.prenom, nom: x.nom, telephone: x.telephone, droits: parseDr(x.droits), mustChange: !!x.must_change, lastLogin: x.last_login || null, modeleId: x.modele_id || null, etat: x.etat || "actif", verrou: (x.verrou_jusqua || 0) > t, verrouJusqua: (x.verrou_jusqua || 0) > t ? x.verrou_jusqua : 0, echecs: x.echecs || 0 })), domaine: SET.mail_domain, migration: lv === 2, migration9: lv >= 1, mail: !!(env && env.RESEND_API_KEY && (SET.mail_from || env.MAIL_FROM)) });
  }
  if (!b && m === "POST") {
    const email = String(body.email || "").trim().toLowerCase();
    if (!mailRe(SET.mail_domain).test(email) || email.length > 80) return E(400, "Adresse professionnelle requise, au format prenom.nom@" + SET.mail_domain);
    if (!okProfil(body.profil)) return E(400, "Profil invalide");
    const droits = body.droits === undefined ? [] : body.droits; if (!okDroits(droits)) return E(400, "Droits invalides");
    const mode = body.mode === "mdp" ? "mdp" : "invitation", mid = body.modeleId ? +body.modeleId : null;
    const nm = nameOf(email), prenom = txt(body.prenom) || nm.prenom, nom = txt(body.nom) || nm.nom, tel = txt(body.telephone);
    if (mid) { try { if (!(await db.prepare("SELECT id FROM modeles WHERE id = ?").bind(mid).first())) return E(400, "Modèle de droits introuvable"); } catch (e) { return E(409, MIG9); } }
    let pw = null, id;
    try {
      if (mode === "invitation") {
        const tmp = await hashPw(token());
        await db.prepare("INSERT INTO users(email, profil, hash, actif, created, prenom, nom, telephone, droits, must_change, modele_id, etat) VALUES(?, ?, ?, 0, ?, ?, ?, ?, ?, 0, ?, 'invite')").bind(email, body.profil, tmp, now(), prenom, nom, tel, JSON.stringify(droits), mid).run();
        id = (await db.prepare("SELECT id FROM users WHERE email = ?").bind(email).first()).id;
      } else {
        const manual = body.password !== undefined && String(body.password) !== "";
        if (manual && String(body.password).length < 8) return E(400, "Mot de passe : 8 caractères minimum");
        pw = manual ? String(body.password) : tempPw();
        try {
          if (mid) await db.prepare("INSERT INTO users(email, profil, hash, actif, created, prenom, nom, telephone, droits, must_change, modele_id) VALUES(?, ?, ?, 1, ?, ?, ?, ?, ?, 1, ?)").bind(email, body.profil, await hashPw(pw), now(), prenom, nom, tel, JSON.stringify(droits), mid).run();
          else await db.prepare("INSERT INTO users(email, profil, hash, actif, created, prenom, nom, telephone, droits, must_change) VALUES(?, ?, ?, 1, ?, ?, ?, ?, ?, 1)").bind(email, body.profil, await hashPw(pw), now(), prenom, nom, tel, JSON.stringify(droits)).run();
        }
        catch (e) {
          const mm = String(e && e.message); if (/UNIQUE|constraint/i.test(mm)) throw e;
          if (mid) return E(409, MIG9);
          if (!/droits|must_change/i.test(mm)) throw e;
          if (droits.length) return E(409, "Migration 0008 non appliquée sur la base D1 : les droits par utilisateur ne peuvent pas être enregistrés.");
          await db.prepare("INSERT INTO users(email, profil, hash, actif, created, prenom, nom, telephone) VALUES(?, ?, ?, 1, ?, ?, ?, ?)").bind(email, body.profil, await hashPw(pw), now(), prenom, nom, tel).run();
        }
      }
    } catch (e) { const mm = String(e && e.message); if (/UNIQUE|constraint/i.test(mm)) return E(409, "Cette adresse est déjà utilisée"); if (INVITE_SQL_ERR.test(mm)) return E(409, MIG9); throw e; }
    await audit(db, u.email, "Création de compte", email, "Profil : " + body.profil + (mid ? " · modèle n°" + mid : "") + (droits.length ? " · droits : " + droits.join(", ") : "") + " · accès : " + (mode === "invitation" ? "invitation" : "mot de passe provisoire"));
    if (mode === "invitation") {
      const inv = await invite(db, env, SET, url, id, email, prenom);
      await audit(db, u.email, "Invitation " + (inv.mail.ok ? "envoyée" : "générée"), email, inv.mail.ok ? "e-mail envoyé" : "lien à transmettre manuellement (" + (inv.mail.raison || "") + ")");
      return J({ ok: 1, mode, email, link: inv.link, expire: inv.expire, envoi: inv.mail.ok ? "envoye" : inv.mail.raison, detail: inv.mail.detail || "" });
    }
    return J({ ok: 1, mode, email, tempPassword: pw });
  }
  const id = +b; if (!Number.isInteger(id)) return E(400, "Identifiant invalide");
  const self = id === u.id;
  const cur0 = await userRow(db, id); if (!cur0 && m !== "DELETE") return E(404, "Utilisateur introuvable");
  if (m === "PATCH") {
    if (self && (body.profil !== undefined || body.actif !== undefined || body.droits !== undefined || body.modeleId !== undefined)) return E(403, "Vous ne pouvez pas modifier votre propre profil, vos droits ni votre statut");
    if (body.profil !== undefined && !okProfil(body.profil)) return E(400, "Profil invalide");
    if (body.droits !== undefined && !okDroits(body.droits)) return E(400, "Droits invalides");
    if (body.password !== undefined && String(body.password) !== "" && String(body.password).length < 8) return E(400, "Mot de passe : 8 caractères minimum");
    const st = [], det = []; let temp = null, extra = {};
    if (body.reset2fa === true) { st.push(db.prepare("UPDATE users SET totp_on = 0, totp_secret = NULL, totp_recovery = NULL, totp_last = 0 WHERE id = ?").bind(id)); st.push(db.prepare("DELETE FROM sessions WHERE user_id = ? AND token_hash <> ?").bind(id, u.th)); det.push("double authentification réinitialisée"); }
    if (body.deverrouiller === true) { st.push(db.prepare("UPDATE users SET echecs = 0, verrou_jusqua = 0 WHERE id = ?").bind(id)); det.push("compte déverrouillé"); }
    if (body.valider === true) {
      if ((cur0.etat || "actif") !== "attente") return E(409, "Ce compte n'est pas en attente de validation");
      st.push(db.prepare("UPDATE users SET etat = 'actif', actif = 1, must_change = 0 WHERE id = ?").bind(id)); det.push("compte validé");
    }
    if (body.renvoyer === true) {
      if (!["invite", "attente"].includes(cur0.etat || "actif")) return E(409, "Ce compte n'a pas d'invitation en cours");
      const row = await db.prepare("SELECT prenom FROM users WHERE id = ?").bind(id).first(), inv = await invite(db, env, SET, url, id, cur0.email, row && row.prenom);
      extra = { link: inv.link, envoi: inv.mail.ok ? "envoye" : inv.mail.raison, detail: inv.mail.detail || "" }; det.push("nouvelle invitation");
    }
    if (body.modeleId !== undefined) {
      const mid = body.modeleId ? +body.modeleId : null;
      try { if (mid && !(await db.prepare("SELECT id FROM modeles WHERE id = ?").bind(mid).first())) return E(400, "Modèle de droits introuvable"); } catch (e) { return E(409, MIG9); }
      st.push(db.prepare("UPDATE users SET modele_id = ? WHERE id = ?").bind(mid, id)); det.push("modèle : " + (mid ? "n°" + mid : "aucun"));
    }
    if (body.email !== undefined) {
      const em = String(body.email).trim().toLowerCase();
      if (em !== cur0.email) { if (!mailRe(SET.mail_domain).test(em) || em.length > 80) return E(400, "Adresse professionnelle requise, au format prenom.nom@" + SET.mail_domain); st.push(db.prepare("UPDATE users SET email = ? WHERE id = ?").bind(em, id)); det.push("e-mail : " + cur0.email + " → " + em); }
    }
    if (body.prenom !== undefined || body.nom !== undefined || body.telephone !== undefined) {
      const cur = await db.prepare("SELECT prenom, nom, telephone FROM users WHERE id = ?").bind(id).first();
      st.push(db.prepare("UPDATE users SET prenom = ?, nom = ?, telephone = ? WHERE id = ?").bind(body.prenom !== undefined ? txt(body.prenom) : cur.prenom, body.nom !== undefined ? txt(body.nom) : cur.nom, body.telephone !== undefined ? txt(body.telephone) : cur.telephone, id));
    }
    if (body.profil !== undefined && body.profil !== cur0.profil) { st.push(db.prepare("UPDATE users SET profil = ? WHERE id = ?").bind(body.profil, id)); det.push("profil : " + cur0.profil + " → " + body.profil); }
    if (body.droits !== undefined) { st.push(db.prepare("UPDATE users SET droits = ? WHERE id = ?").bind(JSON.stringify(body.droits), id)); det.push("droits : " + (body.droits.join(", ") || "aucun")); }
    if (body.actif !== undefined) { st.push(db.prepare("UPDATE users SET actif = ? WHERE id = ?").bind(body.actif ? 1 : 0, id)); det.push(body.actif ? "compte activé" : "compte désactivé"); if (!body.actif) st.push(db.prepare("DELETE FROM sessions WHERE user_id = ?").bind(id)); }
    if (body.reset === true || (body.password !== undefined && String(body.password) !== "")) {
      temp = body.password !== undefined && String(body.password) !== "" ? String(body.password) : tempPw();
      st.push(db.prepare("UPDATE users SET hash = ? WHERE id = ?").bind(await hashPw(temp), id)); det.push("mot de passe réinitialisé");
      if (!self) { st.push(db.prepare("DELETE FROM sessions WHERE user_id = ?").bind(id)); if (LVL >= 1) st.push(db.prepare("UPDATE users SET must_change = 1 WHERE id = ?").bind(id)); }
    }
    if (!st.length && !extra.link) return J({ ok: 1 });
    try { if (st.length) await db.batch(st); }
    catch (e) { const mm = String(e && e.message); if (/totp/i.test(mm)) return E(409, MIG11); if (INVITE_SQL_ERR.test(mm)) return E(409, MIG9); if (/droits|must_change/i.test(mm)) return E(409, "Migration 0008 non appliquée sur la base D1 (droits par utilisateur / changement de mot de passe obligatoire)."); if (/UNIQUE|constraint/i.test(mm)) return E(409, "Cette adresse est déjà utilisée"); throw e; }
    await audit(db, u.email, body.reset2fa === true ? "Réinitialisation de la double authentification" : body.reset === true ? "Réinitialisation du mot de passe" : body.valider === true ? "Validation de compte" : body.deverrouiller === true ? "Déverrouillage de compte" : "Modification de compte", cur0.email, det.join(" · "));
    if (body.valider === true) { const r = await sendMail(env, SET, cur0.email, "Votre compte est activé — " + SET.nom_ia, "Bonjour,\n\nVotre compte a été validé par l'administrateur. Vous pouvez vous connecter : " + url.origin + "\n\n" + SET.nom_ia, "<p>Bonjour,</p><p>Votre compte a été validé par l'administrateur. <a href=\"" + url.origin + "\">Se connecter</a></p>"); extra = { ...extra, notifie: r.ok }; }
    return J({ ok: 1, ...(temp ? { tempPassword: temp } : {}), ...extra });
  }
  if (m === "DELETE") { if (self) return E(403, "Vous ne pouvez pas supprimer votre propre compte"); await db.batch([db.prepare("DELETE FROM sessions WHERE user_id = ?").bind(id), db.prepare("DELETE FROM users WHERE id = ?").bind(id)]); await audit(db, u.email, "Suppression de compte", cur0 ? cur0.email : String(id), ""); return J({ ok: 1 }); }
  return E(405, "Méthode non autorisée");
}

// ---- Invitation (routes publiques : le jeton à usage unique fait office d'authentification)
async function invitationGet(db, url) {
  const t = url.searchParams.get("t") || ""; if (t.length < 20) return E(404, "Lien invalide ou expiré");
  let r; try { r = await db.prepare("SELECT email, prenom, nom FROM users WHERE invite_hash = ? AND invite_exp > ? AND etat = 'invite'").bind(await sha256(t), now()).first(); } catch (e) { return E(404, "Lien invalide ou expiré"); }
  if (!r) return E(404, "Lien invalide ou expiré");
  const SET = await getSet(db); return J({ email: r.email, prenom: r.prenom, nom: r.nom, pwMin: SET.pw_min, ia: SET.nom_ia });
}
async function invitationPost(db, body) {
  const t = String(body.t || ""), pw = String(body.password || ""), SET = await getSet(db);
  if (t.length < 20) return E(404, "Lien invalide ou expiré");
  if (pw.length < SET.pw_min || !/[A-Za-z]/.test(pw) || !/\d/.test(pw)) return E(400, "Mot de passe : " + SET.pw_min + " caractères minimum, avec au moins une lettre et un chiffre");
  let r; try { r = await db.prepare("SELECT id, email FROM users WHERE invite_hash = ? AND invite_exp > ? AND etat = 'invite'").bind(await sha256(t), now()).first(); } catch (e) { return E(404, "Lien invalide ou expiré"); }
  if (!r) return E(404, "Lien invalide ou expiré");
  if (pw.toLowerCase().includes(r.email.split("@")[0].toLowerCase()) && r.email.split("@")[0].length >= 4) return E(400, "Le mot de passe ne doit pas contenir votre identifiant");
  await db.prepare("UPDATE users SET hash = ?, etat = 'attente', invite_hash = NULL, invite_exp = NULL, must_change = 0, actif = 0 WHERE id = ?").bind(await hashPw(pw), r.id).run();
  await audit(db, r.email, "Mot de passe défini via invitation", r.email, "en attente de validation par l'administrateur");
  return J({ ok: 1 });
}

// ---- Modèles de droits
async function modeles(db, u, m, b, body) {
  if (!adm(u)) return E(403, "Réservé à l'administrateur");
  try {
    if (!b && m === "GET") {
      const { results } = await db.prepare("SELECT m.id, m.nom, m.description, m.droits, (SELECT COUNT(*) FROM users x WHERE x.modele_id = m.id) AS n FROM modeles m ORDER BY m.nom").all();
      return J({ items: results.map(x => ({ id: x.id, nom: x.nom, description: x.description, droits: parseDr(x.droits), n: x.n })) });
    }
    const nom = String(body.nom || "").replace(/\s+/g, " ").trim(), desc = txt(body.description), dr = body.droits === undefined ? [] : body.droits;
    if (!b && m === "POST") {
      if (nom.length < 3 || nom.length > 60) return E(400, "Nom du modèle : 3 à 60 caractères"); if (!okDroits(dr)) return E(400, "Droits invalides");
      try { await db.prepare("INSERT INTO modeles(nom, description, droits, created) VALUES(?, ?, ?, ?)").bind(nom, desc, JSON.stringify(dr), now()).run(); } catch (e) { if (/UNIQUE|constraint/i.test(String(e && e.message))) return E(409, "Un modèle porte déjà ce nom"); throw e; }
      await audit(db, u.email, "Création d'un modèle de droits", nom, dr.join(", ")); return J({ ok: 1 });
    }
    const id = +b; if (!Number.isInteger(id)) return E(400, "Identifiant invalide");
    const cur = await db.prepare("SELECT nom FROM modeles WHERE id = ?").bind(id).first(); if (!cur) return E(404, "Modèle introuvable");
    if (m === "PATCH") {
      if (nom.length < 3 || nom.length > 60) return E(400, "Nom du modèle : 3 à 60 caractères"); if (!okDroits(dr)) return E(400, "Droits invalides");
      try { await db.prepare("UPDATE modeles SET nom = ?, description = ?, droits = ? WHERE id = ?").bind(nom, desc, JSON.stringify(dr), id).run(); } catch (e) { if (/UNIQUE|constraint/i.test(String(e && e.message))) return E(409, "Un modèle porte déjà ce nom"); throw e; }
      await audit(db, u.email, "Modification d'un modèle de droits", nom, dr.join(", ")); return J({ ok: 1 });
    }
    if (m === "DELETE") {
      const n = (await db.prepare("SELECT COUNT(*) AS n FROM users WHERE modele_id = ?").bind(id).first()).n;
      if (n) return E(409, "Ce modèle est attribué à " + n + " compte" + (n > 1 ? "s" : "") + " : retirez-le d'abord de ces comptes.");
      await db.prepare("DELETE FROM modeles WHERE id = ?").bind(id).run(); await audit(db, u.email, "Suppression d'un modèle de droits", cur.nom, ""); return J({ ok: 1 });
    }
    return E(405, "Méthode non autorisée");
  } catch (e) { if (/modeles/i.test(String(e && e.message))) return E(409, MIG9); throw e; }
}

// ---- Sauvegarde
async function backup(db, u, url) {
  if (!adm(u)) return E(403, "Réservé à l'administrateur");
  const withHash = url.searchParams.get("hash") === "1";
  const names = (await db.prepare("SELECT name FROM sqlite_master WHERE type = 'table' AND name NOT LIKE 'sqlite_%' AND name NOT LIKE '_cf_%' AND name NOT LIKE 'd1_%'").all()).results.map(x => x.name).filter(n => !["sessions", "essais"].includes(n));
  const tables = {}, counts = {};
  for (const n of names) {
    const { results } = await db.prepare("SELECT * FROM " + n).all();
    tables[n] = n === "users" ? results.map(r => { const o = { ...r }; delete o.invite_hash; if (!withHash) { delete o.hash; delete o.totp_secret; delete o.totp_recovery; delete o.totp_last; delete o.totp_on; } return o; }) : results; counts[n] = results.length;
  }
  const d = new Date(), stamp = d.toISOString().slice(0, 16).replace(/[:T]/g, "-");
  try { await db.prepare("INSERT INTO settings(k, v) VALUES('backup_derniere', ?) ON CONFLICT(k) DO UPDATE SET v = excluded.v").bind(String(d.getTime())).run(); } catch (e) { /* migration 0008 */ }
  await audit(db, u.email, "Sauvegarde de la base", "", (withHash ? "avec empreintes de mots de passe · " : "sans mots de passe · ") + Object.entries(counts).map(([k, v]) => k + ":" + v).join(", "));
  return new Response(JSON.stringify({ application: "IA Dakar — pilotage", version: VERSION, date: d.toISOString(), mots_de_passe_inclus: withHash, comptes: counts, tables }), { status: 200, headers: { "Content-Type": "application/json; charset=utf-8", "Cache-Control": "no-store", "Content-Disposition": "attachment; filename=\"sauvegarde-ia-dakar-" + stamp + ".json\"" } });
}

// ---- Sessions actives et journal d'accès (migration 0010)
const MIG10 = "Migration 0010 non appliquée sur la base D1 (sessions détaillées, journal d'accès, notifications).";
async function sessionsApi(db, u, m, b, url) {
  if (!adm(u)) return E(403, "Réservé à l'administrateur");
  if (!b && m === "GET") {
    let rows, mig = true;
    try { rows = (await db.prepare("SELECT s.rowid AS id, s.token_hash, s.exp, s.created, s.last_seen, s.ip, s.ua, u.id AS uid, u.email, u.prenom, u.nom, u.profil FROM sessions s JOIN users u ON u.id = s.user_id ORDER BY COALESCE(s.last_seen, s.created, 0) DESC").all()).results; }
    catch (e) { if (!/created|last_seen|ip|ua/i.test(String(e && e.message))) throw e; mig = false; rows = (await db.prepare("SELECT s.rowid AS id, s.token_hash, s.exp, u.id AS uid, u.email, u.prenom, u.nom, u.profil FROM sessions s JOIN users u ON u.id = s.user_id ORDER BY s.exp DESC").all()).results; }
    const t = now();
    return J({ migration10: mig, items: rows.filter(x => expMs(x.exp) > t).map(x => ({ id: x.id, uid: x.uid, email: x.email, nom: ((x.prenom || "") + " " + (x.nom || "")).trim(), profil: x.profil, created: x.created || null, lastSeen: x.last_seen || x.created || null, ip: x.ip || "", ua: x.ua || "", exp: expMs(x.exp), current: x.token_hash === u.th })) });
  }
  if (m !== "DELETE") return E(405, "Méthode non autorisée");
  if (b) {
    const id = +b; if (!Number.isInteger(id)) return E(400, "Identifiant invalide");
    const r = await db.prepare("SELECT s.token_hash, u.email FROM sessions s JOIN users u ON u.id = s.user_id WHERE s.rowid = ?").bind(id).first(); if (!r) return J({ ok: 1 });
    if (r.token_hash === u.th) return E(403, "Pour fermer votre propre session, utilisez « Déconnexion »");
    await db.prepare("DELETE FROM sessions WHERE rowid = ?").bind(id).run(); await audit(db, u.email, "Session fermée à distance", r.email, ""); return J({ ok: 1 });
  }
  const uid = +url.searchParams.get("user") || 0;
  if (uid) { const r = await db.prepare("SELECT email FROM users WHERE id = ?").bind(uid).first(); await db.prepare("DELETE FROM sessions WHERE user_id = ? AND token_hash <> ?").bind(uid, u.th).run(); await audit(db, u.email, "Sessions fermées à distance", r ? r.email : String(uid), "toutes les sessions de l'utilisateur"); return J({ ok: 1 }); }
  if (url.searchParams.get("tous") === "1") { await db.prepare("DELETE FROM sessions WHERE token_hash <> ?").bind(u.th).run(); await audit(db, u.email, "Sessions fermées à distance", "tous les utilisateurs", "toutes sauf la session de l'administrateur"); return J({ ok: 1 }); }
  return E(400, "Précisez une session, un utilisateur ou tous=1");
}
async function accesApi(db, u) {
  if (!adm(u)) return E(403, "Réservé à l'administrateur");
  try {
    const { results } = await db.prepare("SELECT id, ts, email, ok, motif, ip, ua FROM acces ORDER BY id DESC LIMIT 500").all(), t = now() - 864e5;
    const st = (await db.prepare("SELECT SUM(CASE WHEN ok = 1 THEN 1 ELSE 0 END) AS ok24, SUM(CASE WHEN ok = 0 THEN 1 ELSE 0 END) AS ko24 FROM acces WHERE ts > ?").bind(t).first()) || {};
    return J({ items: results.map(x => ({ ...x, ok: !!x.ok })), ok24: st.ok24 || 0, ko24: st.ko24 || 0 });
  } catch (e) { if (/acces/i.test(String(e && e.message))) return J({ items: [], ok24: 0, ko24: 0, migration10: false }); throw e; }
}

// ---- Passage d'année scolaire
const shiftDate = d => { const y = +d.slice(0, 4) + 1, r = d.slice(4); return y + (r === "-02-29" ? "-02-28" : r); };
async function anneeOuvrir(db, u, body) {
  if (!adm(u)) return E(403, "Réservé à l'administrateur");
  const de = String(body.de || ""), vers = String(body.vers || ""), mde = /^(\d{4})-(\d{4})$/.exec(de), mv = /^(\d{4})-(\d{4})$/.exec(vers);
  if (!mde || !mv || +mde[2] !== +mde[1] + 1 || +mv[2] !== +mv[1] + 1 || +mv[1] !== +mde[1] + 1) return E(400, "Années invalides : la nouvelle année doit suivre l'année source (ex. 2026-2027 puis 2027-2028)");
  let copies = 0, ignores = 0;
  if (body.copier !== false) {
    const { results } = await db.prepare("SELECT r, date FROM cal WHERE an = ?").bind(de).all();
    for (const c of results) {
      if (!C.F[c.r] || !/^\d{4}-\d{2}-\d{2}$/.test(c.date)) continue;
      const id = vers + "_" + c.r, ex = await db.prepare("SELECT id FROM cal WHERE id = ?").bind(id).first();
      if (ex && body.ecraser !== true) { ignores++; continue; }
      await db.prepare("INSERT INTO cal(id, an, r, date, ts) VALUES(?, ?, ?, ?, ?) ON CONFLICT(id) DO UPDATE SET date = excluded.date, ts = excluded.ts").bind(id, vers, c.r, shiftDate(c.date), now()).run(); copies++;
    }
  }
  if (body.defaut !== false) {
    try { await db.prepare("INSERT INTO settings(k, v) VALUES('annee_defaut', ?) ON CONFLICT(k) DO UPDATE SET v = excluded.v").bind(vers).run(); }
    catch (e) { if (/settings/i.test(String(e && e.message))) return E(409, "Migration 0008 non appliquée sur la base D1 (table des paramètres manquante)."); throw e; }
  }
  await audit(db, u.email, "Ouverture de l'année scolaire", vers, "depuis " + de + " · " + copies + " date(s) copiée(s), " + ignores + " conservée(s)" + (body.defaut !== false ? " · année par défaut" : ""));
  return J({ ok: 1, copies, ignores, defaut: body.defaut !== false });
}

// ---- Notifications automatiques (relances avant date limite, alerte comptes à valider)
const jd = d => d.slice(8, 10) + "/" + d.slice(5, 7) + "/" + d.slice(0, 4);
async function notifPlan(db, SET) {
  const jours = String(SET.relance_jours).split(",").map(x => +x).filter(n => Number.isInteger(n) && n >= 0 && n <= 60), dt = new Date(), t0 = Date.UTC(dt.getUTCFullYear(), dt.getUTCMonth(), dt.getUTCDate());
  let usersAll = []; try { usersAll = (await db.prepare("SELECT id, email, prenom, nom, profil, etat FROM users WHERE actif = 1").all()).results; } catch (e) { usersAll = (await db.prepare("SELECT id, email, prenom, nom, profil FROM users WHERE actif = 1").all()).results; }
  const sent = new Set(); try { (await db.prepare("SELECT cle FROM notifs").all()).results.forEach(x => sent.add(x.cle)); } catch (e) { /* migration 0010 */ }
  const relances = [], cal = (await db.prepare("SELECT an, r, date FROM cal").all()).results;
  if (SET.notif_on === 1) for (const c of cal) {
    if (!C.F[c.r] || !/^\d{4}-\d{2}-\d{2}$/.test(c.date)) continue;
    const j = Math.round((Date.parse(c.date + "T00:00:00Z") - t0) / 864e5); if (!jours.includes(j)) continue;
    for (const ief of C.IEF) {
      let att, fait;
      if (c.r === "dipe") { att = 1; fait = (await db.prepare("SELECT COUNT(*) AS n FROM dipe_syntheses WHERE an = ? AND ief = ?").bind(c.an, ief).first()).n; }
      else {
        att = C.U[c.r] ? (await db.prepare("SELECT COUNT(*) AS n FROM etab WHERE r = ? AND ief = ? AND deleted = 0").bind(c.r, ief).first()).n : C.GEO[ief].length;
        fait = (await db.prepare("SELECT COUNT(*) AS n FROM fiches WHERE r = ? AND an = ? AND ief = ? AND deleted = 0").bind(c.r, c.an, ief).first()).n;
      }
      const manq = att - fait, cle = ["relance", c.an, c.r, ief, j].join("|"); if (att <= 0 || manq <= 0 || sent.has(cle)) continue;
      const dest = usersAll.filter(x => (x.etat || "actif") === "actif" && (x.profil === "a:" + ief || x.profil === "i:" + ief || x.profil === "b:" + c.r)).map(x => ({ email: x.email, prenom: x.prenom }));
      relances.push({ cle, an: c.an, r: c.r, ief, jours: j, date: c.date, manquants: manq, attendus: att, dest });
    }
  }
  let alertes = []; const admins = usersAll.filter(x => x.profil === "admin").map(x => ({ email: x.email, prenom: x.prenom }));
  if (SET.notif_admin === 1) { try { alertes = (await db.prepare("SELECT id, email, prenom, nom FROM users WHERE etat = 'attente'").all()).results.filter(x => !sent.has("attente|" + x.id)).map(x => ({ cle: "attente|" + x.id, id: x.id, email: x.email, nom: ((x.prenom || "") + " " + (x.nom || "")).trim() })); } catch (e) { /* migration 0009 */ } }
  return { relances, alertes, admins };
}
async function notifRun(db, env, SET, url, dry) {
  const plan = await notifPlan(db, SET), res = { dry, relances: plan.relances.length, alertes: plan.alertes.length, envoyes: 0, echecs: 0, non_configure: false, sans_destinataire: plan.relances.filter(x => !x.dest.length).length };
  if (dry) { res.plan = { relances: plan.relances.map(({ cle, ...x }) => x), alertes: plan.alertes.map(({ cle, ...x }) => x), admins: plan.admins.map(x => x.email) }; res.mail_ok = !!(env && env.RESEND_API_KEY && (SET.mail_from || env.MAIL_FROM)); return res; }
  const ia = SET.nom_ia, lien = url.origin + "/tableau-de-bord", ok = new Set(), par = new Map();
  for (const it of plan.relances) for (const d of it.dest) { if (!par.has(d.email)) par.set(d.email, { prenom: d.prenom, items: [] }); par.get(d.email).items.push(it); }
  for (const [email, v] of par) {
    const lignes = v.items.map(it => "• " + (RUBN[it.r] || it.r) + " — IEF " + it.ief + " : " + it.manquants + " sur " + it.attendus + " non transmis · date limite " + jd(it.date) + (it.jours === 0 ? " (aujourd'hui)" : " (dans " + it.jours + " jour" + (it.jours > 1 ? "s" : "") + ")"));
    const texte = "Bonjour" + (v.prenom ? " " + v.prenom : "") + ",\n\nRappel : des données restent à transmettre avant la date limite.\n\n" + lignes.join("\n") + "\n\nAccéder à la plateforme : " + lien + "\n\n" + ia;
    const html = "<p>Bonjour" + (v.prenom ? " " + v.prenom : "") + ",</p><p>Rappel : des données restent à transmettre avant la date limite.</p><ul>" + lignes.map(l => "<li>" + l.slice(2).replace(/&/g, "&amp;").replace(/</g, "&lt;") + "</li>").join("") + "</ul><p><a href=\"" + lien + "\">Accéder à la plateforme</a></p><p style=\"color:#64748B\">" + ia + "</p>";
    const r = await sendMail(env, SET, email, "Relance : transmission des données avant la date limite", texte, html);
    if (r.ok) { res.envoyes++; v.items.forEach(it => ok.add(it.cle)); } else if (r.raison === "non_configure") res.non_configure = true; else res.echecs++;
  }
  if (plan.alertes.length && plan.admins.length) {
    const lignes = plan.alertes.map(a => "• " + (a.nom || a.email) + " (" + a.email + ")"), texte = "Bonjour,\n\n" + plan.alertes.length + " compte" + (plan.alertes.length > 1 ? "s sont" : " est") + " en attente de validation :\n\n" + lignes.join("\n") + "\n\nValidez-" + (plan.alertes.length > 1 ? "les" : "le") + " dans Paramètres › Utilisateurs : " + lien + "#/parametres\n\n" + ia;
    const html = "<p>Bonjour,</p><p>" + plan.alertes.length + " compte" + (plan.alertes.length > 1 ? "s sont" : " est") + " en attente de validation :</p><ul>" + lignes.map(l => "<li>" + l.slice(2).replace(/&/g, "&amp;").replace(/</g, "&lt;") + "</li>").join("") + "</ul><p><a href=\"" + lien + "#/parametres\">Ouvrir Paramètres › Utilisateurs</a></p><p style=\"color:#64748B\">" + ia + "</p>";
    let any = false;
    for (const a of plan.admins) { const r = await sendMail(env, SET, a.email, "Compte" + (plan.alertes.length > 1 ? "s" : "") + " à valider — " + ia, texte, html); if (r.ok) { res.envoyes++; any = true; } else if (r.raison === "non_configure") res.non_configure = true; else res.echecs++; }
    if (any) plan.alertes.forEach(a => ok.add(a.cle));
  } else if (plan.alertes.length && !plan.admins.length) res.sans_destinataire++;
  for (const cle of ok) { try { await db.prepare("INSERT OR IGNORE INTO notifs(cle, ts, cible) VALUES(?, ?, ?)").bind(cle, now(), cle.split("|").slice(1).join(" · ")).run(); } catch (e) { /* migration 0010 */ } }
  try { await db.prepare("INSERT INTO settings(k, v) VALUES('notif_derniere', ?) ON CONFLICT(k) DO UPDATE SET v = excluded.v").bind(JSON.stringify({ ts: now(), envoyes: res.envoyes, echecs: res.echecs, relances: res.relances, alertes: res.alertes, non_configure: res.non_configure })).run(); } catch (e) { /* migration 0008 */ }
  await audit(db, "système", "Notifications automatiques", "", res.envoyes + " e-mail(s) envoyé(s) · " + res.relances + " relance(s) · " + res.alertes + " alerte(s)" + (res.non_configure ? " · envoi non configuré" : "") + (res.echecs ? " · " + res.echecs + " échec(s)" : ""));
  return res;
}
const RUBN = { dipe: "Synthèse DIPE", elem: "Élémentaire", cf: "Moyen", sec: "Moyen Secondaire", daara: "Daara / EBJA" };

// ---- Double authentification
async function totpOn(db, id) { try { const r = await db.prepare("SELECT totp_on FROM users WHERE id = ?").bind(id).first(); return r && +r.totp_on === 1 ? 1 : 0; } catch (e) { return null; } }
async function mfaApi(db, env, u, act, body, SET) {
  let r; try { r = await db.prepare("SELECT hash, totp_on, totp_secret, totp_last, totp_recovery FROM users WHERE id = ?").bind(u.id).first(); } catch (e) { return E(409, MIG11); }
  if (!r) return E(404, "Utilisateur introuvable");
  const verifPw = async pw => { let ok = await checkPw(String(pw || ""), r.hash); if (!ok && /^[a-f0-9]{64}$/i.test(String(r.hash))) ok = (await sha256(String(pw || ""))) === String(r.hash).toLowerCase(); return ok; };
  const verifCode = async code => { const sec = await openSecret(r.totp_secret, env.MFA_KEY), st = await totpCheck(sec, code, +r.totp_last || 0); if (st) { await db.prepare("UPDATE users SET totp_last = ? WHERE id = ?").bind(st, u.id).run(); return true; } return false; };
  const requis = (+SET.mfa_obligatoire === 2) || (+SET.mfa_obligatoire === 1 && u.profil === "admin");
  if (act === "setup") {
    if (+r.totp_on === 1) return E(409, "La double authentification est déjà active");
    const sec = newSecret(); await db.prepare("UPDATE users SET totp_secret = ?, totp_on = 0, totp_last = 0, totp_recovery = NULL WHERE id = ?").bind(await sealSecret(sec, env.MFA_KEY), u.id).run();
    return J({ ok: 1, secret: sec, uri: otpauth(u.email, sec, SET.nom_ia && SET.nom_ia.length <= 30 ? SET.nom_ia : "IA Dakar") });
  }
  if (act === "activer") {
    if (+r.totp_on === 1) return E(409, "La double authentification est déjà active");
    if (!r.totp_secret) return E(400, "Lancez d'abord la configuration");
    const sec = await openSecret(r.totp_secret, env.MFA_KEY), st = await totpCheck(sec, body.code, 0);
    if (!st) return E(400, "Code incorrect : vérifiez l'heure de votre téléphone et réessayez");
    const codes = newRecoveryCodes(10);
    await db.prepare("UPDATE users SET totp_on = 1, totp_last = ?, totp_recovery = ? WHERE id = ?").bind(st, JSON.stringify(await Promise.all(codes.map(hashCode))), u.id).run();
    await audit(db, u.email, "Double authentification activée", u.email, ""); return J({ ok: 1, codes });
  }
  if (+r.totp_on !== 1) return E(409, "La double authentification n'est pas active");
  if (act === "desactiver") {
    if (requis) return E(403, "La double authentification est obligatoire pour votre profil");
    if (!(await verifPw(body.password))) return E(403, "Mot de passe incorrect");
    if (!(await verifCode(body.code))) return E(403, "Code de vérification incorrect");
    await db.prepare("UPDATE users SET totp_on = 0, totp_secret = NULL, totp_recovery = NULL, totp_last = 0 WHERE id = ?").bind(u.id).run();
    await audit(db, u.email, "Double authentification désactivée", u.email, ""); return J({ ok: 1 });
  }
  if (act === "codes") {
    if (!(await verifCode(body.code))) return E(403, "Code de vérification incorrect");
    const codes = newRecoveryCodes(10); await db.prepare("UPDATE users SET totp_recovery = ? WHERE id = ?").bind(JSON.stringify(await Promise.all(codes.map(hashCode))), u.id).run();
    await audit(db, u.email, "Codes de secours régénérés", u.email, ""); return J({ ok: 1, codes });
  }
  return E(404, "Introuvable");
}
// ---- Restauration d'une sauvegarde (par lots envoyés depuis le navigateur ; idempotent)
const RESTORE_ORDER = ["settings", "modeles", "custom_profiles", "etab", "cal", "cal_ief", "fiches", "dipe_syntheses", "users", "audit", "acces", "notifs"];
const RESTORE_REPLACE = new Set(["etab", "cal", "cal_ief", "fiches", "dipe_syntheses", "modeles", "custom_profiles", "settings", "audit", "acces", "notifs"]);
/
async function restaurerApi(db, u, body) {
  if (!adm(u)) return E(403, "Réservé à l'administrateur");
  const etape = body.etape;
  if (body.application !== "IA Dakar — pilotage") return E(400, "Ce fichier n'est pas une sauvegarde de cette application");
  const names = new Set((await db.prepare("SELECT name FROM sqlite_master WHERE type = 'table'").all()).results.map(x => x.name));
  if (etape === "analyse") {
    const tables = body.tables && typeof body.tables === "object" ? body.tables : {}, out = [];
    for (const t of RESTORE_ORDER) { if (!(t in tables)) continue; const n = names.has(t) ? (await db.prepare("SELECT COUNT(*) AS n FROM " + t).first()).n : null; out.push({ table: t, fichier: +tables[t] || 0, actuel: n, restaurable: n !== null }); }
    return J({ ok: 1, tables: out, ignorees: Object.keys(tables).filter(t => !RESTORE_ORDER.includes(t)) });
  }
  if (etape === "lot") {
    const t = String(body.table || ""), mode = body.mode === "fusion" ? "fusion" : "remplacer", rows = body.lignes;
    if (!RESTORE_ORDER.includes(t) || !names.has(t)) return E(400, "Table non restaurable : " + t);
    if (!Array.isArray(rows) || rows.length > 200) return E(400, "Lot invalide (200 lignes maximum)");
    const cols = (await db.prepare("PRAGMA table_info(" + t + ")").all()).results.map(x => x.name), st = [];
    if (body.premier === true && mode === "remplacer" && RESTORE_REPLACE.has(t)) st.push(db.prepare("DELETE FROM " + t));
    let ok = 0, ignorees = 0;
    for (let i = 0; i < rows.length; i++) {
      const r = rows[i]; if (!r || typeof r !== "object") return E(400, "Ligne invalide (" + t + " #" + (i + 1) + ")");
      const o = {}; for (const c of cols) if (c in r) { const v = r[c]; if (v !== null && !["string", "number"].includes(typeof v)) return E(400, "Valeur invalide (" + t + "." + c + ")"); if (typeof v === "string" && v.length > 2e6) return E(400, "Valeur trop longue (" + t + "." + c + ")"); o[c] = v; }
      if (t === "users") {
        // Jamais de suppression de compte ; le compte de l'administrateur courant n'est pas modifié ; les identifiants de connexion ne viennent que d'une sauvegarde qui les contient.
        if (o.id === u.id || String(o.email || "").toLowerCase() === u.email) { ignorees++; continue; }
        if (!o.email || !o.profil || !okProfil(o.profil)) { ignorees++; continue; }
        const ex = await db.prepare("SELECT id FROM users WHERE email = ?").bind(String(o.email).toLowerCase()).first();
        if (ex) { const up = ["profil", "actif", "prenom", "nom", "telephone", "droits", "modele_id", "etat"].filter(c => c in o); if (body.identifiants === true) for (const c of ["hash", "totp_on", "totp_secret", "totp_last", "totp_recovery"]) if (c in o) up.push(c); if (up.length) st.push(db.prepare("UPDATE users SET " + up.map(c => c + " = ?").join(", ") + " WHERE id = ?").bind(...up.map(c => o[c]), ex.id)); ok++; continue; }
        const hasPw = body.identifiants === true && o.hash, rec = { email: String(o.email).toLowerCase(), profil: o.profil, hash: hasPw ? o.hash : await hashPw(token()), actif: hasPw ? (o.actif ?? 1) : 0, created: o.created || now(), prenom: o.prenom || "", nom: o.nom || "", telephone: o.telephone || "", droits: o.droits || "[]", etat: hasPw ? (o.etat || "actif") : "invite", modele_id: o.modele_id ?? null };
        const ks = Object.keys(rec).filter(c => cols.includes(c)); st.push(db.prepare("INSERT INTO users(" + ks.join(", ") + ") VALUES(" + ks.map(() => "?").join(", ") + ")").bind(...ks.map(c => rec[c]))); ok++; continue;
      }
      if (!Object.keys(o).length) { ignorees++; continue; }
      const ks = Object.keys(o); st.push(db.prepare("INSERT OR REPLACE INTO " + t + "(" + ks.join(", ") + ") VALUES(" + ks.map(() => "?").join(", ") + ")").bind(...ks.map(c => o[c]))); ok++;
    }
    if (st.length) { try { await db.batch(st); } catch (e) { return E(409, "Échec de l'écriture dans « " + t + " » : " + String(e && e.message || e).slice(0, 160)); } }
    SETC = null; return J({ ok: 1, ecrites: ok, ignorees });
  }
  if (etape === "fin") {
    const det = (Array.isArray(body.tables) ? body.tables : []).map(x => String(x).slice(0, 30)).join(", ");
    await audit(db, u.email, "Restauration d'une sauvegarde", String(body.date || "").slice(0, 30), (body.mode === "fusion" ? "fusion" : "remplacement") + " · " + det + (body.identifiants === true ? " · avec identifiants" : "")); SETC = null;
    return J({ ok: 1 });
  }
  return E(400, "Étape inconnue");
}

async function changePassword(db, u, body) {
  const cur = String(body.current || ""), nx = String(body.next || "");
  const SET = await getSet(db);
  if (nx.length < SET.pw_min || !/[A-Za-z]/.test(nx) || !/\d/.test(nx)) return E(400, "Nouveau mot de passe : " + SET.pw_min + " caractères minimum, avec au moins une lettre et un chiffre");
  if (nx === cur) return E(400, "Le nouveau mot de passe doit être différent de l'actuel");
  const row = await db.prepare("SELECT hash FROM users WHERE id = ?").bind(u.id).first();
  let ok = await checkPw(cur, row && row.hash);
  if (!ok && /^[a-f0-9]{64}$/i.test(String(row && row.hash))) ok = (await sha256(cur)) === String(row.hash).toLowerCase();
  if (!ok) return E(403, "Mot de passe actuel incorrect");
  const st = [db.prepare("UPDATE users SET hash = ? WHERE id = ?").bind(await hashPw(nx), u.id), db.prepare("DELETE FROM sessions WHERE user_id = ? AND token_hash <> ?").bind(u.id, u.th)];
  if (LVL >= 1) st.push(db.prepare("UPDATE users SET must_change = 0 WHERE id = ?").bind(u.id));
  await db.batch(st); await audit(db, u.email, "Changement de mot de passe", u.email, "");
  return J({ ok: 1 });
}

async function auditList(db, u) {
  if (!adm(u)) return E(403, "Réservé à l'administrateur");
  try { const { results } = await db.prepare("SELECT id, ts, actor, action, cible, detail FROM audit ORDER BY id DESC LIMIT 300").all(); return J({ items: results }); }
  catch (e) { if (/audit/i.test(String(e && e.message))) return J({ items: [], migration: false }); throw e; }
}

async function dipe(db, u, m, b, body) {
  if (m === "GET" && !b) {
    const { results } = await db.prepare("SELECT id, an, ief, data, par, ts FROM dipe_syntheses").all();
    return J({ items: results.map(x => { let d = {}; try { d = JSON.parse(x.data); } catch (e) {} const st = d._st === "valide" ? "valide" : "saisi"; delete d._st; return { id: x.id, an: x.an, ief: x.ief, st, par: x.par, ts: x.ts, d }; }) });
  }
  if (!b) return E(405, "Méthode non autorisée");
  if (m === "PUT") {
    const { an, ief } = body, d = body.d || {};
    if (!/^\d{4}-\d{4}$/.test(String(an)) || !C.IEF.includes(ief) || b !== "dipe_" + an + "_" + C.IEF.indexOf(ief)) return E(400, "Données invalides");
    const st = body.st === "valide" ? "valide" : "saisi";
    if (!(st === "valide" ? vr(u, "dipe", ief) : wr(u, "dipe", ief))) return E(403, "Droits insuffisants");
    const ex = await db.prepare("SELECT data FROM dipe_syntheses WHERE id = ?").bind(b).first();
    if (ex) { let o = {}; try { o = JSON.parse(ex.data); } catch (e) {} if (o._st === "valide" && !vr(u, "dipe", ief)) return E(403, "Fiche validée : modification réservée à l'inspecteur ou au chargé de bureau"); }
    const o = {}; for (const k of DK) { if (!num(d[k])) return E(400, "Valeur invalide : " + k); o[k] = d[k]; }
    const err = dipeCheck(o); if (err.length) return E(400, err[0]);
    o._st = st;
    await db.prepare("INSERT INTO dipe_syntheses(id, an, ief, data, par, ts) VALUES(?, ?, ?, ?, ?, ?) ON CONFLICT(id) DO UPDATE SET data = excluded.data, par = excluded.par, ts = excluded.ts").bind(b, an, ief, JSON.stringify(o), u.email, now()).run();
    return J({ ok: 1 });
  }
  if (m === "DELETE") {
    const x = await db.prepare("SELECT ief FROM dipe_syntheses WHERE id = ?").bind(b).first();
    if (!x) return J({ ok: 1 }); if (!vr(u, "dipe", x.ief)) return E(403, "Droits insuffisants");
    await db.prepare("DELETE FROM dipe_syntheses WHERE id = ?").bind(b).run(); return J({ ok: 1 });
  }
  return E(405, "Méthode non autorisée");
}

async function etabImport(db, u, body) {
  if (!adm(u)) return E(403, "Réservé à l'administrateur");
  const r = body.r, items = body.items, isDipe = r === "dipe";
  if (!C.REG.includes(r) || !Array.isArray(items) || !items.length || items.length > 500) return E(400, "Données invalides (rubrique ou lot de 1 à 500 lignes)");
  const seen = new Map(), bad = [], codes = new Map();
  items.forEach((x, i) => {
    const nom = String(x && x.nom || "").replace(/\s+/g, " ").trim(), ief = x && x.ief, typ = r === "sec" || isDipe ? x.typ : null, statut = x && x.statut ? x.statut : null;
    if (!nom || nom.length > 150 || !C.IEF.includes(ief) || (r === "sec" && !["long", "court"].includes(typ)) || (statut && !STATUTS.includes(statut))) { bad.push(i + 1); return; }
    if (isDipe) {
      const code = String(x.code || "").trim().toUpperCase(), id = CODE_RE.test(code) ? etIdD(ief, code) : null;
      if (!id || !C.DT.includes(typ) || !statut || (codes.has(code) && codes.get(code) !== id)) { bad.push(i + 1); return; }
      codes.set(code, id); seen.set(id, { id, ief, nom, typ, statut, code, district: "", commune: "" }); return;
    }
    seen.set(etId(r, ief, nom), { id: etId(r, ief, nom), ief, nom, typ, statut, district: txt(x.district), commune: txt(x.commune) });
  });
  if (bad.length) return E(400, "Lignes invalides : " + bad.slice(0, 10).join(", "));
  if (isDipe) {
    try {
      const { results } = await db.prepare("SELECT id, code FROM etab WHERE r = 'dipe' AND deleted = 0 AND code IS NOT NULL").all(), pris = new Map(results.map(e => [e.code, e.id]));
      const cf = [...codes].filter(([c, id]) => pris.has(c) && pris.get(c) !== id).map(([c]) => c);
      if (cf.length) return E(409, "Codes déjà attribués à une structure d'une autre IEF : " + cf.slice(0, 10).join(", "));
    } catch (e) { if (/code/i.test(String(e && e.message))) return E(409, MIG12); throw e; }
  }
  const ex = await db.prepare("SELECT id, deleted FROM etab WHERE r = ?").bind(r).all();
  const had = new Map(ex.results.map(e => [e.id, e.deleted])); let created = 0, updated = 0; const t = now();
  // Le statut n'est écrit que s'il est fourni : l'import sans statut reste possible tant que la migration 0007 n'est pas appliquée.
  const withSt = [...seen.values()].some(x => x.statut);
  const st = [...seen.values()].map(x => {
    had.has(x.id) && !had.get(x.id) ? updated++ : created++;
    if (isDipe) return db.prepare("INSERT INTO etab(id, r, ief, nom, typ, ts, deleted, district, commune, statut, code) VALUES(?, ?, ?, ?, ?, ?, 0, '', '', ?, ?) ON CONFLICT(id) DO UPDATE SET nom = excluded.nom, typ = excluded.typ, statut = excluded.statut, code = excluded.code, ts = excluded.ts, deleted = 0").bind(x.id, r, x.ief, x.nom, x.typ, t, x.statut, x.code);
    return withSt
      ? db.prepare("INSERT INTO etab(id, r, ief, nom, typ, ts, deleted, district, commune, statut) VALUES(?, ?, ?, ?, ?, ?, 0, ?, ?, ?) ON CONFLICT(id) DO UPDATE SET nom = excluded.nom, typ = excluded.typ, district = excluded.district, commune = excluded.commune, statut = COALESCE(excluded.statut, etab.statut), ts = excluded.ts, deleted = 0").bind(x.id, r, x.ief, x.nom, x.typ, t, x.district, x.commune, x.statut)
      : db.prepare("INSERT INTO etab(id, r, ief, nom, typ, ts, deleted, district, commune) VALUES(?, ?, ?, ?, ?, ?, 0, ?, ?) ON CONFLICT(id) DO UPDATE SET nom = excluded.nom, typ = excluded.typ, district = excluded.district, commune = excluded.commune, ts = excluded.ts, deleted = 0").bind(x.id, r, x.ief, x.nom, x.typ, t, x.district, x.commune);
  });
  try { await db.batch(st); }
  catch (e) { const m = String(e && e.message); if (isDipe && /code/i.test(m)) return E(409, MIG12); if (/statut/i.test(m)) return E(409, "Migration 0007 non appliquée sur la base D1 (colonne statut manquante)."); if (/district|commune/i.test(m)) return E(409, "Migration 0006 non appliquée sur la base D1 (colonnes district et commune manquantes)."); throw e; }
  if (isDipe) await audit(db, u.email, "Import des structures DIPE", "", created + " créée(s), " + updated + " mise(s) à jour");
  return J({ ok: 1, created, updated, ignored: items.length - seen.size });
}

// ---- Recrutement au CI (phases 1 et 2) : une fiche par année, phase et IEF, stockée dans « fiches » (r = 'ci').
// Comme la synthèse DIPE, le tableau des 4 IEF est visible de tous les comptes connectés ; chaque IEF saisit la sienne.
const CI_STAT = ["pub", "np"], CI_SEXE = ["g", "f"], CI_IND = ["obj", "ins", "san", "han"];
const CI_K = CI_IND.flatMap(i => CI_STAT.flatMap(s => CI_SEXE.map(g => i + "_" + s + "_" + g)));
const CI_T = ["t_com", "t_dif", "t_sol", "t_sug"];
const ciSeeAll = u => ["admin", "ia", "pl", "b:ci"].includes(u.profil) || (!scopedIef(u) && hasR(u, "ci"));
function ciCheck(d) {
  const e = [], N = { pub: "public", np: "non public" }, S = { g: "garçons", f: "filles" };
  for (const s of CI_STAT) for (const g of CI_SEXE) {
    const ins = d["ins_" + s + "_" + g] || 0;
    if ((d["san_" + s + "_" + g] || 0) > ins) e.push("Inscrits sans acte de naissance supérieurs aux inscrits (" + N[s] + ", " + S[g] + ").");
    if ((d["han_" + s + "_" + g] || 0) > ins) e.push("Inscrits handicapés supérieurs aux inscrits (" + N[s] + ", " + S[g] + ").");
  }
  return e;
}
async function recrutementCi(db, u, m, b, body) {
  if (m === "GET" && !b) {
    // Cloisonnement : le tableau des 4 IEF est réservé à l'administrateur, à l'Inspection d'Académie, aux planificateurs
    // et au chargé de bureau du Recrutement CI ; un agent ou un inspecteur d'IEF ne reçoit que les données de son IEF.
    const own = scopedIef(u), all = ciSeeAll(u);
    if (!all && !own) return J({ items: [] });
    const { results } = await (all ? db.prepare("SELECT id, an, ief, com, st, data, par, ts FROM fiches WHERE r = 'ci' AND deleted = 0") : db.prepare("SELECT id, an, ief, com, st, data, par, ts FROM fiches WHERE r = 'ci' AND deleted = 0 AND ief = ?").bind(own)).all();
    return J({ items: results.map(x => { let d = {}; try { d = JSON.parse(x.data); } catch (e) {} return { id: x.id, an: x.an, ph: x.com === "P2" ? 2 : 1, ief: x.ief, st: x.st === "valide" ? "valide" : "saisi", par: x.par, ts: x.ts, d }; }) });
  }
  if (!b) return E(405, "Méthode non autorisée");
  if (m === "PUT") {
    const { an, ief } = body, ph = +body.ph, d = body.d || {};
    if (!/^\d{4}-\d{4}$/.test(String(an)) || ![1, 2].includes(ph) || !C.IEF.includes(ief) || b !== "ci_" + an + "_" + ph + "_" + C.IEF.indexOf(ief)) return E(400, "Données invalides");
    const st = body.st === "valide" ? "valide" : "saisi";
    if (!(st === "valide" ? vr(u, "ci", ief) : wr(u, "ci", ief))) return E(403, "Droits insuffisants");
    const ex = await db.prepare("SELECT st, deleted FROM fiches WHERE id = ?").bind(b).first();
    if (ex && !ex.deleted && ex.st === "valide" && !vr(u, "ci", ief)) return E(403, "Fiche validée : modification réservée à l'inspecteur ou au chargé de bureau");
    const o = {};
    // L'objectif planifié est fixé une seule fois, dans la phase 1 ; la phase 2 ne porte que les inscrits.
    for (const k of CI_K) { if (ph === 2 && k.startsWith("obj_")) { o[k] = 0; continue; } if (!num(d[k])) return E(400, "Valeur invalide : " + k); o[k] = d[k]; }
    for (const k of CI_T) { const v = d[k] == null ? "" : String(d[k]); if (v.length > 3000) return E(400, "Texte trop long : " + k); o[k] = v.trim(); }
    const err = ciCheck(o); if (err.length) return E(400, err[0]);
    await db.prepare("INSERT INTO fiches(id, r, an, ief, com, st, data, par, ts, deleted) VALUES(?, 'ci', ?, ?, ?, ?, ?, ?, ?, 0) ON CONFLICT(id) DO UPDATE SET st = excluded.st, data = excluded.data, par = excluded.par, ts = excluded.ts, deleted = 0")
      .bind(b, an, ief, "P" + ph, st, JSON.stringify(o), u.email, now()).run();
    return J({ ok: 1 });
  }
  if (m === "DELETE") {
    const x = await db.prepare("SELECT ief, r, deleted FROM fiches WHERE id = ?").bind(b).first();
    if (!x || x.deleted || x.r !== "ci") return J({ ok: 1 }); if (!vr(u, "ci", x.ief)) return E(403, "Droits insuffisants");
    await db.prepare("UPDATE fiches SET deleted = 1, data = '{}', ts = ? WHERE id = ?").bind(now(), b).run(); return J({ ok: 1 });
  }
  return E(405, "Méthode non autorisée");
}

// ---- Évaluations : pré-test, post-test, 1re, 2e et 3e évaluations (une fiche par année, évaluation et IEF, dans « fiches » avec r = 'ev').
// Même cloisonnement que le Recrutement CI : le tableau des 4 IEF est réservé à l'administrateur, à l'Inspection d'Académie,
// aux planificateurs et au chargé de bureau des évaluations ; un agent ou un inspecteur d'IEF ne reçoit que les données de son IEF.
const EV_L = ["ci", "cp", "ce1", "ce2", "cm1", "cm2"];
const EV_F = ["eff_pub_c", "eff_pub_g", "eff_pub_f", "eff_np_c", "eff_np_g", "eff_np_f", "eff_ins_g", "eff_ins_f", "tst_pub_g", "tst_pub_f", "tst_np_g", "tst_np_f", "tst_ins_g", "tst_ins_f", "mai_pub_g", "mai_pub_f", "mai_np_g", "mai_np_f", "mai_ins_g", "mai_ins_f"];
const EV_D = { pre: ["lec", "mat"], post: ["lec", "mat"], e1: ["lc", "mat", "ist"], e2: ["lc", "mat", "ist"], e3: ["lc", "mat", "ist"] };
const EV_DN = { lec: "Lecture", mat: "Mathématiques", lc: "Langue et communication", ist: "IST" };
const EV_T = ["t_com", "t_dif", "t_sol", "t_sug"];
const evSeeAll = u => ["admin", "ia", "pl", "b:ev"].includes(u.profil) || (!scopedIef(u) && hasR(u, "ev"));
function evCheck(d, ev) {
  const e = [], SX = { g: "garçons", f: "filles" };
  for (const dc of EV_D[ev]) for (const l of EV_L) for (const x of ["g", "f"]) {
    const v = k => d[dc + "_" + l + "_" + k + "_" + x] || 0, w = (a, b, msg) => { if (v(a) > v(b)) e.push(EV_DN[dc] + " — " + l.toUpperCase() + " : " + msg + " (" + SX[x] + ")."); };
    w("tst_pub", "eff_pub", "élèves testés (public) supérieurs aux effectifs"); w("tst_np", "eff_np", "élèves testés (non public) supérieurs aux effectifs");
    w("mai_pub", "tst_pub", "élèves ayant atteint le seuil (public) supérieurs aux élèves testés"); w("mai_np", "tst_np", "élèves ayant atteint le seuil (non public) supérieurs aux élèves testés");
    w("eff_ins", "eff_pub", "insérés/réinsérés supérieurs aux effectifs du public"); w("tst_ins", "tst_pub", "insérés/réinsérés testés supérieurs aux testés du public");
    w("tst_ins", "eff_ins", "insérés/réinsérés testés supérieurs aux insérés/réinsérés"); w("mai_ins", "tst_ins", "insérés/réinsérés ayant atteint le seuil supérieurs aux testés"); w("mai_ins", "mai_pub", "insérés/réinsérés ayant atteint le seuil supérieurs à ceux du public");
  }
  return e;
}
async function evaluations(db, u, m, b, body) {
  if (m === "GET" && !b) {
    const own = scopedIef(u), all = evSeeAll(u);
    if (!all && !own) return J({ items: [] });
    const { results } = await (all ? db.prepare("SELECT id, an, ief, com, st, data, par, ts FROM fiches WHERE r = 'ev' AND deleted = 0") : db.prepare("SELECT id, an, ief, com, st, data, par, ts FROM fiches WHERE r = 'ev' AND deleted = 0 AND ief = ?").bind(own)).all();
    return J({ items: results.map(x => { let d = {}; try { d = JSON.parse(x.data); } catch (e) {} return { id: x.id, an: x.an, ev: x.com, ief: x.ief, st: x.st === "valide" ? "valide" : "saisi", par: x.par, ts: x.ts, d }; }) });
  }
  if (!b) return E(405, "Méthode non autorisée");
  if (m === "PUT") {
    const { an, ief, ev } = body, d = body.d || {};
    if (!/^\d{4}-\d{4}$/.test(String(an)) || !EV_D[ev] || !C.IEF.includes(ief) || b !== "ev_" + an + "_" + ev + "_" + C.IEF.indexOf(ief)) return E(400, "Données invalides");
    const st = body.st === "valide" ? "valide" : "saisi";
    if (!(st === "valide" ? vr(u, "ev", ief) : wr(u, "ev", ief))) return E(403, "Droits insuffisants");
    const ex = await db.prepare("SELECT st, deleted FROM fiches WHERE id = ?").bind(b).first();
    if (ex && !ex.deleted && ex.st === "valide" && !vr(u, "ev", ief)) return E(403, "Fiche validée : modification réservée à l'inspecteur ou au chargé de bureau");
    const o = {};
    for (const dc of EV_D[ev]) {
      for (const l of EV_L) for (const f of EV_F) { const k = dc + "_" + l + "_" + f, v = d[k] == null ? 0 : d[k]; if (!num(v)) return E(400, "Valeur invalide : " + k); o[k] = v; }
      for (const t of EV_T) { const k = dc + "_" + t, v = d[k] == null ? "" : String(d[k]); if (v.length > 3000) return E(400, "Texte trop long : " + k); o[k] = v.trim(); }
    }
    const err = evCheck(o, ev); if (err.length) return E(400, err[0]);
    await db.prepare("INSERT INTO fiches(id, r, an, ief, com, st, data, par, ts, deleted) VALUES(?, 'ev', ?, ?, ?, ?, ?, ?, ?, 0) ON CONFLICT(id) DO UPDATE SET st = excluded.st, data = excluded.data, par = excluded.par, ts = excluded.ts, deleted = 0")
      .bind(b, an, ief, ev, st, JSON.stringify(o), u.email, now()).run();
    return J({ ok: 1 });
  }
  if (m === "DELETE") {
    const x = await db.prepare("SELECT ief, r, deleted FROM fiches WHERE id = ?").bind(b).first();
    if (!x || x.deleted || x.r !== "ev") return J({ ok: 1 }); if (!vr(u, "ev", x.ief)) return E(403, "Droits insuffisants");
    await db.prepare("UPDATE fiches SET deleted = 1, data = '{}', ts = ? WHERE id = ?").bind(now(), b).run(); return J({ ok: 1 });
  }
  return E(405, "Méthode non autorisée");
}

// ---- Effectifs et groupes pédagogiques des écoles élémentaires publiques (pièce périodique n°4) :
// une fiche par année et par IEF contenant la liste des écoles (stockée dans « fiches » avec r = 'gp').
// Droits de la rubrique Élémentaire (b:elem, w:elem, v:elem) ; même cloisonnement que le Recrutement CI.
const GP_L = ["ci", "cp", "ce1", "ce2", "cm1", "cm2"];
const GP_LANG = ["Wolof", "Seereer", "Pulaar", "Sooninke", "Joola", "Mandinka", "Saafi-saafi", "Balant"];
const gpSeeAll = u => ["admin", "ia", "pl", "b:elem"].includes(u.profil) || (!scopedIef(u) && hasR(u, "elem"));
function gpClean(rows) {
  if (!Array.isArray(rows) || rows.length > 500) return { err: "Liste des écoles invalide (500 écoles au maximum)" };
  const out = [], seen = new Set();
  for (const x of rows) {
    if (!x || typeof x !== "object") return { err: "Ligne invalide" };
    const nom = String(x.nom || "").replace(/\s+/g, " ").trim(), cle = nom.toLowerCase();
    if (!nom || nom.length > 150) return { err: "Nom d'école manquant ou trop long (150 caractères maximum)" };
    if (seen.has(cle)) return { err: "École en double : " + nom };
    seen.add(cle);
    const code = String(x.code || "").trim(), lang = String(x.lang || "").trim(), dir = String(x.dir || "").replace(/\s+/g, " ").trim(), tel = String(x.tel || "").trim();
    if (code.length > 30 || !/^[A-Za-z0-9._\/ -]*$/.test(code)) return { err: nom + " : code administratif invalide (30 caractères maximum)" };
    if (lang && !GP_LANG.includes(lang)) return { err: nom + " : langue nationale inconnue" };
    if (dir.length > 100) return { err: nom + " : nom du directeur trop long" };
    if (tel.length > 30 || !/^[0-9+().\/ -]*$/.test(tel)) return { err: nom + " : numéro de téléphone invalide" };
    const o = { nom, code, lang, dir, tel };
    for (const l of GP_L) {
      const n = x[l + "_n"] == null ? 0 : x[l + "_n"], e = x[l + "_e"] == null ? 0 : x[l + "_e"];
      if (!num(n) || !num(e)) return { err: nom + " : valeur invalide pour " + l.toUpperCase() };
      if (e > 0 && n < 1) return { err: nom + " : " + l.toUpperCase() + " — effectif sans groupe pédagogique" };
      o[l + "_n"] = n; o[l + "_e"] = e;
    }
    out.push(o);
  }
  return { rows: out };
}
async function effectifsGp(db, u, m, b, body) {
  if (m === "GET" && !b) {
    const own = scopedIef(u), all = gpSeeAll(u);
    if (!all && !own) return J({ items: [] });
    const { results } = await (all ? db.prepare("SELECT id, an, ief, st, data, par, ts FROM fiches WHERE r = 'gp' AND deleted = 0") : db.prepare("SELECT id, an, ief, st, data, par, ts FROM fiches WHERE r = 'gp' AND deleted = 0 AND ief = ?").bind(own)).all();
    return J({ items: results.map(x => { let d = {}; try { d = JSON.parse(x.data); } catch (e) {} return { id: x.id, an: x.an, ief: x.ief, st: x.st === "valide" ? "valide" : "saisi", par: x.par, ts: x.ts, d }; }) });
  }
  if (!b) return E(405, "Méthode non autorisée");
  if (m === "PUT") {
    const { an, ief } = body, d = body.d || {};
    if (!/^\d{4}-\d{4}$/.test(String(an)) || !C.IEF.includes(ief) || b !== "gp_" + an + "_" + C.IEF.indexOf(ief)) return E(400, "Données invalides");
    const st = body.st === "valide" ? "valide" : "saisi";
    if (!(st === "valide" ? vr(u, "elem", ief) : wr(u, "elem", ief))) return E(403, "Droits insuffisants");
    const ex = await db.prepare("SELECT st, deleted FROM fiches WHERE id = ?").bind(b).first();
    if (ex && !ex.deleted && ex.st === "valide" && !vr(u, "elem", ief)) return E(403, "Fiche validée : modification réservée à l'inspecteur ou au chargé de bureau");
    const c = gpClean(d.rows); if (c.err) return E(400, c.err);
    await db.prepare("INSERT INTO fiches(id, r, an, ief, com, st, data, par, ts, deleted) VALUES(?, 'gp', ?, ?, 'GP', ?, ?, ?, ?, 0) ON CONFLICT(id) DO UPDATE SET st = excluded.st, data = excluded.data, par = excluded.par, ts = excluded.ts, deleted = 0")
      .bind(b, an, ief, st, JSON.stringify({ rows: c.rows }), u.email, now()).run();
    return J({ ok: 1, ecoles: c.rows.length });
  }
  if (m === "DELETE") {
    const x = await db.prepare("SELECT ief, r, deleted FROM fiches WHERE id = ?").bind(b).first();
    if (!x || x.deleted || x.r !== "gp") return J({ ok: 1 }); if (!vr(u, "elem", x.ief)) return E(403, "Droits insuffisants");
    await db.prepare("UPDATE fiches SET deleted = 1, data = '{}', ts = ? WHERE id = ?").bind(now(), b).run(); return J({ ok: 1 });
  }
  return E(405, "Méthode non autorisée");
}

const VERSION = "2027-01-06";
const FONCTIONS = ["parametres", "droits", "modeles", "invitation", "verrouillage", "sauvegarde", "restauration", "sessions", "journal-acces", "notifications", "annee", "double-authentification", "dipe-registre", "recrutement-ci", "bilan-ci", "evaluations", "effectifs-gp", "style-navigation-global"];
async function diagnostic(db, u) {
  if (!adm(u)) return E(403, "Réservé à l'administrateur");
  const names = new Set((await db.prepare("SELECT name FROM sqlite_master WHERE type = 'table'").all()).results.map(x => x.name));
  const cols = async t => names.has(t) ? new Set((await db.prepare("PRAGMA table_info(" + t + ")").all()).results.map(x => x.name)) : new Set();
  const [cu, ce] = [await cols("users"), await cols("etab")];
  const T = (t, mig) => ({ ok: names.has(t), label: "Table « " + t + " »", fix: "Appliquer les migrations (" + mig + ") : npm run db:distante" });
  const checks = [T("users", "0001"), T("sessions", "0001"), T("fiches", "0001"), T("etab", "0001"), T("cal", "0001"), T("custom_profiles", "0003"), T("dipe_syntheses", "0004"),
    { ok: cu.has("droits") && cu.has("must_change") && cu.has("last_login") && names.has("audit") && names.has("settings"), label: "Droits par utilisateur, journal d'activité et paramètres (users, audit, settings)", fix: "Appliquer la migration 0008 : npm run db:distante" },
    { ok: cu.has("modele_id") && cu.has("etat") && cu.has("echecs") && cu.has("verrou_jusqua") && cu.has("invite_hash") && names.has("modeles"), label: "Invitations, modèles de droits et verrouillage des comptes (users, modeles)", fix: "Appliquer la migration 0009 : npm run db:distante" },
    { ok: cu.has("totp_on") && cu.has("totp_secret") && cu.has("totp_recovery") && cu.has("totp_last"), label: "Double authentification (users)", fix: "Appliquer la migration 0011 : npm run db:distante" },
    { ok: names.has("acces") && names.has("notifs") && (await cols("sessions")).has("last_seen"), label: "Sessions détaillées, journal d'accès et notifications (sessions, acces, notifs)", fix: "Appliquer la migration 0010 : npm run db:distante" },
    { ok: cu.has("prenom") && cu.has("telephone"), label: "Colonnes prénom / nom / téléphone (users)", fix: "Appliquer la migration 0002_user_details : npm run db:distante" },
    { ok: ce.has("typ"), label: "Colonne type de lycée (etab)", fix: "Appliquer la migration 0002_type_lycee : npm run db:distante" },
    { ok: ce.has("district") && ce.has("commune"), label: "Colonnes district / commune (etab) — import Excel", fix: "Appliquer la migration 0006 : npm run db:distante" },
    { ok: ce.has("code"), label: "Code des établissements DIPE (etab)", fix: "Appliquer la migration 0012 : npm run db:distante" },
    { ok: ce.has("statut"), label: "Colonne statut d'établissement (etab)", fix: "Appliquer la migration 0007 : npm run db:distante" }];
  const n = async t => names.has(t) ? ((await db.prepare("SELECT COUNT(*) AS n FROM " + t).first()) || {}).n || 0 : 0;
  return J({ version: VERSION, checks, counts: { users: await n("users"), fiches: await n("fiches"), etab: await n("etab") } });
}

async function quantum(db, u, m, b, body) {
  if (m === "GET" && !b) {
    // Cloisonnement : chaque IEF ne voit que son propre tableau ; l'administration voit tout.
    const own = /^[ia]:/.test(u.profil) ? u.profil.slice(2) : null, all = ["admin", "ia", "pl", "b:qh"].includes(u.profil) || (!own && hasR(u, "qh"));
    if (!all && !own) return J({ items: [] });
    const { results } = await (own ? db.prepare("SELECT id, an, ief, com, st, data, par, ts FROM fiches WHERE r = 'qh' AND deleted = 0 AND ief = ?").bind(own) : db.prepare("SELECT id, an, ief, com, st, data, par, ts FROM fiches WHERE r = 'qh' AND deleted = 0")).all();
    return J({ items: results.map(x => { let d = {}; try { d = JSON.parse(x.data); } catch (e) {} return { id: x.id, an: x.an, t: x.com, ief: x.ief, st: x.st === "valide" ? "valide" : "saisi", par: x.par, ts: x.ts, d }; }) });
  }
  if (!b) return E(405, "Méthode non autorisée");
  if (m === "PUT") {
    const { an, t, ief } = body, d = body.d || {};
    if (!/^\d{4}-\d{4}$/.test(String(an)) || !TRIM.includes(t) || !C.IEF.includes(ief) || b !== "qh_" + an + "_" + t + "_" + C.IEF.indexOf(ief)) return E(400, "Données invalides");
    const st = body.st === "valide" ? "valide" : "saisi";
    if (!(st === "valide" ? vr(u, "qh", ief) : wr(u, "qh", ief))) return E(403, "Droits insuffisants");
    const ex = await db.prepare("SELECT st, deleted FROM fiches WHERE id = ?").bind(b).first();
    if (ex && !ex.deleted && ex.st === "valide" && !vr(u, "qh", ief)) return E(403, "Fiche validée : modification réservée à l'inspecteur ou au chargé de bureau");
    const o = {};
    for (const k of QI) { if (!num(d[k])) return E(400, "Valeur invalide : " + k); o[k] = d[k]; }
    for (const k of QH) { const v = d[k]; if (typeof v !== "number" || !isFinite(v) || v < 0 || v > 1e7) return E(400, "Valeur invalide : " + k); o[k] = Math.round(v * 100) / 100; }
    for (const k of QT) { const v = d[k] == null ? "" : String(d[k]); if (v.length > 3000) return E(400, "Texte trop long : " + k); o[k] = v.trim(); }
    await db.prepare("INSERT INTO fiches(id, r, an, ief, com, st, data, par, ts, deleted) VALUES(?, 'qh', ?, ?, ?, ?, ?, ?, ?, 0) ON CONFLICT(id) DO UPDATE SET st = excluded.st, data = excluded.data, par = excluded.par, ts = excluded.ts, deleted = 0")
      .bind(b, an, ief, t, st, JSON.stringify(o), u.email, now()).run();
    return J({ ok: 1 });
  }
  if (m === "DELETE") {
    const x = await db.prepare("SELECT ief, r, deleted FROM fiches WHERE id = ?").bind(b).first();
    if (!x || x.deleted || x.r !== "qh") return J({ ok: 1 }); if (!vr(u, "qh", x.ief)) return E(403, "Droits insuffisants");
    await db.prepare("UPDATE fiches SET deleted = 1, data = '{}', ts = ? WHERE id = ?").bind(now(), b).run(); return J({ ok: 1 });
  }
  return E(405, "Méthode non autorisée");
}

// PHARES : chaque IEF ne voit que son propre rapport ; l'administration (admin, IA, planificateur, chargé de bureau PHARES) voit tout.
const phOwn = u => /^[ia]:/.test(u.profil) ? u.profil.slice(2) : null;
const phAll = u => ["admin", "ia", "pl", "b:ph"].includes(u.profil) || (!phOwn(u) && hasR(u, "ph"));
async function phares(db, u, m, b, body) {
  if (m === "GET" && !b) {
    const own = phAll(u) ? null : phOwn(u); if (!phAll(u) && !own) return J({ items: [] });
    const { results } = await (own ? db.prepare("SELECT id, an, ief, com, st, data, par, ts FROM fiches WHERE r = 'ph' AND deleted = 0 AND ief = ?").bind(own) : db.prepare("SELECT id, an, ief, com, st, data, par, ts FROM fiches WHERE r = 'ph' AND deleted = 0")).all();
    return J({ items: results.map(x => { let d = {}; try { d = JSON.parse(x.data); } catch (e) {} return { id: x.id, an: x.an, t: x.com, ief: x.ief, st: x.st === "valide" ? "valide" : "saisi", par: x.par, ts: x.ts, d }; }) });
  }
  if (!b) return E(405, "Méthode non autorisée");
  if (m === "PUT") {
    const { an, t, ief } = body, d = body.d || {};
    if (!/^\d{4}-\d{4}$/.test(String(an)) || !PTRIM.includes(t) || !C.IEF.includes(ief) || b !== "ph_" + an + "_" + t + "_" + C.IEF.indexOf(ief)) return E(400, "Données invalides");
    const st = body.st === "valide" ? "valide" : "saisi";
    if (!(st === "valide" ? vr(u, "ph", ief) : wr(u, "ph", ief))) return E(403, "Droits insuffisants");
    const ex = await db.prepare("SELECT st, deleted FROM fiches WHERE id = ?").bind(b).first();
    if (ex && !ex.deleted && ex.st === "valide" && !vr(u, "ph", ief)) return E(403, "Fiche validée : modification réservée à l'inspecteur ou au chargé de bureau");
    const o = {};
    for (const k of PN) { const v = d[k] === undefined ? 0 : d[k]; if (!num(v)) return E(400, "Valeur invalide : " + k); o[k] = v; }
    for (const k of PP) { const v = d[k] == null ? "" : d[k]; if (!["", "o", "n"].includes(v)) return E(400, "Valeur invalide : " + k); o[k] = v; }
    for (const k of PT) { const v = d[k] == null ? "" : String(d[k]); if (v.length > 3000) return E(400, "Texte trop long : " + k); o[k] = v.trim(); }
    const act = Array.isArray(d.act) ? d.act : []; if (act.length > 30) return E(400, "Trop de lignes d'activités (30 maximum)");
    o.act = []; for (const x of act) { const a = String(x && x.a || "").trim(), ob = String(x && x.o || "").trim(), n = x && x.n || ""; if (a.length > 500 || ob.length > 500 || !["", ...PNIV].includes(n)) return E(400, "Activité invalide"); if (a || ob || n) o.act.push({ a, n, o: ob }); }
    const err = pharesCheck(o); if (err.length) return E(400, err[0]);
    await db.prepare("INSERT INTO fiches(id, r, an, ief, com, st, data, par, ts, deleted) VALUES(?, 'ph', ?, ?, ?, ?, ?, ?, ?, 0) ON CONFLICT(id) DO UPDATE SET st = excluded.st, data = excluded.data, par = excluded.par, ts = excluded.ts, deleted = 0")
      .bind(b, an, ief, t, st, JSON.stringify(o), u.email, now()).run();
    return J({ ok: 1 });
  }
  if (m === "DELETE") {
    const x = await db.prepare("SELECT ief, r, deleted FROM fiches WHERE id = ?").bind(b).first();
    if (!x || x.deleted || x.r !== "ph") return J({ ok: 1 }); if (!vr(u, "ph", x.ief)) return E(403, "Droits insuffisants");
    await db.prepare("UPDATE fiches SET deleted = 1, data = '{}', ts = ? WHERE id = ?").bind(now(), b).run(); return J({ ok: 1 });
  }
  return E(405, "Méthode non autorisée");
}

export async function onRequest({ request, env }) {
  const db = env.DB; if (!db) return E(500, "Base de données non liée : le binding « DB » est manquant");
  const url = new URL(request.url), [a, b] = url.pathname.replace(/^\/api\/?/, "").split("/").filter(Boolean), m = request.method;
  try {
    let body = {};
    if (m !== "GET") {
      const o = request.headers.get("Origin"); if (o && o !== url.origin) return E(403, "Origine refusée");
      const t = await request.text(); if (t) { try { body = JSON.parse(t); } catch (e) { return E(400, "JSON invalide"); } }
    }
    if (a === "version" && m === "GET") return J({ version: VERSION, fonctions: FONCTIONS });
    if (a === "login" && m === "POST") return await login(db, request, body, url);
    if (a === "logout" && m === "POST") {
      const u = await session(db, request); if (u) await db.prepare("DELETE FROM sessions WHERE token_hash = ?").bind(u.th).run();
      return Jc({ ok: 1 }, 200, [cookie("", 0, url, "sid"), cookie("", 0, url, "ief_session")]);
    }
    if (a === "invitation" && m === "GET") return await invitationGet(db, url);
    if (a === "invitation" && m === "POST") return await invitationPost(db, body);
    if (a === "cron" && (m === "POST" || m === "GET")) {
      const k = (request.headers.get("Authorization") || "").replace(/^Bearer\s+/i, "") || request.headers.get("X-Cron-Key") || "";
      if (!env.CRON_SECRET || k.length !== String(env.CRON_SECRET).length || (await sha256(k)) !== (await sha256(String(env.CRON_SECRET)))) return E(401, "Clé de planification invalide");
      const SET = await getSet(db); if (SET.notif_on !== 1 && SET.notif_admin !== 1) return J({ ok: 1, desactive: true });
      return J(await notifRun(db, env, SET, url, false));
    }
    const u = await session(db, request); if (!u) return E(401, "Non connecté");
    const mfaSet = await getSetC(db), mfaPol = +mfaSet.mfa_obligatoire || 0;
    if (a === "session" && m === "GET") {
      let row = null;
      try { row = await db.prepare("SELECT prenom, nom, ief FROM users WHERE id = ?").bind(u.id).first(); } catch (e) {}
      const nom = row ? [row.prenom, row.nom].filter(Boolean).join(" ").trim() : "";
      return J({ authenticated: true, user: { email: u.email, role: u.profil, nom: nom || u.email, ief: (row && row.ief) || null } });
    }
    if (a === "indicators" && m === "GET") {
      const an = (url.searchParams.get("an") || "").trim(), ief = (url.searchParams.get("ief") || "").trim();
      const norm = v => String(v == null ? "" : v).normalize("NFD").replace(/[\u0300-\u036f]/g, "").toLowerCase().replace(/\s+/g, " ").trim();
      const RUB = [
        { key: "pilotage", fiche: "Pilotage", title: "Pilotage", sub: "Effectif total", aliases: ["pilotage"] },
        { key: "dipe", fiche: "DIPE", title: "DIPE", sub: "Taux brut de préscolarisation (%)", aliases: ["dipe"], src: "dipe" },
        { key: "element", fiche: "Élémentaire", title: "Élémentaire", sub: "Élèves par classe", aliases: ["elementaire", "element"] },
        { key: "fond", fiche: "Cycle fondamental", title: "Cycle fondamental", sub: "Élèves par classe", aliases: ["fondamental", "cycle fondamental", "fond"] },
        { key: "second", fiche: "Secondaire", title: "Secondaire", sub: "Élèves par classe", aliases: ["secondaire", "second"] },
        { key: "daara", fiche: "Daara / EBJA", title: "Daara / EBJA", sub: "Apprentis par facilitateur", aliases: ["daara", "ebja", "daara / ebja", "daara/ebja"] },
        { key: "complet", fiche: "Complétude", title: "Complétude", sub: "Fiches reçues", aliases: ["completude", "complet"] },
        { key: "parite", fiche: "Parité F/G", title: "Parité F/G", sub: "Indice global", aliases: ["parite", "parite f/g", "parite fg"] }
      ];
      const fr = ief
        ? await db.prepare("SELECT r, COUNT(*) AS n FROM fiches WHERE an = ? AND ief = ? AND deleted = 0 GROUP BY r").bind(an, ief).all()
        : await db.prepare("SELECT r, COUNT(*) AS n FROM fiches WHERE an = ? AND deleted = 0 GROUP BY r").bind(an).all();
      const counts = new Map();
      for (const row of (fr.results || [])) { const k = norm(row.r); if (k) counts.set(k, (counts.get(k) || 0) + Number(row.n || 0)); }
      const dr = ief
        ? await db.prepare("SELECT COUNT(*) AS n FROM dipe_syntheses WHERE an = ? AND ief = ?").bind(an, ief).first()
        : await db.prepare("SELECT COUNT(*) AS n FROM dipe_syntheses WHERE an = ?").bind(an).first();
      const dipeCount = Number((dr && dr.n) || 0);
      const er = ief
        ? await db.prepare("SELECT COUNT(*) AS n FROM etab WHERE deleted = 0 AND ief = ?").bind(ief).first()
        : await db.prepare("SELECT COUNT(*) AS n FROM etab WHERE deleted = 0").first();
      const indicators = RUB.map(r => {
        let count = 0;
        if (r.src === "dipe") count = dipeCount;
        else for (const al of r.aliases) count += counts.get(norm(al)) || 0;
        return { key: r.key, fiche: r.fiche, title: r.title, sub: r.sub, count, status: count > 0 ? "recu" : "attente" };
      });
      return J({
        an, ief: ief || null, generatedAt: new Date().toISOString(),
        totals: { fiches: indicators.filter(i => i.key !== "dipe").reduce((s, i) => s + i.count, 0), dipe: dipeCount, etablissements: Number((er && er.n) || 0) },
        indicators
      });
    }
    // État de la double authentification : calculé une seule fois, et seulement si nécessaire.
    let mfaOn = null, mfaDone = false;
    const mfaState = async () => { if (!mfaDone) { mfaOn = await totpOn(db, u.id); mfaDone = true; } return mfaOn; };
    let mfaReq = false;
    if (mfaPol > 0) { const on = await mfaState(); mfaReq = on === 0 && (mfaPol === 2 || u.profil === "admin"); }
    if (mfaReq && !["2fa", "me", "session", "password"].includes(a) && !(a === "settings" && m === "GET")) return J({ error: "La double authentification est obligatoire : activez-la pour continuer.", mfaRequis: true }, 403);
    if ((a === "me" || a === "session") && m === "GET") return J({ id: u.id, email: u.email, profil: u.profil, droits: u.dr, mustChange: u.mc, version: VERSION, mfa: { on: mfaOn === null ? (await totpOn(db, u.id)) === 1 : mfaOn === 1, requis: mfaReq } });
    if (a === "2fa" && m === "POST") return await mfaApi(db, env, u, b, body, mfaSet);
    if (a === "password" && m === "POST") return await changePassword(db, u, body);
    if (a === "audit" && m === "GET") return await auditList(db, u);
    if (a === "settings" && m === "GET") { const x = await getSet(db); return J(adm(u) ? { ...x, def: DEF, mail_ok: !!(env.RESEND_API_KEY && (x.mail_from || env.MAIL_FROM)), cron_ok: !!env.CRON_SECRET } : { annee_defaut: x.annee_defaut, mail_domain: x.mail_domain, nom_ia: x.nom_ia, pw_min: x.pw_min, nav_style: x.nav_style }); }
    if (a === "settings" && m === "PUT") {
      if (!adm(u)) return E(403, "Réservé à l'administrateur");
      const ent = Object.entries(body || {}).filter(([k]) => k in SETCHK); if (!ent.length) return E(400, "Aucun paramètre valide");
      for (const [k, v] of ent) if (!SETCHK[k](typeof v === "string" ? v.trim() : v)) return E(400, "Valeur invalide pour « " + k + " »");
      try { await db.batch(ent.map(([k, v]) => db.prepare("INSERT INTO settings(k, v) VALUES(?, ?) ON CONFLICT(k) DO UPDATE SET v = excluded.v").bind(k, String(typeof v === "string" ? v.trim() : v)))); }
      catch (e) { if (/settings/i.test(String(e && e.message))) return E(409, "Migration 0008 non appliquée sur la base D1 (table des paramètres manquante)."); throw e; }
      SETC = null;
      await audit(db, u.email, "Modification des paramètres", "", ent.map(([k, v]) => k + " = " + v).join(" · "));
      return J({ ok: 1, ...(await getSet(db)) });
    }
    if (a === "sessions") return await sessionsApi(db, u, m, b, url);
    if (a === "acces" && m === "GET") return await accesApi(db, u);
    if (a === "annee" && b === "ouvrir" && m === "POST") return await anneeOuvrir(db, u, body);
    if (a === "notifications" && m === "POST" && (b === "apercu" || b === "executer")) {
      if (!adm(u)) return E(403, "Réservé à l'administrateur");
      const SET = await getSet(db); return J(await notifRun(db, env, SET, url, b === "apercu"));
    }
    if (a === "users") return await users(db, u, m, b, body, env, url);
    if (a === "modeles") return await modeles(db, u, m, b, body);
    if (a === "backup" && m === "GET") return await backup(db, u, url);
    if (a === "restaurer" && m === "POST") return await restaurerApi(db, u, body);
    if (a === "dipe") return await dipe(db, u, m, b, body);
    if (a === "quantum") return await quantum(db, u, m, b, body);
    if (a === "ci") return await recrutementCi(db, u, m, b, body);
    if (a === "ev") return await evaluations(db, u, m, b, body);
    if (a === "gp") return await effectifsGp(db, u, m, b, body);
    if (a === "phares") return await phares(db, u, m, b, body);
    if (a === "diagnostic" && m === "GET") return await diagnostic(db, u);
    if (a === "etab-import" && m === "POST") return await etabImport(db, u, body);
    if (a === "data" && m === "GET") {
      const since = Math.max(0, +url.searchParams.get("since") || 0), t = now() - 5000;
      const [f, e, c] = await db.batch(["fiches", "etab", "cal"].map(x => db.prepare(`SELECT * FROM ${x} WHERE ts > ?${x === "fiches" ? " AND r NOT IN ('ph', 'qh', 'ci', 'ev', 'gp')" : ""}`).bind(since)));
      return J({
        now: t,
        ief: f.results.map(x => x.deleted ? { id: x.id, deleted: true, ts: x.ts } : { id: x.id, r: x.r, an: x.an, ief: x.ief, com: x.com, st: x.st, ts: x.ts, par: x.par, ...JSON.parse(x.data) }),
        etab: e.results.filter(x => x.deleted ? canSeeEtabId(u, x.id) : canSeeEtab(u, x.r, x.ief)).map(x => x.deleted ? { id: x.id, deleted: true, ts: x.ts } : { id: x.id, r: x.r, ief: x.ief, nom: x.nom, typ: x.typ, district: x.district || "", commune: x.commune || "", statut: x.statut || "", code: x.code || "", ts: x.ts }),
        cal: c.results.map(x => ({ id: x.id, an: x.an, r: x.r, date: x.date, ts: x.ts }))
      });
    }
    if (a === "ief" && m === "PUT" && b) return await putFiche(db, u, b, body);
    if (a === "ief" && m === "DELETE" && b) {
      const x = await db.prepare("SELECT r, ief, deleted FROM fiches WHERE id = ?").bind(b).first();
      if (!x || x.deleted) return J({ ok: 1 }); if (!vr(u, x.r, x.ief)) return E(403, "Droits insuffisants");
      await db.prepare("UPDATE fiches SET deleted = 1, data = '{}', ts = ? WHERE id = ?").bind(now(), b).run(); return J({ ok: 1 });
    }
    if (a === "etab" && m === "PUT" && b) {
      const { r, ief, nom } = body;
      if (!C.REG.includes(r) || !C.IEF.includes(ief) || typeof nom !== "string" || !nom.trim() || nom.length > 150) return E(400, "Données invalides");
      if (!vr(u, r, ief)) return E(403, "Droits insuffisants");
      const statut = body.statut || null; if (statut && !STATUTS.includes(statut)) return E(400, "Statut d'établissement invalide");
      if (r === "dipe") {
        const code = String(body.code || "").trim().toUpperCase();
        if (!CODE_RE.test(code)) return E(400, "Code requis (lettres, chiffres, . _ / -, 30 caractères maximum)");
        if (!C.DT.includes(body.typ)) return E(400, "Type requis : EM, CTP ou CPE");
        if (!statut) return E(400, "Statut requis : public, privé ou communautaire");
        if (etIdD(ief, code) !== b) return E(400, "Identifiant incohérent");
        try {
          const dup = await db.prepare("SELECT id FROM etab WHERE r = 'dipe' AND code = ? AND deleted = 0 AND id <> ?").bind(code, b).first(); if (dup) return E(409, "Ce code est déjà attribué à un autre établissement");
          await db.prepare("INSERT INTO etab(id, r, ief, nom, typ, statut, code, ts, deleted) VALUES(?, ?, ?, ?, ?, ?, ?, ?, 0) ON CONFLICT(id) DO UPDATE SET nom = excluded.nom, typ = excluded.typ, statut = excluded.statut, code = excluded.code, ts = excluded.ts, deleted = 0").bind(b, r, ief, nom.replace(/\s+/g, " ").trim(), body.typ, statut, code, now()).run();
        } catch (e) { if (/code/i.test(String(e && e.message))) return E(409, MIG12); throw e; }
        return J({ ok: 1 });
      }
      if (etId(r, ief, nom) !== b) return E(400, "Identifiant incohérent");
      const typ = r === "sec" ? body.typ : null; if (r === "sec" && !["long", "court"].includes(typ)) return E(400, "Type de lycée requis (cycle long ou cycle court)");
      try {
        if (statut) await db.prepare("INSERT INTO etab(id, r, ief, nom, typ, statut, ts, deleted) VALUES(?, ?, ?, ?, ?, ?, ?, 0) ON CONFLICT(id) DO UPDATE SET nom = excluded.nom, typ = excluded.typ, statut = excluded.statut, ts = excluded.ts, deleted = 0").bind(b, r, ief, nom, typ, statut, now()).run();
        else await db.prepare("INSERT INTO etab(id, r, ief, nom, typ, ts, deleted) VALUES(?, ?, ?, ?, ?, ?, 0) ON CONFLICT(id) DO UPDATE SET nom = excluded.nom, typ = excluded.typ, ts = excluded.ts, deleted = 0").bind(b, r, ief, nom, typ, now()).run();
      } catch (e) { if (/statut/i.test(String(e && e.message))) return E(409, "Migration 0007 non appliquée sur la base D1 (colonne statut manquante)."); throw e; }
      return J({ ok: 1 });
    }
    if (a === "etab" && m === "DELETE" && b) {
      const x = await db.prepare("SELECT r, ief, nom, deleted FROM etab WHERE id = ?").bind(b).first();
      if (!x || x.deleted) return J({ ok: 1 }); if (!vr(u, x.r, x.ief)) return E(403, "Droits insuffisants");
      const t = now();
      if (x.r === "dipe") { await db.prepare("UPDATE etab SET deleted = 1, ts = ? WHERE id = ?").bind(t, b).run(); return J({ ok: 1 }); }
      await db.batch([db.prepare("UPDATE etab SET deleted = 1, ts = ? WHERE id = ?").bind(t, b), db.prepare("UPDATE fiches SET deleted = 1, data = '{}', ts = ? WHERE r = ? AND ief = ? AND com = ? AND deleted = 0").bind(t, x.r, x.ief, x.nom)]);
      return J({ ok: 1 });
    }
    if (a === "cal" && m === "PUT" && b) {
      const { an, r, date } = body;
      if (!planif(u)) return E(403, "Droits insuffisants");
      if (!C.F[r] || !/^\d{4}-\d{4}$/.test(an) || !/^\d{4}-\d{2}-\d{2}$/.test(date) || b !== an + "_" + r) return E(400, "Données invalides");
      await db.prepare("INSERT INTO cal(id, an, r, date, ts) VALUES(?, ?, ?, ?, ?) ON CONFLICT(id) DO UPDATE SET date = excluded.date, ts = excluded.ts").bind(b, an, r, date, now()).run(); await audit(db, u.email, "Calendrier de collecte", an + " · " + r, "Date limite : " + date); return J({ ok: 1 });
    }
    return E(404, "Route API inconnue : " + url.pathname);
  } catch (e) { console.error(e); return E(500, "Erreur serveur"); }
}
