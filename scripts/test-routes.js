#!/usr/bin/env node
/**
 * Route files and the drawings made from them (data/routes/*.json, docs/route-views.md).
 *
 *   node scripts/test-routes.js
 *
 * Checks that each file belongs to a race or stage of this season, covers the distance the
 * calendar publishes, and draws without gaps in the numbers, and that the "km left" marker
 * lands on the drawn start and finish in every view (the data-p formula in lib/route-views.js).
 */
import fs from 'fs';
import season from '../lib/season.js';
import * as RV from '../lib/route-views.js';
import { FLAT_KMH, ridePace, quietStretches } from '../lib/ride-pace.js';
import { hasRoutes, renderRouteSection, defaultView } from '../lib/race-routes.js';

if (!hasRoutes || !fs.existsSync(season.dataPath('routes'))) { console.log(`✓ routes: season ${season.year} has none`); process.exit(0); }
const data = JSON.parse(fs.readFileSync(season.dataPath('race-data.json'), 'utf8'));
const races = new Map(data.races.map(r => [r.id, r]));
const bad = [], dir = season.dataPath('routes');
const files = fs.readdirSync(dir).filter(f => f.endsWith('.json'));
const near = (a, b, tol) => Math.abs(a - b) <= tol;

for (const f of files) {
  const r = JSON.parse(fs.readFileSync(season.dataPath('routes', f), 'utf8'));
  const no = (ok, why) => { if (!ok) bad.push(`${f}: ${why}`); };
  no(f === `${r.id}.json`, `id is ${r.id}`);
  for (const id of [r.id, ...(r.sameCourse || [])]) {
    const m = id.match(/^(.*?)(?:-stage-(\d+))?$/), race = races.get(m[1]), stage = m[2] && race?.stages?.find(s => s.stageNumber === +m[2]);
    no(race && (!m[2] || stage), `${id} is not a race or stage of ${season.year}`);
    const d = parseFloat((m[2] ? stage : race)?.distance);
    no(near(d, r.publishedKm, .05), `${id} is ${d} km in the calendar, ${r.publishedKm} km here`);
    const html = renderRouteSection({ raceId: m[1], stageNumber: m[2] ? +m[2] : null, title: id, terrain: race?.terrain, eyebrow: '' });
    no(!/NaN|undefined|Infinity/.test(html.replace(/<script>[\s\S]*<\/script>/, '')), `${id} renders a broken number`);
    no(html.includes(`value="${defaultView(r, { terrain: race?.terrain })}" checked`), `${id} opens on no view`);
  }
  no(['full', 'approx', 'order'].includes(r.level) && r.note, 'level or note missing');
  if (r.level === 'order') {
    no(r.places[0].km === 0 && near(r.places.at(-1).km, r.publishedKm, .05), 'places do not run from start to finish');
    no(r.places.every((p, i) => !i || p.km > r.places[i - 1].km), 'places out of order');
    continue;
  }
  const n = r.km.length, last = r.lapKm || r.publishedKm;
  no(n > 50 && r.ll.length === n && r.z.length === n, 'km, ll and z differ in length');
  no(r.km[0] === 0 && near(r.km[n - 1], last, .02), `line ends at ${r.km[n - 1]} km, not ${last}`);
  no(r.km.every((k, i) => !i || k >= r.km[i - 1]), 'km runs backwards');
  no(near(r.builtKm, r.publishedKm, r.publishedKm * (r.lapKm ? .01 : r.level === 'full' ? .006 : .02)), `rebuilt ${r.builtKm} km against ${r.publishedKm}`);
  if (r.lapKm) no(near(r.lapKm * r.laps, r.publishedKm, .05), 'laps do not add up');
  no(r.marks.every(m => m.km >= 0 && m.km <= last + .01), 'a climb or sprint lies outside the course');
  // nearby places: on the course, short, credited, and nothing about racing
  for (const l of r.landmarks || []) {
    no(l.name && l.text && l.text.length <= 130, `nearby place ${l.name} needs a name and a text of 130 characters or fewer`);
    no(/^https:\/\/en\.wikipedia\.org\/wiki\/[^?#\s]+$/.test(l.url), `nearby place ${l.name} has an unexpected link`);
    no(l.at.length && l.at.every(k => k >= 0 && k <= last + .01), `nearby place ${l.name} lies outside the course`);
    no(!/cycl|\btour\b|vuelta|giro|trofeo|race winner|\bstage\b/i.test(l.text + l.url), `nearby place ${l.name} mentions racing`);
  }
  // the play button's estimate: always forward, and an average a real race could ride
  const hours = ridePace(r.km, r.z, FLAT_KMH.men), avg = last / hours[n - 1];
  no(hours.every((h, i) => !i || h >= hours[i - 1]) && avg > 30 && avg < 46, `estimated average speed is ${avg.toFixed(1)} km/h`);
  for (const [a, b] of quietStretches(r)) {
    no(a >= 12 && b - a >= 10 && b <= r.publishedKm * .75 + .1, `quiet stretch ${a} to ${b} km is out of bounds`);
    no(!r.marks.some(m => m.km > a && m.km < b), `a climb or sprint falls in the quiet stretch ${a} to ${b} km`);
  }
  for (const v of ['map', 'side', 'ribbon']) for (const W of [360, 820]) {
    const svg = RV[v](r, { W }), p = svg.match(/data-p="([^"]+)"/)[1].split(',').map(Number);
    const at = i => [p[0] + p[1] * r.ll[i][0] + p[2] * r.ll[i][1] + p[3] * r.km[i], p[4] + p[5] * r.ll[i][0] + p[6] * r.ll[i][1] + p[7] * r.z[i]];
    const nums = [...svg.matchAll(/[ML]([\d.-]+) ([\d.-]+)/g)].map(m => [+m[1], +m[2]]);
    for (const i of [0, n >> 1, n - 1]) { const [x, y] = at(i); no(nums.some(q => near(q[0], x, .25) && near(q[1], y, .25)), `${v} ${W}: the marker misses the line at ${r.km[i]} km`); }
  }
  // the canvas that turns: at any angle the marker sits where the same affine map puts it, inside the picture
  const ctx = new Proxy({}, { get: (t, k) => t[k] ?? (() => {}), set: (t, k, v) => ((t[k] = v), true) });
  for (const W of [360, 820]) { const m = RV.ribbonModel(r, W); for (const az of [0, 77, 190, 301]) for (const i of [0, n >> 1, n - 1]) {
    const p = RV.ribbonMap(m, az), q = RV.ribbonPaint(ctx, m, az, { k: r.km[i], fade: true }), x = p[0] + p[1] * r.ll[i][0] + p[2] * r.ll[i][1], y = p[4] + p[5] * r.ll[i][0] + p[6] * r.ll[i][1] + p[7] * r.z[i];
    no(near(q[0], x, .6) && near(q[1], y, .6), `turned to ${az} degrees, the marker misses the ribbon at ${r.km[i]} km`); no(q[0] >= 0 && q[0] <= W && q[1] >= 50 && q[1] <= m.H, `turned to ${az} degrees, the ribbon leaves the picture`); } }
}
const tables = JSON.parse(fs.readFileSync(season.dataPath('local-tables.json'), 'utf8')).tables;
for (const [id, t] of Object.entries(tables)) {
  const m = id.match(/^(.*?)(?:-stage-(\d+))?$/), race = races.get(m[1]);
  if (!race || (m[2] && !race.stages?.some(s => s.stageNumber === +m[2]))) bad.push(`local table: ${id} is not a race or stage of ${season.year}`);
  if (!t.text || t.text.length > 140 || !t.link || !/^https:\/\/en\.wikipedia\.org\/wiki\/[^?#\s]+$/.test(t.url)) bad.push(`local table: ${id} needs a short text and a source`);
}
if (bad.length) { console.error(`✗ routes: ${bad.length} problem(s)\n  ${bad.join('\n  ')}`); process.exit(1); }
console.log(`✓ routes: ${files.length} files, every view drawn at both sizes`);
