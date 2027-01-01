/**
 * POST /api/login
 *
 * Authentifie un utilisateur sur la table `users` (D1, binding « DB »),
 * crée une session dans la table `sessions` et pose un cookie HttpOnly.
 *
 * Corps attendu : { "identifiant": "prenom.nom@education.sn", "password": "…" }
 * Réponse 200    : { "email": "…", "role": "…", "redirect": "/tableau-de-bord" }
 * Réponse 401    : { "error": "Identifiants incorrects." }
 *
 * Format de hachage stocké (colonne `users.hash`) :
 *   pbkdf2$<itérations>$<sel base64>$<clé base64>
 * Un repli SHA-256 hexadécimal est accepté pour les anciens comptes.
 */

const SESSION_COOKIE   = "ief_session";
const SESSION_TTL      = 60 * 60 * 8;        /* 8 heures */
const SESSION_TTL_LONG = 60 * 60 * 24 * 30;  /* 30 jours si « se souvenir » */

/* ============================================================
   Utilitaires encodage
   ============================================================ */

function bytesToBase64(bytes) {
  let binary = "";
  for (let i = 0; i < bytes.length; i++) binary += String.fromCharCode(bytes[i]);
  return btoa(binary);
}

function base64ToBytes(value) {
  const normalized = String(value).replace(/-/g, "+").replace(/_/g, "/");
  const padded = normalized + "=".repeat((4 - (normalized.length % 4)) % 4);
  const binary = atob(padded);
  const bytes = new Uint8Array(binary.length);
  for (let i = 0; i < binary.length; i++) bytes[i] = binary.charCodeAt(i);
  return bytes;
}

function bytesToHex(bytes) {
  return Array.from(bytes).map((b) => b.toString(16).padStart(2, "0")).join("");
}

