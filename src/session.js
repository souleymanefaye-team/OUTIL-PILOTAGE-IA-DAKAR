// Lecture de la session (cookie ief_session en secondes, ancien cookie sid en millisecondes) — même logique que l'API.
import { sha256 } from "./crypto.js";
export async function getUser(db, request) {
  const ck = (request.headers.get("Cookie") || "").split(";").map(s => s.trim());
  const nw = ck.find(s => s.startsWith("ief_session=")), ol = ck.find(s => s.startsWith("sid="));
  const tk = nw ? nw.slice(12) : ol ? ol.slice(4) : null;
  if (!tk) return null;
  const exp = nw ? Math.floor(Date.now() / 1000) : Date.now();
  return await db.prepare("SELECT u.id, u.email, u.profil FROM sessions s JOIN users u ON u.id = s.user_id WHERE s.token_hash = ? AND s.exp > ? AND u.actif = 1")
    .bind(await sha256(tk), exp).first();
}
