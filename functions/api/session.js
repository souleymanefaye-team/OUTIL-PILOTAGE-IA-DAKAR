/**
 * /api/sessions — sessions actives (table `sessions`).
 *
 * GET    /api/sessions          liste des sessions non expirées, jointes au compte
 * DELETE /api/sessions?id=…     révoque une session (id = préfixe du token_hash)
 *
 * Admin uniquement. Le token complet n'est jamais renvoyé : seul un préfixe
 * de son empreinte SHA-256 sert d'identifiant.
 * Suppose la migration 0008 appliquée (created, last_seen, ip, ua).
 */

import { json, requireAdmin, logAudit, methodNotAllowed } from "./_lib.js";

export async function onRequestGet({ request, env }) {
  const g = await requireAdmin(env, request);
  if (g.error) return g.error;

  const now = Math.floor(Date.now() / 1000);

  try {
    const { results } = await env.DB.prepare(
      `SELECT s.token_hash, s.user_id, s.exp, s.created, s.last_seen, s.ip, s.ua,
              u.email, u.profil, u.prenom, u.nom, u.actif
         FROM sessions s
         LEFT JOIN users u ON u.id = s.user_id
        WHERE s.exp > ?
        ORDER BY COALESCE(s.last_seen, s.created, s.exp) DESC`
    )
      .bind(now)
      .all();

    const sessions = (results || []).map((row) => ({
      id: String(row.token_hash || "").slice(0, 12),
      user_id: row.user_id,
      email: row.email || "",
      nom: [row.prenom, row.nom].filter(Boolean).join(" ").trim() || row.email || "",
      profil: row.profil || "",
      actif: Number(row.actif || 0) === 1,
      created: row.created ?? null,
      last_seen: row.last_seen ?? null,
      exp: row.exp,
      ip: row.ip || "",
      ua: row.ua || ""
    }));

    return json({ sessions, total: sessions.length, maintenant: now });
  } catch (error) {
    return json(
      {
        error: "Impossible de charger les sessions : migration 0008 non appliquée ?",
        detail: String((error && error.message) || error)
      },
      500
    );
  }
}

export async function onRequestDelete({ request, env }) {
  const g = await requireAdmin(env, request);
  if (g.error) return g.error;

  const url = new URL(request.url);
  let id = String(url.searchParams.get("id") || "").trim();
  if (!id) {
    try {
      const body = await request.json();
      id = String(body.id || "").trim();
    } catch {
      /* pas de corps */
    }
  }
  if (id.length < 8) {
    return json({ error: "Identifiant de session manquant ou trop court." }, 400);
  }

  try {
    const res = await env.DB.prepare(
      "DELETE FROM sessions WHERE token_hash LIKE ? || '%'"
    )
      .bind(id)
      .run();
    const supprimees = (res.meta && res.meta.changes) || 0;
    await logAudit(env, request, g.user, "session.revoke", id);
    return json({ ok: true, id, supprimees });
  } catch (error) {
    return json(
      { error: "Révocation de la session impossible.", detail: String((error && error.message) || error) },
      500
    );
  }
}

export async function onRequest(context) {
  const m = context.request.method;
  if (m === "GET") return onRequestGet(context);
  if (m === "DELETE") return onRequestDelete(context);
  return methodNotAllowed();
}
