/**
 * PUT    /api/ief/:id   — crée ou met à jour une fiche (r, an, ief, com, st + indicateurs)
 * DELETE /api/ief/:id   — supprime logiquement une fiche (deleted = 1)
 *
 * Les indicateurs (g, f, cl, ens, cand, adm, …) sont stockés en JSON dans `fiches.data`.
 */

import { onRequestGet as sessionGet } from "./session.js";

const META = new Set(["r", "an", "ief", "com", "st", "id", "deleted", "par", "ts"]);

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

export async function onRequestPut({ request, env, params }) {
  if (!env || !env.DB) return json({ error: "Binding D1 « DB » introuvable." }, 500);
  const auth = await requireUser(request, env);
  if (auth.response) return auth.response;

  const id = params && params.id;
  if (!id) return json({ error: "Identifiant de fiche manquant." }, 400);

  let body;
  try {
    body = await request.json();
  } catch (e) {
    return json({ error: "Corps JSON invalide." }, 400);
  }

  const data = {};
  for (const [k, v] of Object.entries(body || {})) {
    if (META.has(k)) continue;
    const n = Number(v);
    data[k] = Number.isFinite(n) ? n : 0;
  }

  const now = Math.floor(Date.now() / 1000);
  const st = body.st === "valide" ? "valide" : "saisi";

  try {
    await env.DB.prepare(
      `INSERT INTO fiches (id, r, an, ief, com, st, data, par, ts, deleted)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, 0)
       ON CONFLICT(id) DO UPDATE SET
         r = excluded.r,
         an = excluded.an,
         ief = excluded.ief,
         com = excluded.com,
         st = excluded.st,
         data = excluded.data,
         par = excluded.par,
         ts = excluded.ts,
         deleted = 0`
    )
      .bind(
        id,
        body.r || null,
        body.an || null,
        body.ief || null,
        body.com || null,
        st,
        JSON.stringify(data),
        auth.user.email,
        now
      )
      .run();

    return json({ ok: true, id, st });
  } catch (error) {
    return json({ error: "Enregistrement de la fiche impossible." }, 500);
  }
}

export async function onRequestDelete({ request, env, params }) {
  if (!env || !env.DB) return json({ error: "Binding D1 « DB » introuvable." }, 500);
  const auth = await requireUser(request, env);
  if (auth.response) return auth.response;

  const id = params && params.id;
  if (!id) return json({ error: "Identifiant de fiche manquant." }, 400);

  try {
    await env.DB.prepare("UPDATE fiches SET deleted = 1, ts = ? WHERE id = ?")
      .bind(Math.floor(Date.now() / 1000), id)
      .run();
    return json({ ok: true, id });
  } catch (error) {
    return json({ error: "Suppression de la fiche impossible." }, 500);
  }
}

export async function onRequest(context) {
  const m = context.request.method;
  if (m === "PUT") return onRequestPut(context);
  if (m === "DELETE") return onRequestDelete(context);
  return json({ error: "Méthode non autorisée." }, 405);
}
