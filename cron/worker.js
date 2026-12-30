// Planificateur quotidien : appelle /api/cron du site (relances avant date limite, alerte « compte à valider »).
// Déploiement : cd cron && npx wrangler deploy && npx wrangler secret put CRON_SECRET
export default {
  async scheduled(event, env, ctx) { ctx.waitUntil(appeler(env)); },
  async fetch() { return new Response("Planificateur IA Dakar : actif", { status: 200 }); }
};
async function appeler(env) {
  const r = await fetch(String(env.SITE_URL).replace(/\/$/, "") + "/api/cron", { method: "POST", headers: { Authorization: "Bearer " + env.CRON_SECRET } });
  console.log("cron", r.status, await r.text());
}
