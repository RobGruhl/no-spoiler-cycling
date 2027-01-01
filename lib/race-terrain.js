/**
 * The small profile, caption and filter keys for a race row on the home page.
 *
 * What gets drawn, best source first (docs/home-profiles.md):
 *   real    a course file with heights (data/routes/)
 *   climbs  the published climbs, each in its real place (one-day races)
 *   total   a stand-in shape, as tall as its published climbing total makes it (data/climbing.json)
 *   label   a stand-in shape from the race's terrain tags or the stage's type
 *
 * Real heights use SEASON_SCALE (lib/route-views.js). A stand-in has no heights, so it is as
 * tall as its climbing per km, squared, against the same Galibier stage that sets that scale.
 *
 * Spoiler note: reads the course only, never a result.
 */
import fs from 'fs';
import season from './season.js';
import { routeEntry } from './race-routes.js';
import { SEASON_SCALE } from './route-views.js';

/** Home page profiles began with 2027; an earlier season's page keeps its text codes. */
export const hasProfiles = season.year >= 2027;

const file = season.dataPath('climbing.json');
export const CLIMBING = hasProfiles && fs.existsSync(file) ? JSON.parse(fs.readFileSync(file, 'utf8')) : { races: {}, stages: {} };

const FULL = 56;                                    // px for SEASON_SCALE.fullM
const BODY = 3;                                     // px under the lowest point
const W_ONE = 150, W_MAX = 196;
const TOP_RATE = 5450 / 170.9;                      // m per km, 2026 Tour de France stage 20
/** Climbing per km at which each level starts, and the figure a bare label stands for. */
export const LEVELS = [null, { name: 'Flat', from: 0, mid: 4 }, { name: 'Rolling', from: 7, mid: 9 }, { name: 'Hilly', from: 11, mid: 13 }, { name: 'Very hilly', from: 15, mid: 17 }, { name: 'Extreme', from: 20, mid: 24 }];
export const levelOf = rate => LEVELS.findLastIndex(l => l && rate >= l.from);

/** Filter keys, in toolbar order. */
export const KINDS = [['flat', 'Flat'], ['roll', 'Rolling'], ['hill', 'Hilly'], ['vhill', 'Very hilly'], ['mtn', 'Mountain'], ['up', 'Uphill finish'], ['cob', 'Cobbles'], ['grav', 'Gravel'], ['cx', 'Cyclocross'], ['tt', 'Time trial']];
const KEY = [null, 'flat', 'roll', 'hill', 'vhill', 'vhill'];

const R = n => Math.round(n * 10) / 10;
const num = v => { const m = String(v ?? '').replace(/,/g, '').match(/\d+(\.\d+)?/); return m ? +m[0] : null; };
const px = m => m * FULL / SEASON_SCALE.fullM;
const standIn = rate => Math.max(3, Math.min(FULL, (rate / TOP_RATE) ** 2 * FULL));
const many = (n, w, p = w + 's') => `${n} ${n === 1 ? w : p}`;

// ---------- facts
const isTT = t => t === 'itt' || t === 'ttt' || t === 'prologue';
const routeRate = r => { const m = r?.stats?.ascentPublishedM || r?.stats?.ascentModelM; return m && r.publishedKm ? m / r.publishedKm : null; };

function dayFacts(race, s) {
  const tags = s.terrain || [], route = routeEntry(race.id, s.stageNumber)?.route, d = { route: route?.z ? route : null };
  if (s.stageType === 'rest-day') return { rest: true };
  d.tt = isTT(s.stageType); d.mtn = s.stageType === 'mountain' || s.stageType === 'summit-finish'; d.flat = s.stageType === 'flat';
  d.up = s.stageType === 'summit-finish' || tags.includes('summit-finish');
  const km = num(s.distance), m = CLIMBING.stages[race.id]?.[s.stageNumber];
  d.rate = routeRate(route) ?? (m && km ? m / km : null);
  d.level = d.tt ? null : d.rate != null ? levelOf(d.rate) : d.mtn ? 5 : d.flat ? 1 : 3;
  d.ground = tags.includes('cobbles') ? 'cob' : tags.includes('gravel') ? 'grav' : null;
  d.keys = [d.tt ? 'tt' : d.mtn ? 'mtn' : KEY[d.level], d.up && 'up', d.ground].filter(Boolean);
  return d;
}

