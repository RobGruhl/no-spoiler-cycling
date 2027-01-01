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
import season from './season.js';
import * as RV from './route-views.js';

const ROUTES_DIR = season.dataPath('routes');
export const hasRoutes = season.year >= 2027;

const esc = s => String(s ?? '').replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');
const km1 = n => (Math.round(n * 10) / 10).toFixed(1);

const index = new Map();
if (hasRoutes && fs.existsSync(ROUTES_DIR)) for (const f of fs.readdirSync(ROUTES_DIR).filter(n => n.endsWith('.json')).sort()) {
  const r = JSON.parse(fs.readFileSync(season.dataPath('routes', f), 'utf8'));
  for (const id of [r.id, ...(r.sameCourse || [])]) index.set(id, { route: r, file: f });
}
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
  else for (const m of r.marks) pts.push({ t: m.t, name: m.name, km: m.km, cat: m.cat });
  return pts.map(m => {
    const left = (r.lapKm || total) - m.km, kind = m.t === 'climb' ? (m.cat ? `cat ${m.cat}` : 'climb') : 'sprint';
    return `<li data-at="${m.km}" class="${m.t}"><b>${esc(m.name)}</b><span class="rv-kind">${kind}</span><span class="rv-at mono">${left < .05 ? 'finish' : `${m.about ? '~' : ''}${km1(left)} km ${r.lapKm ? 'from lap end' : 'left'}`}</span></li>`;
  }).join('');
}

const num = n => Math.round(n).toLocaleString('en-US');
const sum = r => `<b>${num(r.stats.ascentPublishedM || r.stats.ascentModelM)} m of climbing</b>${r.lapKm ? ` over ${r.laps} laps` : ''}, between ${num(r.stats.minAltM)} and ${num(r.stats.maxAltM)} m above sea level.`;
const SCALE_NOTE = 'Heights and slope colors use one scale all season, so a flat day looks flat next to a mountain stage.';

const CREDIT = 'Roads and water: © <a href="https://www.openstreetmap.org/copyright" target="_blank" rel="noopener">OpenStreetMap contributors</a>, Overture Maps Foundation. Heights: Terrain Tiles on AWS, drawn from Geoscience Australia, EU-DEM, SRTM and other public surveys.';

/**
 * The whole section. A race or stage without a route file says so in one line; a season
 * before route views gets ''.
 */
