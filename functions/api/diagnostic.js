/**
 * GET /api/diagnostic — état du serveur déployé (tables, colonnes, migrations, comptes).
 *
 * Réponse 200 : { ok, version, generatedAt, binding, tables, colonnes, migrations,
 *                 comptes, manquantes, routes }
 * Réponse 500 : si une table attendue manque (manquantes non vide).
 *
 * Admin uniquement.
 */

import { json, requireAdmin, methodNotAllowed } from "./_lib.js";

export const VERSION = "2027-01-01";

/** Tables attendues par les routes d'administration. */
export const TABLES_ATTENDUES = [
  "users", "sessions", "fiches", "etab", "dipe_syntheses",
  "modeles", "acces", "notifs", "settings", "audit"
];

/** Colonnes ajoutées par les migrations et vérifiées par le diagnostic. */
export const COLONNES_ATTENDUES = {
  users: ["modele_id", "etat", "echecs", "verrou_jusqua", "droits", "must_change", "totp_on"],
  sessions: ["created", "last_seen", "ip", "ua"],
  etab: ["district", "commune", "statut", "typ"]
};

/** Routes API enregistrées par le Worker (renvoyées pour le contrôle de l'interface). */
export const ROUTES_API = [
  "GET /api/settings", "GET /api/users", "GET /api/modeles", "GET /api/sessions",
  "GET /api/acces", "GET /api/audit", "POST /api/notifications/apercu",
  "POST /api/annee/ouvrir", "POST /api/restaurer", "GET /api/diagnostic"
];

export async function onRequestGet({ request, env }) {
  const g = await requireAdmin(env, request);
  if (g.error) return g.error;

  const generatedAt = new Date().toISOString();

  if (!env || !env.DB) {
    return json({ ok: false, generatedAt, binding: { DB: false },
                  error: "Binding D1 « DB » introuvable." }, 500);
  }

  try {
    const r = await env.DB.prepare(
      "SELECT name FROM sqlite_master WHERE type = 'table'"
    ).all();
    const presentes = {};
    for (const row of r.results || []) presentes[row.name] = true;

    const tables = {};
    const manquantes = [];
    for (const t of TABLES_ATTENDUES) {
      tables[t] = !!presentes[t];
      if (!presentes[t]) manquantes.push(t);
    }

    const colonnes = {};
    for (const tb of Object.keys(COLONNES_ATTENDUES)) {
      if (!presentes[tb]) continue;
      const info = await env.DB.prepare(
        `SELECT name FROM pragma_table_info('${tb}')`
      ).all();
      const noms = {};
      for (const row of info.results || []) noms[row.name] = true;
      colonnes[tb] = {};
      for (const c of COLONNES_ATTENDUES[tb]) colonnes[tb][c] = !!noms[c];
    }

    let migrations = null;
    if (presentes.d1_migrations) {
      const mm = await env.DB.prepare(
        "SELECT name, applied_at FROM d1_migrations ORDER BY id"
      ).all();
      migrations = (mm.results || []).map((x) => ({ name: x.name, applied_at: x.applied_at }));
    }

    const comptes = {};
    for (const t of ["users", "sessions", "fiches", "etab"]) {
      if (!presentes[t]) continue;
      const row = await env.DB.prepare(`SELECT COUNT(*) AS n FROM ${t}`).first();
      comptes[t] = Number((row && row.n) || 0);
    }

    const ok = manquantes.length === 0;
    return json({
      ok, version: VERSION, generatedAt,
      binding: { DB: true, ASSETS: !!(env && env.ASSETS) },
      tables, colonnes, migrations, comptes, manquantes, routes: ROUTES_API
    }, ok ? 200 : 500);
  } catch (error) {
    return json({ ok: false, generatedAt, binding: { DB: true },
                  error: "Diagnostic impossible.",
                  detail: String((error && error.message) || error) }, 500);
  }
}

export async function onRequest(context) {
  if (context.request.method === "GET") return onRequestGet(context);
  return methodNotAllowed();
}