function facts(race) {
  const tags = race.terrain || [], has = t => tags.includes(t), cx = race.discipline === 'cyclocross', stage = race.raceFormat === 'stage-race';
  const f = { tags, cx, stage, up: has('summit-finish'), laps: has('circuit'), wind: has('crosswind-risk'), ground: has('cobbles') ? 'cob' : race.discipline === 'gravel' || has('gravel') ? 'grav' : null };
  const keys = new Set([f.up && 'up', has('cobbles') && 'cob', (race.discipline === 'gravel' || has('gravel')) && 'grav', cx && 'cx'].filter(Boolean));
  if (cx) { f.sand = (race.raceDetails?.keySectors || []).some(s => /sand/.test(s.surface || '')); f.keys = [...keys]; return f; }
  if (stage) {
    const listed = race.stages?.length > 1;
    f.days = listed ? race.stages.map(s => dayFacts(race, s))
      : [['flat', 1], ['hilly', 3], ['mountain', 5], ['itt', 0], ['ttt', 0]].filter(([t]) => has(t)).filter(([t]) => t !== 'ttt' || !has('itt'))
        .map(([t, level]) => ({ level, tt: !level, mtn: t === 'mountain', flat: t === 'flat', keys: [level ? (t === 'mountain' ? 'mtn' : KEY[level]) : 'tt'] }));
    f.listed = listed; f.days.forEach(d => d.keys?.forEach(k => keys.add(k)));
  } else {
    const route = routeEntry(race.id)?.route, c = CLIMBING.races[race.id];
    f.route = route?.z ? route : null; f.tt = isTT(race.raceFormat); f.mtn = has('mountain');
    f.rate = routeRate(route) ?? (c ? c.climbM / c.km : null); f.usual = !!c?.usual && !route;
    f.level = f.rate != null ? levelOf(f.rate) : f.mtn ? (has('hilly') ? 4 : 5) : has('hilly') ? (has('flat') ? 2 : 3) : has('flat') ? 1 : null;
    f.km = num(race.distance);
    f.climbs = (race.raceDetails?.keyClimbs || []).filter(k => k.kmFromFinish != null && num(k.kmFromFinish) != null)
      .map(k => { const len = num(k.length), g = num(k.avgGradient); return { left: num(k.kmFromFinish), len, gain: len && g ? len * g * 10 : null }; }).sort((a, b) => b.left - a.left);
    f.sectors = (race.raceDetails?.keySectors || []).filter(k => k.kmFromFinish != null && /cobb|gravel/i.test(k.surface || '')).map(k => ({ left: num(k.kmFromFinish), len: num(k.length) || .5 }));
    if (f.tt) keys.add('tt'); if (f.mtn) keys.add('mtn'); else if (f.level) keys.add(KEY[f.level]);
  }
  f.keys = KINDS.map(k => k[0]).filter(k => keys.has(k));
  return f;
}

// ---------- drawing. Every shape stands on y = 0 and goes up (negative y); svg() sets the box.
const svg = (w, h, s, under = 0) => `<svg class="pf" width="${R(w)}" height="${R(h + under + 1)}" viewBox="0 ${R(-h)} ${R(w)} ${R(h + under + 1)}" aria-hidden="true">${s}</svg>`;
const ground = (k, x0, x1) => { let d = ''; if (k === 'cob') { for (let x = x0; x + 3 <= x1 + .5; x += 4.6) d += `M${R(x)} 3.4h3.2`; return d && `<path class="gk" d="${d}"/>`; } for (let x = x0 + 1.4; x <= x1; x += 4.2) d += `M${R(x)} 3.4h.1`; return d && `<path class="gg" d="${d}"/>`; };
const clock = (x, r, c) => `<circle class="${c}" cx="${R(x)}" cy="${R(-r - 1)}" r="${R(r)}"/>${r > 3.5 ? `<path class="${c} n" d="M${R(x)} ${R(-r * 1.65 - 1)}V${R(-r - 1)}H${R(x + r * .5)}"/>` : ''}`;

