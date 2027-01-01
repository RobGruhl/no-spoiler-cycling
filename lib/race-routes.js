/**
 * Route section for race and stage pages: loads data/routes/<race-id>[-stage-<n>].json and
 * renders the three views (map, side view, ribbon) with the "km left" slider.
 *
 * File format, sources and licence: docs/route-views.md. Drawing: lib/route-views.js.
 *
 * Route views began with 2027. Pages of an earlier season (`hasRoutes` false) keep the
 * schematic they were published with, so a frozen archive rebuilds to the same bytes.
 *
 * Spoiler note: a route file holds the course only. Nothing here reads results.
 */
import fs from 'fs';
import crypto from 'crypto';
import season from './season.js';
import * as RV from './route-views.js';
import { FLAT_KMH, ridePace, quietStretches } from './ride-pace.js';

const ROUTES_DIR = season.dataPath('routes');
export const hasRoutes = season.year >= 2027;

const esc = s => String(s ?? '').replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');
const km1 = n => (Math.round(n * 10) / 10).toFixed(1);

const index = new Map();
if (hasRoutes && fs.existsSync(ROUTES_DIR)) for (const f of fs.readdirSync(ROUTES_DIR).filter(n => n.endsWith('.json')).sort()) {
  const r = JSON.parse(fs.readFileSync(season.dataPath('routes', f), 'utf8'));
  for (const id of [r.id, ...(r.sameCourse || [])]) index.set(id, { route: r, file: f });
}
// a browser that still holds last week's drawing code must not pair it with this page
const LIB = `lib/route-views.js?v=${crypto.createHash('sha1').update(fs.readFileSync(new URL('./route-views.js', import.meta.url))).digest('hex').slice(0, 8)}`;
const routeId = (raceId, stageNumber) => stageNumber == null ? raceId : `${raceId}-stage-${stageNumber}`;
export const routeEntry = (raceId, stageNumber) => index.get(routeId(raceId, stageNumber)) || null;

/** Which view opens first. Summit finishes and mountain days: the ribbon. Hilly days: the side view. The rest: the map. */
export function defaultView(route, { stageType, terrain = [] } = {}) {
  if (route.level === 'order') return 'strip';
  if (route.lapKm) return 'map';
  if (stageType === 'mountain' || terrain.includes('mountain') || terrain.includes('summit-finish')) return 'ribbon';
  if (stageType === 'hilly' || terrain.includes('hilly')) return 'side';
  return 'map';
}

const VIEWS = [['map', 'Map'], ['side', 'Side view'], ['ribbon', 'Ribbon']];
const LEVEL = { full: '', approx: 'Approximate course', order: 'Places in order' };

/** km, longitude, latitude and height as whole-number steps: what the slider needs, in about 12 KB. */
function packed(r) {
  const col = (xs, k) => { let p = 0; return xs.map(x => { const v = Math.round(x * k), d = v - p; p = v; return d; }).join(' '); };
  return [col(r.km, 1000), col(r.ll.map(p => p[0]), 1e5), col(r.ll.map(p => p[1]), 1e5), col(r.z, 10)].join('|');
}

function points(r, total) {
  const pts = [];
  if (r.level === 'order') r.places.slice(1, -1).filter(p => p.t && p.t !== 'place').forEach(p => pts.push({ t: p.t, name: p.name, km: p.km, about: p.about }));
  // a lap race: the same climbs every lap, so list them once, by their place on the lap
  else for (const m of r.marks) pts.push({ t: m.t, name: m.name, km: m.km, cat: m.cat, from: m.from });
  return pts.map(m => {
    const left = (r.lapKm || total) - m.km, kind = m.t === 'climb' ? (m.cat ? `cat ${m.cat}` : 'climb') : 'sprint';
    return `<li data-at="${m.km}"${m.from != null ? ` data-from="${m.from}"` : ''} class="${m.t}"><b>${esc(m.name)}</b><span class="rv-kind">${kind}</span><span class="rv-at mono">${left < .05 ? 'finish' : `${m.about ? '~' : ''}${km1(left)} km ${r.lapKm ? 'from lap end' : 'left'}`}</span></li>`;
  }).join('');
}

const num = n => Math.round(n).toLocaleString('en-US');
const sum = r => `<b>${num(r.stats.ascentPublishedM || r.stats.ascentModelM)} m of climbing</b>${r.lapKm ? ` over ${r.laps} laps` : ''}, between ${num(r.stats.minAltM)} and ${num(r.stats.maxAltM)} m above sea level.`;
const SCALE_NOTE = 'Heights and slope colors use one scale all season, so a flat day looks flat next to a mountain stage.';

const CREDIT = 'Roads and water: © <a href="https://www.openstreetmap.org/copyright" target="_blank" rel="noopener">OpenStreetMap contributors</a>, Overture Maps Foundation. Heights: Terrain Tiles on AWS, drawn from Geoscience Australia, EU-DEM, SRTM and other public surveys.';
const NEAR_NOTE = ' Nearby places: our own notes from the linked <a href="https://en.wikipedia.org/wiki/Wikipedia:Reusing_Wikipedia_content" target="_blank" rel="noopener">Wikipedia</a> pages, each checked for race results before it was linked.';

