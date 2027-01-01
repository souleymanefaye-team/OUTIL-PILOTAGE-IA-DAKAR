import { onRequest as handleApi } from "../functions/api/[[path]].js";

export default {
  async fetch(request, env, ctx) {
    const url = new URL(request.url);
    const path = url.pathname.replace(/\/+$/, "") || "/";

    if (path === "/api" || path.startsWith("/api/")) {
      return handleApi({
        request,
        env,
        ctx,
        params: {},
        next: () => env.ASSETS.fetch(request)
      });
    }

    if (path === "/accueil") {
      return Response.redirect(new URL("/tableau-de-bord", url).toString(), 302);
    }

    return env.ASSETS.fetch(request);
  }
};
