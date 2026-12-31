/**
 * POST /api/login — authentifie sur la table `users` (D1), crée une session
 * dans `sessions` et pose un cookie HttpOnly.
 *
 * Format du hash stocké : pbkdf2$<itérations>$<sel base64>$<clé base64>
 */

import { totpCheck, openSecret, hashCode } from "../../src/totp.js";

const SESSION_COOKIE   = "ief_session";
const SESSION_TTL      = 60 * 60 * 8;
const SESSION_TTL_LONG = 60 * 60 * 24 * 30;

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

async function logAcces(env, email, ok, motif, ip, ua) {
  try {
    await env.DB.prepare("INSERT INTO acces(ts, email, ok, motif, ip, ua) VALUES(?, ?, ?, ?, ?, ?)").bind(Date.now(), String(email).slice(0, 80), ok ? 1 : 0, motif, ip, ua).run();
    if (Math.random() < 0.02) await env.DB.prepare("DELETE FROM acces WHERE ts < ?").bind(Date.now() - 90 * 864e5).run();
  } catch (e) { /* migration 0010 non appliquée */ }
}

async function createSession(env, userId, ttl, ip, ua) {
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
    ).bind(tokenHash, userId, exp, Date.now(), Date.now(), ip || "", ua || "").run();
  } catch (e) {
    // Migration 0010 non appliquée : session sans détails.
    await env.DB.prepare(
      "INSERT INTO sessions (token_hash, user_id, exp) VALUES (?, ?, ?)"
    ).bind(tokenHash, userId, exp).run();
  }

  return { token, exp, maxAge: ttl };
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

