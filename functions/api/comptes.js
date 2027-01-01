/**
 * /api/comptes — gestion des comptes utilisateurs
 * (page Paramètres → Utilisateurs).
 *
 * GET    /api/comptes   liste des comptes + statistiques
 * POST   /api/comptes   création / invitation d'un compte
 * PUT    /api/comptes   mise à jour d'un compte (id dans le corps)
 * DELETE /api/comptes   désactivation d'un compte (id dans le corps ou ?id=)
 *
 * Nécessite une session valide (cookie ief_session) et le profil « admin ».
 * Suppose les migrations 0007 (modeles, users.modele_id/etat/echecs/verrou_jusqua)
 * et 0010 (users.droits/must_change/totp_*) appliquées.
 */

const SESSION_COOKIE = "ief_session";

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

function readCookie(request, name) {
  const header = request.headers.get("Cookie") || "";
  for (const part of header.split(";")) {
    const [key, ...rest] = part.trim().split("=");
    if (key === name) return rest.join("=");
  }
  return null;
}

function bytesToHex(bytes) {
  return Array.from(bytes).map((b) => b.toString(16).padStart(2, "0")).join("");
}

async function sha256hex(value) {
  const digest = await crypto.subtle.digest("SHA-256", new TextEncoder().encode(value));
  return bytesToHex(new Uint8Array(digest));
}

function parseDroits(value) {
  try {
    const parsed = JSON.parse(value || "[]");
    return Array.isArray(parsed) ? parsed : [];
  } catch {
    return [];
  }
}

