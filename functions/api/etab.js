/**
 * PUT /api/etab/:id — crée ou met à jour un établissement (r, ief, nom, typ)
 *
 * `typ` vaut « long » ou « court » pour les lycées (rubrique « sec »).
 */

import { onRequestGet as sessionGet } from "./session.js";

function json(body, status = 200) {
  return new Response(JSON.stringify(body), {
    status,
    headers: {
      "Content-Type": "application/json; charset=utf-8",
      "Cache-Control": "no-store"
    }
  });
}

export async function onRequestPut({ request, env, params }) {
  if (!env || !env.DB) return json({ error: "Binding D1 « DB » introuvable." }, 500);

  const s = await sessionGet({ request, env });
  if (s.status !== 200) return s;

  const id = params && params.id;
  if (!id) return json({ error: "Identifiant d'établissement manquant." }, 400);

  let body;
  try {
    body = await request.json();
  } catch (e) {
    return json({ error: "Corps JSON invalide." }, 400);
  }

  const nom = String(body.nom || "").trim();
  if (!nom) return json({ error: "Nom de l'établissement manquant." }, 400);

  const typ = body.typ === "long" || body.typ === "court" ? body.typ : null;

  const now = Math.floor(Date.now() / 1000);

  try {
    await env.DB.prepare(
      `INSERT INTO etab (id, r, ief, nom, typ, ts, deleted)
       VALUES (?, ?, ?, ?, ?, ?, 0)
       ON CONFLICT(id) DO UPDATE SET
         r = excluded.r,
         ief = excluded.ief,
         nom = excluded.nom,
         typ = excluded.typ,
         ts = excluded.ts,
         deleted = 0`
    )
      .bind(id, body.r || null, body.ief || null, nom, typ, now)
      .run();

    return json({ ok: true, id, nom, typ });
  } catch (error) {
    // Repli si la colonne `typ` n'existe pas dans la table etab.
    try {
      await env.DB.prepare(
        `INSERT INTO etab (id, r, ief, nom, ts, deleted)
         VALUES (?, ?, ?, ?, ?, 0)
         ON CONFLICT(id) DO UPDATE SET
           r = excluded.r,
           ief = excluded.ief,
           nom = excluded.nom,
           ts = excluded.ts,
           deleted = 0`
      )
        .bind(id, body.r || null, body.ief || null, nom, now)
        .run();

      return json({ ok: true, id, nom, typ: null });
    } catch (e2) {
      return json({ error: "Enregistrement de l'établissement impossible." }, 500);
    }
  }
}

export async function onRequest(context) {
  if (context.request.method === "PUT") return onRequestPut(context);
  return json({ error: "Méthode non autorisée." }, 405);
}
