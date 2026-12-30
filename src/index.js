/**
 * Point d'entrée Worker pour outil-pilotage-ia-dakar.
 *
 * Le dépôt était structuré comme un projet Pages (functions/api/*.js + public/).
 * Ce fichier fait le pont : il route /api/* vers les handlers de `functions/api/`
 * et délègue tout le reste aux assets statiques de ./public.
 */

import * as login from "../functions/api/login.js";
import * as logout from "../functions/api/logout.js";
import * as session from "../functions/api/session.js";
import * as indicators from "../functions/api/indicators.js";
import * as data from "../functions/api/data.js";
import * as ief from "../functions/api/ief.js";
import * as etab from "../functions/api/etab.js";
import * as dipe from "../functions/api/dipe.js";
import * as version from "../functions/api/version.js";


const ROUTES = {
  "/api/login": login,
  "/api/logout": logout,
  "/api/session": session,
  // Alias : d'anciennes versions de la page appellent /api/me
  "/api/me": session,
  "/api/indicators": indicators,
  "/api/data": data,
  "/api/dipe": dipe,
  "/api/version": version

};

// Routes dynamiques : /api/ief/:id, /api/etab/:id, /api/dipe/:id
const DYNAMIC = [
  { prefix: "/api/ief/", mod: ief },
  { prefix: "/api/etab/", mod: etab },
  { prefix: "/api/dipe/", mod: dipe }
];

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

    const context = {
      request,
      env,
      ctx,
      params: {},
      waitUntil: (p) => ctx.waitUntil(p),
      next: () => env.ASSETS.fetch(request)
    };

    const mod = ROUTES[path];
    if (mod) {
      if (typeof mod.onRequest === "function") return mod.onRequest(context);
      return json({ error: "Route non implémentée." }, 501);
    }

    for (const d of DYNAMIC) {
      if (path.startsWith(d.prefix)) {
        context.params.id = decodeURIComponent(path.slice(d.prefix.length));
        const m = request.method;
        const fn =
          m === "PUT" ? d.mod.onRequestPut :
          m === "DELETE" ? d.mod.onRequestDelete :
          m === "POST" ? d.mod.onRequestPost :
          m === "GET" ? d.mod.onRequestGet : null;
        if (fn) return fn(context);
        return json({ error: "Méthode non autorisée." }, 405);
      }
    }

    if (path === "/api" || path.startsWith("/api/")) {
      return json({ error: "Route API inconnue." }, 404);
    }

    // Fichiers statiques (index.html, tableau-de-bord.html, etc.)
    if (path === "/accueil") {
      return Response.redirect(new URL("/tableau-de-bord", url).toString(), 302);
    }
    // Fichiers statiques (index.html, tableau-de-bord.html, etc.)
    return env.ASSETS.fetch(request);

    
    return env.ASSETS.fetch(request);
  }
};
