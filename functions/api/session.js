/**
 * GET /api/session — vérifie la session côté serveur via le cookie ief_session.
 */

const SESSION_COOKIE = "ief_session";

function bytesToHex(bytes) {
  return Array.from(bytes).map((b) => b.toString(16).padStart(2, "0")).join("");
}

function readCookie(request, name) {
  const header = request.headers.get("Cookie") || "";
  for (const part of header.split(";")) {
    const [key, ...rest] = part.trim().split("=");
    if (key === name) return rest.join("=");
  }
  return null;
}

function json(body, status = 200, headers = {}) {
  return new Response(JSON.stringify(body), {
    status,
    headers: {
      "Content-Type": "application/json; charset=utf-8",
      "Cache-Control": "no-store",
      ...headers
    }
  });
}

export async function onRequestGet({ request, env }) {
  if (!env || !env.DB) {
    return json({ authenticated: false, error: "Binding D1 « DB » introuvable." }, 500);
  }

  const token = readCookie(request, SESSION_COOKIE);
  if (!token) return json({ authenticated: false }, 401);

  try {
    const digest = await crypto.subtle.digest("SHA-256", new TextEncoder().encode(token));
    const tokenHash = bytesToHex(new Uint8Array(digest));
    const now = Math.floor(Date.now() / 1000);

    let row;
    try {
      row = await env.DB.prepare(
        `SELECT s.exp, u.email, u.profil, u.prenom, u.nom, u.ief, u.actif, u.droits, u.must_change
           FROM sessions s
           JOIN users u ON u.id = s.user_id
          WHERE s.token_hash = ? AND s.exp > ?`
      ).bind(tokenHash, now).first();
    } catch (e) {
      // Migration 0008 non appliquée : lecture sans droits supplémentaires.
      row = await env.DB.prepare(
        `SELECT s.exp, u.email, u.profil, u.prenom, u.nom, u.ief, u.actif
           FROM sessions s
           JOIN users u ON u.id = s.user_id
          WHERE s.token_hash = ? AND s.exp > ?`
      ).bind(tokenHash, now).first();
    }

    if (!row || Number(row.actif) !== 1) {
      return json(
        { authenticated: false },
        401,
        { "Set-Cookie": SESSION_COOKIE + "=; Path=/; HttpOnly; Secure; SameSite=Lax; Max-Age=0" }
      );
    }

    const displayName = [row.prenom, row.nom].filter(Boolean).join(" ").trim();

    return json({
      authenticated: true,
      exp: row.exp,
      user: {
        email: row.email,
        role: row.profil,
        nom: displayName || row.email,
        ief: row.ief || null,
        droits: (() => { try { const a = JSON.parse(row.droits || "[]"); return Array.isArray(a) ? a : []; } catch (e) { return []; } })(),
        mustChange: Number(row.must_change) === 1
      }
    });
  } catch (error) {
    return json({ authenticated: false, error: "Lecture de la session impossible." }, 500);
  }
}

export async function onRequest(context) {
  if (context.request.method === "GET") return onRequestGet(context);
  return json({ error: "Méthode non autorisée." }, 405);
}
