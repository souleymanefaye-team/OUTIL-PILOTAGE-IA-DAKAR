// API de la plateforme (Cloudflare Pages Functions + base D1). Authentification, droits et validation côté serveur.
import C from "../../src/config.js";
import { KEYS as DK, dipeCheck } from "../../src/dipe.js";
import { INTS as QI, HOURS as QH, TEXTS as QT, TRIM } from "../../src/quantum.js";
import { NKEYS as PN, PKEYS as PP, TEXTS as PT, TRIM as PTRIM, NIVEAUX as PNIV, pharesCheck } from "../../src/phares.js";
import { hashPw, checkPw, token, sha256 } from "../../src/crypto.js";

const J = (o, s = 200, h = {}) => new Response(JSON.stringify(o), { status: s, headers: { "Content-Type": "application/json", "Cache-Control": "no-store", ...h } });
const E = (s, m) => J({ error: m }, s);
const now = () => Date.now(), RUB = [...Object.keys(C.F), "qh", "ph"];
const okProfil = p => ["admin", "ia", "pl"].includes(p) || (typeof p === "string" && ((p.startsWith("b:") && RUB.includes(p.slice(2))) || (/^[ia]:/.test(p) && C.IEF.includes(p.slice(2)))));
const txt = v => String(v == null ? "" : v).trim().slice(0, 80);
const STATUTS = ["public", "prive", "communautaire"];
const adm = u => u.profil === "admin";
const vr = (u, r, i) => adm(u) || u.profil === "i:" + i || u.profil === "b:" + r;        // valide, supprime, gère le registre
const wr = (u, r, i) => vr(u, r, i) || u.profil === "a:" + i;                             // saisit
const planif = u => ["admin", "ia", "pl"].includes(u.profil);
const num = v => Number.isInteger(v) && v >= 0 && v <= 1e7;
const idOf = (r, an, i, c) => C.U[r] ? [r, an, C.IEF.indexOf(i), C.hs(c)].join("_") : [r, an, C.IEF.indexOf(i), C.GEO[i].indexOf(c)].join("_");
const etId = (r, i, n) => [r, C.IEF.indexOf(i), C.hs(n)].join("_");
const cookie = (v, age, url) => `sid=${v}; HttpOnly; SameSite=Strict; Path=/; Max-Age=${age}` + (url.protocol === "https:" ? "; Secure" : "");

