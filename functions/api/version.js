const VERSION = "2027-01-01";
export function onRequest(context) {
  const m = context.request.method;
  if (m !== "GET" && m !== "HEAD") {
    return new Response(JSON.stringify({ error: "Méthode non autorisée." }), {
      status: 405, headers: { "Content-Type": "application/json; charset=utf-8" }
    });
  }
  return new Response(JSON.stringify({ version: VERSION }), {
    status: 200, headers: { "Content-Type": "application/json; charset=utf-8", "Cache-Control": "no-store" }
  });
}
