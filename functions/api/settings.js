/**
 * GET /api/settings — paramètres applicatifs (clé/valeur, table `settings`).
 * PUT /api/settings — mise à jour des paramètres (admin).
 *
 * Réponse 200 : { settings: { cle: valeur, … }, defaults: { … } }
 * Les valeurs par défaut du code s'appliquent tant qu'aucune ligne n'existe.
 */

import { json, requireAdmin, logAudit, methodNotAllowed } from "./_lib.js";

export const DEFAULTS = {
  annee_courante: "2026-2027",
  session_h: "8",
  remember_j: "30",
  lock_on: "1",
  lock_max: "5",
  lock_min: "15",
  notif_email: "0",
  etablissement: "Inspection d'Académie de Dakar"
};

/** Paramètres effectifs (défauts + lignes de la table `settings`). */
export async function readSettings(env) {
  const out = { ...DEFAULTS };
  try {
    const { results } = await env.DB.prepare("SELECT k, v FROM settings").all();
    for (const row of results || []) out[row.k] = row.v;
  } catch {
    /* Table absente (migration 0009) : on renvoie les valeurs par défaut. */
  }
  return out;
}

export async function onRequestGet({ request, env }) {
  const g = await requireAdmin(env, request);
  if (g.error) return g.error;

  const settings = await readSettings(env);
  return json({ settings, defaults: DEFAULTS });
}

export async function onRequestPut({ request, env }) {
  const g = await requireAdmin(env, request);
  if (g.error) return g.error;

  let body;
  try {
    body = await request.json();
  } catch {
    return json({ error: "Corps JSON invalide." }, 400);
  }

  const source = body && body.settings && typeof body.settings === "object" ? body.settings : body;
  const pairs = Object.entries(source || {}).filter(
    ([k, v]) =>
      typeof k === "string" &&
      k.length > 0 &&
      k.length <= 64 &&
      (typeof v === "string" || typeof v === "number" || typeof v === "boolean")
  );

  if (!pairs.length) return json({ error: "Aucun paramètre fourni." }, 400);

  try {
    for (const [k, v] of pairs) {
      await env.DB.prepare(
        `INSERT INTO settings (k, v) VALUES (?, ?)
         ON CONFLICT(k) DO UPDATE SET v = excluded.v`
      )
        .bind(k, String(v))
        .run();
    }
    await logAudit(env, request, g.user, "settings.update", pairs.map((p) => p[0]).join(","));
    return json({ ok: true, settings: await readSettings(env) });
  } catch (error) {
    return json(
      {
        error: "Enregistrement des paramètres impossible : migration 0009 non appliquée ?",
        detail: String((error && error.message) || error)
      },
      500
    );
  }
}

export async function onRequest(context) {
  const m = context.request.method;
  if (m === "GET") return onRequestGet(context);
  if (m === "PUT") return onRequestPut(context);
  return methodNotAllowed();
}