/** The real side view, squeezed into w px. Lap races repeat their lap. */
function course(r, x0, w) {
  const lo = Math.min(...r.z), L = r.km.at(-1), n = r.laps && r.lapKm ? r.laps : 1, W = w / n;
  const z = k => { let a = 0, b = r.km.length - 1; while (b - a > 1) { const m = (a + b) >> 1; r.km[m] <= k ? a = m : b = m; } return r.z[a] + (r.z[b] - r.z[a]) * Math.min(1, Math.max(0, (k - r.km[a]) / (r.km[b] - r.km[a] || 1))); };
  const area = (i, a, b) => { const X = k => x0 + W * i + W * k / L, N = Math.max(2, Math.round((b - a) / L * W * .8)); let d = `M${R(X(a))} 0`; for (let j = 0; j <= N; j++) { const k = a + (b - a) * j / N; d += `L${R(X(k))} ${R(-BODY - px(z(k) - lo))}`; } return d + 'V0Z'; };
  let body = '', up = ''; for (let i = 0; i < n; i++) { body += area(i, 0, L); for (const m of r.marks || []) if (m.t === 'climb' && m.from != null) up += area(i, m.from, m.km); }
  return { s: `<path class="re" d="${body}"/>${up && `<path class="cl" d="${up}"/>`}`, h: BODY + px(Math.max(...r.z) - lo) };
}

const SHAPE = [null, [.75, .9, .75, 1, .8, .9], [.35, .8, .45, 1, .5, .75, .4], [.25, .7, .35, 1, .3, .8, .3, .6, .25], [.15, .8, .3, .6, .2, 1, .25, .75, .15], [.1, .55, .35, .85, .25, 1, .3, .7, .1]];
const LAPS = [.25, 1, .25, 1, .25, 1, .25, 1, .25];
const poly = (ys, x0, w, h) => `M${R(x0)} 0${ys.map((y, i) => `L${R(x0 + w * i / (ys.length - 1))} ${R(-y * h)}`).join('')}V0Z`;

