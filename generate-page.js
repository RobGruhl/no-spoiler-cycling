#!/usr/bin/env node

// v2 design — UCI Roadbook calendar
// Reads the season's race-data.json, transforms to a compact row shape, embeds
// it in index.html alongside the new-design markup and shared.css at the season
// root (repo root for the live season, <year>/ for an archive — lib/season.js).

import fs from 'fs';
import season from './lib/season.js';
import { flamesForRace, flamesForTour } from './lib/watchability.js';
import { hasTiles, raceTerrain, KINDS, kindIcon, KEY_SAMPLES, TILE_DEFS } from './lib/race-terrain.js';
import { archiveBanner, pastSeasonsLinks, pastSeasonsNav, siteLegalFooter } from './lib/site-chrome.js';

const YEAR = season.year;
const RESULTS_DIR = season.dataPath('results');

const MONTH_NAMES = ['January','February','March','April','May','June','July','August','September','October','November','December'];
const MONTH_SHORT = ['Jan','Feb','Mar','Apr','May','Jun','Jul','Aug','Sep','Oct','Nov','Dec'];
const WEEKDAY_SHORT = ['Sun','Mon','Tue','Wed','Thu','Fri','Sat'];

function parseUTC(ymd) {
  if (!ymd) return null;
  const [y, m, d] = ymd.split('-').map(Number);
  return new Date(Date.UTC(y, m - 1, d));
}

function formatDateRange(raceDate, endDate) {
  const s = parseUTC(raceDate);
  if (!s) return '';
  const e = parseUTC(endDate);
  if (!e || +e === +s) {
    return `${WEEKDAY_SHORT[s.getUTCDay()]}, ${MONTH_SHORT[s.getUTCMonth()]} ${s.getUTCDate()}`;
  }
  if (s.getUTCMonth() === e.getUTCMonth()) {
    return `${MONTH_SHORT[s.getUTCMonth()]} ${s.getUTCDate()}–${e.getUTCDate()}`;
  }
  return `${MONTH_SHORT[s.getUTCMonth()]} ${s.getUTCDate()} – ${MONTH_SHORT[e.getUTCMonth()]} ${e.getUTCDate()}`;
}

const GENDER_CODE = { men: 'm', women: 'w', mixed: 'x' };
const FORMAT_CODE = { 'one-day': 'one', 'stage-race': 'stage', itt: 'itt', ttt: 'ttt' };
const PRESTIGE_CODE = { 'grand-tour': 'grand_tour', monument: 'monument', 'world-championship': 'worlds' };

// 2027 on: terrain tiles per row (lib/race-terrain.js). Many races share a drawing, so the page
// carries each one once and a row holds its number.
const DRAWINGS = [];
const drawingNo = (svg) => { const i = DRAWINGS.indexOf(svg); return i < 0 ? DRAWINGS.push(svg) - 1 : i; };
function tileFields(r) {
  const t = raceTerrain(r);
  return { pf: drawingNo(t.svg), pt: t.text, pk: t.keys };
}

const PRIMARY_GEO_ORDER = ['US', 'CA', 'UK', 'AU'];

function transformRace(r) {
  const month = r.raceDate ? Number(r.raceDate.slice(5, 7)) : 0;
  const disc = r.discipline === 'cyclocross' ? 'cx' : (r.discipline === 'gravel' ? 'gravel' : (r.discipline || 'road'));
  const gender = GENDER_CODE[r.gender] || 'm';
  const format = FORMAT_CODE[r.raceFormat] || r.raceFormat || 'one';
  const prestige = [...new Set((r.prestige || []).map(p => PRESTIGE_CODE[p] || p))];
  const terrain = (r.terrain || []).map(t => t === 'cyclocross' ? 'circuit' : t);

  // Primary-audience geos (US/CA/UK/AU) that have a broadcaster with a URL
  const geos = PRIMARY_GEO_ORDER.filter(g => r.broadcast?.geos?.[g]?.primary?.url);
  // Note any other geos present (BE, NL, etc.) for visibility
  const otherGeos = Object.keys(r.broadcast?.geos || {})
    .filter(g => !PRIMARY_GEO_ORDER.includes(g) && r.broadcast.geos[g]?.primary?.url);

  return {
    d: formatDateRange(r.raceDate, r.endDate),
    start: r.raceDate,
    end: r.endDate || r.raceDate,
    month,
    name: r.name,
    loc: r.location || '',
    cat: r.category || '',
    rating: r.rating || 0,
    disc,
    gender,
    format,
    terrain,
    ...(hasTiles ? tileFields(r) : {}),
    prestige,
    geos,
    otherGeos,
    stages: Array.isArray(r.stages) ? r.stages.length : 0,
    slug: r.id,
    ...(r.status === 'cancelled' ? { cxl: 1 } : {}),
    // date on the UCI calendar but not settled (see the race page's Status section)
    ...(r.dateProvisional && r.status !== 'cancelled' ? { tbc: 1 } : {}),
    hasResults: fs.existsSync(season.dataPath('results', 'races', `${r.id}.json`)),
    // spoiler-safe "worth watching" flame count (1–5): one-day race score, or the
    // aggregate tour rating for a stage race; 0/absent otherwise
    watch: (flamesForRace(r.id, { resultsDir: RESULTS_DIR }) ?? flamesForTour(r.id, { resultsDir: RESULTS_DIR })) || 0,
  };
}

