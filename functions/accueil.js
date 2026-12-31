// Ancienne adresse : l'accueil est désormais la « Vue d'ensemble » du tableau de bord (un seul design système).
export function onRequest() { return new Response(null, { status: 302, headers: { Location: "/tableau-de-bord", "Cache-Control": "no-store" } }); }