export function renderRouteSection({ raceId, stageNumber = null, title, stageType, terrain, eyebrow }) {
  const hit = routeEntry(raceId, stageNumber);
  if (!hasRoutes) return '';
  if (!hit) return `<section class="section">
      <div class="eyebrow">${eyebrow}</div>
      <h2>The route</h2>
      <p class="prose">No course map yet. One goes here once the organiser’s route can be checked.</p>
    </section>`;
  const r = { ...hit.route, title }, total = r.publishedKm, on = defaultView(r, { stageType, terrain });
  const order = r.level === 'order', views = order ? [['strip', 'Places']] : VIEWS;
  const draw = v => v === 'strip' ? RV.strip(r, { W: 420 })
    : `<div class="rv-s">${RV[v](r, { W: 360, maxH: 560 })}</div><div class="rv-l">${RV[v](r, { W: 820, maxH: 600 })}</div>`;
  const pts = points(r, total), label = LEVEL[r.level];
  return `<section class="section rv-section">
      <div class="eyebrow">${eyebrow}${label ? ` <span class="placeholder">${label}</span>` : ''}</div>
      <h2>The route</h2>
      <div class="rv" data-total="${total}"${r.lapKm ? ` data-lap="${r.lapKm}" data-laps="${r.laps}"` : ''}${order ? '' : ` data-pts="${packed(r)}" data-file="${season.rootHref(1)}${season.rel(season.dataPath('routes', hit.file))}" data-lib="${season.rootHref(1)}lib/route-views.js" data-az="${RV.bestAngle(r)}"`}>
        ${order ? '' : `<p class="rv-sum">${sum(r)}</p>`}
        ${views.map(([v]) => `<input class="rv-pick" type="radio" name="rv" id="rv-${v}" value="${v}"${v === on ? ' checked' : ''}/>`).join('')}
        ${views.length > 1 ? `<div class="rv-tabs">${views.map(([v, t]) => `<label for="rv-${v}">${t}</label>`).join('')}</div>` : ''}
        <div class="rv-body">
          <div class="rv-stage">
            ${views.map(([v]) => `<div class="rv-view rv-${v}">${draw(v)}${v === 'ribbon' ? `<div class="rv-under">${RV.legend()}<div class="rv-turn" hidden><button type="button" data-turn="-30" aria-label="Turn the ribbon left">↺</button><button type="button" data-turn="30" aria-label="Turn the ribbon right">↻</button></div></div>` : ''}</div>`).join('\n            ')}
          </div>
          <div class="rv-side">
            <div class="rv-slider" hidden>
              <div class="rv-now"><input class="rv-num" type="number" inputmode="decimal" min="0" max="${total}" step="0.1" value="${km1(total)}" aria-label="Kilometers left"/><span class="rv-unit">km left</span></div>
              <input class="rv-range" type="range" min="0" max="${total}" step="0.1" value="0" aria-label="Kilometers left, from the start to the finish"/>
              <div class="rv-row mono"><button type="button" data-step="-1" aria-label="Back 1 kilometer">−1</button><output class="rv-say"></output><button type="button" data-step="1" aria-label="On 1 kilometer">+1</button></div>
            </div>
            ${pts ? `<ol class="rv-pts">${pts}</ol>` : ''}
          </div>
        </div>
        <p class="rv-note">${esc(r.note)}${order ? '' : ` ${SCALE_NOTE} ${CREDIT}`}</p>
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

export const ROUTE_CSS = `
.rv{position:relative;margin-top:14px;--halo:var(--paper);--land:#ebe6db;--sea:#c3d3d6;--road:#cfc7b6;--hill:#b8ae9b;--edge:#14110f;--ink2:var(--ink-3);--red:var(--signal);--done:#a89f90}
[data-theme="dark"] .rv{--land:#1c1916;--sea:#1d343b;--road:#3f3931;--hill:#4a433a;--edge:#f2ede2;--red:#ff5a68;--done:#6d655a}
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
.rv-body{display:grid;grid-template-columns:minmax(0,820px) minmax(260px,1fr);gap:20px 32px;align-items:start}
.rv svg{display:block;width:100%;height:auto}
.rv-strip svg{max-width:420px}
.rv-map svg{border:1px solid var(--rule-soft);margin:0}
.rv-s{display:none}
.rv-under{display:flex;align-items:center;gap:16px;margin-top:8px}
.rv-slope{flex:1;display:grid;grid-template-columns:repeat(9,1fr);max-width:420px;font-size:12px;color:var(--ink-3)}
.rv-slope i{height:9px}.rv-slope span{grid-column:span 3;padding-top:4px}.rv-slope span:nth-of-type(2){text-align:center}.rv-slope span:last-child{text-align:right}
.rv-turn{display:flex;gap:6px}.rv-turn[hidden]{display:none}
.rv button{flex:none;min-width:44px;height:44px;border:1px solid var(--rule);background:var(--paper);color:var(--ink);font:600 15px/1 var(--font-mono);cursor:pointer}
.rv button:hover{background:var(--ink);color:var(--paper)}
.rv-now{display:flex;align-items:baseline;gap:8px}
.rv-num{width:4.1em;border:0;border-bottom:2px solid var(--ink);background:transparent;color:var(--ink);font:800 40px/1.1 var(--font-sans);letter-spacing:-.03em;padding:0;border-radius:0;-moz-appearance:textfield;appearance:textfield}
.rv-num::-webkit-inner-spin-button,.rv-num::-webkit-outer-spin-button{-webkit-appearance:none;margin:0}
.rv-unit{font-family:var(--font-mono);font-size:12px;letter-spacing:.14em;text-transform:uppercase;color:var(--ink-3)}
.rv-range{width:100%;height:44px;margin:6px 0 0;accent-color:var(--signal);touch-action:pan-y}
.rv-row{display:flex;align-items:center;justify-content:space-between;gap:10px;font-size:12px;color:var(--ink-2);text-align:center}
.rv-pts{list-style:none;margin:18px 0 0;padding:0;border-top:1px solid var(--rule)}
.rv-pts li{display:grid;grid-template-columns:minmax(0,1fr) auto;gap:0 12px;padding:9px 0;border-bottom:1px solid var(--rule-soft);font-size:14px}
.rv-pts b{font-weight:600}.rv-pts .climb b::before{content:"▲ ";color:var(--signal);font-size:11px}.rv-pts .sprint b::before{content:"○ ";color:var(--ink-3)}
.rv-at{font-size:12px;text-align:right;grid-row:1;grid-column:2;align-self:center}
.rv-kind{grid-column:1;font-size:12px;color:var(--ink-3)}
.rv-pts li.past{opacity:.42}.rv-pts li.next{background:linear-gradient(90deg,rgba(200,16,46,.09),transparent 70%)}
.rv-note{font-size:12px;line-height:1.5;color:var(--ink-3);max-width:80ch;margin:14px 0 0}.rv-note a{border-bottom:1px solid var(--rule-soft)}
.rv-dot{pointer-events:none}
@media (max-width:1000px){.rv-body{grid-template-columns:minmax(0,1fr)}.rv-side{max-width:820px}}
@media (max-width:640px){.rv-map svg{max-width:none!important}.rv-s{display:block}.rv-l{display:none}.rv-tabs{display:flex}.rv-tabs label{flex:1;text-align:center;padding:14px 4px}}
`;

// Runs inline on the page. Kept dependency-free; lib/route-views.js is fetched only on a turn.
const CLIENT = `(${client.toString()})();`;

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
  let ridden = 0;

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
    const left = total - ridden; if (from !== num) num.value = left.toFixed(1); if (from !== range) range.value = ridden;
    range.setAttribute('aria-valuetext', left.toFixed(1) + ' kilometers left');
    all('svg[data-p],svg[data-s]').forEach(mark);
    const bits = [];
    if (lap) bits.push('Lap ' + Math.min(laps, Math.floor(ridden / (total / laps) + 1e-9) + 1) + ' of ' + laps);
    if (D) { const k = here(), a = Math.max(0, k - .15), b = Math.min(end, k + .15), g = (at(b)[3] - at(a)[3]) / (b - a) / 10; bits.push(Math.round(at(k)[3]) + ' m', Math.abs(g) < 1 ? 'flat' : Math.round(Math.abs(g)) + '% ' + (g > 0 ? 'up' : 'down')); }
    else bits.push(ridden.toFixed(1) + ' km ridden');
    say.textContent = bits.join(' · ');
    let next = false; for (const li of all('.rv-pts li')) { const past = ridden > 0 && +li.dataset.at < (lap ? here() : ridden) - .05; li.classList.toggle('past', past); const n = ridden > 0 && !past && !next; li.classList.toggle('next', n); if (n) next = true; }
  }
  const go = (k, from) => { ridden = Math.min(total, Math.max(0, Math.round(k * 10) / 10)); show(from); };
  range.addEventListener('input', () => go(+range.value, range));
  num.addEventListener('input', () => { const v = parseFloat(String(num.value).replace(',', '.')); if (Number.isFinite(v)) go(total - v, num); });
  num.addEventListener('change', () => show());
  num.addEventListener('focus', () => num.select());
  all('[data-step]').forEach(b => b.addEventListener('click', () => go(ridden + +b.dataset.step)));
  $('.rv-slider').hidden = false; show();

  // turning the ribbon redraws it, so the drawing code and the route file load on the first press
  const turn = $('.rv-turn'); if (!turn) return; let az = +root.dataset.az, got = null; turn.hidden = false;
  turn.addEventListener('click', async e => {
    const b = e.target.closest('[data-turn]'); if (!b) return; az = (az + +b.dataset.turn + 360) % 360; const want = az;
    got = got || Promise.all([import(new URL(root.dataset.lib, location.href).href), fetch(root.dataset.file).then(q => { if (!q.ok) throw 0; return q.json(); })]);
    try { const [RV, r] = await got; if (want !== az) return; r.title = document.title.split(' — ')[0];
      for (const [q, W] of [['.rv-s', 360], ['.rv-l', 820]]) $('.rv-ribbon ' + q).innerHTML = RV.ribbon(r, { W, az }); show(); }
    catch { got = null; turn.hidden = true; }
  });
}
