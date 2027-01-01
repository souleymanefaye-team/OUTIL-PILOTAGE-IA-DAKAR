/**
 * Utilitaires partagés par les routes d'administration
 * (settings, modeles, sessions, acces, audit, notifications, annee, restaurer, diagnostic).
 */

export const SESSION_COOKIE = "ief_session";

export function json(body, status = 200, headers = {}) {
  return new Response(JSON.stringify(body), {
    status,
    headers: {
      "Content-Type": "application/json; charset=utf-8",
      "Cache-Control": "no-store",
      ...headers
    }
  });
}

export function methodNotAllowed() {
  return json({ error: "Méthode non autorisée." }, 405);
}

export function readCookie(request, name) {
  const header = request.headers.get("Cookie") || "";
  for (const part of header.split(";")) {
    const [key, ...rest] = part.trim().split("=");
    if (key === name) return rest.join("=");
  }
  return null;
}

export function bytesToHex(bytes) {
  return Array.from(bytes).map((b) => b.toString(16).padStart(2, "0")).join("");
}

export async function sha256hex(value) {
  const digest = await crypto.subtle.digest("SHA-256", new TextEncoder().encode(value));
  return bytesToHex(new Uint8Array(digest));
}

export function clientIp(request) {
  return (
    request.headers.get("CF-Connecting-IP") ||
    (request.headers.get("X-Forwarded-For") || "").split(",")[0].trim() ||
    ""
  );
}

export function userAgent(request) {
  return (request.headers.get("User-Agent") || "").slice(0, 300);
}

export function parseDroits(value) {
  try {
    const parsed = JSON.parse(value || "[]");
    return Array.isArray(parsed) ? parsed : [];
  } catch {
    return [];
  }
}

/** Compte connecté (ou null). */
export async function currentUser(env, request) {
  const token = readCookie(request, SESSION_COOKIE);
  if (!token) return null;
  const tokenHash = await sha256hex(token);
  const now = Math.floor(Date.now() / 1000);
  try {
    return await env.DB.prepare(
      `SELECT u.id, u.email, u.profil, u.prenom, u.nom, u.ief, u.actif
         FROM sessions s
         JOIN users u ON u.id = s.user_id
        WHERE s.token_hash = ? AND s.exp > ?`
    ).bind(tokenHash, now).first();
  } catch {
    return null;
  }
}

/** Session valide requise (tout profil). */
export async function requireUser(env, request) {
  if (!env || !env.DB) {
    return { error: json({ error: "Binding D1 « DB » introuvable." }, 500) };
  }
  const user = await currentUser(env, request);
  if (!user) return { error: json({ error: "Session requise." }, 401) };
  if (Number(user.actif) !== 1) return { error: json({ error: "Compte désactivé." }, 403) };
  return { user };
}

/** Session valide + profil « admin ». */
export async function requireAdmin(env, request) {
  const r = await requireUser(env, request);
  if (r.error) return r;
  if (String(r.user.profil || "").toLowerCase() !== "admin") {
    return { error: json({ error: "Accès réservé aux administrateurs." }, 403) };
  }
  return r;
}

/** Écrit une ligne dans le journal d'activité (jamais bloquant). */
export async function logAudit(env, request, user, action, cible = "", detail = "") {
  try {
    await env.DB.prepare(
      `INSERT INTO audit (ts, actor, action, cible, detail)
       VALUES (?, ?, ?, ?, ?)`
    )
      .bind(
        Math.floor(Date.now() / 1000),
        (user && user.email) || "",
        String(action || ""),
        String(cible || ""),
        typeof detail === "string" ? detail : JSON.stringify(detail || "")
      )
      .run();
  } catch {
    /* Le journal est facultatif : une table absente ne doit pas casser l'action. */
  }
}
