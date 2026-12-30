#!/usr/bin/env node

// 404.html — GitHub Pages serves this file for ANY missing path, at any depth,
// so everything in it is an ABSOLUTE path (the site lives at the domain root,
// see CNAME). Built from the live season only; archives never get their own.
//
// Two jobs:
//   1. A spoiler-free "not on the roadbook" page in house style, linking to the
//      live calendar and to every archived season.
//   2. Old-URL rescue. When a season is archived its pages move from
//      /race-details/<id>.html and /results/race/<id>.html to /<year>/…. Race and
//      stage ids carry their year ("paris-roubaix-2026", "…-2026-stage-7",
//      "…-2026-men"), so a small inline script recognises an archived year in
//      the missing file name and location.replace()s to /<year>/<same path>.
//      It only ever prepends "/<year>" to the path the reader asked for: a
//      results URL lands on the SAME results page in the archive, which is
//      still behind its spoiler gate.
//      Rider pages have no year in their file name (/riders/<slug>.html,
//      /riders-women/<slug>.html, /results/rider/<slug>.html). Most still exist
//      for the live season; the ones that do not (last season's outsiders, every
//      rider season log until the new season has results) would be dead ends, so
//      the script also carries, per archive, the list of rider pages that archive
//      holds, and sends a missing one to the NEWEST archive that has it. This
//      page is only ever served when the live file is absent, so a live page is
//      never bypassed, and a /results/rider/ URL still lands on the same gated
//      page inside the archive. Nothing else is ever redirected.
//
// Deterministic on purpose (no build date): the daily routines run
// `npm run build:all`, and this file must not change unless a season does.

import fs from 'fs';
import path from 'path';
import season from './lib/season.js';
import { CONTACT_URL, UNOFFICIAL_NOTICE } from './lib/site-chrome.js';

// Sections whose pages carry no year in their file name.
const YEARLESS_SECTIONS = ['riders', 'riders-women', 'results/rider'];

/** { "<year>": { "<section>": [slug, …] } } — the rider pages each archive tree holds. */
function yearlessIndex(archives) {
  const index = {};
  for (const y of archives) {
    const sections = {};
    for (const section of YEARLESS_SECTIONS) {
      const dir = path.join(season.repoRoot, String(y), section);
      sections[section] = fs.existsSync(dir)
        ? fs.readdirSync(dir).filter(f => f.endsWith('.html')).map(f => f.slice(0, -5)).sort()
        : [];
    }
    if (!Object.values(sections).some(list => list.length)) {
      console.warn(`  ! ${y}/ holds no rider pages yet — build that archive first (NSC_SEASON=${y} npm run build:archive), then re-run this, or old rider URLs will not be rescued`);
    }
    index[y] = sections;
  }
  return index;
}