async function session(db, request) {
  // Accepte le cookie du login actuel (ief_session, exp en secondes) et l'ancien (sid, exp en ms).
  const ck = (request.headers.get("Cookie") || "").split(";").map(s => s.trim());
  const nw = ck.find(s => s.startsWith("ief_session=")), ol = ck.find(s => s.startsWith("sid="));
  const tk = nw ? nw.slice(12) : ol ? ol.slice(4) : null; if (!tk) return null;
  const th = await sha256(tk), exp = nw ? Math.floor(now() / 1000) : now();
  const u = await db.prepare("SELECT u.id, u.email, u.profil FROM sessions s JOIN users u ON u.id = s.user_id WHERE s.token_hash = ? AND s.exp > ? AND u.actif = 1").bind(th, exp).first();
  return u ? { ...u, th } : null;
}
async function login(db, request, body, url) {
  const ip = request.headers.get("CF-Connecting-IP") || "?", t = now();
  const r = await db.prepare("SELECT n, t FROM essais WHERE ip = ?").bind(ip).first();
  if (r && t - r.t <= 9e5 && r.n >= 10) return E(429, "Trop de tentatives, réessayez dans quelques minutes.");
  const email = String(body.email || "").trim().toLowerCase(), pw = String(body.password || "");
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

async function users(db, u, m, b, body) {
  if (!adm(u)) return E(403, "Réservé à l'administrateur");
  if (!b && m === "GET") { const { results } = await db.prepare("SELECT id, email, profil, actif, prenom, nom, telephone FROM users ORDER BY email").all(); return J({ users: results.map(x => ({ ...x, actif: !!x.actif })) }); }
  if (!b && m === "POST") {
    const email = String(body.email || "").trim().toLowerCase();
    if (!/^[^\s\/]{3,80}$/.test(email) || String(body.password || "").length < 8 || !okProfil(body.profil)) return E(400, "Identifiant (3 à 80 caractères, sans espace), mot de passe (8 caractères min.) ou profil invalide");
    try { await db.prepare("INSERT INTO users(email, profil, hash, actif, created, prenom, nom, telephone) VALUES(?, ?, ?, 1, ?, ?, ?, ?)").bind(email, body.profil, await hashPw(String(body.password)), now(), txt(body.prenom), txt(body.nom), txt(body.telephone)).run(); }
    catch (e) { return E(409, "Adresse déjà utilisée"); }
    return J({ ok: 1 });
  }
  const id = +b; if (!Number.isInteger(id)) return E(400, "Identifiant invalide");
  const self = id === u.id;
  if (m === "PATCH") {
    if (self && (body.profil !== undefined || body.actif !== undefined)) return E(403, "Vous ne pouvez pas modifier votre propre profil ni votre statut");
    if (body.profil !== undefined && !okProfil(body.profil)) return E(400, "Profil invalide");
    if (body.password !== undefined && String(body.password).length < 8) return E(400, "Mot de passe : 8 caractères minimum");
    const st = [];
    if (body.email !== undefined) { const em = String(body.email).trim().toLowerCase(); if (!/^[^\s\/]{3,80}$/.test(em)) return E(400, "Identifiant invalide (3 à 80 caractères, sans espace)"); st.push(db.prepare("UPDATE users SET email = ? WHERE id = ?").bind(em, id)); }
    if (body.prenom !== undefined || body.nom !== undefined || body.telephone !== undefined) {
      const cur = await db.prepare("SELECT prenom, nom, telephone FROM users WHERE id = ?").bind(id).first(); if (!cur) return E(404, "Utilisateur introuvable");
      st.push(db.prepare("UPDATE users SET prenom = ?, nom = ?, telephone = ? WHERE id = ?").bind(body.prenom !== undefined ? txt(body.prenom) : cur.prenom, body.nom !== undefined ? txt(body.nom) : cur.nom, body.telephone !== undefined ? txt(body.telephone) : cur.telephone, id));
    }
    if (body.profil !== undefined) st.push(db.prepare("UPDATE users SET profil = ? WHERE id = ?").bind(body.profil, id));
    if (body.actif !== undefined) st.push(db.prepare("UPDATE users SET actif = ? WHERE id = ?").bind(body.actif ? 1 : 0, id));
    if (body.password !== undefined) st.push(db.prepare("UPDATE users SET hash = ? WHERE id = ?").bind(await hashPw(String(body.password)), id));
    if (body.actif === false || (body.password !== undefined && !self)) st.push(db.prepare("DELETE FROM sessions WHERE user_id = ?").bind(id));
    if (st.length) { try { await db.batch(st); } catch (e) { return E(409, "Identifiant déjà utilisé"); } }
    return J({ ok: 1 });
  }
  if (m === "DELETE") { if (self) return E(403, "Vous ne pouvez pas supprimer votre propre compte"); await db.batch([db.prepare("DELETE FROM sessions WHERE user_id = ?").bind(id), db.prepare("DELETE FROM users WHERE id = ?").bind(id)]); return J({ ok: 1 }); }
  return E(405, "Méthode non autorisée");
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
  const r = body.r, items = body.items;
  if (!C.U[r] || !Array.isArray(items) || !items.length || items.length > 500) return E(400, "Données invalides (rubrique ou lot de 1 à 500 lignes)");
  const seen = new Map(), bad = [];
  items.forEach((x, i) => {
    const nom = String(x && x.nom || "").replace(/\s+/g, " ").trim(), ief = x && x.ief, typ = r === "sec" ? x.typ : null, statut = x && x.statut ? x.statut : null;
    if (!nom || nom.length > 150 || !C.IEF.includes(ief) || (r === "sec" && !["long", "court"].includes(typ)) || (statut && !STATUTS.includes(statut))) { bad.push(i + 1); return; }
    seen.set(etId(r, ief, nom), { id: etId(r, ief, nom), ief, nom, typ, statut, district: txt(x.district), commune: txt(x.commune) });
  });
  if (bad.length) return E(400, "Lignes invalides : " + bad.slice(0, 10).join(", "));
  const ex = await db.prepare("SELECT id, deleted FROM etab WHERE r = ?").bind(r).all();
  const had = new Map(ex.results.map(e => [e.id, e.deleted])); let created = 0, updated = 0; const t = now();
  // Le statut n'est écrit que s'il est fourni : l'import sans statut reste possible tant que la migration 0007 n'est pas appliquée.
  const withSt = [...seen.values()].some(x => x.statut);
  const st = [...seen.values()].map(x => { had.has(x.id) && !had.get(x.id) ? updated++ : created++;
    return withSt
      ? db.prepare("INSERT INTO etab(id, r, ief, nom, typ, ts, deleted, district, commune, statut) VALUES(?, ?, ?, ?, ?, ?, 0, ?, ?, ?) ON CONFLICT(id) DO UPDATE SET nom = excluded.nom, typ = excluded.typ, district = excluded.district, commune = excluded.commune, statut = COALESCE(excluded.statut, etab.statut), ts = excluded.ts, deleted = 0").bind(x.id, r, x.ief, x.nom, x.typ, t, x.district, x.commune, x.statut)
      : db.prepare("INSERT INTO etab(id, r, ief, nom, typ, ts, deleted, district, commune) VALUES(?, ?, ?, ?, ?, ?, 0, ?, ?) ON CONFLICT(id) DO UPDATE SET nom = excluded.nom, typ = excluded.typ, district = excluded.district, commune = excluded.commune, ts = excluded.ts, deleted = 0").bind(x.id, r, x.ief, x.nom, x.typ, t, x.district, x.commune); });
  try { await db.batch(st); }
  catch (e) { const m = String(e && e.message); if (/statut/i.test(m)) return E(409, "Migration 0007 non appliquée sur la base D1 (colonne statut manquante)."); if (/district|commune/i.test(m)) return E(409, "Migration 0006 non appliquée sur la base D1 (colonnes district et commune manquantes)."); throw e; }
  return J({ ok: 1, created, updated, ignored: items.length - seen.size });
}

const VERSION = "2026-12-30";
async function diagnostic(db, u) {
  if (!adm(u)) return E(403, "Réservé à l'administrateur");
  const names = new Set((await db.prepare("SELECT name FROM sqlite_master WHERE type = 'table'").all()).results.map(x => x.name));
  const cols = async t => names.has(t) ? new Set((await db.prepare("PRAGMA table_info(" + t + ")").all()).results.map(x => x.name)) : new Set();
  const [cu, ce] = [await cols("users"), await cols("etab")];
  const T = (t, mig) => ({ ok: names.has(t), label: "Table « " + t + " »", fix: "Appliquer les migrations (" + mig + ") : npm run db:distante" });
  const checks = [T("users", "0001"), T("sessions", "0001"), T("fiches", "0001"), T("etab", "0001"), T("cal", "0001"), T("custom_profiles", "0003"), T("dipe_syntheses", "0004"),
    { ok: cu.has("prenom") && cu.has("telephone"), label: "Colonnes prénom / nom / téléphone (users)", fix: "Appliquer la migration 0002_user_details : npm run db:distante" },
    { ok: ce.has("typ"), label: "Colonne type de lycée (etab)", fix: "Appliquer la migration 0002_type_lycee : npm run db:distante" },
    { ok: ce.has("district") && ce.has("commune"), label: "Colonnes district / commune (etab) — import Excel", fix: "Appliquer la migration 0006 : npm run db:distante" },
    { ok: ce.has("statut"), label: "Colonne statut d'établissement (etab)", fix: "Appliquer la migration 0007 : npm run db:distante" }];
  const n = async t => names.has(t) ? ((await db.prepare("SELECT COUNT(*) AS n FROM " + t).first()) || {}).n || 0 : 0;
  return J({ version: VERSION, checks, counts: { users: await n("users"), fiches: await n("fiches"), etab: await n("etab") } });
}

async function quantum(db, u, m, b, body) {
  if (m === "GET" && !b) {
    // Cloisonnement : chaque IEF ne voit que son propre tableau ; l'administration voit tout.
    const all = ["admin", "ia", "pl", "b:qh"].includes(u.profil), own = /^[ia]:/.test(u.profil) ? u.profil.slice(2) : null;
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
const phAll = u => ["admin", "ia", "pl", "b:ph"].includes(u.profil);
const phOwn = u => /^[ia]:/.test(u.profil) ? u.profil.slice(2) : null;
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
    if (a === "login" && m === "POST") return await login(db, request, body, url);
    if (a === "logout" && m === "POST") {
      const u = await session(db, request); if (u) await db.prepare("DELETE FROM sessions WHERE token_hash = ?").bind(u.th).run();
      return J({ ok: 1 }, 200, { "Set-Cookie": cookie("", 0, url) });
    }
    const u = await session(db, request); if (!u) return E(401, "Non connecté");
    if (a === "me") return J({ id: u.id, email: u.email, profil: u.profil });
    if (a === "users") return await users(db, u, m, b, body);
    if (a === "dipe") return await dipe(db, u, m, b, body);
    if (a === "quantum") return await quantum(db, u, m, b, body);
    if (a === "phares") return await phares(db, u, m, b, body);
    if (a === "diagnostic" && m === "GET") return await diagnostic(db, u);
    if (a === "etab-import" && m === "POST") return await etabImport(db, u, body);
    if (a === "data" && m === "GET") {
      const since = Math.max(0, +url.searchParams.get("since") || 0), t = now() - 5000;
      const [f, e, c] = await db.batch(["fiches", "etab", "cal"].map(x => db.prepare(`SELECT * FROM ${x} WHERE ts > ?${x === "fiches" ? " AND r NOT IN ('ph', 'qh')" : ""}`).bind(since)));
      return J({
        now: t,
        ief: f.results.map(x => x.deleted ? { id: x.id, deleted: true, ts: x.ts } : { id: x.id, r: x.r, an: x.an, ief: x.ief, com: x.com, st: x.st, ts: x.ts, par: x.par, ...JSON.parse(x.data) }),
        etab: e.results.map(x => x.deleted ? { id: x.id, deleted: true, ts: x.ts } : { id: x.id, r: x.r, ief: x.ief, nom: x.nom, typ: x.typ, district: x.district || "", commune: x.commune || "", statut: x.statut || "", ts: x.ts }),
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
      if (!C.U[r] || !C.IEF.includes(ief) || typeof nom !== "string" || !nom.trim() || nom.length > 150) return E(400, "Données invalides");
      if (!vr(u, r, ief)) return E(403, "Droits insuffisants"); if (etId(r, ief, nom) !== b) return E(400, "Identifiant incohérent");
      const typ = r === "sec" ? body.typ : null; if (r === "sec" && !["long", "court"].includes(typ)) return E(400, "Type de lycée requis (cycle long ou cycle court)");
      const statut = body.statut || null; if (statut && !STATUTS.includes(statut)) return E(400, "Statut d'établissement invalide");
      try {
        if (statut) await db.prepare("INSERT INTO etab(id, r, ief, nom, typ, statut, ts, deleted) VALUES(?, ?, ?, ?, ?, ?, ?, 0) ON CONFLICT(id) DO UPDATE SET nom = excluded.nom, typ = excluded.typ, statut = excluded.statut, ts = excluded.ts, deleted = 0").bind(b, r, ief, nom, typ, statut, now()).run();
        else if (body.keepStatut) await db.prepare("INSERT INTO etab(id, r, ief, nom, typ, ts, deleted) VALUES(?, ?, ?, ?, ?, ?, 0) ON CONFLICT(id) DO UPDATE SET nom = excluded.nom, typ = excluded.typ, ts = excluded.ts, deleted = 0").bind(b, r, ief, nom, typ, now()).run();
        else await db.prepare("INSERT INTO etab(id, r, ief, nom, typ, ts, deleted) VALUES(?, ?, ?, ?, ?, ?, 0) ON CONFLICT(id) DO UPDATE SET nom = excluded.nom, typ = excluded.typ, ts = excluded.ts, deleted = 0").bind(b, r, ief, nom, typ, now()).run();
      } catch (e) { if (/statut/i.test(String(e && e.message))) return E(409, "Migration 0007 non appliquée sur la base D1 (colonne statut manquante)."); throw e; }
      return J({ ok: 1 });
    }
    if (a === "etab" && m === "DELETE" && b) {
      const x = await db.prepare("SELECT r, ief, nom, deleted FROM etab WHERE id = ?").bind(b).first();
      if (!x || x.deleted) return J({ ok: 1 }); if (!vr(u, x.r, x.ief)) return E(403, "Droits insuffisants");
      const t = now();
      await db.batch([db.prepare("UPDATE etab SET deleted = 1, ts = ? WHERE id = ?").bind(t, b), db.prepare("UPDATE fiches SET deleted = 1, data = '{}', ts = ? WHERE r = ? AND ief = ? AND com = ? AND deleted = 0").bind(t, x.r, x.ief, x.nom)]);
      return J({ ok: 1 });
    }
    if (a === "cal" && m === "PUT" && b) {
      const { an, r, date } = body;
      if (!planif(u)) return E(403, "Droits insuffisants");
      if (!C.F[r] || !/^\d{4}-\d{4}$/.test(an) || !/^\d{4}-\d{2}-\d{2}$/.test(date) || b !== an + "_" + r) return E(400, "Données invalides");
      await db.prepare("INSERT INTO cal(id, an, r, date, ts) VALUES(?, ?, ?, ?, ?) ON CONFLICT(id) DO UPDATE SET date = excluded.date, ts = excluded.ts").bind(b, an, r, date, now()).run(); return J({ ok: 1 });
    }
    return E(404, "Introuvable");
  } catch (e) { console.error(e); return E(500, "Erreur serveur"); }
}
