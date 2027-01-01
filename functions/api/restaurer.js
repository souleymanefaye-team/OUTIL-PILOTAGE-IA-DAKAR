/**
 * POST /api/restaurer — restauration d'un instantané (fiches + établissements).
 *
 * Corps : { snapshot: { fiches: [...], etab: [...], mode: "fusion" | "remplacement" } }
 *   - mode "fusion" (défaut) : insère / met à jour les lignes fournies
 *   - mode "remplacement"    : marque deleted = 1 tout ce qui n'est pas dans l'instantané
 *
 * Réponse 200 : { ok: true, mode, fiches: { recues, ecrites, ignorees },
 *                 etab: { recues, ecrites, ignorees } }
 *
 * Admin uniquement. Suppose les migrations 0001..0012 appliquées.
 */

import { json, requireAdmin, logAudit, methodNotAllowed } from "./_lib.js";

export async function onRequestPost({ request, env }) {
  const g = await requireAdmin(env, request);
  if (g.error) return g.error;

  let body;
  try {
    body = await request.json();
  } catch {
    return json({ error: "Corps JSON invalide." }, 400);
  }

  const source = body && body.snapshot && typeof body.snapshot === "object" ? body.snapshot : body;
  const fiches = Array.isArray(source.fiches) ? source.fiches : [];
  const etab = Array.isArray(source.etab) ? source.etab : [];
  const mode = source.mode === "remplacement" ? "remplacement" : "fusion";

  if (!fiches.length && !etab.length) {
    return json({ error: "Instantané vide : fournissez « fiches » et/ou « etab »." }, 400);
  }

  const now = Math.floor(Date.now() / 1000);
  const rapport = {
    mode,
    fiches: { recues: fiches.length, ecrites: 0, ignorees: 0 },
    etab: { recues: etab.length, ecrites: 0, ignorees: 0 }
  };

  try {
    if (mode === "remplacement") {
      const idsF = fiches.map((f) => String((f && f.id) || "")).filter(Boolean);
      const idsE = etab.map((e) => String((e && e.id) || "")).filter(Boolean);

      if (idsF.length) {
        const marksF = idsF.map(() => "?").join(",");
        await env.DB.prepare(
          `UPDATE fiches SET deleted = 1, ts = ? WHERE id NOT IN (${marksF}) AND deleted = 0`
        )
          .bind(now, ...idsF)
          .run();
      }
      if (idsE.length) {
        const marksE = idsE.map(() => "?").join(",");
        await env.DB.prepare(
          `UPDATE etab SET deleted = 1, ts = ? WHERE id NOT IN (${marksE}) AND deleted = 0`
        )
          .bind(now, ...idsE)
          .run();
      }
    }

    for (const f of fiches) {
      const row = f || {};
      const id = String(row.id || "").trim();
      if (!id) {
        rapport.fiches.ignorees++;
        continue;
      }
      const data = row.data && typeof row.data === "object" ? row.data : {};
      await env.DB.prepare(
        `INSERT INTO fiches (id, r, an, ief, com, st, data, par, ts, deleted)
         VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, 0)
         ON CONFLICT(id) DO UPDATE SET
           r = excluded.r, an = excluded.an, ief = excluded.ief, com = excluded.com,
           st = excluded.st, data = excluded.data, par = excluded.par,
           ts = excluded.ts, deleted = 0`
      )
        .bind(
          id,
          row.r || null,
          row.an || null,
          row.ief || null,
          row.com || null,
          row.st || "saisi",
          JSON.stringify(data),
          row.par || (g.user && g.user.email) || "",
          Number.isFinite(Number(row.ts)) ? Number(row.ts) : now
        )
        .run();
      rapport.fiches.ecrites++;
    }

    for (const e of etab) {
      const row = e || {};
      const eid = String(row.id || "").trim();
      const nom = String(row.nom || "").trim();
      if (!eid || !nom) {
        rapport.etab.ignorees++;
        continue;
      }
      await env.DB.prepare(
        `INSERT INTO etab (id, r, ief, nom, typ, ts, deleted)
         VALUES (?, ?, ?, ?, ?, ?, 0)
         ON CONFLICT(id) DO UPDATE SET
           r = excluded.r, ief = excluded.ief, nom = excluded.nom,
           typ = excluded.typ, ts = excluded.ts, deleted = 0`
      )
        .bind(
          eid,
          row.r || null,
          row.ief || null,
          nom,
          row.typ || null,
          Number.isFinite(Number(row.ts)) ? Number(row.ts) : now
        )
        .run();
      rapport.etab.ecrites++;
    }

    await logAudit(env, request, g.user, "restaurer", mode, JSON.stringify(rapport));
    return json({ ok: true, mode, fiches: rapport.fiches, etab: rapport.etab });
  } catch (error) {
    return json(
      {
        error: "Restauration impossible.",
        detail: String((error && error.message) || error),
        rapport
      },
      500
    );
  }
}

export async function onRequest(context) {
  if (context.request.method === "POST") return onRequestPost(context);
  return methodNotAllowed();
}