export async function onRequestPost({ request, env }) {
  const ip = request.headers.get("CF-Connecting-IP") || "", ua = (request.headers.get("User-Agent") || "").slice(0, 200);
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
  const acc = (email, ok, motif) => logAcces(env, email, ok, motif, ip, ua);

  if (!identifiant || !password) {
    return json({ error: "Identifiant et mot de passe requis." }, 400);
  }

  try {
    let user;
    try {
      user = await env.DB.prepare(
        "SELECT id, email, profil, hash, actif, prenom, nom, ief, etat, echecs, verrou_jusqua, totp_on, totp_secret, totp_last, totp_recovery FROM users WHERE lower(email) = lower(?)"
      ).bind(identifiant).first();
    } catch (e0) { try {
      user = await env.DB.prepare(
        "SELECT id, email, profil, hash, actif, prenom, nom, ief, etat, echecs, verrou_jusqua FROM users WHERE lower(email) = lower(?)"
      ).bind(identifiant).first();
    } catch (e) {
      // Migration 0009 non appliquée : connexion sans verrouillage par compte.
      user = await env.DB.prepare(
        "SELECT id, email, profil, hash, actif, prenom, nom, ief FROM users WHERE lower(email) = lower(?)"
      ).bind(identifiant).first();
    } }

    const invalid = () => json({ error: "Identifiants incorrects." }, 401);

    // Paramètres (durées de session, verrouillage) : valeurs par défaut si la table n'existe pas encore.
    const cfg = { session_h: 0, remember_j: 0, lock_on: 1, lock_max: 5, lock_min: 15 };
    try {
      const { results } = await env.DB.prepare("SELECT k, v FROM settings WHERE k IN ('session_h', 'remember_j', 'lock_on', 'lock_max', 'lock_min')").all();
      for (const r of results) cfg[r.k] = parseInt(r.v, 10);
    } catch (e) { /* migration 0008 non appliquée */ }

    if (!user) { await acc(identifiant, false, "Compte inconnu"); return invalid(); }
    const t0 = Date.now();

    if (Number(user.verrou_jusqua || 0) > t0) {
      await acc(user.email, false, "Compte verrouillé");
      const mn = Math.ceil((Number(user.verrou_jusqua) - t0) / 60000);
      return json({ error: mn > 100000 ? "Compte verrouillé après plusieurs échecs de connexion. Contactez l'administrateur pour le débloquer." : "Compte temporairement verrouillé après plusieurs échecs de connexion. Réessayez dans " + mn + " minute" + (mn > 1 ? "s" : "") + " ou contactez l'administrateur." }, 423);
    }

    const ok = await verifyPassword(password, user.hash);

    if (Number(user.actif) !== 1) {
      await acc(user.email, false, ok && user.etat === "attente" ? "En attente de validation" : "Compte désactivé ou non activé");
      if (ok && user.etat === "attente") return json({ error: "Votre compte est en attente de validation par l'administrateur." }, 403);
      return invalid();
    }

    // Échec d'authentification (mot de passe ou code) : compteur de verrouillage, journal d'accès.
    const echec = async (motif, mfa) => {
      if (cfg.lock_on === 1 && user.etat !== undefined) {
        const n = Number(user.echecs || 0) + 1;
        try {
          if (n >= cfg.lock_max) {
            const jusqua = cfg.lock_min === 0 ? 253402300799000 : t0 + cfg.lock_min * 60000;
            await env.DB.prepare("UPDATE users SET echecs = 0, verrou_jusqua = ? WHERE id = ?").bind(jusqua, user.id).run();
            try { await env.DB.prepare("INSERT INTO audit(ts, actor, action, cible, detail) VALUES(?, 'système', 'Compte verrouillé', ?, ?)").bind(t0, user.email, n + " échecs de connexion consécutifs" + (cfg.lock_min === 0 ? " · déblocage par l'administrateur" : " · " + cfg.lock_min + " min")).run(); } catch (e) { /* journal indisponible */ }
            await acc(user.email, false, motif + " — compte verrouillé");
            return json({ error: cfg.lock_min === 0 ? "Compte verrouillé après plusieurs échecs de connexion. Contactez l'administrateur pour le débloquer." : "Trop d'échecs : compte verrouillé pendant " + cfg.lock_min + " minute" + (cfg.lock_min > 1 ? "s" : "") + "." }, 423);
          }
          await env.DB.prepare("UPDATE users SET echecs = ? WHERE id = ?").bind(n, user.id).run();
        } catch (e) { /* colonnes absentes */ }
      }
      await acc(user.email, false, motif);
      return mfa ? json({ error: "Code de vérification incorrect.", mfa: true }, 401) : invalid();
    };
    if (!ok) return await echec("Mot de passe incorrect", false);

    // Double authentification (migration 0011) : code à 6 chiffres ou code de secours.
    if (Number(user.totp_on || 0) === 1) {
      const code = String(payload.code || "").trim();
      if (!code) return json({ error: "Saisissez le code de vérification de votre application d'authentification.", mfa: true }, 401);
      let valide = false;
      try {
        const secret = await openSecret(user.totp_secret, env.MFA_KEY), st = await totpCheck(secret, code, Number(user.totp_last || 0));
        if (st) { await env.DB.prepare("UPDATE users SET totp_last = ? WHERE id = ?").bind(st, user.id).run(); valide = true; }
        else if (/^[A-Za-z0-9]{5}-?[A-Za-z0-9]{5}$/.test(code)) {
          const h = await hashCode(code); let liste = []; try { liste = JSON.parse(user.totp_recovery || "[]"); } catch (e) { liste = []; }
          if (liste.includes(h)) { await env.DB.prepare("UPDATE users SET totp_recovery = ? WHERE id = ?").bind(JSON.stringify(liste.filter(x => x !== h)), user.id).run(); valide = true; try { await env.DB.prepare("INSERT INTO audit(ts, actor, action, cible, detail) VALUES(?, ?, 'Code de secours utilisé', ?, ?)").bind(t0, user.email, user.email, (liste.length - 1) + " code(s) de secours restant(s)").run(); } catch (e) { /* journal indisponible */ } }
        }
      } catch (e) { return json({ error: "Double authentification indisponible : contactez l'administrateur.", detail: String((e && e.message) || e) }, 500); }
      if (!valide) return await echec("Code de vérification incorrect", true);
    }
    if (Number(user.echecs || 0) > 0) { try { await env.DB.prepare("UPDATE users SET echecs = 0 WHERE id = ?").bind(user.id).run(); } catch (e) { /* ignoré */ } }

    let ttl = remember ? SESSION_TTL_LONG : SESSION_TTL;
    if (!remember && cfg.session_h >= 1 && cfg.session_h <= 24) ttl = cfg.session_h * 3600;
    if (remember && cfg.remember_j >= 1 && cfg.remember_j <= 90) ttl = cfg.remember_j * 86400;
    const session = await createSession(env, user.id, ttl, ip, ua);
    await acc(user.email, true, remember ? "Connexion réussie (session longue)" : "Connexion réussie");
    try { await env.DB.prepare("UPDATE users SET last_login = ? WHERE id = ?").bind(Date.now(), user.id).run(); } catch (e) { /* migration 0008 non appliquée */ }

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

export async function onRequest(context) {
  if (context.request.method === "POST") return onRequestPost(context);
  return json({ error: "Méthode non autorisée." }, 405);
}