function computeStats(races) {
  return {
    total: races.length,
    grandTours: races.filter(r => r.prestige.includes('grand_tour')).length,
    monuments: races.filter(r => r.prestige.includes('monument')).length,
    worlds: races.filter(r => r.prestige.includes('worlds')).length,
    fiveStar: races.filter(r => r.rating === 5).length,
    fourPlus: races.filter(r => r.rating >= 4).length,
  };
}

function buildHtml(rows, stats, updatedLabel) {
  const racesJson = JSON.stringify(rows);
  // First-time visitors to a live season start on a short list and can show every race in one tap.
  // See "Starting filters" in docs/home-terrain.md. An archive or an empty season starts on everything.
  const starts = !season.isArchive && rows.length > 0;
  const showAll = `<button class="show-all" type="button" data-show-all>Show all ${rows.length} races</button>`;
  const stamp = season.today();
  const pastNav = pastSeasonsNav(0);
  // Empty-season state (right after a rollover, before the first race is added):
  // say so plainly instead of "No races match these filters".
  const past = pastSeasonsLinks(0);
  const emptyHtml = `<div class="cal-empty">The ${YEAR} calendar is being filled in.<br/>Races appear here as they are confirmed.${past ? `<br/>${past}` : ''}</div>`;
  // Emitted only for a season with no races, so a populated season's page is
  // byte-for-byte what it was before seasons existed.
  const emptyBranch = rows.length ? '' : `if (!window.RACES.length){
      html = ${JSON.stringify(emptyHtml)};
    } else `;

  return `<!doctype html>
<html lang="en">
<head>
<meta charset="utf-8"/>
<meta name="viewport" content="width=device-width,initial-scale=1"/>
<title>No Spoiler Cycling — ${YEAR} Calendar</title>
<!-- Fonts: system stack (see shared.css); no external font requests. -->
<link rel="stylesheet" href="shared.css"/>
<style>
.hero{display:grid;grid-template-columns:1.3fr 1fr;gap:40px;padding:44px 0 32px;border-bottom:1px solid var(--rule)}
.hero h1{font-family:var(--font-sans);font-weight:800;font-size:clamp(56px,7vw,104px);line-height:.88;letter-spacing:-.045em;margin:0}
.hero h1 .rb{background:linear-gradient(90deg,var(--uci-blue) 0 20%,var(--uci-red) 20% 40%,var(--uci-black) 40% 60%,var(--uci-yellow) 60% 80%,var(--uci-green) 80% 100%);-webkit-background-clip:text;background-clip:text;color:transparent}
.hero .lead{font-family:var(--font-mono);font-size:12px;letter-spacing:.16em;text-transform:uppercase;color:var(--ink-3);margin-top:18px}
.hero aside{border-left:1px solid var(--rule);padding-left:32px;display:grid;grid-template-columns:repeat(2,1fr);gap:18px 24px;align-content:start}
.stat{display:block}
.stat .k{font-family:var(--font-mono);font-size:10.5px;letter-spacing:.18em;text-transform:uppercase;color:var(--ink-3)}
.stat .v{font-family:var(--font-sans);font-weight:700;font-size:32px;letter-spacing:-.02em;line-height:1;margin-top:4px}
.stat .v.sm{font-size:22px}
.toolbar{position:sticky;top:0;background:var(--paper);z-index:10;border-bottom:1px solid var(--rule);padding:12px 0 10px;margin-top:18px}
.toolbar-row{display:flex;flex-wrap:wrap;gap:6px 6px;align-items:center}
.toolbar-row + .toolbar-row{margin-top:8px}
.tb-label{font-family:var(--font-mono);font-size:10.5px;letter-spacing:.22em;text-transform:uppercase;color:var(--ink-3);margin-right:10px;min-width:56px}
.showing{font-family:var(--font-mono);font-size:11px;color:var(--ink-3);letter-spacing:.12em;text-transform:uppercase;margin-left:auto}
.showing b{color:var(--ink);font-weight:600}
.cal{margin-top:0}
.row{display:grid;grid-template-columns:56px 56px 120px 1fr 140px 90px 44px 120px 80px;gap:0;padding:10px 0;border-bottom:1px solid var(--rule-soft);align-items:center;transition:background .08s;cursor:pointer}
.row:hover{background:var(--paper-2)}
.row:focus-visible{outline:2px solid var(--signal);outline-offset:-2px}
.res-link{flex:0 0 auto;margin-left:10px;display:inline-flex;align-items:baseline;gap:5px;font-family:var(--font-mono);font-size:9.5px;letter-spacing:.16em;text-transform:uppercase;color:var(--signal);text-decoration:none;border:1px solid rgba(200,16,46,.4);border-radius:2px;padding:1px 6px;white-space:nowrap}
.res-link:hover{background:var(--signal);color:#fff}
.res-link .sp{font-size:8px;letter-spacing:.12em;opacity:.7}
.cxl-badge{flex:0 0 auto;margin-left:10px;display:inline-flex;font-family:var(--font-mono);font-size:9.5px;letter-spacing:.16em;text-transform:uppercase;font-weight:600;color:#fff;background:var(--uci-red);border-radius:2px;padding:2px 6px;white-space:nowrap}
.tbc-badge{flex:0 0 auto;margin-left:10px;display:inline-flex;font-family:var(--font-mono);font-size:9.5px;letter-spacing:.16em;text-transform:uppercase;font-weight:600;color:var(--ink);border:1px solid var(--ink);border-radius:2px;padding:1px 6px;white-space:nowrap}
.row.cxl .name{text-decoration:line-through;color:var(--ink-3)}
.row.cxl .c{opacity:.75}
.watch-flame{flex:0 0 auto;margin-left:10px;display:inline-flex;align-items:center;gap:2px;font-family:var(--font-mono);font-size:11px;font-weight:600;line-height:1;color:var(--ink-2);cursor:default;white-space:nowrap}
.row .c{padding:0 10px;display:flex;align-items:center;min-width:0}
.row .c.first{padding-left:0}
.row .stars{letter-spacing:.08em}
.row .name{font-family:var(--font-sans);font-weight:600;font-size:16px;letter-spacing:-.005em;overflow:hidden;text-overflow:ellipsis;white-space:nowrap}
.row .loc{font-family:var(--font-mono);font-size:11px;color:var(--ink-3);letter-spacing:.04em;text-transform:uppercase;overflow:hidden;text-overflow:ellipsis;white-space:nowrap}
.row .dt{font-family:var(--font-mono);font-size:12px;letter-spacing:.02em}
.row .stg{font-family:var(--font-mono);font-size:10.5px;color:var(--ink-3);letter-spacing:.1em;text-transform:uppercase;text-align:right}
.row .gender{font-family:var(--font-mono);font-size:10.5px;letter-spacing:.16em;color:var(--ink-3)}
.row .bc{font-family:var(--font-mono);font-size:13px;text-align:right;line-height:1;display:flex;gap:4px;justify-content:flex-end;align-items:center}
.row .bc .f{display:inline-block;font-size:16px}
.row .bc .more{font-size:10px;color:var(--ink-3);letter-spacing:.08em;margin-left:2px}
.row .bc.tbd{font-size:10.5px;color:var(--ink-3);letter-spacing:.08em;text-transform:uppercase}
.row .terr{font-family:var(--font-mono);font-size:10.5px;color:var(--ink-2);letter-spacing:.08em;text-transform:uppercase;white-space:nowrap;overflow:hidden;text-overflow:ellipsis}
.row.gt{background:linear-gradient(90deg, rgba(245,197,24,.14), transparent 40%)}
.row.mon{background:linear-gradient(90deg, rgba(200,16,46,.10), transparent 40%)}
.row.wc{background:linear-gradient(90deg, rgba(31,58,138,.10), transparent 40%)}
.row .pq{display:flex;gap:4px}
.pq .p{height:14px;padding:0 5px;border:1px solid var(--ink);font-family:var(--font-mono);font-size:9px;letter-spacing:.08em;text-transform:uppercase;display:inline-flex;align-items:center;line-height:1;font-weight:600}
.pq .p.gt{background:var(--uci-yellow);border-color:var(--uci-yellow);color:#111}
.pq .p.mon{background:var(--signal);border-color:var(--signal);color:#fff}
.pq .p.wc{background:var(--uci-blue);border-color:var(--uci-blue);color:#fff}
.legend{margin-top:48px;padding:22px 0;border-top:3px solid var(--ink);border-bottom:1px solid var(--rule);display:grid;grid-template-columns:1.4fr 1fr 1fr;gap:32px}
.legend h3{font-family:var(--font-mono);font-size:11px;letter-spacing:.22em;text-transform:uppercase;color:var(--ink-3);margin:0 0 14px;font-weight:500}
.legend .row2{display:grid;grid-template-columns:auto 1fr;column-gap:14px;row-gap:8px;font-family:var(--font-mono);font-size:12px}
.legend .row2 .k{color:var(--ink);font-weight:600;letter-spacing:.04em}
.legend .row2 .v{color:var(--ink-3)}
@media (max-width:1100px){
  .row{grid-template-columns:50px 54px 110px 1fr 90px}
  .row .c.terr,.row .c.bc,.row .c.stg,.row .c.gender,.row .c.loc{display:none}
  .hero{grid-template-columns:1fr}
  .hero aside{border-left:0;padding-left:0;border-top:1px solid var(--rule);padding-top:20px}
}
@media (max-width:640px){
  .row{grid-template-columns:48px 1fr 70px}
  .row .c.first,.row .c:nth-child(4),.row .c:nth-child(9){display:flex}
  .row .c:nth-child(2),.row .c:nth-child(3),.row .c.loc,.row .c.terr,.row .c.gender,.row .c.bc{display:none}
}
${hasTiles ? `.row{grid-template-columns:56px 56px 112px minmax(0,1fr) 124px 330px 40px 104px 64px}
.row .c.terr{font-family:var(--font-sans);font-size:12.5px;line-height:1.3;letter-spacing:0;text-transform:none;white-space:normal;flex-wrap:wrap;gap:4px 12px;overflow:visible}
.pf{display:block;flex:none}.pf-defs{position:absolute}.pf-defs .in{fill:var(--ink)}.pf-defs .wv{fill:none;stroke:var(--ink);stroke-width:1.1}
.pf .bx{fill:var(--paper);stroke:var(--ink);stroke-width:1.2}.pf .fl,.pf .fk,.pf .fg,.pf .fx{stroke:var(--ink);stroke-width:1.3;stroke-linejoin:round}.pf .fl{fill:var(--ink)}.pf .fk{fill:url(#pk)}.pf .fg{fill:url(#pg)}.pf .fx{fill:url(#px)}
.pf .cw{fill:none;stroke:var(--ink);stroke-width:1.7;stroke-linejoin:round}.pf .un{stroke-dasharray:3 3}.pf .la{opacity:.45}
.tiles{display:flex;flex-wrap:wrap;gap:5px 9px}.tl{display:inline-flex;align-items:center;gap:4px}.tl b{font-weight:600;font-size:12.5px}
.tl.hit .bx{stroke:var(--signal);stroke-width:2.6}.tl.miss{opacity:.38}
.pf .to{fill:var(--paper);stroke:var(--ink);stroke-width:1.3;stroke-linejoin:round}.pf .n{fill:none}.pf .gk,.pf .gg{fill:none;stroke:var(--ink);stroke-width:3}.pf .gg{stroke-width:2.5;stroke-linecap:round}.pf .lp{fill:none;stroke:var(--ink);stroke-width:2.6}
.shapes .chip{flex:none;padding:3px 9px;min-height:34px}
.shapes .chip[aria-pressed=true]{background:var(--paper);color:var(--ink);box-shadow:inset 0 0 0 2.5px var(--signal);border-color:var(--signal)}
.pf-key{display:flex;flex-wrap:wrap;gap:8px 24px;padding:16px 0 0;font-size:12.5px;color:var(--ink-2)}.pf-key>span{display:inline-flex;align-items:center;gap:9px}.pf-key .ks{display:inline-flex;gap:3px;flex:none}
@media (min-width:1101px) and (max-width:1300px){.row{grid-template-columns:56px 56px 112px minmax(0,1fr) 110px 230px 34px 104px 62px}}
@media (max-width:1100px){.row{grid-template-columns:50px 54px 110px minmax(0,1fr) 90px}.row .c{grid-row:1}.row .c.first{grid-column:1}.row .c:nth-child(4){grid-column:4}.row .c:nth-child(9){grid-column:5}.row .c.terr{display:flex;grid-column:4/6;grid-row:2;padding-top:8px}}
@media (max-width:640px){.row{grid-template-columns:48px minmax(0,1fr) 70px}.row .c:nth-child(4){grid-column:2}.row .c:nth-child(9){grid-column:3}.row .c.terr{grid-column:2/4}.shapes{flex-wrap:nowrap;overflow-x:auto;scrollbar-width:none;margin-right:-32px;padding-right:32px}.shapes::-webkit-scrollbar{display:none}.shapes .chip{min-height:40px}.shapes .tb-label{position:sticky;left:0;background:var(--paper);min-width:0;flex:none;z-index:1;padding:12px 8px 12px 0;margin-right:0}.pf-key{gap:8px 16px}}
` : ''}${starts ? `.show-all{font-family:var(--font-mono);font-size:11px;letter-spacing:.08em;text-transform:uppercase;line-height:1.2;padding:8px 12px;min-height:34px;border:1px solid var(--signal);background:var(--paper);color:var(--signal);cursor:pointer;white-space:nowrap}
.show-all:hover{background:var(--signal);color:#fff}.show-all:focus-visible{outline:2px solid var(--ink);outline-offset:2px}.show-all[hidden],.start-note[hidden]{display:none}
.start-note{display:flex;flex-wrap:wrap;gap:10px 18px;align-items:center;padding:16px 0 2px;font-size:15px;color:var(--ink)}
.showing{white-space:nowrap}.showing .show-all{margin-left:8px;vertical-align:middle;min-height:0;padding:6px 10px}
@media (max-width:640px){.show-all{min-height:40px}.showing .show-all{padding:9px 12px}}
` : ''}</style>
</head>
<body>
${archiveBanner(0)}  <div class="rainbow thick"></div>
  <header class="masthead">
    <div class="frame">
      <div class="masthead-inner">
        <div>
          <div class="wordmark">No<span class="slash">/</span>Spoiler<br/>Cycling
            <span class="sub">Unofficial spoiler-free cycling calendar · Season ${season.roman}</span>
          </div>
        </div>
        <div class="mast-meta">
          Édition <b>${YEAR}</b><br/>
          Document <b>NSC/CAL/${season.yy}</b><br/>
          Updated <b>${updatedLabel}</b>
        </div>
      </div>
      <nav class="navstrip">
        <a href="index.html" class="on">01 — Calendar</a>
        <a href="riders.html">02 — Men's Riders</a>
        <a href="riders-women.html">03 — Women's Riders</a>
        <a href="results/teams.html">04 — Teams <sup style="color:var(--signal);font-size:.58em;letter-spacing:.1em;text-transform:uppercase;font-weight:600">spoilers</sup></a>
        <a href="${season.rootHref(0)}about.html">05 — About</a>
        <span class="spacer"></span>${pastNav ? `
        ${pastNav}` : ''}
        <span class="edition mono">EN</span>
      </nav>
    </div>
  </header>

  <main class="frame">

    <section class="hero">
      <div>
        <div class="eyebrow">UCI Elite Road &amp; Cyclocross · ${YEAR}</div>
        <h1>The ${YEAR}<br/>Season, <span class="rb">Unspoiled</span>.</h1>
        <p class="lead">Every race worth watching. Rated, coded, and scheduled — without telling you who won.</p>
      </div>
      <aside>
        <div class="stat"><span class="k">Races on file</span><span class="v">${stats.total}</span></div>
        <div class="stat"><span class="k">Grand Tours</span><span class="v">${stats.grandTours}</span></div>
        <div class="stat"><span class="k">Monuments</span><span class="v">${stats.monuments}</span></div>
        <div class="stat"><span class="k">World Champs</span><span class="v">${stats.worlds}</span></div>
        <div class="stat"><span class="k">★★★★★ events</span><span class="v sm">${stats.fiveStar}</span></div>
        <div class="stat"><span class="k">★★★★+ events</span><span class="v sm">${stats.fourPlus}</span></div>
      </aside>
    </section>

    <section class="toolbar" id="toolbar">
      <div class="toolbar-row">
        <span class="tb-label">Rating</span>
        <button class="chip on" data-f="rating" data-v="0">All</button>
        <button class="chip" data-f="rating" data-v="2">★★+</button>
        <button class="chip" data-f="rating" data-v="3">★★★+</button>
        <button class="chip" data-f="rating" data-v="4">★★★★+</button>
        <button class="chip" data-f="rating" data-v="5">★★★★★</button>
        <span class="tb-label" style="margin-left:18px">Disc.</span>
        <button class="chip on" data-f="disc" data-v="all">All</button>
        <button class="chip" data-f="disc" data-v="road">Road</button>
        <button class="chip" data-f="disc" data-v="gravel">Gravel</button>
        <button class="chip" data-f="disc" data-v="cx">Cyclocross</button>
        <span class="tb-label" style="margin-left:18px">Gender</span>
        <button class="chip on" data-f="gender" data-v="all">All</button>
        <button class="chip" data-f="gender" data-v="m">Men's</button>
        <button class="chip" data-f="gender" data-v="w">Women's</button>
        <span class="showing"><b id="shown">—</b> of <b id="total">—</b> races${starts ? ` <button class="show-all" id="show-all" type="button" data-show-all aria-label="Show all ${rows.length} races" hidden>Show all</button>` : ''}</span>
      </div>
      <div class="toolbar-row">
        <span class="tb-label">Format</span>
        <button class="chip on" data-f="format" data-v="all">All</button>
        <button class="chip" data-f="format" data-v="one">One-Day</button>
        <button class="chip" data-f="format" data-v="stage">Stage</button>
        <button class="chip" data-f="format" data-v="itt">ITT</button>
        <button class="chip" data-f="format" data-v="ttt">TTT</button>
${hasTiles ? '' : `        <span class="tb-label" style="margin-left:18px">Terrain</span>
        <button class="chip on" data-f="terrain" data-v="all">All</button>
        <button class="chip" data-f="terrain" data-v="flat">Flat</button>
        <button class="chip" data-f="terrain" data-v="hilly">Hilly</button>
        <button class="chip" data-f="terrain" data-v="mountain">Mountain</button>
        <button class="chip" data-f="terrain" data-v="cobbles">Cobbles</button>
        <button class="chip" data-f="terrain" data-v="gravel">Gravel</button>
        <button class="chip" data-f="terrain" data-v="itt">Time Trial</button>
`}        <span class="tb-label" style="margin-left:18px">Prestige</span>
        <button class="chip on" data-f="prestige" data-v="all">All</button>
        <button class="chip" data-f="prestige" data-v="grand_tour">Grand Tour</button>
        <button class="chip" data-f="prestige" data-v="monument">Monument</button>
        <button class="chip" data-f="prestige" data-v="worlds">Worlds</button>
      </div>
${hasTiles ? `      <div class="toolbar-row shapes" id="shapes" role="group" aria-label="Terrain, pick any">
        <span class="tb-label">Terrain</span>
        <button class="chip on" data-shape="">All</button>
${KINDS.map(([k, label]) => `        <button class="chip" data-shape="${k}" aria-pressed="false">${kindIcon(k)}${label}</button>`).join('\n')}
      </div>
` : ''}    </section>
${starts ? `
    <p class="start-note" id="start-note" hidden><span>You're seeing road races rated four stars and up.</span>${showAll}</p>
` : ''}${hasTiles ? `
    ${TILE_DEFS}
    <div class="pf-key" aria-label="How to read the terrain tiles">${KEY_SAMPLES.map(([svg, label]) => `<span><span class="ks">${svg}</span>${label}</span>`).join('')}</div>
` : ''}
    <section class="cal" id="cal"></section>

    <section class="legend">
      <div>
        <h3>★ Rating Guide</h3>
        <div class="row2">
          <span class="k">★★★★★</span><span class="v">Can't miss — Grand Tours, Monuments, WC Road</span>
          <span class="k">★★★★</span><span class="v">Major events — World Tour races</span>
          <span class="k">★★★</span><span class="v">Good racing — Pro Series</span>
          <span class="k">★★</span><span class="v">Nice to catch — Continental stage</span>
          <span class="k">★</span><span class="v">Completionist — Minor one-days</span>
        </div>
      </div>
      <div>
        <h3>Race Codes</h3>
        <div class="row2">
          <span class="k">2.UWT / 1.UWT</span><span class="v">UCI World Tour · stage / one-day</span>
          <span class="k">2.Pro / 1.Pro</span><span class="v">UCI Pro Series</span>
          <span class="k">2.1 / 1.1</span><span class="v">UCI Continental calendar</span>
          <span class="k">WWT</span><span class="v">Women's World Tour</span>
          <span class="k">CX.WC / WCh</span><span class="v">Cyclocross World Cup / Worlds</span>
          <span class="k">GWS / WCh-G</span><span class="v">UCI Gravel World Series / Gravel Worlds</span>
        </div>
      </div>
      <div>
        <h3>Colophon</h3>
        <div class="row2">
          <span class="k">Set in</span><span class="v">Inter Tight · JetBrains Mono</span>
          <span class="k">Bands</span><span class="v">Blue · Red · Black · Yellow · Green</span>
          <span class="k">Edition</span><span class="v">${updatedLabel}</span>
          <span class="k">Source</span><span class="v">UCI calendar · editorial selection</span>
${hasTiles ? `          <span class="k">Climbing</span><span class="v">Published totals, or measured on courses © <a href="https://www.openstreetmap.org/copyright" target="_blank" rel="noopener">OpenStreetMap contributors</a>, Overture Maps Foundation. Heights: Terrain Tiles on AWS</span>
` : ''}        </div>
      </div>
    </section>

    <footer class="foot">
      <div class="foot-row">
        <span>No Spoiler Cycling · ${YEAR} Roadbook</span>
        <span>§ 01 — Calendar</span>
        <span>Built ${stamp}</span>
      </div>
      ${siteLegalFooter(0)}
    </footer>
  </main>

  <div id="consent-banner" class="consent-banner" hidden>
    <div class="consent-body">
      <strong>Remember your filters?</strong>
      <span>We can store your filter selections in a cookie so they're applied next time you visit. No tracking, no third parties.</span>
    </div>
    <div class="consent-actions">
      <button class="chip on" data-consent="yes">Yes, remember</button>
      <button class="chip" data-consent="no">No thanks</button>
    </div>
  </div>

  <script>
  window.MONTHS = ${JSON.stringify(MONTH_NAMES)};
  window.RACES = ${racesJson};
${hasTiles ? `  window.TILES = ${JSON.stringify(DRAWINGS)};\n` : ''}  </script>
  <script>
  const DEFAULTS = {rating:0, disc:"all", gender:"all", format:"all", terrain:"all", prestige:"all"};
  const state = {...DEFAULTS};
${starts ? `  // DEFAULTS means "no filter" and saved choices are stored as differences from it, so never
  // change it to set a starting view: a saved "All" would silently turn into that view.
  const STARTER = {rating:4, disc:"road"};
  let started = false;   // this visit opened on STARTER
  function startFilters(){
    // Every earlier visitor who answered the banner has yes or no here; "no-new" is a No from
    // someone who was first shown STARTER, so they start on it again.
    const c = getCookie('nsc-consent');
    if (c && c!=='no-new') return;
    Object.assign(state, STARTER); started = true;
  }
  const isFiltered = () => Object.entries(state).some(([k,v]) => Array.isArray(v) ? v.length : v!==DEFAULTS[k]);
  const isStarter = () => Object.entries(state).every(([k,v]) => Array.isArray(v) ? !v.length : v===({...DEFAULTS, ...STARTER})[k]);
` : ''}  let showOlder = ${season.isArchive ? 'true' : 'false'};
  const MONTHS = window.MONTHS;

  const TODAY = new Date(); TODAY.setHours(0,0,0,0);
  const CUTOFF = new Date(TODAY); CUTOFF.setDate(CUTOFF.getDate() - 14);
  const cutoffIso = CUTOFF.toISOString().slice(0,10);

  // ——— cookie helpers ———
  function getCookie(name){
    return document.cookie.split('; ').reduce((acc,c)=>{
      const i = c.indexOf('=');
      const k = c.slice(0,i), v = c.slice(i+1);
      return k===name ? decodeURIComponent(v) : acc;
    }, '');
  }
  function setCookie(name,value,days){
    const d = new Date(); d.setTime(d.getTime()+days*86400000);
    document.cookie = name+'='+encodeURIComponent(value)+'; expires='+d.toUTCString()+'; path=/; samesite=lax';
  }
  function loadFilters(){
    if (getCookie('nsc-consent')!=='yes') return;
    try { Object.assign(state, JSON.parse(getCookie('nsc-filters')||'{}')); } catch(e){}
  }
${hasTiles ? `  // Terrain picks are a list under their own key. The terrain key is the one-pick filter that
  // earlier pages saved (and the 2026 archive still uses): turn a saved one into picks.
  const OLD_TERRAIN = {flat:['flat'], hilly:['roll','hill','vhill'], mountain:['mtn'], cobbles:['cob'], gravel:['grav'], itt:['tt']};
  function carryTerrain(){
    const known = ${JSON.stringify(KINDS.map(k => k[0]))};
    state.shapes = (Array.isArray(state.shapes) ? state.shapes : OLD_TERRAIN[state.terrain] || []).filter(k => known.includes(k));
    state.terrain = DEFAULTS.terrain;
  }
` : ''}  function saveFilters(){
    if (getCookie('nsc-consent')!=='yes') return;
    const compact = Object.fromEntries(
      Object.entries(state).filter(([k,v]) => v!==DEFAULTS[k]${hasTiles ? ' && !(Array.isArray(v) && !v.length)' : ''})
    );
    if (Object.keys(compact).length){
      setCookie('nsc-filters', JSON.stringify(compact), 365);
    } else {
      setCookie('nsc-filters', '', -1);
    }
  }
  function applyChipsFromState(){
    document.querySelectorAll('.chip[data-f]').forEach(b => {
      const f = b.dataset.f, v = b.dataset.v;
      const matches = (f==='rating') ? Number(v)===state[f] : v===state[f];
      b.classList.toggle('on', matches);
    });
  }

  const starsHtml = (n) => {
    const on = "★".repeat(n), off = "★".repeat(5-n);
    return \`<span class="stars">\${on}<span class="off">\${off}</span></span>\`;
  };
  const terrMap = {flat:"FLT", hilly:"HIL", mountain:"MTN", cobbles:"PAV", gravel:"GRV", itt:"TT", circuit:"CIR", 'crosswind-risk':"WND", 'summit-finish':"SUM"};
  const terrHtml = (arr) => arr.map(t=>terrMap[t]||t.toUpperCase()).join(" · ");
  const genderLbl = {m:"M", w:"W", x:"MIX"};
  const GEO_FLAG = {US:"🇺🇸",CA:"🇨🇦",UK:"🇬🇧",AU:"🇦🇺",BE:"🇧🇪",NL:"🇳🇱",TH:"🇹🇭",INTL:"🌐"};
  const geoCell = (r) => {
    if (r.cxl) return '<span class="bc tbd">—</span>';
    if (!r.geos.length && !r.otherGeos.length) return '<span class="bc tbd">no stream</span>';
    const main = r.geos.map(g => \`<span class="f" title="\${g}">\${GEO_FLAG[g]||g}</span>\`).join("");
    const extra = r.otherGeos.length ? \`<span class="more">+\${r.otherGeos.length}</span>\` : "";
    return main + extra;
  };

  function match(r){
    if (state.rating && r.rating < state.rating) return false;
    if (state.disc!=="all" && r.disc!==state.disc) return false;
    if (state.gender!=="all" && r.gender!==state.gender) return false;
    if (state.format!=="all" && r.format!==state.format) return false;
    ${hasTiles ? 'if (state.shapes.length && !state.shapes.some(k => r.pk.includes(k))) return false;' : 'if (state.terrain!=="all" && !r.terrain.includes(state.terrain)) return false;'}
    if (state.prestige!=="all" && !r.prestige.includes(state.prestige)) return false;
    return true;
  }

  function rowHtml(r){
    const href = r.slug ? \`race-details/\${r.slug}.html\` : "#";
    const cls = r.prestige.includes("grand_tour")?"gt":r.prestige.includes("monument")?"mon":r.prestige.includes("worlds")?"wc":"";
    const codeCls = r.prestige.includes("worlds")?"code wc":(r.cat.includes("UWT")||r.cat.includes("WWT"))?"code inv":"code";
    const resLink = r.hasResults
      ? \`<a class="res-link" href="results/race/\${r.slug}.html" title="Post-race analysis — contains spoilers">results<span class="sp">spoilers</span></a>\`
      : "";
    const cxlBadge = r.cxl ? '<span class="cxl-badge" title="This race will not take place">CANCELLED</span>' : "";
    const tbcBadge = r.tbc ? '<span class="tbc-badge" title="Date not settled — see the race page">DATE TBC</span>' : "";
    return \`<div class="row \${cls}\${r.cxl?" cxl":""}" data-href="\${href}" tabindex="0" role="link" aria-label="\${r.name}\${r.cxl?" (cancelled)":""}">
      <div class="c first">\${starsHtml(r.rating)}</div>
      <div class="c"><span class="\${codeCls}">\${r.cat}</span></div>
      <div class="c dt">\${r.d}</div>
      <div class="c"><span class="name">\${r.name}</span>\${cxlBadge}\${tbcBadge}\${r.watch>=4?\`<span class="watch-flame" title="Worth-watching rating: \${r.watch}/5">\${"🔥".repeat(r.watch-3)}</span>\`:""}\${resLink}</div>
      <div class="c loc">\${r.loc}</div>
      <div class="c terr">${hasTiles ? '\${window.TILES[r.pf]}\${r.pt?\`<span>\${r.pt}</span>\`:""}' : '\${terrHtml(r.terrain)}'}</div>
      <div class="c gender">\${genderLbl[r.gender]||""}</div>
      <div class="c bc">\${geoCell(r)}</div>
      <div class="c stg">\${r.format==="stage"?(r.stages?r.stages+" stg":"stg"):r.format.toUpperCase()}</div>
    </div>\`;
  }

  function render(){
    const host = document.getElementById("cal");
    const filtered = window.RACES.filter(match);
    const olderArr = filtered.filter(r => r.start < cutoffIso);
    const visibleArr = showOlder ? filtered : filtered.filter(r => r.start >= cutoffIso);

    document.getElementById("shown").textContent = visibleArr.length;
    document.getElementById("total").textContent = window.RACES.length;
${starts ? `    document.getElementById("show-all").hidden = !isFiltered();
    document.getElementById("start-note").hidden = !(started && isStarter());
` : ''}
    // Group visible races by month + compute totals (post-filter, all months)
    // so partial months can show "X of Y races".
    const grouped = {}, groupedAll = {};
    visibleArr.forEach(r => (grouped[r.month] = grouped[r.month]||[]).push(r));
    filtered.forEach(r => (groupedAll[r.month] = groupedAll[r.month]||[]).push(r));

    let html = "";

    // Disclosure row at the top when older races exist (post-filter).
    if (olderArr.length){
      if (showOlder){
        html += \`<button class="older-toggle" type="button" data-action="toggle-older">↥ Hide older races</button>\`;
      } else {
        const olderMonths = [...new Set(olderArr.map(r=>r.month))].sort((a,b)=>a-b);
        const rangeLbl = olderMonths.length===1
          ? MONTHS[olderMonths[0]-1]
          : \`\${MONTHS[olderMonths[0]-1].slice(0,3)} – \${MONTHS[olderMonths[olderMonths.length-1]-1].slice(0,3)}\`;
        html += \`<button class="older-toggle" type="button" data-action="toggle-older">↧ Show older races (\${olderArr.length} hidden · \${rangeLbl})</button>\`;
      }
    }

    Object.keys(grouped).sort((a,b)=>a-b).forEach(m => {
      const races = grouped[m];
      const total = (groupedAll[m]||[]).length;
      const countLabel = (showOlder || races.length===total)
        ? \`\${races.length} race\${races.length!==1?"s":""}\`
        : \`\${races.length} of \${total} races\`;
      html += \`<header class="month-head">
        <div><div class="lbl">Month</div><div class="num mono">\${String(m).padStart(2,"0")}</div></div>
        <div><div class="lbl">${YEAR}</div><div class="name">\${MONTHS[m-1]}</div></div>
        <div class="count">\${countLabel}</div>
      </header>\`;
      races.forEach(r => { html += rowHtml(r); });
    });

    ${emptyBranch}if (!visibleArr.length && !olderArr.length){
      html = \`<div style="padding:60px 0;text-align:center;font-family:var(--font-mono);color:var(--ink-3);letter-spacing:.12em;text-transform:uppercase">No races match these filters.${starts ? `<br/><br/>${showAll}` : ''}</div>\`;
    } else if (!visibleArr.length){
      html += \`<div style="padding:40px 0;text-align:center;font-family:var(--font-mono);color:var(--ink-3);letter-spacing:.12em;text-transform:uppercase">No upcoming races match these filters.${starts ? `<br/><br/>${showAll}` : ''}</div>\`;
    }

    host.innerHTML = html;
${hasTiles ? `
    // In a stage race, point at the stages that match the picks and fade the rest.
    if (state.shapes.length) host.querySelectorAll('.tl[data-k]').forEach(g => {
      g.classList.add(g.dataset.k.split(' ').some(k => state.shapes.includes(k)) ? 'hit' : 'miss');
    });
` : ''}
    const toggleBtn = host.querySelector('[data-action="toggle-older"]');
    if (toggleBtn){
      toggleBtn.addEventListener('click', () => { showOlder = !showOlder; render(); });
    }
  }

  // Row navigation: rows are <div role="link"> so a real results <a> can nest
  // inside without an invalid anchor-in-anchor. Clicking the results link works
  // natively; clicking anywhere else on the row goes to the spoiler-free page.
  const calHost = document.getElementById("cal");
  if (calHost){
    calHost.addEventListener("click", e => {
      if (e.target.closest(".res-link")) return;        // let the results link do its thing
      const row = e.target.closest(".row[data-href]");
      if (row) window.location.href = row.dataset.href;
    });
    calHost.addEventListener("keydown", e => {
      if (e.key !== "Enter") return;
      const row = e.target.closest(".row[data-href]");
      if (row && e.target === row) window.location.href = row.dataset.href;
    });
  }

  document.querySelectorAll(".chip[data-f]").forEach(btn => {
    btn.addEventListener("click", () => {
      const f = btn.dataset.f, v = btn.dataset.v;
      state[f] = (f==="rating") ? Number(v) : v;
      document.querySelectorAll(\`.chip[data-f="\${f}"]\`).forEach(b => b.classList.toggle("on", b===btn));
      saveFilters();
      render();
    });
  });

${hasTiles ? `  const shapeChips = [...document.querySelectorAll("#shapes .chip")];
  function applyShapes(){
    shapeChips.forEach(b => {
      const k = b.dataset.shape, on = k ? state.shapes.includes(k) : !state.shapes.length;
      b.classList.toggle("on", on); if (k) b.setAttribute("aria-pressed", on);
    });
  }
  shapeChips.forEach(b => b.addEventListener("click", () => {
    const k = b.dataset.shape;
    state.shapes = !k ? [] : state.shapes.includes(k) ? state.shapes.filter(x => x!==k) : [...state.shapes, k];
    applyShapes(); saveFilters(); render();
  }));

` : ''}${starts ? `  // One tap clears every filter, whichever copy of the button was pressed.
  document.addEventListener("click", e => {
    if (!e.target.closest("[data-show-all]")) return;
    Object.assign(state, DEFAULTS${hasTiles ? ', {shapes:[]}' : ''});
    applyChipsFromState();${hasTiles ? ' applyShapes();' : ''} saveFilters(); render();
    document.querySelector('.chip[data-f="rating"]').focus({preventScroll:true});   // the button is gone now
  });

` : ''}  // ——— consent banner ———
  function initConsentBanner(){
    const banner = document.getElementById('consent-banner');
    if (!banner) return;
    if (!getCookie('nsc-consent')) banner.hidden = false;
    banner.querySelectorAll('button[data-consent]').forEach(btn => {
      btn.addEventListener('click', () => {
        setCookie('nsc-consent', ${starts ? `started && btn.dataset.consent==='no' ? 'no-new' : ` : ''}btn.dataset.consent, 365);
        banner.hidden = true;
        if (btn.dataset.consent === 'yes') saveFilters();
      });
    });
  }

${starts ? '  startFilters();\n' : ''}  loadFilters();
${hasTiles ? '  carryTerrain();\n  applyShapes();\n' : ''}  applyChipsFromState();
  render();
  initConsentBanner();
  </script>
</body>
</html>
`;
}

function main() {
  const data = JSON.parse(fs.readFileSync(season.dataPath('race-data.json'), 'utf8'));
  const rows = data.races
    .map(transformRace)
    .filter(r => r.start)
    .sort((a, b) => a.start.localeCompare(b.start));
  const stats = computeStats(rows);
  const updated = parseUTC((data.lastUpdated || '').slice(0, 10)) || season.now();
  const updatedLabel = `${String(updated.getUTCDate()).padStart(2, '0')} ${MONTH_SHORT[updated.getUTCMonth()].toUpperCase()} ${updated.getUTCFullYear()}`;

  const html = buildHtml(rows, stats, updatedLabel);
  fs.mkdirSync(season.outDir, { recursive: true });
  const out = season.outPath('index.html');
  fs.writeFileSync(out, html);
  console.log(`✓ wrote ${season.rel(out)} — ${rows.length} races · ${stats.grandTours} GT · ${stats.monuments} MON · ${stats.worlds} WC`);
}

main();
