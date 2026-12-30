// GET /accueil — tableau de bord rendu à l'Edge à partir des données D1. Authentification : cookie de session existant.
import C from "../src/config.js";
import { getUser } from "../src/session.js";
import { renderDashboard } from "../src/dashboard.js";
import { pharesCheck, pharesWarn } from "../src/phares.js";

const RUB = [
  { k: "dipe", t: "DIPE", icon: "baby" },
  { k: "elem", t: "Élémentaire", icon: "school" },
  { k: "cf", t: "Moyen", icon: "book-open" },
  { k: "sec", t: "Moyen Secondaire", icon: "graduation-cap" },
  { k: "daara", t: "Daara / EBJA", icon: "book-marked" }
];
const ROLES = { admin: "Administrateur", ia: "Inspection d'Académie", pl: "Planificateur" };
const roleLabel = p => ROLES[p] || ({ i: "Inspecteur de l'IEF ", a: "Agent de l'IEF ", b: "Chargé de bureau — " }[String(p).split(":")[0]] || "") + (String(p).split(":")[1] || "");
const fr = d => d.split("-").reverse().join("/");

function anneeCourante() { const n = new Date(), y = n.getUTCMonth() >= 8 ? n.getUTCFullYear() : n.getUTCFullYear() - 1; return y + "-" + (y + 1); }

const LEGACY = "/tableau-de-bord?legacy=1";
// La page ne doit jamais « casser » l'accueil : en cas de problème, repli vers l'ancienne vue (sans dépendance externe).
const fallback = () => new Response(null, { status: 302, headers: { Location: LEGACY, "Cache-Control": "no-store" } });
export function onRequestHead() { return new Response(null, { status: 200, headers: { "X-IA-Dashboard": "1", "Cache-Control": "no-store" } }); }
export async function onRequestGet(ctx) { try { return await handle(ctx); } catch (e) { console.error("accueil", e); return fallback(); } }

