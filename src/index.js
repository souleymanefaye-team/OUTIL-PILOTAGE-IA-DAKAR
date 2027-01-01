import { onRequest as handleApi } from "../functions/api/[[path]].js";
import { onRequest as handleLogin } from "../functions/api/login.js";

const enc = new TextEncoder();
const hex = async (s) =>
  [...new Uint8Array(await crypto.subtle.digest("SHA-256", enc.encode(s)))]
    .map((b) => b.toString(16).padStart(2, "0"))
    .join("");

const J = (o, s = 200, h = {}) =>
  new Response(JSON.stringify(o), {
    status: s,
    headers: { "Content-Type": "application/json; charset=utf-8", "Cache-Control": "no-store", ...h }
  });

function readCookie(request, name) {
  const header = request.headers.get("Cookie") || "";
  for (const part of header.split(";")) {
    const [key, ...rest] = part.trim().split("=");
    if (key === name) return rest.join("=");
  }
  return null;
}

/* GET /api/session — attendu par public/tableau-de-bord.html */
async function handleSession(request, env) {
  const db = env.DB;
  if (!db) return J({ authenticated: false, error: "Binding D1 « DB » introuvable." }, 500);

  const token = readCookie(request, "ief_session");
  if (!token) return J({ authenticated: false }, 401);

  try {
    const th = await hex(token);
    const now = Math.floor(Date.now() / 1000);
    let row = null;
    try {
      row = await db
        .prepare(
          "SELECT s.exp, u.email, u.profil, u.prenom, u.nom, u.ief, u.actif FROM sessions s JOIN users u ON u.id = s.user_id WHERE s.token_hash = ? AND s.exp > ?"
        )
        .bind(th, now)
        .first();
    } catch (e) {
      row = await db
        .prepare(
          "SELECT s.exp, u.email, u.profil, u.actif FROM sessions s JOIN users u ON u.id = s.user_id WHERE s.token_hash = ? AND s.exp > ?"
        )
        .bind(th, now)
        .first();
    }

    if (!row || Number(row.actif) !== 1) {
      return J({ authenticated: false }, 401, {
        "Set-Cookie": "ief_session=; Path=/; HttpOnly; Secure; SameSite=Lax; Max-Age=0"
      });
    }

    const nom = [row.prenom, row.nom].filter(Boolean).join(" ").trim();
    return J({
      authenticated: true,
      exp: row.exp,
      user: { email: row.email, role: row.profil, nom: nom || row.email, ief: row.ief || null }
    });
  } catch (e) {
    return J({ authenticated: false, error: "Lecture de la session impossible." }, 500);
  }
}

/* GET /api/indicators?an=2026-2027&ief=... — attendu par public/tableau-de-bord.html */
async function handleIndicators(request, env) {
  const db = env.DB;
  if (!db) return J({ error: "Binding D1 « DB » introuvable." }, 500);

  const url = new URL(request.url);
  const an = (url.searchParams.get("an") || "").trim();
  const ief = (url.searchParams.get("ief") || "").trim();
  const norm = (v) =>
    String(v == null ? "" : v)
      .normalize("NFD")
      .replace(/[\u0300-\u036f]/g, "")
      .toLowerCase()
      .replace(/\s+/g, " ")
      .trim();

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

  try {
    const fr = ief
      ? await db.prepare("SELECT r, COUNT(*) AS n FROM fiches WHERE an = ? AND ief = ? AND deleted = 0 GROUP BY r").bind(an, ief).all()
      : await db.prepare("SELECT r, COUNT(*) AS n FROM fiches WHERE an = ? AND deleted = 0 GROUP BY r").bind(an).all();

    const counts = new Map();
    for (const row of fr.results || []) {
      const k = norm(row.r);
      if (k) counts.set(k, (counts.get(k) || 0) + Number(row.n || 0));
    }

    const dr = ief
      ? await db.prepare("SELECT COUNT(*) AS n FROM dipe_syntheses WHERE an = ? AND ief = ?").bind(an, ief).first()
      : await db.prepare("SELECT COUNT(*) AS n FROM dipe_syntheses WHERE an = ?").bind(an).first();
    const dipeCount = Number((dr && dr.n) || 0);

    const er = ief
      ? await db.prepare("SELECT COUNT(*) AS n FROM etab WHERE deleted = 0 AND ief = ?").bind(ief).first()
      : await db.prepare("SELECT COUNT(*) AS n FROM etab WHERE deleted = 0").first();

    const indicators = RUB.map((r) => {
      let count = 0;
      if (r.src === "dipe") count = dipeCount;
      else for (const al of r.aliases) count += counts.get(norm(al)) || 0;
      return { key: r.key, fiche: r.fiche, title: r.title, sub: r.sub, count, status: count > 0 ? "recu" : "attente" };
    });

    return J({
      an,
      ief: ief || null,
      generatedAt: new Date().toISOString(),
      totals: {
        fiches: indicators.filter((i) => i.key !== "dipe").reduce((s, i) => s + i.count, 0),
        dipe: dipeCount,
        etablissements: Number((er && er.n) || 0)
      },
      indicators
    });
  } catch (e) {
    return J({ error: "Lecture de la base impossible.", detail: String((e && e.message) || e) }, 500);
  }
}

export default {
  async fetch(request, env, ctx) {
    const url = new URL(request.url);
    const path = url.pathname.replace(/\/+$/, "") || "/";
    const next = () => env.ASSETS.fetch(request);

    if (path === "/api/login") {
      return handleLogin({ request, env, ctx, params: {}, next });
    }

    if (path === "/api/session") {
      return request.method === "GET" ? handleSession(request, env) : J({ error: "Méthode non autorisée." }, 405);
    }

    if (path === "/api/indicators") {
      return request.method === "GET" ? handleIndicators(request, env) : J({ error: "Méthode non autorisée." }, 405);
    }

    if (path === "/api" || path.startsWith("/api/")) {
      return handleApi({ request, env, ctx, params: {}, next });
    }

    if (path === "/accueil") {
      return Response.redirect(new URL("/tableau-de-bord", url).toString(), 302);
    }

    return env.ASSETS.fetch(request);
  }
};
