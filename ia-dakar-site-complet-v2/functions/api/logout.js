/**
 * POST /api/logout
 *
 * Supprime la session en base et efface le cookie.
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

export async function onRequestPost({ request, env }) {
  const token = readCookie(request, SESSION_COOKIE);

  if (token && env && env.DB) {
    try {
      const digest = await crypto.subtle.digest("SHA-256", new TextEncoder().encode(token));
      const tokenHash = bytesToHex(new Uint8Array(digest));
      await env.DB.prepare("DELETE FROM sessions WHERE token_hash = ?").bind(tokenHash).run();
    } catch (error) {
      /* La suppression du cookie reste prioritaire. */
    }
  }

  return json(
    { ok: true },
    200,
    {
      "Set-Cookie":
        SESSION_COOKIE + "=; Path=/; HttpOnly; Secure; SameSite=Lax; Max-Age=0"
    }
  );
}

export async function onRequest(context) {
  if (context.request.method === "POST") return onRequestPost(context);
  return json({ error: "Méthode non autorisée." }, 405);
}