async function handle({ request, env }) {
  const html = (body, status = 200, h = {}) => new Response(body, { status, headers: { "Content-Type": "text/html; charset=utf-8", "Cache-Control": "no-store", "X-IA-Dashboard": "1", ...h } });
  if (!env || !env.DB) return fallback();
  const user = await getUser(env.DB, request);
  if (!user) return new Response(null, { status: 302, headers: { Location: "/", "Cache-Control": "no-store" } });

  const url = new URL(request.url), cur = anneeCourante(), y0 = +cur.slice(0, 4);
  const years = [0, 1, 2, 3, 4].map(i => (y0 + 1 - i) + "-" + (y0 + 2 - i));
  const q = url.searchParams.get("an") || "";
  const an = /^\d{4}-\d{4}$/.test(q) ? q : cur; if (!years.includes(an)) years.unshift(an);

  const planif = ["admin", "ia", "pl"].includes(user.profil);
  const stmts = [
    env.DB.prepare("SELECT r, ief, st, COUNT(*) AS n FROM fiches WHERE an = ? AND deleted = 0 GROUP BY r, ief, st").bind(an),
    env.DB.prepare("SELECT ief, data FROM dipe_syntheses WHERE an = ?").bind(an),
    env.DB.prepare("SELECT r, date FROM cal WHERE an = ?").bind(an)
  ];
  if (planif) stmts.push(env.DB.prepare("SELECT email, profil FROM users WHERE actif = 1 AND (profil LIKE 'i:%' OR profil LIKE 'a:%')"));
  let res;
  try { res = await env.DB.batch(stmts); } catch (e) { console.error("accueil D1", e); return fallback(); }
  const [fi, dp, cal, us = []] = res.map(r => r.results || []);

  const cnt = {}; // cnt[r][ief] = { saisi, valide }
  for (const x of fi) { ((cnt[x.r] = cnt[x.r] || {})[x.ief] = (cnt[x.r] || {})[x.ief] || { saisi: 0, valide: 0 })[x.st === "valide" ? "valide" : "saisi"] += x.n; }
  for (const x of dp) { let o = {}; try { o = JSON.parse(x.data); } catch (e) {} ((cnt.dipe = cnt.dipe || {})[x.ief] = { saisi: o._st === "valide" ? 0 : 1, valide: o._st === "valide" ? 1 : 0 }); }
  const status = (r, i) => { const c = cnt[r] && cnt[r][i]; if (!c || c.saisi + c.valide === 0) return "no"; return c.saisi === 0 ? "ok" : "wip"; };
  const today = new Date().toISOString().slice(0, 10), dates = Object.fromEntries(cal.map(c => [c.r, c.date]));
  const mails = {}; for (const u of us) { const ief = String(u.profil).slice(2); if (u.email.includes("@")) (mails[ief] = mails[ief] || []).push(u.email); }

  const matrice = C.IEF.map(ief => {
    const cells = {}, manquants = []; let n = 0;
    for (const r of RUB) { const s = status(r.k, ief); cells[r.k] = s; if (s === "no") manquants.push(r.t); else n++; }
    return { ief, cells, taux: Math.round(100 * n / RUB.length), emails: planif ? (mails[ief] || []) : [], manquants };
  });
  const cycles = RUB.map(r => {
    const sts = C.IEF.map(i => status(r.k, i)), n = sts.filter(s => s !== "no").length, ok = sts.filter(s => s === "ok").length;
    const valides = C.IEF.reduce((t, i) => t + ((cnt[r.k] && cnt[r.k][i] && cnt[r.k][i].valide) || 0), 0), d = dates[r.k];
    return { ...r, n, total: C.IEF.length, valides, status: n === 0 ? "no" : ok === C.IEF.length ? "ok" : "wip",
      deadline: d ? fr(d) : "", late: !!d && d < today && n < C.IEF.length, href: "/tableau-de-bord#/r/" + r.k };
  });
  const done = matrice.reduce((t, m) => t + RUB.filter(r => m.cells[r.k] !== "no").length, 0), total = C.IEF.length * RUB.length;

  // Alertes PHARES : administration, IA, planificateur, chargé de bureau PHARES (toutes les IEF) et inspecteur d'IEF (son IEF).
  let phares = null;
  try {
    const allPh = ["admin", "ia", "pl", "b:ph"].includes(user.profil), ownPh = /^i:/.test(user.profil) ? user.profil.slice(2) : null;
    if (allPh || (ownPh && C.IEF.includes(ownPh))) {
      const m = new Date().getUTCMonth(), tcur = m >= 9 ? "T1" : m <= 2 ? "T2" : m <= 5 ? "T3" : "T1", ti = ["T1", "T2", "T3"].indexOf(tcur);
      const ptri = ti > 0 ? ["T1", "T2", "T3"][ti - 1] : "T3", pan = ti > 0 ? an : (+an.slice(0, 4) - 1) + "-" + an.slice(0, 4);
      const vis = allPh ? C.IEF : [ownPh], ph = await env.DB.prepare("SELECT ief, com, an, data FROM fiches WHERE r = 'ph' AND deleted = 0 AND an IN (?, ?)" + (allPh ? "" : " AND ief = ?")).bind(...(allPh ? [an, pan] : [an, pan, ownPh])).all();
      const rec = (a, t, i) => { const x = (ph.results || []).find(r => r.an === a && r.com === t && r.ief === i); if (!x) return null; try { return JSON.parse(x.data); } catch (e) { return null; } };
      const byIef = vis.map(i => { const d = rec(an, tcur, i); if (!d) return { ief: i, report: false, err: 0, warn: 0 }; return { ief: i, report: true, err: pharesCheck(d).length, warn: pharesWarn(d, rec(pan, ptri, i)).length }; });
      const tl = { T1: "1er trimestre", T2: "2e trimestre", T3: "3e trimestre" }[tcur];
      phares = { trimestre: tl, all: allPh, err: byIef.reduce((t, x) => t + x.err, 0), warn: byIef.reduce((t, x) => t + x.warn, 0), missing: allPh ? byIef.filter(x => !x.report).length : 0, reports: byIef.filter(x => x.report).length, total: vis.length, byIef, href: "/tableau-de-bord#/ph/alertes" };
      phares.count = phares.err + phares.warn;
    }
  } catch (e) { console.error("accueil phares", e); phares = null; }

  return html(renderDashboard({
    an, years, cycles, matrice,
    completude: { pct: Math.round(100 * done / total), done, total },
    phares,
    user: { email: user.email, roleLabel: roleLabel(user.profil), canRelance: planif, admin: user.profil === "admin" }
  }));
}