/** Compte connecté (ou null). */
async function currentUser(env, request) {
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

function isAdmin(user) {
  return !!user && String(user.profil || "").toLowerCase() === "admin";
}

/** 401 si non connecté, 403 si connecté mais pas admin. */
async function guard(env, request) {
  const user = await currentUser(env, request);
  if (!user) return { error: json({ error: "Session requise." }, 401) };
  if (Number(user.actif) !== 1) return { error: json({ error: "Compte désactivé." }, 403) };
  if (!isAdmin(user)) return { error: json({ error: "Accès réservé aux administrateurs." }, 403) };
  return { user };
}

function statutDe(row) {
  if (Number(row.actif) !== 1) return "desactive";
  if (row.etat === "attente") return "attente";
  if (Number(row.verrou_jusqua || 0) > Date.now()) return "verrouille";
  return "actif";
}

function formatCompte(row) {
  const nomComplet = [row.prenom, row.nom].filter(Boolean).join(" ").trim();
  return {
    id: row.id,
    email: row.email,
    prenom: row.prenom || "",
    nom: row.nom || "",
    nom_complet: nomComplet || row.email,
    profil: row.profil,
    modele_id: row.modele_id ?? null,
    droits: parseDroits(row.droits),
    droits_supplementaires: parseDroits(row.droits),
    ief: row.ief || "",
    telephone: row.telephone || "",
    actif: Number(row.actif) === 1,
    etat: row.etat || "actif",
    statut: statutDe(row),
    must_change: Number(row.must_change || 0) === 1,
    totp_on: Number(row.totp_on || 0) === 1,
    derniere_connexion: row.derniere_connexion ?? null,
    cree: row.created ?? null
  };
}

export async function onRequestGet({ request, env }) {
  if (!env || !env.DB) {
    return json({ error: "Binding D1 « DB » introuvable." }, 500);
  }
  const g = await guard(env, request);
  if (g.error) return g.error;

  try {
    const { results } = await env.DB.prepare(
      `SELECT u.id, u.email, u.profil, u.prenom, u.nom, u.ief, u.telephone,
              u.actif, u.created, u.etat, u.echecs, u.verrou_jusqua,
              u.modele_id, u.droits, u.must_change, u.totp_on,
              (SELECT MAX(a.ts) FROM acces a
                WHERE lower(a.email) = lower(u.email) AND a.ok = 1) AS derniere_connexion
         FROM users u
        ORDER BY u.email COLLATE NOCASE`
    ).all();

    const comptes = (results || []).map(formatCompte);
    const stats = {
      total: comptes.length,
      actifs: comptes.filter((c) => c.statut === "actif").length,
      a_traiter: comptes.filter((c) => c.statut === "attente" || c.statut === "verrouille").length,
      desactives: comptes.filter((c) => c.statut === "desactive").length
    };

    return json({ comptes, stats });
  } catch (error) {
    return json(
      {
        error: "Impossible de charger les comptes : migrations 0007/0010 non appliquées ?",
        detail: String((error && error.message) || error)
      },
      500
    );
  }
}

export async function onRequestPost({ request, env }) {
  if (!env || !env.DB) return json({ error: "Binding D1 « DB » introuvable." }, 500);
  const g = await guard(env, request);
  if (g.error) return g.error;

  let body;
  try {
    body = await request.json();
  } catch {
    return json({ error: "Corps JSON invalide." }, 400);
  }

  const email = String(body.email || "").trim().toLowerCase();
  if (!email) return json({ error: "L'adresse e-mail est obligatoire." }, 400);

  const profil = String(body.profil || "invite").trim();
  const prenom = String(body.prenom || "").trim();
  const nom = String(body.nom || "").trim();
  const ief = String(body.ief || "").trim();
  const telephone = String(body.telephone || "").trim();
  const droits = JSON.stringify(Array.isArray(body.droits) ? body.droits : []);
  const modeleId = body.modele_id == null ? null : Number(body.modele_id);

  try {
    const existing = await env.DB.prepare(
      "SELECT id FROM users WHERE lower(email) = lower(?)"
    ).bind(email).first();
    if (existing) return json({ error: "Un compte existe déjà pour cette adresse." }, 409);

    // Mot de passe aléatoire : le compte est créé « en attente » et activé
    // via le lien d'invitation (invite_hash / invite_exp).
    const raw = new Uint8Array(32);
    crypto.getRandomValues(raw);
    const invite = bytesToHex(raw);
    const inviteHash = await sha256hex(invite);
    const inviteExp = Date.now() + 7 * 864e5;
    const hash = "invite$" + inviteHash;

    const res = await env.DB.prepare(
      `INSERT INTO users (email, profil, hash, actif, created, prenom, nom, ief, telephone,
                          modele_id, droits, etat, invite_hash, invite_exp)
       VALUES (?, ?, ?, 0, ?, ?, ?, ?, ?, ?, ?, 'attente', ?, ?)`
    ).bind(email, profil, hash, Date.now(), prenom, nom, ief, telephone,
           modeleId, droits, inviteHash, inviteExp).run();

    return json({ ok: true, id: res.meta && res.meta.last_row_id, invite }, 201);
  } catch (error) {
    return json(
      { error: "Création du compte impossible.", detail: String((error && error.message) || error) },
      500
    );
  }
}

export async function onRequestPut({ request, env }) {
  if (!env || !env.DB) return json({ error: "Binding D1 « DB » introuvable." }, 500);
  const g = await guard(env, request);
  if (g.error) return g.error;

  let body;
  try {
    body = await request.json();
  } catch {
    return json({ error: "Corps JSON invalide." }, 400);
  }

  const id = Number(body.id);
  if (!id) return json({ error: "Identifiant de compte manquant." }, 400);

  const champs = [];
  const valeurs = [];
  const set = (col, val) => { champs.push(col + " = ?"); valeurs.push(val); };

  if (body.prenom !== undefined) set("prenom", String(body.prenom).trim());
  if (body.nom !== undefined) set("nom", String(body.nom).trim());
  if (body.profil !== undefined) set("profil", String(body.profil).trim());
  if (body.ief !== undefined) set("ief", String(body.ief).trim());
  if (body.telephone !== undefined) set("telephone", String(body.telephone).trim());
  if (body.actif !== undefined) set("actif", body.actif ? 1 : 0);
  if (body.etat !== undefined) set("etat", String(body.etat));
  if (body.modele_id !== undefined) set("modele_id", body.modele_id == null ? null : Number(body.modele_id));
  if (body.droits !== undefined) set("droits", JSON.stringify(Array.isArray(body.droits) ? body.droits : []));
  if (body.debloquer === true) { set("echecs", 0); set("verrou_jusqua", 0); }

  if (!champs.length) return json({ error: "Aucune modification fournie." }, 400);

  try {
    valeurs.push(id);
    await env.DB.prepare(`UPDATE users SET ${champs.join(", ")} WHERE id = ?`).bind(...valeurs).run();
    return json({ ok: true });
  } catch (error) {
    return json(
      { error: "Mise à jour du compte impossible.", detail: String((error && error.message) || error) },
      500
    );
  }
}

export async function onRequestDelete({ request, env }) {
  if (!env || !env.DB) return json({ error: "Binding D1 « DB » introuvable." }, 500);
  const g = await guard(env, request);
  if (g.error) return g.error;

  const url = new URL(request.url);
  let id = Number(url.searchParams.get("id") || 0);
  if (!id) {
    try {
      const body = await request.json();
      id = Number(body.id || 0);
    } catch { /* pas de corps */ }
  }
  if (!id) return json({ error: "Identifiant de compte manquant." }, 400);
  if (Number(g.user.id) === id) {
    return json({ error: "Vous ne pouvez pas désactiver votre propre compte." }, 400);
  }

  try {
    await env.DB.prepare("UPDATE users SET actif = 0, etat = 'desactive' WHERE id = ?").bind(id).run();
    await env.DB.prepare("DELETE FROM sessions WHERE user_id = ?").bind(id).run();
    return json({ ok: true });
  } catch (error) {
    return json(
      { error: "Désactivation du compte impossible.", detail: String((error && error.message) || error) },
      500
    );
  }
}

export async function onRequest(context) {
  const m = context.request.method;
  if (m === "GET") return onRequestGet(context);
  if (m === "POST") return onRequestPost(context);
  if (m === "PUT") return onRequestPut(context);
  if (m === "DELETE") return onRequestDelete(context);
  return json({ error: "Méthode non autorisée." }, 405);
}
