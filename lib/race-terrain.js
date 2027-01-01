/**
 * The terrain tiles, caption and filter keys for a race row on the home page.
 *
 * A tile is one square: how much climbing per km (five levels, the same cut-offs all season) and
 * what the riders are on (road, cobbles, gravel, a cyclocross lap). A tour gets one tile per kind of
 * stage, with a count. The level comes from a real climbing figure where there is one: a course file
 * (data/routes/) or data/climbing.json. Otherwise it comes from the race's terrain tags or the
 * stage's type, and the tile is gray. Rules: docs/home-terrain.md.
 *
 * Spoiler note: reads the course only, never a result.
 */
import fs from 'fs';
import season from './season.js';
import { routeEntry } from './race-routes.js';

/** Terrain tiles began with 2027; an earlier season's page keeps its text codes. */
export const hasTiles = season.year >= 2027;

const file = season.dataPath('climbing.json');
export const CLIMBING = hasTiles && fs.existsSync(file) ? JSON.parse(fs.readFileSync(file, 'utf8')) : { races: {}, stages: {} };

/** Climbing per km (m) at which each level starts. */
export const LEVELS = [null, { name: 'Flat', from: 0 }, { name: 'Rolling', from: 7 }, { name: 'Hilly', from: 11 }, { name: 'Very hilly', from: 15 }, { name: 'Extreme', from: 20 }];
export const levelOf = rate => LEVELS.findLastIndex(l => l && rate >= l.from);

/** Filter keys, in toolbar order. */
export const KINDS = [['flat', 'Flat'], ['roll', 'Rolling'], ['hill', 'Hilly'], ['vhill', 'Very hilly'], ['mtn', 'Mountain'], ['up', 'Uphill finish'], ['cob', 'Cobbles'], ['grav', 'Gravel'], ['cx', 'Cyclocross'], ['tt', 'Time trial']];
const KEY = [null, 'flat', 'roll', 'hill', 'vhill', 'vhill'];

const R = n => Math.round(n * 10) / 10;
const num = v => { const m = String(v ?? '').replace(/,/g, '').match(/\d+(\.\d+)?/); return m ? +m[0] : null; };
const many = (n, w, p = w + 's') => `${n} ${n === 1 ? w : p}`;

// ---------- facts
const isTT = t => t === 'itt' || t === 'ttt' || t === 'prologue';
const routeRate = r => { const m = r?.stats?.ascentPublishedM || r?.stats?.ascentModelM; return m && r.publishedKm ? m / r.publishedKm : null; };

function dayFacts(race, s) {
  const tags = s.terrain || [], route = routeEntry(race.id, s.stageNumber)?.route, d = {};
  if (s.stageType === 'rest-day') return { rest: true };
  d.tt = isTT(s.stageType); d.mtn = s.stageType === 'mountain' || s.stageType === 'summit-finish'; d.flat = s.stageType === 'flat';
  d.up = s.stageType === 'summit-finish' || tags.includes('summit-finish');
  const km = num(s.distance), m = CLIMBING.stages[race.id]?.[s.stageNumber];
  d.route = routeRate(route) != null;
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
    f.route = route && routeRate(route) != null; f.tt = isTT(race.raceFormat); f.mtn = has('mountain');
    f.rate = routeRate(route) ?? (c ? c.climbM / c.km : null); f.usual = !!c?.usual && !route;
    f.level = f.rate != null ? levelOf(f.rate) : f.mtn ? (has('hilly') ? 4 : 5) : has('hilly') ? (has('flat') ? 2 : 3) : has('flat') ? 1 : null;
    f.km = num(race.distance);
    if (f.tt) keys.add('tt'); if (f.mtn) keys.add('mtn'); else if (f.level) keys.add(KEY[f.level]);
  }
  f.keys = KINDS.map(k => k[0]).filter(k => keys.has(k));
  return f;
}