const LOCAL = hasRoutes && fs.existsSync(season.dataPath('local-tables.json')) ? JSON.parse(fs.readFileSync(season.dataPath('local-tables.json'), 'utf8')).tables : {};
/** One food or drink from where the race is, with its source. A stage's own entry wins over the race's. */
function localTable(raceId, stageNumber) {
  const t = LOCAL[routeId(raceId, stageNumber)] || LOCAL[raceId]; if (!t) return '';
  return `<p class="rv-table"><b>Local table</b> ${esc(t.text)} <a href="${esc(t.url)}" target="_blank" rel="noopener" aria-label="${esc(t.link)} on Wikipedia">Wikipedia</a></p>`;
}

/** Places near the course. All are in the page, hidden; the slider shows the ones within reach. */
function nearby(r) {
  if (!r.landmarks?.length) return '';
  return `<div class="rv-near" hidden><h3>Nearby</h3><ul>${r.landmarks.map(l => `<li data-at="${l.at.join(' ')}" hidden><b>${esc(l.name)}</b> ${esc(l.text)} <a href="${esc(l.url)}" target="_blank" rel="noopener" aria-label="${esc(l.name)} on Wikipedia">Wikipedia</a></li>`).join('')}</ul></div>`;
}

/**
 * The whole section. A race or stage without a route file says so in one line; a season
 * before route views gets ''.
 */
export function renderRouteSection({ raceId, stageNumber = null, title, stageType, terrain, eyebrow, gender }) {
  const hit = routeEntry(raceId, stageNumber);
  if (!hasRoutes) return '';
  if (!hit) return `<section class="section">
      <div class="eyebrow">${eyebrow}</div>
      <h2>The route</h2>
      <p class="prose">No course map yet. One goes here once the organiser’s route can be checked.</p>${localTable(raceId, stageNumber)}
    </section>`;
  const r = { ...hit.route, title }, total = r.publishedKm, on = defaultView(r, { stageType, terrain });
  const order = r.level === 'order', views = order ? [['strip', 'Places']] : VIEWS;
  const draw = v => v === 'strip' ? RV.strip(r, { W: 420 })
    : `<div class="rv-s">${RV[v](r, { W: 360, maxH: 560 })}</div><div class="rv-l">${RV[v](r, { W: 820, maxH: 600 })}</div>`;
  const pts = points(r, total), label = LEVEL[r.level], quiet = quietStretches(r);
  return `<section class="section rv-section">
      <div class="eyebrow">${eyebrow}${label ? ` <span class="placeholder">${label}</span>` : ''}</div>
      <h2>The route</h2>
      <div class="rv" data-total="${total}" data-flat="${FLAT_KMH[gender] || FLAT_KMH.men}"${r.lapKm ? ` data-lap="${r.lapKm}" data-laps="${r.laps}"` : ''}${order ? '' : ` data-pts="${packed(r)}" data-climbs="${esc(JSON.stringify(r.marks.filter(m => m.t === 'climb').map(m => [m.km, m.name, m.short])))}" data-lib="${season.rootHref(1)}${LIB}" data-az="${RV.bestAngle(r)}"`}>
        ${order ? '' : `<p class="rv-sum">${sum(r)}</p>`}
        ${views.map(([v]) => `<input class="rv-pick" type="radio" name="rv" id="rv-${v}" value="${v}"${v === on ? ' checked' : ''}/>`).join('')}
        ${views.length > 1 ? `<div class="rv-tabs">${views.map(([v, t]) => `<label for="rv-${v}">${t}</label>`).join('')}</div>` : ''}
        <div class="rv-body">
          <div class="rv-stage">
            ${views.map(([v]) => `<div class="rv-view rv-${v}">${v === 'ribbon' ? `<div class="rv-spin">${draw(v)}</div>` : draw(v)}${v === 'ribbon' ? `<div class="rv-under">${RV.legend()}<div class="rv-turn" hidden><span>Drag to turn</span><button type="button" data-turn="-45" aria-label="Turn the ribbon left">↺</button><button type="button" data-turn="45" aria-label="Turn the ribbon right">↻</button></div></div>` : ''}</div>`).join('\n            ')}
          </div>
          <div class="rv-panel">
            <div class="rv-slider" hidden>
              <div class="rv-now"><input class="rv-num" type="number" inputmode="decimal" min="0" max="${total}" step="0.1" value="${km1(total)}" aria-label="Kilometers left"/><span class="rv-unit">km left</span></div>
              <input class="rv-range" type="range" min="0" max="${total}" step="0.1" value="0" aria-label="Kilometers left, from the start to the finish"/>
              ${quiet.length ? `<div class="rv-quiet" aria-hidden="true">${quiet.map(([a, b]) => `<i data-a="${a}" data-b="${b}" style="left:${(a / total * 100).toFixed(2)}%;width:${((b - a) / total * 100).toFixed(2)}%"></i>`).join('')}</div>` : ''}
              <div class="rv-row mono"><button type="button" data-step="-1" aria-label="Back 1 kilometer">−1</button><output class="rv-say"></output><button type="button" data-step="1" aria-label="On 1 kilometer">+1</button></div>
              <div class="rv-play"><button type="button" class="rv-go" aria-pressed="false">▶ Play</button><label>Speed <select class="rv-rate"><option value="1">1×</option><option value="1.5">1.5×</option><option value="2">2×</option><option value="30">30× preview</option></select></label></div>
              <dl class="rv-live"><div><dt>Next up</dt><dd class="rv-next"></dd></div><div><dt>Time to go</dt><dd class="rv-time"></dd></div>${quiet.length ? '<div><dt>Worth a break?</dt><dd class="rv-break"></dd></div>' : ''}</dl>
              <p class="rv-est"><b>Estimated</b> from ${order ? 'one typical average speed' : 'the slope and typical riding speeds'}, not live timing. Type the km left from your broadcast and it corrects itself.${quiet.length ? ' Shaded stretches look quiet on paper, but a race can come alive anywhere.' : ''} <span class="rv-adj"></span></p>
            </div>
            ${pts ? `<ol class="rv-pts">${pts}</ol>` : ''}
          </div>
          ${nearby(r)}
        </div>
        ${localTable(raceId, stageNumber)}
        <p class="rv-note">${esc(r.note)}${order ? '' : ` ${SCALE_NOTE} ${CREDIT}${r.landmarks?.length ? NEAR_NOTE : ''}`}</p>
      </div>
      <script>${CLIENT}</script>
    </section>`;
}

