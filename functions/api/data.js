/**
 * GET /api/data?since=0
 *
 * Renvoie l'ensemble des fiches et des établissements pour le tableau de bord.
 * Réponse 200 : { ief: [ { id, r, an, ief, com, st, deleted, ...indicateurs } ],
 *                 etab: [ { id, r, ief, nom, typ, deleted } ] }
 * Réponse 401 : { authenticated: false } (session absente ou expirée)
 */

import { onRequestGet as sessionGet } from "./session.js";

function json(body, status = 200) {
  return new Response(JSON.stringify(body), {
    status,
    headers: {
      "Content-Type": "application/json; charset=utf-8",
      "Cache-Control": "no-store"
    }
  });
}

export async function onRequestGet({ request, env }) {
  if (!env || !env.DB) {
    return json({ error: "Binding D1 « DB » introuvable." }, 500);
  }

  const s = await sessionGet({ request, env });
  if (s.status !== 200) return s;

  try {
    const fiches = await env.DB.prepare(
      "SELECT id, r, an, ief, com, st, data, par, ts, deleted FROM fiches"
    ).all();

    const ief = (fiches.results || []).map((f) => {
      let data = {};
      try {
        data = JSON.parse(f.data || "{}") || {};
      } catch (e) {
        data = {};
      }
      return {
        ...data,
        id: f.id,
        r: f.r,
        an: f.an,
        ief: f.ief,
        com: f.com,
        st: f.st,
        par: f.par,
        ts: f.ts,
        deleted: f.deleted
      };
    });

    let etab;
    try {
      etab = await env.DB.prepare(
        "SELECT id, r, ief, nom, typ, ts, deleted FROM etab"
      ).all();
    } catch (e) {
      // La colonne `typ` n'existe pas encore : on renvoie les établissements sans le type.
      etab = await env.DB.prepare(
        "SELECT id, r, ief, nom, ts, deleted FROM etab"
      ).all();
    }

    return json({ ief, etab: etab.results || [] });
  } catch (error) {
    return json({ error: "Lecture des données impossible." }, 500);
  }
}

export async function onRequest(context) {
  if (context.request.method === "GET") return onRequestGet(context);
  return json({ error: "Méthode non autorisée." }, 405);
}
