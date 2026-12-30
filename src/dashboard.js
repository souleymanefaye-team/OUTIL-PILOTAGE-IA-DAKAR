// Rendu HTML du tableau de bord (Accueil) côté Edge : HTML5 + Tailwind (CDN) + JS vanilla + Lucide.
// renderDashboard(data) renvoie une chaîne HTML. Toutes les valeurs injectées sont échappées.
const esc = v => String(v == null ? "" : v).replace(/[&<>"']/g, c => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c]));
const jsonSafe = o => JSON.stringify(o).replace(/</g, "\\u003c").replace(/>/g, "\\u003e").replace(/&/g, "\\u0026").replace(/\u2028/g, "\\u2028").replace(/\u2029/g, "\\u2029");

const BADGE = {
  ok:  { cls: "bg-emerald-50 text-emerald-700 ring-emerald-600/20", icon: "check-circle-2", label: "Validé" },
  wip: { cls: "bg-amber-50 text-amber-700 ring-amber-600/20", icon: "clock", label: "En cours" },
  no:  { cls: "bg-rose-50 text-rose-700 ring-rose-600/10", icon: "circle-dashed", label: "Non transmis" }
};
const badge = (s, label) => { const b = BADGE[s] || BADGE.no; return `<span class="inline-flex items-center gap-1 rounded-full px-2.5 py-0.5 text-xs font-semibold ring-1 ring-inset ${b.cls}"><i data-lucide="${b.icon}" class="h-3.5 w-3.5" aria-hidden="true"></i>${esc(label || b.label)}</span>`; };

const NAV = [
  ["layout-dashboard", "Accueil (Vue globale)", "/accueil", true],
  ["baby", "DIPE", "/tableau-de-bord#/r/dipe"],
  ["school", "Élémentaire", "/tableau-de-bord#/r/elem"],
  ["book-open", "Moyen", "/tableau-de-bord#/r/cf"],
  ["graduation-cap", "Moyen Secondaire", "/tableau-de-bord#/r/sec"],
  ["book-marked", "Daara / EBJA", "/tableau-de-bord#/r/daara"],
  ["clock", "Quantum horaire", "/tableau-de-bord#/qh"],
  ["clipboard-check", "PHARES", "/tableau-de-bord#/ph"],
  ["bar-chart-3", "Pilotage & Rapports", "/tableau-de-bord#/pilotage"]
];

function sidebar(d) {
  const links = NAV.concat(d.user.admin ? [["settings", "Paramètres", "/tableau-de-bord#/parametres"]] : []).map(([ic, t, href, on]) =>
    `<a href="${esc(href)}" ${on ? 'aria-current="page"' : ""} class="group flex items-center gap-3 rounded-lg px-3 py-2.5 text-sm font-medium transition ${on ? "bg-brand text-white shadow-sm" : "text-slate-600 hover:bg-slate-100 hover:text-slate-900"}"><i data-lucide="${ic}" class="h-[18px] w-[18px] shrink-0" aria-hidden="true"></i><span>${esc(t)}</span>${t === "PHARES" && d.phares && d.phares.count ? `<span class="ml-auto rounded-full bg-amber-100 px-2 py-0.5 text-xs font-bold text-amber-800" title="Alertes sur les effectifs PHARES">${esc(d.phares.count)}</span>` : ""}</a>`).join("");
  return `<aside id="sidebar" class="fixed inset-y-0 left-0 z-40 flex w-72 -translate-x-full flex-col border-r border-slate-200 bg-white transition-transform duration-200 lg:static lg:w-64 lg:translate-x-0">
    <div class="flex items-center gap-3 border-b border-slate-200 px-5 py-4">
      <img src="/logo-ia-dakar.jpg" alt="" width="40" height="40" class="h-10 w-10 rounded-full ring-1 ring-slate-200" decoding="async">
      <div class="min-w-0 leading-tight"><p class="truncate text-sm font-bold text-slate-900">IA Dakar — Pilotage</p><p class="truncate text-xs text-slate-500">Suivi et collecte</p></div>
      <button type="button" id="closeMenu" class="ml-auto rounded-md p-1 text-slate-500 hover:bg-slate-100 lg:hidden" aria-label="Fermer le menu"><i data-lucide="x" class="h-5 w-5"></i></button>
    </div>
    <nav class="flex-1 space-y-1 overflow-y-auto px-3 py-4" aria-label="Navigation principale">${links}</nav>
    <div class="border-t border-slate-200 p-4">
      <div class="flex items-center gap-3">
        <div class="grid h-9 w-9 shrink-0 place-items-center rounded-full bg-brand-50 text-sm font-bold text-brand">${esc((d.user.email[0] || "?").toUpperCase())}</div>
        <div class="min-w-0 leading-tight"><p class="truncate text-sm font-semibold text-slate-900" title="${esc(d.user.email)}">${esc(d.user.email)}</p><p class="truncate text-xs text-slate-500">${esc(d.user.roleLabel)}</p></div>
      </div>
      <button type="button" id="logout" class="mt-3 flex w-full items-center justify-center gap-2 rounded-lg border border-slate-200 px-3 py-2 text-sm font-medium text-slate-700 transition hover:bg-slate-50"><i data-lucide="log-out" class="h-4 w-4"></i>Déconnexion</button>
    </div>
  </aside>`;
}

function kpi(d) {
  const c = d.completude;
  return `<section aria-labelledby="kpi-t" class="rounded-xl border border-slate-200 bg-white p-6 shadow-sm">
    <div class="flex flex-wrap items-end justify-between gap-4">
      <div><h2 id="kpi-t" class="text-sm font-semibold uppercase tracking-wide text-slate-500">Complétude globale de la collecte</h2>
        <p class="mt-2 text-5xl font-extrabold tabular-nums text-brand sm:text-6xl">${esc(c.pct)}<span class="text-3xl font-bold"> %</span></p></div>
      <p class="text-sm text-slate-600"><span class="font-semibold tabular-nums text-slate-900">${esc(c.done)}</span> transmissions sur <span class="font-semibold tabular-nums text-slate-900">${esc(c.total)}</span> attendues <span class="text-slate-400">(4 IEF × 5 rubriques)</span></p>
    </div>
    <div class="mt-5 h-4 w-full overflow-hidden rounded-full bg-slate-100" role="progressbar" aria-valuemin="0" aria-valuemax="100" aria-valuenow="${esc(c.pct)}" aria-label="Complétude globale">
      <div id="kpiBar" data-w="${esc(c.pct)}" class="h-full w-0 rounded-full bg-gradient-to-r from-brand to-emerald-500 transition-[width] duration-1000 ease-out"></div>
    </div></section>`;
}

function alertesPhares(d) {
  const p = d.phares; if (!p) return "";
  const ok = p.count === 0 && p.missing === 0, tone = p.err ? "rose" : p.count || p.missing ? "amber" : "emerald";
  const chip = (n, label, cls) => `<div class="rounded-lg border border-slate-200 bg-slate-50 px-4 py-3"><p class="text-2xl font-extrabold tabular-nums ${n ? cls : "text-slate-400"}">${esc(n)}</p><p class="text-xs font-medium text-slate-500">${esc(label)}</p></div>`;
  const rows = p.byIef.filter(x => x.err || x.warn || !x.report).map(x => `<li class="flex flex-wrap items-center justify-between gap-2 py-2"><span class="text-sm font-semibold text-slate-800">${esc(x.ief)}</span><span class="flex flex-wrap gap-2">${!x.report ? '<span class="inline-flex items-center rounded-full bg-slate-100 px-2.5 py-0.5 text-xs font-semibold text-slate-600">Rapport non transmis</span>' : ""}${x.err ? `<span class="inline-flex items-center rounded-full bg-rose-50 px-2.5 py-0.5 text-xs font-semibold text-rose-700 ring-1 ring-inset ring-rose-600/10">${esc(x.err)} erreur(s)</span>` : ""}${x.warn ? `<span class="inline-flex items-center rounded-full bg-amber-50 px-2.5 py-0.5 text-xs font-semibold text-amber-700 ring-1 ring-inset ring-amber-600/20">${esc(x.warn)} vigilance(s)</span>` : ""}</span></li>`).join("");
  return `<section aria-labelledby="ph-t" class="rounded-xl border border-slate-200 bg-white p-5 shadow-sm">
    <div class="flex flex-wrap items-start justify-between gap-3">
      <div class="flex items-start gap-3"><span class="grid h-10 w-10 shrink-0 place-items-center rounded-lg ${tone === "emerald" ? "bg-emerald-50 text-emerald-700" : tone === "amber" ? "bg-amber-50 text-amber-700" : "bg-rose-50 text-rose-700"}"><i data-lucide="${ok ? "shield-check" : "triangle-alert"}" class="h-5 w-5" aria-hidden="true"></i></span>
        <div><h2 id="ph-t" class="text-base font-bold text-slate-900">Alertes PHARES — ${esc(p.trimestre)}</h2>
        <p class="text-sm text-slate-500">${p.all ? "Cohérence des effectifs des rapports transmis par les 4 IEF" : "Cohérence des effectifs du rapport de votre IEF"}</p></div></div>
      <a href="${esc(p.href)}" class="inline-flex items-center gap-1 text-sm font-semibold text-brand hover:underline">Voir les alertes <i data-lucide="arrow-right" class="h-4 w-4" aria-hidden="true"></i></a>
    </div>
    <div class="mt-4 grid gap-3 ${p.all ? "sm:grid-cols-4" : "sm:grid-cols-3"}">${chip(p.err, "Erreurs bloquantes", "text-rose-600")}${chip(p.warn, "Points de vigilance", "text-amber-600")}${p.all ? chip(p.missing, "IEF sans rapport", "text-slate-700") : chip(p.reports ? "Transmis" : "Non transmis", "Rapport du trimestre", p.reports ? "text-emerald-700" : "text-slate-700")}${p.all ? chip(p.reports + " / " + p.total, "Rapports reçus", "text-emerald-700") : ""}</div>
    ${rows ? `<ul class="mt-3 divide-y divide-slate-100">${rows}</ul>` : `<p class="mt-3 flex items-center gap-2 text-sm font-medium text-emerald-700"><i data-lucide="check-circle-2" class="h-4 w-4" aria-hidden="true"></i>Aucune alerte sur les effectifs.</p>`}
  </section>`;
}

function cycles(d) {
  return `<section aria-labelledby="cy-t"><h2 id="cy-t" class="mb-3 text-base font-bold text-slate-900">Progression par cycle d’enseignement</h2>
  <div class="grid gap-4 sm:grid-cols-2 xl:grid-cols-5">${d.cycles.map(c => {
    const pct = c.total ? Math.round(100 * c.n / c.total) : 0;
    return `<article class="flex flex-col rounded-xl border border-slate-200 bg-white p-5 shadow-sm transition hover:shadow-md">
      <div class="flex items-start justify-between gap-2"><span class="grid h-10 w-10 place-items-center rounded-lg bg-brand-50 text-brand"><i data-lucide="${esc(c.icon)}" class="h-5 w-5" aria-hidden="true"></i></span>${badge(c.status)}</div>
      <h3 class="mt-4 text-sm font-bold text-slate-900">${esc(c.t)}</h3>
      <p class="mt-1 text-2xl font-extrabold tabular-nums text-slate-900">${esc(c.n)}<span class="text-sm font-semibold text-slate-500"> / ${esc(c.total)} IEF</span></p>
      <div class="mt-3 h-2 w-full overflow-hidden rounded-full bg-slate-100" role="progressbar" aria-valuemin="0" aria-valuemax="100" aria-valuenow="${pct}" aria-label="${esc(c.t)}"><div class="bar h-full w-0 rounded-full bg-brand transition-[width] duration-700 ease-out" data-w="${pct}"></div></div>
      ${c.deadline ? `<p class="mt-2 text-xs ${c.late ? "font-semibold text-rose-600" : "text-slate-500"}">Date limite : ${esc(c.deadline)}${c.late ? " — dépassée" : ""}</p>` : `<p class="mt-2 text-xs text-slate-400">${esc(c.valides)} fiche(s) validée(s)</p>`}
      <a href="${esc(c.href)}" class="mt-auto inline-flex items-center gap-1 pt-4 text-sm font-semibold text-brand hover:underline">Gérer <i data-lucide="arrow-right" class="h-4 w-4" aria-hidden="true"></i></a>
    </article>`;}).join("")}</div></section>`;
}

function matrice(d) {
  const head = d.cycles.map(c => `<th scope="col" class="px-3 py-3 text-center">${esc(c.t)}</th>`).join("");
  const rows = d.matrice.map(r => `<tr class="border-t border-slate-100 hover:bg-slate-50/70">
    <th scope="row" class="whitespace-nowrap px-4 py-3 text-left text-sm font-semibold text-slate-900">${esc(r.ief)}</th>
    ${d.cycles.map(c => `<td class="px-3 py-3 text-center">${badge(r.cells[c.k])}</td>`).join("")}
    <td class="px-3 py-3 text-right"><span class="text-sm font-bold tabular-nums ${r.taux === 100 ? "text-emerald-700" : r.taux ? "text-amber-700" : "text-slate-500"}">${esc(r.taux)} %</span></td>
    <td class="px-4 py-3 text-right">${r.taux < 100 ? `<button type="button" data-relance="${esc(r.ief)}" class="inline-flex items-center gap-1.5 rounded-lg border border-slate-200 px-3 py-1.5 text-xs font-semibold text-slate-700 transition hover:border-brand hover:text-brand"><i data-lucide="bell-ring" class="h-3.5 w-3.5" aria-hidden="true"></i>Relancer</button>` : `<span class="text-xs text-slate-400">—</span>`}</td></tr>`).join("");
  return `<section aria-labelledby="mx-t" class="rounded-xl border border-slate-200 bg-white shadow-sm">
    <div class="border-b border-slate-100 px-5 py-4"><h2 id="mx-t" class="text-base font-bold text-slate-900">Matrice de suivi croisée (IEF × cycles)</h2><p class="text-sm text-slate-500">Statut de transmission de chaque rubrique, par IEF.</p></div>
    <div class="overflow-x-auto"><table class="min-w-full text-sm"><thead class="bg-slate-50 text-xs font-semibold uppercase tracking-wide text-slate-500"><tr><th scope="col" class="px-4 py-3 text-left">IEF</th>${head}<th scope="col" class="px-3 py-3 text-right">Taux (%)</th><th scope="col" class="px-4 py-3 text-right">Action</th></tr></thead><tbody>${rows}</tbody></table></div></section>`;
}

const CLIENT = String.raw`
(function(){
  var D = JSON.parse(document.getElementById("dash-data").textContent);
  if (window.lucide) lucide.createIcons();
  requestAnimationFrame(function(){ requestAnimationFrame(function(){
    document.querySelectorAll("[data-w]").forEach(function(e){ e.style.width = e.getAttribute("data-w") + "%"; });
  }); });
  var sb = document.getElementById("sidebar"), ov = document.getElementById("overlay");
  function menu(open){ sb.classList.toggle("-translate-x-full", !open); ov.classList.toggle("hidden", !open); }
  document.getElementById("openMenu").onclick = function(){ menu(true); };
  document.getElementById("closeMenu").onclick = function(){ menu(false); };
  ov.onclick = function(){ menu(false); };
  document.getElementById("an").onchange = function(){ location.search = "?an=" + encodeURIComponent(this.value); };
  document.getElementById("logout").onclick = async function(){ try { await fetch("/api/logout", { method: "POST", credentials: "same-origin", headers: { "Content-Type": "application/json" }, body: "{}" }); } catch (e) {} location.replace("/"); };
  function toast(t){ var e = document.getElementById("toast"); e.textContent = t; e.classList.remove("hidden"); clearTimeout(toast.t); toast.t = setTimeout(function(){ e.classList.add("hidden"); }, 4000); }
  var L = { ok: "Validé", wip: "En cours", no: "Non transmis" };
  function csvQ(v){ v = String(v == null ? "" : v); return /[";\n\r]/.test(v) ? '"' + v.replace(/"/g, '""') + '"' : v; }
  document.getElementById("exportCsv").onclick = function(){
    var rows = [["IEF"].concat(D.cycles.map(function(c){ return c.t; }), ["Taux (%)"])];
    D.matrice.forEach(function(r){ rows.push([r.ief].concat(D.cycles.map(function(c){ return L[r.cells[c.k]]; }), [r.taux])); });
    rows.push(["Complétude globale", D.completude.done + " / " + D.completude.total].concat(D.cycles.slice(1).map(function(){ return ""; }), [D.completude.pct]));
    var blob = new Blob(["\ufeff" + rows.map(function(r){ return r.map(csvQ).join(";"); }).join("\r\n")], { type: "text/csv;charset=utf-8" });
    var a = document.createElement("a"); a.href = URL.createObjectURL(blob); a.download = "ia-dakar_suivi_" + D.an + ".csv";
    document.body.appendChild(a); a.click(); setTimeout(function(){ URL.revokeObjectURL(a.href); a.remove(); }, 500);
  };
  function mail(rows){
    var emails = [], lines = [];
    rows.forEach(function(r){ r.emails.forEach(function(e){ if (emails.indexOf(e) < 0) emails.push(e); }); lines.push("- " + r.ief + " : " + r.manquants.join(", ")); });
    var body = "Bonjour,\n\nSauf erreur, les rubriques suivantes n'ont pas encore été transmises pour l'année scolaire " + D.an + " :\n\n" + lines.join("\n") + "\n\nMerci de les renseigner sur la plateforme de pilotage.\n\nInspection d'Académie de Dakar";
    var subject = "Relance — collecte " + D.an;
    if (!emails.length) { if (navigator.clipboard) navigator.clipboard.writeText(body).then(function(){ toast("Aucune adresse e-mail de compte IEF : le message de relance est copié."); }, function(){ toast("Aucune adresse e-mail de compte IEF trouvée."); }); else toast("Aucune adresse e-mail de compte IEF trouvée."); return; }
    location.href = "mailto:?bcc=" + encodeURIComponent(emails.join(",")) + "&subject=" + encodeURIComponent(subject) + "&body=" + encodeURIComponent(body);
  }
  function allowed(){ if (!D.user.canRelance) { toast("Action réservée à l'administration et à l'Inspection d'Académie."); return false; } return true; }
  document.querySelectorAll("[data-relance]").forEach(function(b){ b.onclick = function(){ if (!allowed()) return; mail(D.matrice.filter(function(r){ return r.ief === b.getAttribute("data-relance"); })); }; });
  document.getElementById("relanceAll").onclick = function(){ if (!allowed()) return; var l = D.matrice.filter(function(r){ return r.manquants.length; }); if (!l.length) { toast("Toutes les IEF ont transmis."); return; } mail(l); };
})();
`;

export function renderDashboard(d) {
  const years = d.years.map(y => `<option value="${esc(y)}"${y === d.an ? " selected" : ""}>${esc(y)}</option>`).join("");
  return `<!DOCTYPE html>
<html lang="fr" class="h-full">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1">
<title>Tableau de bord — IA Dakar Pilotage</title>
<meta name="theme-color" content="#006837">
<link rel="preconnect" href="https://fonts.googleapis.com"><link rel="preconnect" href="https://fonts.gstatic.com" crossorigin>
<link href="https://fonts.googleapis.com/css2?family=Inter:wght@400;500;600;700;800&display=swap" rel="stylesheet">
<script src="https://cdn.tailwindcss.com" onerror="location.replace('/tableau-de-bord?legacy=1')"></script>
<script>window.addEventListener("load",function(){if(!window.tailwind)location.replace("/tableau-de-bord?legacy=1")})</script>
<script>tailwind.config={theme:{extend:{colors:{brand:{DEFAULT:"#006837",dark:"#004d29",50:"#E6F2EB"}},fontFamily:{sans:["Inter","ui-sans-serif","system-ui","-apple-system","Segoe UI","Arial","sans-serif"]}}}}</script>
<script src="https://unpkg.com/lucide@0.469.0/dist/umd/lucide.min.js" defer></script>
<style>body{font-family:Inter,ui-sans-serif,system-ui,sans-serif;font-variant-numeric:tabular-nums}@media (prefers-reduced-motion:reduce){*{transition:none!important}}</style>
</head>
<body class="h-full bg-[#F8FAFC] text-slate-800 antialiased">
<div id="overlay" class="fixed inset-0 z-30 hidden bg-slate-900/40 lg:hidden"></div>
<div class="flex min-h-full">
  ${sidebar(d)}
  <div class="flex min-w-0 flex-1 flex-col">
    <header class="sticky top-0 z-20 border-b border-slate-200 bg-white/90 backdrop-blur">
      <div class="flex flex-wrap items-center gap-3 px-4 py-3 sm:px-6">
        <button type="button" id="openMenu" class="rounded-md p-2 text-slate-600 hover:bg-slate-100 lg:hidden" aria-label="Ouvrir le menu"><i data-lucide="menu" class="h-5 w-5"></i></button>
        <div class="min-w-0 flex-1"><h1 class="truncate text-lg font-bold text-slate-900 sm:text-xl">Tableau de bord de suivi des collectes</h1><p class="text-sm text-slate-500">Année scolaire <span class="font-semibold tabular-nums text-slate-700">${esc(d.an)}</span></p></div>
        <div class="flex flex-wrap items-center gap-2">
          <label class="sr-only" for="an">Année scolaire</label>
          <select id="an" class="rounded-lg border border-slate-200 bg-white px-3 py-2 text-sm font-medium text-slate-700 shadow-sm focus:border-brand focus:outline-none focus:ring-2 focus:ring-brand/30">${years}</select>
          <button type="button" id="exportCsv" class="inline-flex items-center gap-2 rounded-lg border border-slate-200 bg-white px-3 py-2 text-sm font-medium text-slate-700 shadow-sm transition hover:bg-slate-50"><i data-lucide="download" class="h-4 w-4" aria-hidden="true"></i><span>Exporter (CSV)</span></button>
          <button type="button" id="relanceAll" class="inline-flex items-center gap-2 rounded-lg bg-brand px-3 py-2 text-sm font-semibold text-white shadow-sm transition hover:bg-brand-dark"><i data-lucide="bell-ring" class="h-4 w-4" aria-hidden="true"></i><span>Relancer les IEF</span></button>
        </div>
      </div>
    </header>
    <main class="mx-auto w-full max-w-7xl flex-1 space-y-6 px-4 py-6 sm:px-6">
      ${kpi(d)}
      ${alertesPhares(d)}
      ${cycles(d)}
      ${matrice(d)}
    </main>
  </div>
</div>
<div id="toast" role="status" class="fixed bottom-4 left-1/2 z-50 hidden max-w-[90vw] -translate-x-1/2 rounded-lg bg-slate-900 px-4 py-3 text-sm text-white shadow-lg"></div>
<script id="dash-data" type="application/json">${jsonSafe({ an: d.an, completude: d.completude, user: { canRelance: d.user.canRelance }, cycles: d.cycles.map(c => ({ k: c.k, t: c.t })), matrice: d.matrice.map(r => ({ ief: r.ief, cells: r.cells, taux: r.taux, emails: r.emails, manquants: r.manquants })) })}</script>
<script>${CLIENT}</script>
</body>
</html>`;
}
