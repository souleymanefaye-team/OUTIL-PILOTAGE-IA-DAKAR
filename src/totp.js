// Double authentification TOTP (RFC 6238 : HMAC-SHA1, 6 chiffres, pas de 30 s) — sans dépendance externe.
const B32 = "ABCDEFGHIJKLMNOPQRSTUVWXYZ234567", enc = new TextEncoder();
export const b32enc = u8 => { let bits = 0, v = 0, o = ""; for (const b of u8) { v = (v << 8) | b; bits += 8; while (bits >= 5) { o += B32[(v >>> (bits - 5)) & 31]; bits -= 5; } } if (bits > 0) o += B32[(v << (5 - bits)) & 31]; return o; };
export const b32dec = s => { s = String(s).replace(/=+$/, "").replace(/\s/g, "").toUpperCase(); let bits = 0, v = 0; const out = []; for (const c of s) { const i = B32.indexOf(c); if (i < 0) throw new Error("base32"); v = (v << 5) | i; bits += 5; if (bits >= 8) { out.push((v >>> (bits - 8)) & 255); bits -= 8; } } return new Uint8Array(out); };
async function hotp(key, counter) {
  const k = await crypto.subtle.importKey("raw", key, { name: "HMAC", hash: "SHA-1" }, false, ["sign"]);
  const buf = new ArrayBuffer(8), dv = new DataView(buf); dv.setUint32(0, Math.floor(counter / 4294967296)); dv.setUint32(4, counter >>> 0);
  const h = new Uint8Array(await crypto.subtle.sign("HMAC", k, buf)), o = h[19] & 15;
  return String((((h[o] & 0x7f) << 24) | (h[o + 1] << 16) | (h[o + 2] << 8) | h[o + 3]) % 1000000).padStart(6, "0");
}
export const newSecret = () => b32enc(crypto.getRandomValues(new Uint8Array(20)));
export const totpCode = async (secret, t = Date.now()) => hotp(b32dec(secret), Math.floor(t / 30000));
// Renvoie le pas de temps validé (> dernier pas utilisé : un code ne sert qu'une fois), ou 0.
export async function totpCheck(secret, code, last = 0, t = Date.now()) {
  code = String(code || "").replace(/\s/g, ""); if (!/^\d{6}$/.test(code)) return 0;
  const key = b32dec(secret), c = Math.floor(t / 30000);
  for (const d of [0, -1, 1]) { const st = c + d; if (st <= last) continue; if (await hotp(key, st) === code) return st; }
  return 0;
}
export const otpauth = (email, secret, issuer = "IA Dakar") => "otpauth://totp/" + encodeURIComponent(issuer) + ":" + encodeURIComponent(email) + "?secret=" + secret + "&issuer=" + encodeURIComponent(issuer) + "&algorithm=SHA1&digits=6&period=30";
const sha = async s => [...new Uint8Array(await crypto.subtle.digest("SHA-256", enc.encode(s)))].map(b => b.toString(16).padStart(2, "0")).join("");
export const hashCode = c => sha("rec:" + String(c).replace(/[\s-]/g, "").toUpperCase());
export function newRecoveryCodes(n = 10) { const al = "ABCDEFGHJKMNPQRSTUVWXYZ23456789"; return Array.from({ length: n }, () => { const s = [...crypto.getRandomValues(new Uint8Array(10))].map(x => al[x % al.length]).join(""); return s.slice(0, 5) + "-" + s.slice(5); }); }
// Secret stocké chiffré (AES-GCM) si la variable MFA_KEY existe, en clair sinon.
async function aesKey(k) { return crypto.subtle.importKey("raw", await crypto.subtle.digest("SHA-256", enc.encode("mfa:" + k)), "AES-GCM", false, ["encrypt", "decrypt"]); }
const b64 = u8 => btoa(String.fromCharCode(...u8)), ub64 = s => Uint8Array.from(atob(s), c => c.charCodeAt(0));
export async function sealSecret(secret, key) { if (!key) return "p:" + secret; const iv = crypto.getRandomValues(new Uint8Array(12)); return "e:" + b64(iv) + "." + b64(new Uint8Array(await crypto.subtle.encrypt({ name: "AES-GCM", iv }, await aesKey(key), enc.encode(secret)))); }
export async function openSecret(v, key) { v = String(v || ""); if (v.startsWith("p:")) return v.slice(2); if (v.startsWith("e:")) { if (!key) throw new Error("MFA_KEY manquante"); const [i, c] = v.slice(2).split("."); return new TextDecoder().decode(await crypto.subtle.decrypt({ name: "AES-GCM", iv: ub64(i) }, await aesKey(key), ub64(c))); } throw new Error("secret illisible"); }
