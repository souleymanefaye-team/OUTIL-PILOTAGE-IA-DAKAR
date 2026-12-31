/**
 * GET  /api/dipe?an=2026-2027&ief=…   — synthèses DIPE (table dipe_syntheses)
 * PUT  /api/dipe/:id                  — crée / met à jour une synthèse (clé : an + ief)
 * POST /api/dipe                      — idem, identifiant fourni dans le corps ou déduit de an + ief
 *
 * Réponse GET : { rows: [ { id, an, ief, par, ts, data: {…KEYS}, …KEYS } ] }
 *               (+ les champs de la ligne dépliés à la racine quand un seul résultat)
 */

import { onRequestGet as sessionGet } from "./session.js";

const META = new Set(["id", "an", "ief", "par", "ts", "data"]);

function json(body, status = 200) {
  return new Response(JSON.stringify(body), {
    status,
    headers: {
      "Content-Type": "application/json; charset=utf-8",
      "Cache-Control": "no-store"
    }
  });
}

async function requireUser(request, env) {
  const s = await sessionGet({ request, env });
  if (s.status !== 200) return { response: s };
  const payload = await s.json();
  return { user: payload.user };
}

function hydrate(row) {
  let data = {};
  try {
    data = JSON.parse(row.data || "{}") || {};
  } catch (e) {
    data = {};
  }
  return { ...data, id: row.id, an: row.an, ief: row.ief, par: row.par, ts: row.ts, data };
}

export async function onRequestGet({ request, env }) {
  if (!env || !env.DB) return json({ error: "Binding D1 « DB » introuvable." }, 500);
  const auth = await requireUser(request, env);
  if (auth.response) return auth.response;

  const url = new URL(request.url);
  const an = url.searchParams.get("an");
  const ief = url.searchParams.get("ief");

  try {
    let stmt;
    if (an && ief) {
      stmt = env.DB.prepare("SELECT id, an, ief, data, par, ts FROM dipe_syntheses WHERE an = ? AND ief = ?").bind(an, ief);
    } else if (an) {
      stmt = env.DB.prepare("SELECT id, an, ief, data, par, ts FROM dipe_syntheses WHERE an = ?").bind(an);
    } else if (ief) {
      stmt = env.DB.prepare("SELECT id, an, ief, data, par, ts FROM dipe_syntheses WHERE ief = ?").bind(ief);
    } else {
      stmt = env.DB.prepare("SELECT id, an, ief, data, par, ts FROM dipe_syntheses");
    }

    const res = await stmt.all();
    const rows = (res.results || []).map(hydrate);

    const payload = { rows };
    if (rows.length === 1) Object.assign(payload, rows[0]);
    return json(payload);
  } catch (error) {
    return json({ error: "Lecture des synthèses DIPE impossible." }, 500);
  }
}

async function upsert(request, env, user, idFromPath) {
  let body;
  try {
    body = await request.json();
  } catch (e) {
    return json({ error: "Corps JSON invalide." }, 400);
  }

  const an = body.an || null;
  const ief = body.ief || null;
  if (!an || !ief) return json({ error: "Champs « an » et « ief » requis." }, 400);

  const data = {};
  if (body.data && typeof body.data === "object") {
    for (const [k, v] of Object.entries(body.data)) {
      const n = Number(v);
      data[k] = Number.isFinite(n) ? n : 0;
    }
  } else {
    for (const [k, v] of Object.entries(body)) {
      if (META.has(k)) continue;
      const n = Number(v);
      data[k] = Number.isFinite(n) ? n : 0;
    }
  }

  const id = idFromPath || body.id || `${an}_${ief}`;
  const now = Math.floor(Date.now() / 1000);

  try {
    await env.DB.prepare(
      `INSERT INTO dipe_syntheses (id, an, ief, data, par, ts)
       VALUES (?, ?, ?, ?, ?, ?)
       ON CONFLICT(an, ief) DO UPDATE SET
         data = excluded.data,
         par = excluded.par,
         ts = excluded.ts`
    )
      .bind(id, an, ief, JSON.stringify(data), user.email, now)
      .run();

    return json({ ok: true, id, an, ief });
  } catch (error) {
    return json({ error: "Enregistrement de la synthèse DIPE impossible." }, 500);
  }
}

export async function onRequestPut({ request, env, params }) {
  if (!env || !env.DB) return json({ error: "Binding D1 « DB » introuvable." }, 500);
  const auth = await requireUser(request, env);
  if (auth.response) return auth.response;
  return upsert(request, env, auth.user, params && params.id);
}

export async function onRequestPost({ request, env }) {
  if (!env || !env.DB) return json({ error: "Binding D1 « DB » introuvable." }, 500);
  const auth = await requireUser(request, env);
  if (auth.response) return auth.response;
  return upsert(request, env, auth.user, null);
}

export async function onRequest(context) {
  const m = context.request.method;
  if (m === "GET") return onRequestGet(context);
  if (m === "PUT") return onRequestPut(context);
  if (m === "POST") return onRequestPost(context);
  return json({ error: "Méthode non autorisée." }, 405);
}