/** Small profile and climbing total for one row of a stage list, or '' without heights. */
export function stageProfile(raceId, stageNumber) {
  const r = routeEntry(raceId, stageNumber)?.route; if (!r || r.level === 'order') return '';
  return `${RV.mini(r, { W: 150, label: `${num(r.stats.ascentPublishedM || r.stats.ascentModelM)} m of climbing` })}<small>${r.level === 'approx' ? '~' : ''}${num(r.stats.ascentPublishedM || r.stats.ascentModelM)} m up</small>`;
}

export const STAGE_PROFILE_CSS = `
.stages.prof .stage{grid-template-columns:68px 80px 120px 1.2fr 80px 170px 1fr}
.stage .pf{padding:0 10px;text-align:center}
.stage .pf svg{display:block;width:100%;max-width:150px;height:auto;margin:0 auto}
.stage .pf small{display:block;font-family:var(--font-mono);font-size:11px;letter-spacing:.06em;color:var(--ink-3);margin-top:4px}
@media (max-width:1100px){.stages.prof .stage{grid-template-columns:48px 70px 1fr 70px}.stage .pf{grid-column:3 / -1;text-align:left;padding-top:8px;display:flex;align-items:flex-end;gap:10px}.stage .pf svg{margin:0;width:150px}.stage .pf small{margin:0}}
`;

export const TABLE_CSS = `
.rv-table{margin:18px 0 0;padding:14px 16px;background:var(--paper-2);font-size:15px;line-height:1.5;max-width:820px;color:var(--ink-2)}.rv-table b{color:var(--ink)}.rv-table b::after{content:"."}.rv-table a{border-bottom:1px solid var(--rule);white-space:nowrap}
`;