function oneDay(f) {
  if (f.cx) return svg(58, 22, `<path class="lp${f.sand ? ' sd' : ''}" d="M10-16C24-22 30-10 44-15S60-14 54-6S34-6 26-1S-2-9 10-16Z"/>`, 1);
  const x0 = f.tt ? 18 : 0, W = f.tt ? 96 : W_ONE, w = W - x0, under = f.ground ? 5 : 0; let s = f.tt ? clock(7, 6, 'to') : '', h = f.tt ? 14 : 3;
  if (f.route) { const c = course(f.route, x0, w); return svg(W, Math.max(h, c.h), s + c.s, under) ; }
  const marks = f.climbs.length || f.sectors.length;
  if (marks) { // known places on the course; without a distance, the start of the line is left open
    const end = f.km || Math.max(...f.climbs.map(c => c.left), ...f.sectors.map(c => c.left)) * 1.18 + 2, X = left => x0 + w * (1 - Math.min(left, end) / end); let tri = '', open = '';
    for (const c of f.climbs) { const t = Math.max(4, c.gain ? px(c.gain) : 4), b = X(c.left), a = Math.max(x0, b - Math.max(4, (c.len || 0) / end * w)), d = `M${R(a)} 0L${R(b)} ${R(-t)}${c.left <= 1 ? 'V0Z' : `L${R(Math.min(W, b + Math.max(3, (b - a) * .7)))} 0Z`}`; c.gain ? tri += d : open += d; h = Math.max(h, t); }
    s += `<path class="ba${f.km ? '' : ' op'}" d="M${x0} 0H${W}"/>${tri && `<path class="cl" d="${tri}"/>`}${open && `<path class="co" d="${open}"/>`}`;
    if (f.sectors.length) s += `<path class="gk" d="${f.sectors.map(c => { const b = X(c.left), q = Math.max(2.4, c.len / end * w); return `M${R(b - q)} 3.4h${R(q)}`; }).join('')}"/>`;
    return svg(W, h + 1, s + (f.ground && !f.sectors.length ? ground(f.ground, x0, W) : ''), f.sectors.length ? 5 : under);
  }
  if (f.level) {
    let ys = f.laps && f.level > 1 ? LAPS : SHAPE[f.level]; if (f.up) ys = [...ys.slice(0, -2).map(y => y * .8), .25, 1];
    const t = standIn(f.rate ?? LEVELS[f.level].mid); s += `<path class="${f.rate != null ? 'to' : 'la'}" d="${poly(ys, x0, w, t)}"/>`; h = Math.max(h, t);
  } else if (!f.tt || f.ground) s += `<path class="ba op" d="M${x0} 0H${W}"/>`;
  return svg(f.tt && !f.level ? 16 : W, h + 1, s + (f.ground ? ground(f.ground, x0, W) : ''), under);
}

function tour(f) {
  const n = f.days.length; if (!n) return '';
  const q = !f.listed ? 24 : n <= 9 ? Math.min(36, W_MAX / n) : Math.min(15, W_MAX / n), gap = q > 20 ? 4 : q > 12 ? 2.2 : 1.4, w = q - gap; let x = .6, s = '', H = 3, under = 0;
  for (const d of f.days) {
    if (d.rest) { x += q * .5; continue; }
    const c = d.rate != null ? 'to' : 'la'; let g, h = d.level ? standIn(d.rate ?? LEVELS[d.level].mid) : 0;
    if (d.route) ({ s: g, h } = course(d.route, x, w));
    else if (d.tt) { const r = Math.min(w / 2, 5.4); g = clock(x + w / 2, r, c); h = r * 2 + 2; }
    else if (d.up) g = `<path class="${c}" d="M${R(x)} 0V${R(-h * .18)}L${R(x + w)} ${R(-h)}V0Z"/>`;
    else if (d.mtn) g = `<path class="${c}" d="M${R(x)} 0L${R(x + w / 2)} ${R(-h)}L${R(x + w)} 0Z"/>`;
    else if (d.flat) g = `<path class="${c}" d="M${R(x)} 0V${R(-h)}H${R(x + w)}V0Z"/>`;
    else g = `<path class="${c}" d="M${R(x)} 0V${R(-h * .45)}Q${R(x + w / 2)} ${R(-h * 1.55)} ${R(x + w)} ${R(-h * .45)}V0Z"/>`;
    if (d.ground) { g += ground(d.ground, x, x + w); under = 5; }
    s += `<g data-k="${d.keys.join(' ')}"><path class="hi" d="M${R(x)} 7h${R(w)}"/>${g}</g>`; H = Math.max(H, h); x += q;
  }
  return svg(x - gap + .6, H + 1, s, Math.max(under, 8));
}