/** Comparaison à temps constant. */
function timingSafeEqual(a, b) {
  const left = String(a);
  const right = String(b);
  if (left.length !== right.length) return false;
  let diff = 0;
  for (let i = 0; i < left.length; i++) diff |= left.charCodeAt(i) ^ right.charCodeAt(i);
  return diff === 0;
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

/* ============================================================
   Vérification du mot de passe
   ============================================================ */

async function verifyPbkdf2(password, stored) {
  const parts = String(stored).split("$");
  if (parts.length !== 4 || parts[0] !== "pbkdf2") return false;

  const iterations = parseInt(parts[1], 10);
  if (!Number.isFinite(iterations) || iterations < 1000) return false;

  const salt = base64ToBytes(parts[2]);
  const expected = parts[3];

  const key = await crypto.subtle.importKey(
    "raw",
    new TextEncoder().encode(password),
    "PBKDF2",
    false,
    ["deriveBits"]
  );

  const bits = await crypto.subtle.deriveBits(
    { name: "PBKDF2", salt, iterations, hash: "SHA-256" },
    key,
    256
  );

  return timingSafeEqual(bytesToBase64(new Uint8Array(bits)), expected);
}

async function verifySha256(password, stored) {
  const digest = await crypto.subtle.digest("SHA-256", new TextEncoder().encode(password));
  return timingSafeEqual(bytesToHex(new Uint8Array(digest)), String(stored).toLowerCase());
}

async function verifyPassword(password, stored) {
  if (!stored) return false;
  if (String(stored).startsWith("pbkdf2$")) return verifyPbkdf2(password, stored);
  if (/^[a-f0-9]{64}$/i.test(String(stored))) return verifySha256(password, stored);
  return false;
}

/* ============================================================
   Session
   ============================================================ */

async function createSession(env, userId, ttl, meta = {}) {
  const raw = new Uint8Array(32);
  crypto.getRandomValues(raw);
  const token = bytesToBase64(raw).replace(/\+/g, "-").replace(/\//g, "_").replace(/=+$/, "");

  const digest = await crypto.subtle.digest("SHA-256", new TextEncoder().encode(token));
  const tokenHash = bytesToHex(new Uint8Array(digest));

  const now = Math.floor(Date.now() / 1000);
  const exp = now + ttl;

  await env.DB.prepare("DELETE FROM sessions WHERE exp < ?").bind(now).run();

  try {
    await env.DB.prepare(
      "INSERT INTO sessions (token_hash, user_id, exp, created, last_seen, ip, ua) VALUES (?, ?, ?, ?, ?, ?, ?)"
    )
      .bind(tokenHash, userId, exp, now, now, meta.ip || "", meta.ua || "")
      .run();
  } catch (e) {
    // Colonnes absentes (migration 0008 non appliquée) : insertion minimale.
    await env.DB.prepare(
      "INSERT INTO sessions (token_hash, user_id, exp) VALUES (?, ?, ?)"
    )
      .bind(tokenHash, userId, exp)
      .run();
  }

  return { token, exp, maxAge: ttl };
}

/** Journalise une tentative de connexion (jamais bloquant). */
async function logAcces(env, request, email, ok, motif) {
  try {
    await env.DB.prepare(
      "INSERT INTO acces (ts, email, ok, motif, ip, ua) VALUES (?, ?, ?, ?, ?, ?)"
    )
      .bind(
        Math.floor(Date.now() / 1000),
        String(email || ""),
        ok ? 1 : 0,
        String(motif || ""),
        request.headers.get("CF-Connecting-IP") || "",
        (request.headers.get("User-Agent") || "").slice(0, 300)
      )
      .run();
  } catch (e) {
    /* Table absente (migration 0008) : on ignore. */
  }
}

function sessionCookie(token, maxAge) {
  return [
    SESSION_COOKIE + "=" + token,
    "Path=/",
    "HttpOnly",
    "Secure",
    "SameSite=Lax",
    "Max-Age=" + maxAge
  ].join("; ");
}

/* ============================================================
   Handler
   ============================================================ */

export async function onRequestPost({ request, env }) {
  if (!env || !env.DB) {
    return json({ error: "Binding D1 « DB » introuvable." }, 500);
  }

  let payload;
  try {
    payload = await request.json();
  } catch (error) {
    return json({ error: "Requête invalide." }, 400);
  }

  const identifiant = String(payload.identifiant || payload.email || "").trim();
  const password = String(payload.password || "");
  const remember = Boolean(payload.remember);

  if (!identifiant || !password) {
    return json({ error: "Identifiant et mot de passe requis." }, 400);
  }

  try {
    const user = await env.DB.prepare(
      "SELECT id, email, profil, hash, actif, prenom, nom, ief FROM users WHERE lower(email) = lower(?)"
    ).bind(identifiant).first();

    /* Message volontairement identique dans tous les cas d'échec. */
    const invalid = async (motif) => {
      await logAcces(env, request, identifiant, false, motif);
      return json({ error: "Identifiants incorrects." }, 401);
    };

    if (!user) return await invalid("compte inconnu");
    if (Number(user.actif) !== 1) return await invalid("compte inactif");

    const ok = await verifyPassword(password, user.hash);
    if (!ok) return await invalid("mot de passe incorrect");

    const ttl = remember ? SESSION_TTL_LONG : SESSION_TTL;
    const session = await createSession(env, user.id, ttl, {
      ip: request.headers.get("CF-Connecting-IP") || "",
      ua: (request.headers.get("User-Agent") || "").slice(0, 300)
    });

    await logAcces(env, request, user.email, true, "");

    const displayName = [user.prenom, user.nom].filter(Boolean).join(" ").trim();

    return json(
      {
        email: user.email,
        role: user.profil,
        nom: displayName || user.email,
        ief: user.ief || null,
        redirect: "/tableau-de-bord"
      },
      200,
      { "Set-Cookie": sessionCookie(session.token, session.maxAge) }
    );
  } catch (error) {
    return json(
      { error: "Connexion impossible.", detail: String((error && error.message) || error) },
      500
    );
  }
}

/** Toute autre méthode. */
export async function onRequest(context) {
  if (context.request.method === "POST") return onRequestPost(context);
  return json({ error: "Méthode non autorisée." }, 405);
}
