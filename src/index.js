/**
 * Point d'entrée Worker pour outil-pilotage-ia-dakar.
 *
 * Le dépôt était structuré comme un projet Pages (functions/api/*.js + public/).
 * Ce fichier fait le pont : il route /api/* vers les handlers existants de
 * `functions/api/` et délègue tout le reste aux assets statiques de ./public.
 */

import * as login from "../functions/api/login.js";
import * as logout from "../functions/api/logout.js";
import * as session from "../functions/api/session.js";
import * as indicators from "../functions/api/indicators.js";

const ROUTES = {
  "/api/login": login,
  "/api/logout": logout,
  "/api/session": session,
  // Alias : d'anciennes versions de la page appellent /api/me
  "/api/me": session,
  "/api/indicators": indicators
};

function json(body, status = 200) {
  return new Response(JSON.stringify(body), {
    status,
    headers: {
      "Content-Type": "application/json; charset=utf-8",
      "Cache-Control": "no-store"
    }
  });
}

export default {
  async fetch(request, env, ctx) {
    const url = new URL(request.url);
    const path = url.pathname.replace(/\/+$/, "") || "/";

    const mod = ROUTES[path];
    if (mod) {
      const context = {
        request,
        env,
        ctx,
        params: {},
        waitUntil: (p) => ctx.waitUntil(p),
        next: () => env.ASSETS.fetch(request)
      };
      if (typeof mod.onRequest === "function") return mod.onRequest(context);
      return json({ error: "Route non implémentée." }, 501);
    }

    if (path === "/api" || path.startsWith("/api/")) {
      return json({ error: "Route API inconnue." }, 404);
    }

    // Fichiers statiques (index.html, tableau-de-bord.html, etc.)
    return env.ASSETS.fetch(request);
  }
};
