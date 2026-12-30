/**
 * GET /api/indicators?an=2026-2027&ief=IEF%20Dakar
 *
 * Retourne l'état des 8 rubriques du tableau de bord, calculé depuis la base D1
 * (binding « DB »). Aucune donnée n'est inventée : une rubrique sans fiche
 * remontée est renvoyée avec count = 0 et status = "attente".
 *
 * Tables utilisées :
 *   fiches          (id, r, an, ief, com, st, data, par, ts, deleted)
 *   dipe_syntheses  (id, an, ief, data, par, ts)
 *   etab            (id, r, ief, nom, ts, deleted)
 */

const RUBRIQUES = [
  {
    key: "pilotage",
    fiche: "Pilotage",
    title: "Pilotage",
    sub: "Effectif total",
    aliases: ["pilotage"]
  },
  {
    key: "dipe",
    fiche: "DIPE",
    title: "DIPE",
    sub: "Taux brut de préscolarisation (%)",
    aliases: ["dipe"],
    source: "dipe_syntheses"
  },
  {
    key: "element",
    fiche: "Élémentaire",
    title: "Élémentaire",
    sub: "Élèves par classe",
    aliases: ["elementaire", "element"]
  },
  {
    key: "fond",
    fiche: "Cycle fondamental",
    title: "Cycle fondamental",
    sub: "Élèves par classe",
    aliases: ["fondamental", "cycle fondamental", "fond"]
  },
  {
    key: "second",
    fiche: "Secondaire",
    title: "Secondaire",
    sub: "Élèves par classe",
    aliases: ["secondaire", "second"]
  },
  {
    key: "daara",
    fiche: "Daara / EBJA",
    title: "Daara / EBJA",
    sub: "Apprentis par facilitateur",
    aliases: ["daara", "ebja", "daara / ebja", "daara/ebja"]
  },
  {
    key: "complet",
    fiche: "Complétude",
    title: "Complétude",
    sub: "Fiches reçues",
    aliases: ["completude", "complet"]
  },
  {
    key: "parite",
    fiche: "Parité F/G",
    title: "Parité F/G",
    sub: "Indice global",
    aliases: ["parite", "parite f/g", "parite fg"]
  }
];

/** Minuscules, sans accents, espaces normalisés. */
function normalize(value) {
  return String(value == null ? "" : value)
    .normalize("NFD")
    .replace(/[\u0300-\u036f]/g, "")
    .toLowerCase()
    .replace(/\s+/g, " ")
    .trim();
}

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
  const url = new URL(request.url);
  const an = (url.searchParams.get("an") || "").trim();
  const ief = (url.searchParams.get("ief") || "").trim();

  if (!env || !env.DB) {
    return json(
      { error: "Binding D1 « DB » introuvable. Vérifiez la configuration du projet." },
      500
    );
  }

  try {
    /* --- Fiches remontées, par rubrique --- */
    const fichesStmt = ief
      ? env.DB.prepare(
          "SELECT r, COUNT(*) AS n FROM fiches WHERE an = ? AND ief = ? AND deleted = 0 GROUP BY r"
        ).bind(an, ief)
      : env.DB.prepare(
          "SELECT r, COUNT(*) AS n FROM fiches WHERE an = ? AND deleted = 0 GROUP BY r"
        ).bind(an);

    const fichesResult = await fichesStmt.all();
    const fichesRows = fichesResult.results || [];

    /* --- Synthèses DIPE --- */
    const dipeStmt = ief
      ? env.DB.prepare(
          "SELECT COUNT(*) AS n FROM dipe_syntheses WHERE an = ? AND ief = ?"
        ).bind(an, ief)
      : env.DB.prepare(
          "SELECT COUNT(*) AS n FROM dipe_syntheses WHERE an = ?"
        ).bind(an);

    const dipeRow = await dipeStmt.first();

    /* --- Établissements de référence --- */
    const etabStmt = ief
      ? env.DB.prepare(
          "SELECT COUNT(*) AS n FROM etab WHERE deleted = 0 AND ief = ?"
        ).bind(ief)
      : env.DB.prepare("SELECT COUNT(*) AS n FROM etab WHERE deleted = 0");

    const etabRow = await etabStmt.first();

    /* --- Index des compteurs par rubrique normalisée --- */
    const counts = new Map();
    for (const row of fichesRows) {
      const key = normalize(row.r);
      if (!key) continue;
      counts.set(key, (counts.get(key) || 0) + Number(row.n || 0));
    }

    const dipeCount = Number((dipeRow && dipeRow.n) || 0);

    const indicators = RUBRIQUES.map((rubrique) => {
      let count = 0;

      if (rubrique.source === "dipe_syntheses") {
        count = dipeCount;
      } else {
        for (const alias of rubrique.aliases) {
          count += counts.get(normalize(alias)) || 0;
        }
      }

      return {
        key: rubrique.key,
        fiche: rubrique.fiche,
        title: rubrique.title,
        sub: rubrique.sub,
        count,
        status: count > 0 ? "recu" : "attente"
      };
    });

    return json({
      an,
      ief: ief || null,
      generatedAt: new Date().toISOString(),
      totals: {
        fiches: indicators
          .filter((i) => i.key !== "dipe")
          .reduce((sum, i) => sum + i.count, 0),
        dipe: dipeCount,
        etablissements: Number((etabRow && etabRow.n) || 0)
      },
      indicators
    });
  } catch (error) {
    return json(
      {
        error: "Lecture de la base impossible.",
        detail: String((error && error.message) || error)
      },
      500
    );
  }
}

/** Toute autre méthode HTTP. */
export async function onRequest(context) {
  if (context.request.method === "GET") {
    return onRequestGet(context);
  }
  return json({ error: "Méthode non autorisée." }, 405);
}