export const ROUTE_CSS = `
.rv{position:relative;margin-top:14px;--halo:var(--paper);--land:#ebe6db;--sea:#c3d3d6;--road:#cfc7b6;--hill:#b8ae9b;--edge:#14110f;--ink2:var(--ink-3);--red:var(--signal);--done:#a89f90;--quiet:#4f8a8b}
[data-theme="dark"] .rv{--land:#1c1916;--sea:#1d343b;--road:#3f3931;--hill:#4a433a;--edge:#f2ede2;--red:#ff5a68;--done:#6d655a;--quiet:#5fa3a4}
.rv-sum{margin:0 0 12px;font-size:15px;color:var(--ink-2)}.rv-sum b{color:var(--ink)}
.rv-pick{position:absolute;opacity:0;pointer-events:none}
.rv-tabs{display:inline-flex;border:1px solid var(--rule);margin-bottom:12px}
.rv-tabs label{padding:11px 18px;font-family:var(--font-mono);font-size:11px;letter-spacing:.14em;text-transform:uppercase;font-weight:600;cursor:pointer;border-right:1px solid var(--rule)}
.rv-tabs label:last-child{border-right:0}
.rv-tabs label:hover{background:var(--paper-2)}
${['map', 'side', 'ribbon'].map(v => `#rv-${v}:checked~.rv-tabs label[for="rv-${v}"]`).join(',')}{background:var(--ink);color:var(--paper)}
${['map', 'side', 'ribbon'].map(v => `#rv-${v}:focus-visible~.rv-tabs label[for="rv-${v}"]`).join(',')}{outline:3px solid var(--signal);outline-offset:2px}
.rv-view{display:none}
${['map', 'side', 'ribbon', 'strip'].map(v => `#rv-${v}:checked~.rv-body .rv-${v}`).join(',')}{display:block}
.rv-body{display:grid;grid-template-columns:minmax(0,820px) minmax(260px,1fr);grid-template-rows:auto 1fr;gap:20px 32px;align-items:start}
.rv svg{display:block;width:100%;height:auto}
.rv-strip svg{max-width:420px}
.rv-map svg{border:1px solid var(--rule-soft);margin:0}
.rv-s{display:none}
.rv canvas{display:block;width:100%;height:auto}
.rv-spin.on{cursor:grab;touch-action:pan-y;user-select:none;-webkit-user-select:none;-webkit-touch-callout:none}.rv-spin.held{cursor:grabbing}.rv-spin:focus{outline:none}.rv-spin:focus-visible{outline:3px solid var(--signal);outline-offset:3px}
.rv-under{display:flex;align-items:center;gap:16px;margin-top:8px}
.rv-slope{flex:1;display:grid;grid-template-columns:repeat(9,1fr);max-width:420px;font-size:12px;color:var(--ink-3)}
.rv-slope i{height:9px}.rv-slope span{grid-column:span 3;padding-top:4px}.rv-slope span:nth-of-type(2){text-align:center}.rv-slope span:last-child{text-align:right}
.rv-turn{display:flex;gap:6px;align-items:center;font-size:12px;color:var(--ink-3)}.rv-turn span{margin-right:4px;white-space:nowrap}.rv-turn[hidden]{display:none}
.rv button{flex:none;min-width:44px;height:44px;border:1px solid var(--rule);background:var(--paper);color:var(--ink);font:600 15px/1 var(--font-mono);cursor:pointer}
.rv button:hover{background:var(--ink);color:var(--paper)}
.rv-now{display:flex;align-items:baseline;gap:8px}
.rv-num{width:4.1em;border:0;border-bottom:2px solid var(--ink);background:transparent;color:var(--ink);font:800 40px/1.1 var(--font-sans);letter-spacing:-.03em;padding:0;border-radius:0;-moz-appearance:textfield;appearance:textfield}
.rv-num::-webkit-inner-spin-button,.rv-num::-webkit-outer-spin-button{-webkit-appearance:none;margin:0}
.rv-unit{font-family:var(--font-mono);font-size:12px;letter-spacing:.14em;text-transform:uppercase;color:var(--ink-3)}
.rv-range{width:100%;height:44px;margin:6px 0 0;accent-color:var(--signal);touch-action:pan-y}
.rv-row{display:flex;align-items:center;justify-content:space-between;gap:10px;font-size:12px;color:var(--ink-2);text-align:center}
.rv-quiet{position:relative;height:6px;margin:-8px 9px 8px;background:var(--rule-soft)}.rv-quiet i{position:absolute;top:0;bottom:0;background:var(--quiet);opacity:.75}
.rv-play{display:flex;align-items:center;gap:16px;margin-top:12px}.rv .rv-go{min-width:112px;background:var(--ink);color:var(--paper);border-color:var(--ink)}.rv .rv-go:hover{background:var(--signal);border-color:var(--signal);color:#fff}
.rv-play label{font-family:var(--font-mono);font-size:12px;color:var(--ink-3)}.rv-rate{height:44px;margin-left:6px;padding:0 8px;border:1px solid var(--rule);border-radius:0;background:var(--paper);color:var(--ink);font:600 16px/1 var(--font-sans)}
.rv-live{margin:14px 0 0;border-top:1px solid var(--rule)}.rv-live div{display:grid;grid-template-columns:104px minmax(0,1fr);gap:12px;padding:9px 0;border-bottom:1px solid var(--rule-soft);font-size:15px;line-height:1.35}
.rv-live dt{font-size:13px;color:var(--ink-3);padding-top:1px}.rv-live dd{margin:0;color:var(--ink);font-variant-numeric:tabular-nums}
.rv-est{margin:10px 0 0;font-size:12px;line-height:1.5;color:var(--ink-3)}.rv-est b{color:var(--ink-2)}
.rv-pts{list-style:none;margin:18px 0 0;padding:0;border-top:1px solid var(--rule)}
.rv-pts li{display:grid;grid-template-columns:minmax(0,1fr) auto;gap:0 12px;padding:9px 0;border-bottom:1px solid var(--rule-soft);font-size:14px}
.rv-pts b{font-weight:600}.rv-pts .climb b::before{content:"▲ ";color:var(--signal);font-size:11px}.rv-pts .sprint b::before{content:"○ ";color:var(--ink-3)}
.rv-at{font-size:12px;text-align:right;grid-row:1;grid-column:2;align-self:center}
.rv-kind{grid-column:1;font-size:12px;color:var(--ink-3)}
.rv-pts li.past{opacity:.42}.rv-pts li.next{background:linear-gradient(90deg,rgba(200,16,46,.09),transparent 70%)}
.rv-panel{grid-column:2;grid-row:1 / span 2}.rv-near{grid-column:1;min-width:0;max-width:820px}.rv-near[hidden]{display:none}
.rv-near h3{margin:0;padding-bottom:8px;border-bottom:1px solid var(--rule);font-size:13px;font-weight:500;letter-spacing:0;color:var(--ink-3);text-transform:none}
.rv-near ul{list-style:none;margin:0;padding:0}.rv-near li{padding:10px 0;border-bottom:1px solid var(--rule-soft);font-size:15px;line-height:1.45;color:var(--ink-2)}.rv-near li[hidden]{display:none}.rv-near b{color:var(--ink)}.rv-near a{border-bottom:1px solid var(--rule);white-space:nowrap}
.rv-near li b::after{content:"."}
.rv-note{font-size:12px;line-height:1.5;color:var(--ink-3);max-width:80ch;margin:14px 0 0}.rv-note a{border-bottom:1px solid var(--rule-soft)}
.rv-dot{pointer-events:none}
@media (max-width:1000px){.rv-body{grid-template-columns:minmax(0,1fr);grid-template-rows:none}.rv-panel{display:contents}.rv-near{grid-column:1;grid-row:auto}.rv-slider,.rv-pts{max-width:820px;min-width:0}.rv-slider{order:1}.rv-near{order:2}.rv-pts{order:3;margin-top:0}}
@media (max-width:640px){.rv-under{flex-wrap:wrap}.rv-under .rv-slope{flex-basis:100%;max-width:none}.rv-turn{flex:1}.rv-turn span{margin-right:auto}.rv-live dd{min-height:2.7em}.rv-map svg{max-width:none!important}.rv-s{display:block}.rv-l{display:none}.rv-tabs{display:flex}.rv-tabs label{flex:1;text-align:center;padding:14px 4px}}
`;

// Runs inline on the page. Kept dependency-free; lib/route-views.js loads only where the ribbon is open.
const CLIENT = `(()=>{${ridePace.toString()};(${client.toString()})();})();`;

function client() {
  const root = document.querySelector('.rv'), $ = (q, el = root) => el.querySelector(q), all = (q, el = root) => [...el.querySelectorAll(q)];
  const total = +root.dataset.total, lap = +root.dataset.lap || 0, laps = +root.dataset.laps || 0;
  const num = $('.rv-num'), range = $('.rv-range'), say = $('.rv-say'), NS = 'http://www.w3.org/2000/svg';
  // columns: km, lon, lat, height
  const col = (s, k) => { let p = 0; return s.split(' ').map(d => (p += +d) / k); };
  const raw = root.dataset.pts && root.dataset.pts.split('|'), D = raw && [col(raw[0], 1000), col(raw[1], 1e5), col(raw[2], 1e5), col(raw[3], 10)];
  const end = D ? D[0][D[0].length - 1] : total;
  const find = k => { let a = 0, b = D[0].length - 1; while (b - a > 1) { const m = (a + b) >> 1; D[0][m] <= k ? a = m : b = m; } return a; };
  const at = k => { const i = find(k), t = Math.min(1, Math.max(0, (k - D[0][i]) / (D[0][i + 1] - D[0][i] || 1))); return D.map(c => c[i] + (c[i + 1] - c[i]) * t); };
  const el = (n, a) => { const e = document.createElementNS(NS, n); for (const k in a) e.setAttribute(k, a[k]); return e; };
  const X = (p, v) => p[0] + p[1] * v[1] + p[2] * v[2] + p[3] * v[0], Y = (p, v, z = v[3]) => p[4] + p[5] * v[1] + p[6] * v[2] + p[7] * z;
  let ridden = 0, spin = null;

  // The play clock. `pos` is the exact place, `clock` the race hours played so far; both come from the time of
  // day, so a locked phone or a sleeping tab lands in the right place when it wakes.
  const HOUR = 3.6e6, flat = +root.dataset.flat, T = D && ridePace(D[0], D[3], flat), lapLen = lap ? total / laps : total;
  const lerp = (xs, ys, v) => { let a = 0, b = xs.length - 1; while (b - a > 1) { const m = (a + b) >> 1; xs[m] <= v ? a = m : b = m; } return ys[a] + (ys[b] - ys[a]) * Math.min(1, Math.max(0, (v - xs[a]) / (xs[b] - xs[a] || 1))); };
  const toHours = k => { if (!T) return k / (flat * .9); const n = Math.min((laps || 1) - 1, Math.floor(k / lapLen + 1e-9)); return n * T[T.length - 1] + lerp(D[0], T, (k - n * lapLen) * end / lapLen); };
  const toKm = h => { if (!T) return Math.min(total, h * flat * .9); const one = T[T.length - 1], n = Math.min((laps || 1) - 1, Math.floor(h / one + 1e-9)); return Math.min(total, n * lapLen + lerp(T, D[0], h - n * one) * lapLen / end); };
  let pos = 0, playing = false, rate = 1, pace = 1, clock = 0, typed = null, last = 0, timer = 0, held = false, saved = 0;
  const btn = $('.rv-go'), pick = $('.rv-rate');
  const keep = () => { saved = Date.now(); try { history.replaceState({ ...history.state, ride: { pos, playing, rate, pace, clock, typed, last } }, ''); } catch { /* private modes may refuse; the page still works */ } };

  function mark(svg) {
    let g = $('.rv-dot', svg); if (!g) { g = el('g', { class: 'rv-dot' }); svg.append(g); } g.replaceChildren();
    const live = ridden > 0, dot = (x, y) => g.append(el('circle', { cx: x, cy: y, r: 8, fill: 'var(--red)', stroke: 'var(--halo)', 'stroke-width': 3 }));
    if (svg.dataset.s) { // places in order: between the two nearest places
      const s = svg.dataset.s.split(' ').map(q => q.split(',').map(Number)); let i = 0; while (i < s.length - 2 && s[i + 1][0] <= ridden) i++;
      const t = Math.min(1, Math.max(0, (ridden - s[i][0]) / (s[i + 1][0] - s[i][0] || 1))); if (live) dot(+svg.dataset.sx, s[i][1] + (s[i + 1][1] - s[i][1]) * t); return;
    }
    const p = svg.dataset.p.split(',').map(Number), k = here(), v = at(k), x = X(p, v), y = Y(p, v);
    const togo = $('.rv-togo', svg), veil = $('.rv-veil', svg), single = !lap;
    const base = $('.rv-base', svg); if (base) base.style.stroke = live && single ? 'var(--done)' : '';
    for (const q of all('[data-k]', svg)) q.style.opacity = live && single && +q.dataset.k <= k ? .22 : '';
    if (togo) { let d = ''; if (live && single) { d = 'M' + x.toFixed(1) + ' ' + y.toFixed(1); for (let i = find(k) + 1; i < D[0].length; i++) { const w = [D[0][i], D[1][i], D[2][i], D[3][i]]; d += 'L' + X(p, w).toFixed(1) + ' ' + Y(p, w).toFixed(1); } } togo.setAttribute('d', d); }
    if (veil) { const x0 = +veil.getAttribute('x'); veil.setAttribute('width', live ? Math.max(0, x - x0) : 0); }
    if (!live) return;
    if (p[7]) g.append(el('path', { d: 'M' + x + ' ' + Y(p, v, p[8]) + 'V' + (y - 22), stroke: 'var(--red)', 'stroke-width': 2 }));
    dot(x, p[7] && !veil ? y - 22 : y);
  }
  // place on the drawn line: a lap race goes round and round the same one
  function here() { if (!lap) return ridden * end / total; const n = Math.min(laps - 1, Math.floor(ridden / (total / laps) + 1e-9)); return (ridden - n * total / laps) * end / (total / laps); }

  function show(from) {
    const left = total - ridden; if (from !== num && !(from === 'tick' && document.activeElement === num)) num.value = left.toFixed(1); if (from !== range && !(from === 'tick' && held)) range.value = ridden;
    range.setAttribute('aria-valuetext', left.toFixed(1) + ' kilometers left');
    all('svg[data-p],svg[data-s]').forEach(mark); if (spin) spin.ask();
    const bits = [];
    if (lap) bits.push('Lap ' + Math.min(laps, Math.floor(ridden / (total / laps) + 1e-9) + 1) + ' of ' + laps);
    if (D) { const k = here(), a = Math.max(0, k - .15), b = Math.min(end, k + .15), g = (at(b)[3] - at(a)[3]) / (b - a) / 10; bits.push(Math.round(at(k)[3]) + ' m', Math.abs(g) < 1 ? 'flat' : Math.round(Math.abs(g)) + '% ' + (g > 0 ? 'up' : 'down')); }
    else bits.push(ridden.toFixed(1) + ' km ridden');
    say.textContent = bits.join(' · ');
    let next = false; for (const li of all('.rv-pts li')) { const past = ridden > 0 && +li.dataset.at < (lap ? here() : ridden) - .05; li.classList.toggle('past', past); const n = ridden > 0 && !past && !next; li.classList.toggle('next', n); if (n) next = true; }
    near(); words();
  }
  // up to three places within 2.5 km along the road, the closest first in riding order
  const spots = all('.rv-near li').map(li => ({ li, at: li.dataset.at.split(' ').map(Number) }));
  function near() {
    if (!spots.length) return; const k = lap ? here() : ridden;
    const on = spots.map(s => [Math.min(...s.at.map(a => Math.abs(a - k))), s]).filter(s => s[0] <= 2.5).sort((a, b) => a[0] - b[0]).slice(0, 3).map(s => s[1]);
    for (const s of spots) { const h = !on.includes(s); if (s.li.hidden !== h) s.li.hidden = h; } $('.rv-near').hidden = !on.length;
  }
  const about = h => { const m = h * 60 / pace; if (m < 1) return 'under a minute'; if (m < 20) return 'about ' + Math.round(m) + ' min'; const q = Math.round(m / 5) * 5; return 'about ' + (q < 60 ? q + ' min' : Math.floor(q / 60) + ' h' + (q % 60 ? ' ' + q % 60 + ' min' : '')); };
  const put = (e, s) => { s = s.replace(/(\d) (km|min|h|AM|PM)\b/g, '$1\u00a0$2'); if (e && e.textContent !== s) e.textContent = s; };
  function words() {
    const h = toHours(pos), until = k => Math.max(0, toHours(k) - h), dist = k => Math.max(.1, k - pos).toFixed(1) + ' km';
    // the next climb or sprint; on a lap race the list is one lap, so look into the next lap too
    const n = lap ? Math.min(laps - 1, Math.floor(pos / lapLen + 1e-9)) : 0; let hit = null;
    for (let q = n; q <= (lap ? Math.min(laps - 1, n + 1) : 0) && !hit; q++) for (const li of all('.rv-pts li')) { const k = q * (lap ? lapLen : 0) + +li.dataset.at; if (k > pos + .05) { hit = { li, k, from: li.dataset.from == null ? null : k - (+li.dataset.at - +li.dataset.from) }; break; } }
    let s;
    if (pos >= total) s = 'That’s the finish.';
    else if (!hit) s = 'The finish, in ' + dist(total) + ', ' + about(until(total));
    else { const name = $('b', hit.li).textContent, climb = hit.li.classList.contains('climb');
      if (climb && hit.from != null && pos >= hit.from) s = 'On ' + name + ': ' + dist(hit.k) + ' to the top, ' + about(until(hit.k));
      else if (climb) s = name + (hit.from != null ? ' starts in ' : ', top in ') + dist(hit.from ?? hit.k) + ', ' + about(until(hit.from ?? hit.k));
      else s = (/sprint/i.test(name) ? name : 'Sprint at ' + name) + ' in ' + dist(hit.k) + ', ' + about(until(hit.k)); }
    put($('.rv-next'), s);
    const go = until(total), watch = go / pace / (rate > 2 ? 1 : rate), q = 5 * 6e4;
    put($('.rv-time'), pos >= total ? 'All done.' : about(go).replace('about', 'About').replace('under', 'Under') + (pos > 0 ? ', so a finish around ' + new Date(Math.round((Date.now() + watch * HOUR) / q) * q).toLocaleTimeString([], { hour: 'numeric', minute: '2-digit' }) : ' of racing'));
    const rest = $('.rv-break'); if (rest) { const Q = all('.rv-quiet i').map(i => [+i.dataset.a, +i.dataset.b]), w = Q.find(x => x[1] > pos + 1);
      put(rest, !w ? 'Stay close. No long lull left on this course.' : pos >= w[0] ? 'Likely quiet now, for ' + about(until(w[1])) + '.' : 'Likely quiet in ' + about(until(w[0])) + ', for ' + about(toHours(w[1]) - toHours(w[0])) + '.'); }
    const p = Math.round((pace - 1) * 100); put($('.rv-adj'), p ? 'Running ' + Math.abs(p) + '% ' + (p > 0 ? 'faster' : 'slower') + ' than that, from the numbers you typed.' : '');
  }
  const go = (k, from) => { ridden = Math.min(total, Math.max(0, Math.round(k * 10) / 10)); pos = ridden; show(from); };
  function tick() {
    const now = Date.now(), dt = Math.max(0, now - last) / HOUR * rate; last = now; if (!playing) return;
    clock += dt; if (rate > 2) typed = null; pos = toKm(toHours(pos) + dt * pace); if (pos > total - .02) pos = total;
    const r = Math.round(pos * 10) / 10; if (r !== ridden || pos === total) { ridden = r; show('tick'); } else words();
    if (pos === total) { playing = false; play(false); } else if (now - saved > 2e4) keep();
  }
  function play(on) { if (on && pos >= total) go(0); tick(); playing = on; last = Date.now(); clearInterval(timer); if (on) timer = setInterval(tick, 500); btn.textContent = on ? '❚❚ Pause' : '▶ Play'; btn.setAttribute('aria-pressed', on); say.setAttribute('aria-live', on ? 'off' : 'polite'); words(); keep(); }
  // Two typed numbers with time played between them show the real pace. A jump too big for a pace change is a skip in the recording.
  function typedNow() { tick(); const h = toHours(pos), dt = typed ? clock - typed.clock : 0; if (dt >= 1 / 15) { const p = (h - typed.h) / dt; if (p > .65 && p < 1.5) pace = p; } typed = { h, clock }; show(); keep(); }
  btn.addEventListener('click', () => play(!playing));
  pick.addEventListener('change', () => { tick(); rate = +pick.value; words(); keep(); });
  document.addEventListener('visibilitychange', () => { tick(); keep(); });
  addEventListener('pageshow', tick); addEventListener('pagehide', keep);
  range.addEventListener('pointerdown', () => { held = true; }); for (const e of ['pointerup', 'pointercancel']) addEventListener(e, () => { held = false; });
  range.addEventListener('change', keep);
  range.addEventListener('input', () => go(+range.value, range));
  num.addEventListener('input', () => { const v = parseFloat(String(num.value).replace(',', '.')); if (Number.isFinite(v)) go(total - v, num); });
  num.addEventListener('change', () => { typedNow(); num.blur(); });
  num.addEventListener('focus', () => num.select());
  all('[data-step]').forEach(b => b.addEventListener('click', () => go(ridden + +b.dataset.step)));
  $('.rv-slider').hidden = false;
  const was = history.state && history.state.ride;
  if (was && Date.now() - was.last < 12 * HOUR) { ({ pos, rate, pace, clock, typed, last } = was); pick.value = rate; ridden = Math.round(pos * 10) / 10; if (was.playing) { playing = true; play(true); } }
  show();

  // Turning the ribbon. The built page holds it as a picture; the first turn swaps in a canvas of the same size
  // and looks, which redraws in a few milliseconds from the numbers the slider already uses.
  const pad = $('.rv-spin'), turn = $('.rv-turn'); if (!pad || !D) return;
  const home = +root.dataset.az, still = matchMedia('(prefers-reduced-motion: reduce)'), r = { km: D[0], ll: D[1].map((x, i) => [x, D[2][i]]), z: D[3], marks: JSON.parse(root.dataset.climbs).map(([km, name, short]) => ({ t: 'climb', km, name, short })) };
  let lib = null, RV = null, az = home, goal = null, speed = 0, grab = null, raf = 0, then = 0, slow = 0, soft = false, ink = null; const sets = {};
  const load = () => lib = lib || import(new URL(root.dataset.lib, location.href).href).then(m => RV = m).catch(e => { lib = null; throw e; });
  const colors = () => { const c = getComputedStyle(root), v = n => c.getPropertyValue(n).trim(); return { ink: v('--ink'), ink2: v('--ink2'), red: v('--red'), road: v('--road'), edge: v('--edge'), halo: v('--halo') }; };
  const label = () => { const d = Math.round(((az - home) % 360 + 360) % 360); pad.setAttribute('aria-valuenow', d); pad.setAttribute('aria-valuetext', d ? 'Turned ' + d + ' degrees' : 'Opening angle'); };
  function current() { // the box on show, phone or desktop size, with its canvas
    const small = $('.rv-s', pad), box = small.offsetWidth ? small : $('.rv-l', pad), W = box === small ? 360 : 820, w = box.offsetWidth; if (!w) return null;
    const c = sets[W] || (sets[W] = { m: RV.ribbonModel(r, W), cv: document.createElement('canvas') });
    if (!c.ctx) { c.ctx = c.cv.getContext('2d'); c.cv.setAttribute('role', 'img'); c.cv.setAttribute('aria-label', $('svg', box).getAttribute('aria-label')); }
    const f = w * Math.min(2, devicePixelRatio || 1) * (soft && (grab || speed || goal != null) ? .6 : 1) / W, X = Math.round(W * f), Y = Math.round(c.m.H * f);
    if (c.cv.width !== X || c.cv.height !== Y) { c.cv.width = X; c.cv.height = Y; c.cv.style.aspectRatio = W + ' / ' + c.m.H; } c.w = w;
    c.ctx.setTransform(X / W, 0, 0, Y / c.m.H, 0, 0); if (!c.cv.parentNode) c.fresh = box; return c;
  }
  const perPx = c => 180 / Math.PI / (c.m.sc * c.m.rad * c.w / c.m.W); // the front of the ribbon keeps up with the finger
  function frame(now) {
    raf = 0; const gap = then ? now - then : 16, dt = Math.min(64, gap); then = now; let more = false;
    if (goal != null) { const d = goal - az; if (Math.abs(d) < .15 || still.matches) { az = goal; goal = null; } else { az += d * (1 - Math.exp(-dt / 70)); more = true; } }
    else if (!grab && speed) { az += speed * dt; speed *= Math.exp(-dt / 320); if (Math.abs(speed) < .006) speed = 0; else more = true; }
    if (more || grab) { slow = slow * .9 + gap * .1; if (slow > 26 && !soft) soft = true; } // a struggling phone turns at a lower resolution and sharpens at rest
    const c = current(); if (!c) { then = 0; return; } ink = ink || colors();
    RV.ribbonPaint(c.ctx, c.m, az, { ...ink, k: ridden > 0 ? here() : null, fade: !lap });
    if (c.fresh) { c.fresh.replaceChildren(c.cv); c.fresh = null; }
    if (more) ask(); else { then = 0; slow = 0; label(); }
  }
  function ask() { if (!raf && RV && spin.live) raf = requestAnimationFrame(frame); }
  const begin = f => load().then(() => { spin.live = true; f && f(); ask(); }).catch(() => { turn.hidden = true; pad.classList.remove('on'); });
  spin = { ask, live: false };
  pad.addEventListener('pointerdown', e => { if (e.button) return; try { pad.setPointerCapture(e.pointerId); } catch { /* gone already */ } grab = { id: e.pointerId, x: e.clientX, az: null, to: e.clientX, log: [[e.timeStamp, e.clientX]] }; goal = null; speed = 0; pad.classList.add('held');
    begin(() => { if (grab) { grab.az = az; move(); } }); });
  function move() { if (!grab || grab.az == null) return; const c = current(); if (!c) return; az = grab.az + (grab.to - grab.x) * (grab.per = perPx(c)); ask(); }
  pad.addEventListener('pointermove', e => { if (!grab || e.pointerId !== grab.id) return; grab.to = e.clientX; grab.log.push([e.timeStamp, e.clientX]); if (grab.log.length > 8) grab.log.shift(); move(); });
  const drop = e => { if (!grab || e.pointerId !== grab.id) return; const g = grab, last = g.log.filter(q => e.timeStamp - q[0] < 90); grab = null; pad.classList.remove('held');
    if (e.type === 'pointerup' && last.length > 1 && g.per && !still.matches) { const a = last[0], b = last[last.length - 1], t = b[0] - a[0]; speed = t > 8 ? Math.max(-.5, Math.min(.5, (b[1] - a[1]) / t * g.per)) : 0; } ask(); };
  for (const t of ['pointerup', 'pointercancel', 'lostpointercapture']) pad.addEventListener(t, drop);
  const turnBy = d => begin(() => { speed = 0; goal = (goal ?? az) + d; });
  pad.addEventListener('keydown', e => { const d = { ArrowLeft: -8, ArrowRight: 8 }[e.key]; if (d) { e.preventDefault(); turnBy(d); } else if (e.key === 'Home') { e.preventDefault(); begin(() => { speed = 0; goal = az + ((home - az) % 360 + 540) % 360 - 180; }); } });
  turn.addEventListener('click', e => { const b = e.target.closest('[data-turn]'); if (b) turnBy(+b.dataset.turn); });
  new MutationObserver(() => { ink = null; ask(); }).observe(document.documentElement, { attributes: true, attributeFilter: ['data-theme'] });
  addEventListener('resize', ask);
  for (const [k, v] of Object.entries({ tabindex: 0, role: 'slider', 'aria-label': 'Turn the ribbon, with the left and right arrow keys', 'aria-valuemin': 0, 'aria-valuemax': 359 })) pad.setAttribute(k, v);
  pad.classList.add('on'); turn.hidden = false; label();
  // fetch the drawing code before it is needed: now if the ribbon is open, else when its tab is picked
  const ready = () => { if ($('#rv-ribbon').checked) { load().catch(() => {}); ask(); } }; all('.rv-pick').forEach(i => i.addEventListener('change', ready)); ('requestIdleCallback' in window ? requestIdleCallback : setTimeout)(ready);
}