// ---------- tiles
const svg = (w, h, s) => `<svg class="pf" width="${w}" height="${h}" viewBox="0 0 ${w} ${h}" aria-hidden="true">${s}</svg>`;
const LINE = [[21, 21], [23, 22, 23, 22], [22, 18, 21, 17, 20], [22, 13, 19, 11, 18], [22, 10, 17, 7, 19], [23, 13, 18, 4, 20]];
const PAT = { cob: 'fk', grav: 'fg', cx: 'fx' }, GROUND = { cob: 'cobbles', grav: 'gravel' };
const CLOCK = '<circle class="cw" cx="15" cy="15" r="9"/><path class="cw" d="M15 9.5V15H19.5"/>', LAP = '<path class="cw" d="M9 6.5h12a4 4 0 0 1 0 8H9a4 4 0 0 1 0-8Z"/>';

/** One square. level 0 = not known; ground = null | cob | grav | cx; gray = going by a label. */
function tile({ level = 0, ground = null, tt = false, gray = false }) {
  const y = LINE[level], d = y.map((v, i) => `${i ? 'L' : 'M'}${R(1.4 + 27.2 * i / (y.length - 1))} ${v}`).join('') + 'V28.6H1.4Z';
  const body = tt ? CLOCK : !level && !ground ? '<path class="cw un" d="M5 21H25"/>' : `<path class="${ground ? PAT[ground] : 'fl'}" d="${d}"/>${ground === 'cx' ? LAP : ''}`;
  return svg(30, 30, `<rect class="bx" x=".7" y=".7" width="28.6" height="28.6"/>${gray ? `<g class="la">${body}</g>` : body}`);
}
const tileOf = d => ({ level: d.tt ? 0 : d.level || 0, ground: d.tt ? null : d.ground || null, tt: !!d.tt, gray: !d.tt && !!d.level && d.rate == null });
const nameOf = t => t.tt ? 'time trial' : [t.level ? LEVELS[t.level].name.toLowerCase() : 'climbing not known', GROUND[t.ground]].filter(Boolean).join(' on ');

/** A tour: one tile per kind of stage, flattest first. Gray if any stage in it goes by its label. */
function tour(f) {
  const kinds = new Map();
  for (const d of f.days) { if (d.rest) continue; const t = tileOf(d), id = [t.tt ? 9 : t.level, t.ground || ''].join(); const k = kinds.get(id) || kinds.set(id, { t, n: 0, keys: new Set() }).get(id); k.n++; k.t.gray ||= t.gray; d.keys.forEach(x => k.keys.add(x)); }
  const list = [...kinds].sort(([a], [b]) => a < b ? -1 : 1).map(([, k]) => k); if (!list.length) return '';
  const html = list.map(k => `<span class="tl" data-k="${[...k.keys].join(' ')}">${tile(k.t)}${f.listed ? `<b>×${k.n}</b>` : ''}</span>`).join('');
  return `<span class="tiles" role="img" aria-label="${list.map(k => (f.listed ? k.n + ' ' : '') + nameOf(k.t)).join(', ')}">${html}</span>`;
}

const oneDay = f => tile(f.cx ? { ground: 'cx' } : tileOf(f));

// ---------- words
function caption(f) {
  const out = [], tail = () => { if (f.wind) out.push('crosswinds'); };
  if (f.cx) return f.sand ? 'Lap with sand' : 'Lap';
  if (f.stage) {
    const D = f.days.filter(d => !d.rest), n = k => D.filter(k).length, up = n(d => d.up);
    if (!f.listed) { const w = D.map(d => d.tt ? 'time trial' : d.mtn ? 'mountain' : d.flat ? 'flat' : 'hilly'); if (!w.length) return 'Stages not listed yet'; out.push('Stages not listed yet', w.join(', ')); tail(); return out.join(' · '); }
    const m = n(d => d.mtn); // the tiles count the rest
    if (m) out.push(`${m} mountain`); if (up) out.push(many(up, 'uphill finish', 'uphill finishes')); tail(); const t = out.join(' · '); return t && t[0].toUpperCase() + t.slice(1);
  }
  if (f.tt) out.push('Time trial');
  if (f.level) out.push((f.rate == null && f.mtn && f.level === 5 ? 'Mountain' : LEVELS[f.level].name)[f.tt ? 'toLowerCase' : 'toString']() + (f.rate != null ? `, ${f.usual ? 'about ' : ''}${f.rate < 10 ? R(f.rate) : Math.round(f.rate)} m per km` : ''));
  if (f.up) out.push('uphill finish'); if (f.laps) out.push('laps'); if (f.ground) out.push(f.ground === 'cob' ? 'cobbles' : 'gravel'); tail();
  if (!f.level && !f.tt) out.push(f.ground ? 'climbing not known' : 'terrain not known');
  const s = out.join(' · '); return s[0].toUpperCase() + s.slice(1);
}

