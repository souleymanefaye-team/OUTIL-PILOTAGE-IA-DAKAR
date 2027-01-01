/**
 * GET /api/audit — journal d'activité (actions d'administration, table `audit`).
 *
 * Schéma de la table : id, ts, actor, action, cible, detail
 * Paramètres : ?limit=100 (max 500), ?actor=… (ou ?email=…), ?action=…, ?depuis=<timestamp s>
 * Réponse 200 : { audit: [ { id, ts, actor, action, cible, detail } ], total, limit }
 *
 * Admin uniquement.
 */

import { json, requireAdmin, methodNotAllowed } from "./_lib.js";

export async function onRequestGet({ request, env }) {
  const g = await requireAdmin(env, request);
  if (g.error) return g.error;

  const url = new URL(request.url);
  const limit = Math.min(Math.max(Number(url.searchParams.get("limit") || 100) || 100, 1), 500);
  const actor = (url.searchParams.get("actor") || url.searchParams.get("email") || "").trim().toLowerCase();
  const action = (url.searchParams.get("action") || "").trim();
  const depuis = Number(url.searchParams.get("depuis") || 0) || 0;

  const where = [];
  const params = [];
  if (actor) {
    where.push("lower(actor) = ?");
    params.push(actor);
  }
  if (action) {
    where.push("action LIKE ?");
    params.push(action + "%");
  }
  if (depuis) {
    where.push("ts >= ?");
    params.push(depuis);
  }
  const clause = where.length ? " WHERE " + where.join(" AND ") : "";

  try {
    const { results } = await env.DB.prepare(
      `SELECT id, ts, actor, action, cible, detail FROM audit${clause}
        ORDER BY ts DESC, id DESC LIMIT ?`
    )
      .bind(...params, limit)
      .all();

    const totalRow = await env.DB.prepare(`SELECT COUNT(*) AS n FROM audit${clause}`)
      .bind(...params)
      .first();

    return json({
      audit: (results || []).map((r) => ({
        id: r.id,
        ts: r.ts,
        actor: r.actor || "",
        action: r.action || "",
        cible: r.cible || "",
        detail: r.detail || ""
      })),
      total: Number((totalRow && totalRow.n) || 0),
      limit
    });
  } catch (error) {
    return json(
      {
        error: "Impossible de charger le journal d'activité.",
        detail: String((error && error.message) || error)
      },
      500
    );
  }
}

export async function onRequest(context) {
  if (context.request.method === "GET") return onRequestGet(context);
  return methodNotAllowed();
}