// ---------- words
function caption(f) {
  const out = [], tail = () => { if (f.wind) out.push('crosswinds'); };
  if (f.cx) return f.sand ? 'Lap with sand' : 'Lap';
  if (f.stage) {
    const D = f.days.filter(d => !d.rest), n = k => D.filter(k).length, real = n(d => d.route);
    if (!f.listed) { const w = D.map(d => d.tt ? 'time trial' : d.mtn ? 'mountain' : d.flat ? 'flat' : 'hilly'); if (!w.length) return 'Stages not listed yet'; out.push('Stages not listed yet', w.join(', ')); tail(); return out.join(' · '); }
    const m = n(d => d.mtn), u = n(d => d.up), t = n(d => d.tt), flat = n(d => d.flat);
    if (flat) out.push(`${flat} flat`); if (m) out.push(`${m} mountain`); if (u) out.push(many(u, 'uphill finish', 'uphill finishes')); if (t) out.push(many(t, 'time trial')); if (!flat && !m) out.unshift(`${D.length - t} hilly`); tail();
    if (real) out.push(real === D.length ? 'real profiles' : `${real} of ${D.length} profiles real`); return out.join(' · ');
  }
  if (f.tt) out.push('Time trial');
  if (f.level) out.push((f.rate == null && f.mtn && f.level === 5 ? 'Mountain' : LEVELS[f.level].name)[f.tt ? 'toLowerCase' : 'toString']() + (f.rate != null ? `, ${f.usual ? 'about ' : ''}${f.rate < 10 ? R(f.rate) : Math.round(f.rate)} m per km` : ''));
  if (f.up) out.push('uphill finish'); if (f.laps) out.push('laps'); if (f.ground) out.push(f.ground === 'cob' ? 'cobbles' : 'gravel'); tail();
  if (!f.level && !f.tt) out.push(f.ground ? 'climbing not known' : 'terrain not known'); if (f.route) out.push('real course');
  const s = out.join(' · '); return s[0].toUpperCase() + s.slice(1);
}

/** 'real' | 'climbs' | 'total' | 'label' | 'none': the best source behind a row. */
const source = f => f.route || f.days?.some(d => d.route) ? 'real' : f.climbs?.length || f.sectors?.length ? 'climbs' : f.rate != null || f.days?.some(d => d.rate != null) ? 'total' : f.cx || f.keys.length ? 'label' : 'none';

/** { svg, text, keys, source } for one race of data/race-data.json. */
export function raceTerrain(race) { const f = facts(race); return { svg: f.stage ? tour(f) : oneDay(f), text: caption(f), keys: f.keys, source: source(f) }; }

/** The small picture on a filter button. Not to scale. */
export function kindIcon(k) {
  const L = { flat: [1, 3], roll: [2, 6], hill: [3, 10], vhill: [4, 14] }[k], W = 28;
  const s = L ? `<path class="to" d="${poly(SHAPE[L[0]], 0, W, L[1])}"/>` : k === 'mtn' ? `<path class="to" d="M0 0L8-10L12-6L19-16L28 0Z"/>` : k === 'up' ? `<path class="to" d="M4 0V-3L24-15V0Z"/>` : k === 'cx' ? `<path class="lp" d="M5-10C12-14 16-7 22-10S29-8 26-4S17-4 13-1S-1-6 5-10Z"/>` : k === 'tt' ? clock(14, 6.5, 'to') : `<path class="to" d="${poly(SHAPE[1], 0, W, 4)}"/>${ground(k, 0, W)}`;
  return svg(W, 17, s, 5);
}

/** Samples for the key above the list. */
export const KEY_SAMPLES = [
  [`<path class="re" d="M0 0V-4L6-6L12-4L20-13L25-8L31-16L40-5L46-4V0Z"/><path class="cl" d="M12 0V-4L20-13V0ZM25 0V-8L31-16V0Z"/>`, 'Real course, climbs in red'],
  [`<path class="ba" d="M0 0H46"/><path class="cl" d="M12 0L19-9L24 0ZM31 0L37-12L42 0Z"/>`, 'Real climbs, in place'],
  [`<path class="to" d="${poly(SHAPE[3], 0, 46, 11)}"/>`, 'Stand-in shape, known climbing total'],
  [`<path class="la" d="${poly(SHAPE[3], 0, 46, 11)}"/>`, 'Stand-in shape, from its label only'],
].map(([s, t]) => [svg(46, 17, s), t]);