function build404() {
  const year = season.year;
  const archives = [...season.archives].reverse(); // newest first
  const yearless = yearlessIndex(archives);
  const archiveLinks = archives.map(y => `<a href="/${y}/index.html">${y}</a>`).join(' · ');
  const archiveRows = archives.map(y =>
    `          <a class="nf-row" href="/${y}/index.html"><span class="k mono">Archive</span><span class="v">The ${y} season</span><span class="go mono">Open →</span></a>`
  ).join('\n');

  return `<!doctype html>
<html lang="en">
<head>
<meta charset="utf-8"/>
<meta name="viewport" content="width=device-width,initial-scale=1"/>
<title>Page not found — No Spoiler Cycling</title>
<meta name="robots" content="noindex"/>
<!-- Fonts: system stack (see shared.css); no external font requests. -->
<link rel="stylesheet" href="/shared.css"/>
<script>
// Old-URL rescue: an archived season's race pages now live under /<year>/.
// Only prepends "/<year>" to the requested path; never sends a reader anywhere else.
(function () {
  var ARCHIVES = ${JSON.stringify(archives)};
  // Rider pages each archive holds (no year in their file names).
  var YEARLESS = ${JSON.stringify(yearless)};
  var path = window.location.pathname;
  if (/^\\/\\d{4}\\//.test(path)) return;                       // already inside a season tree
  function go(y) { window.location.replace('/' + y + path + window.location.search + window.location.hash); }
  var i, y;
  var rider = path.match(/^\\/(riders|riders-women|results\\/rider)\\/([^\\/]+)\\.html$/);
  if (rider) {                                                // newest archive that has this rider page
    for (i = 0; i < ARCHIVES.length; i++) {
      y = String(ARCHIVES[i]);
      if (((YEARLESS[y] || {})[rider[1]] || []).indexOf(rider[2]) !== -1) { go(y); return; }
    }
    return;
  }
  if (!/^\\/(race-details|results)\\//.test(path)) return;      // only the sections that moved
  var file = path.split('/').pop() || '';
  for (i = 0; i < ARCHIVES.length; i++) {
    y = String(ARCHIVES[i]);
    if (new RegExp('(^|-)' + y + '(-|\\\\.|$)').test(file)) {  // "<id>-2026.html", "…-2026-stage-7.html"
      go(y);
      return;
    }
  }
})();
</script>
<style>
.nf{padding:56px 0 24px;border-bottom:1px solid var(--rule)}
.nf h1{font-family:var(--font-sans);font-weight:800;font-size:clamp(48px,7vw,96px);line-height:.9;letter-spacing:-.045em;margin:10px 0 0}
.nf h1 .em{color:var(--signal)}
.nf .lead{font-family:var(--font-mono);font-size:12px;letter-spacing:.16em;text-transform:uppercase;color:var(--ink-3);margin-top:18px;line-height:1.8;max-width:70ch}
.nf-list{margin-top:8px}
.nf-row{display:grid;grid-template-columns:120px 1fr auto;gap:18px;align-items:baseline;padding:16px 0;border-bottom:1px solid var(--rule-soft)}
.nf-row:hover{background:var(--paper-2)}
.nf-row .k{font-size:10.5px;letter-spacing:.22em;text-transform:uppercase;color:var(--ink-3)}
.nf-row .v{font-family:var(--font-sans);font-weight:600;font-size:20px;letter-spacing:-.01em}
.nf-row .go{font-size:11px;letter-spacing:.14em;text-transform:uppercase;color:var(--signal)}
@media (max-width:640px){.nf-row{grid-template-columns:1fr auto}.nf-row .k{display:none}}
</style>
</head>
<body>
  <div class="rainbow thick"></div>
  <header class="masthead">
    <div class="frame">
      <div class="masthead-inner">
        <div class="wordmark">No<span class="slash">/</span>Spoiler Cycling
          <span class="sub">Unofficial spoiler-free cycling calendar · Season ${season.roman}</span>
        </div>
        <div class="mast-meta">
          Document <b>NSC/404</b><br/>
          Status <b>Off route</b>
        </div>
      </div>
      <nav class="navstrip">
        <a href="/index.html">01 — Calendar</a>
        <a href="/riders.html">02 — Men's Riders</a>
        <a href="/riders-women.html">03 — Women's Riders</a>
        <a href="/about.html">05 — About</a>
        <span class="spacer"></span>
        <span class="edition mono">404</span>
      </nav>
    </div>
  </header>

  <main class="frame">
    <section class="nf">
      <div class="eyebrow">Error 404 · Page not found</div>
      <h1>Off the<br/><span class="em">roadbook.</span></h1>
      <p class="lead">That page is not on the route sheet. It may have moved when a season was archived${archives.length ? ' — race pages from past seasons now live under their year' : ''}. Nothing here will spoil a result.</p>
    </section>

    <section class="nf-list">
          <a class="nf-row" href="/index.html"><span class="k mono">Current</span><span class="v">The ${year} calendar</span><span class="go mono">Open →</span></a>
${archiveRows}
          <a class="nf-row" href="/riders.html"><span class="k mono">Startlist</span><span class="v">Men's riders</span><span class="go mono">Open →</span></a>
          <a class="nf-row" href="/riders-women.html"><span class="k mono">Startlist</span><span class="v">Women's riders</span><span class="go mono">Open →</span></a>
    </section>

    <footer class="foot">
      <div class="foot-row">
        <span>No Spoiler Cycling · ${year} Roadbook</span>
        <span>§ — Page not found</span>
        <span>NSC/404</span>
      </div>
      <div class="site-legal">
        <nav class="site-legal-links mono">
          <a href="/privacy.html">Privacy</a> · <a href="${CONTACT_URL}">Contact</a> · <a href="/site-info.html#accessibility">Accessibility</a> · <a href="/site-info.html#takedown">Takedown</a>${archiveLinks ? ` · <span class="past-seasons">Past seasons: ${archiveLinks}</span>` : ''}
        </nav>
        <p class="site-legal-note mono">${UNOFFICIAL_NOTICE}</p>
      </div>
    </footer>
  </main>
</body>
</html>
`;
}

function main() {
  if (season.isArchive) {
    console.log(`✓ 404.html belongs to the live season — nothing to do for the ${season.year} archive`);
    return;
  }
  const out = season.outPath('404.html');
  const html = build404();
  const prev = fs.existsSync(out) ? fs.readFileSync(out, 'utf8') : null;
  if (prev === html) {
    console.log('✓ 404.html up to date');
    return;
  }
  fs.writeFileSync(out, html);
  console.log(`✓ wrote 404.html — live ${season.year}${season.archives.length ? ` · archives ${season.archives.join(', ')}` : ''}`);
}

main();

export { build404 };