/** Where a row's levels come from: 'course' file | 'total' in climbing.json | 'label' | 'none'. */
const source = f => f.route || f.days?.some(d => d.route) ? 'course' : f.rate != null || f.days?.some(d => d.rate != null) ? 'total' : f.cx || f.keys.length ? 'label' : 'none';

/** { svg, text, keys, source } for one race of data/race-data.json. */
export function raceTerrain(race) { const f = facts(race); return { svg: f.stage ? tour(f) : oneDay(f), text: caption(f), keys: f.keys, source: source(f) }; }

/** The small picture on a filter button. Not to scale; stands on y = 0. */
export function kindIcon(k) {
  const W = 28, poly = (ys, h) => `M0 0${ys.map((y, i) => `L${R(W * i / (ys.length - 1))} ${R(-y * h)}`).join('')}V0Z`, flat = poly([.75, .9, .75, 1, .8, .9], 4);
  const marks = (x, step, d) => { let s = ''; for (; x <= W - 2; x += step) s += `M${R(x)} 3.4${d}`; return s; };
  const s = { flat: `<path class="to" d="${poly([.75, .9, .75, 1, .8, .9], 3)}"/>`, roll: `<path class="to" d="${poly([.35, .8, .45, 1, .5, .75, .4], 6)}"/>`, hill: `<path class="to" d="${poly([.25, .7, .35, 1, .3, .8, .3, .6, .25], 10)}"/>`, vhill: `<path class="to" d="${poly([.15, .8, .3, .6, .2, 1, .25, .75, .15], 14)}"/>`,
    mtn: '<path class="to" d="M0 0L8-10L12-6L19-16L28 0Z"/>', up: '<path class="to" d="M4 0V-3L24-15V0Z"/>', cx: '<path class="lp" d="M5-10C12-14 16-7 22-10S29-8 26-4S17-4 13-1S-1-6 5-10Z"/>', tt: '<circle class="to" cx="14" cy="-7.5" r="6.5"/><path class="to n" d="M14-11.7V-7.5H17.2"/>',
    cob: `<path class="to" d="${flat}"/><path class="gk" d="${marks(0, 4.6, 'h3.2')}"/>`, grav: `<path class="to" d="${flat}"/><path class="gg" d="${marks(1.4, 4.2, 'h.1')}"/>` }[k];
  return `<svg class="pf" width="28" height="23" viewBox="0 -17 28 23" aria-hidden="true">${s}</svg>`;
}

/** Fill patterns for the tiles. They go in the page once, before the first tile. */
export const TILE_DEFS = '<svg class="pf-defs" width="0" height="0" aria-hidden="true"><defs><pattern id="pk" width="6" height="6" patternUnits="userSpaceOnUse"><path class="in" d="M0 .4h5v2.2H0ZM0 3.4h2v2.2H0ZM3 3.4h3v2.2H3Z"/></pattern><pattern id="pg" width="4" height="4" patternUnits="userSpaceOnUse"><circle class="in" cx="1" cy="1" r=".95"/><circle class="in" cx="3" cy="3" r=".95"/></pattern><pattern id="px" width="6" height="4" patternUnits="userSpaceOnUse"><path class="wv" d="M0 2q1.5-2.4 3 0t3 0"/></pattern></defs></svg>';

/** The key above the list. */
export const KEY_SAMPLES = [
  [[1, 2, 3, 4, 5].map(level => tile({ level })).join(''), 'Flat to extreme, by climbing per km'],
  [tile({ level: 3, ground: 'cob' }), 'Cobbles'], [tile({ level: 3, ground: 'grav' }), 'Gravel'],
  [tile({ level: 3, gray: true }), 'Gray: from its label, no climbing figure yet'],
];
