#!/usr/bin/env node
/**
 * Home page terrain tiles (lib/race-terrain.js, data/climbing.json, docs/home-terrain.md).
 *
 *   node scripts/test-home-terrain.js             check
 *   node scripts/test-home-terrain.js --missing   also list upcoming races that go by a label only
 *
 * Every race with a terrain tag gets a tile, every climbing total belongs to a race or stage of
 * this season and fits its published distance, and a tile is gray exactly when no figure backs it.
 */
import fs from 'fs';
import season from '../lib/season.js';
import { hasTiles, raceTerrain, CLIMBING, KINDS } from '../lib/race-terrain.js';

if (!hasTiles) { console.log(`✓ home terrain: season ${season.year} has none`); process.exit(0); }
const { races } = JSON.parse(fs.readFileSync(season.dataPath('race-data.json'), 'utf8'));
const byId = new Map(races.map(r => [r.id, r])), bad = [], no = (ok, why) => { if (!ok) bad.push(why); };
const known = new Set(KINDS.map(k => k[0])), tally = {}, label = [];
const rate = (m, km, who) => { const v = m / km; no(Number.isInteger(m) && v >= 1 && v <= 45, `${who}: ${m} m over ${km} km is ${v.toFixed(1)} m per km`); };

for (const r of races) {
  const t = raceTerrain(r), tagged = (r.terrain || []).length > 0;
  no(!/NaN|undefined|Infinity/.test(t.svg + t.text), `${r.id}: a broken number`);
  no(t.text || t.svg, `${r.id}: an empty row`);
  no(!tagged || t.svg, `${r.id}: has terrain tags but no drawing`);
  no(t.keys.every(k => known.has(k)), `${r.id}: unknown filter key in ${t.keys}`);
  if (r.raceFormat !== 'stage-race' && r.discipline !== 'cyclocross') no(!/m per km/.test(t.text) || !t.svg.includes('class="la"'), `${r.id}: has a climbing figure but a gray tile`);
  if (r.stages?.length > 1) no([...t.svg.matchAll(/×(\d+)/g)].reduce((a, m) => a + +m[1], 0) === r.stages.filter(s => s.stageType !== 'rest-day').length, `${r.id}: tile counts do not add up to its stages`);
  tally[t.source] = (tally[t.source] || 0) + 1;
  if (t.source === 'label' && r.discipline !== 'cyclocross' && r.raceDate >= season.today()) label.push(`${r.raceDate}  ${'★'.repeat(r.rating || 0).padEnd(5)}  ${r.id}`);
}
for (const [id, c] of Object.entries(CLIMBING.races)) {
  const r = byId.get(id); no(r, `climbing.json: ${id} is not a race of ${season.year}`); rate(c.climbM, c.km, id);
  const km = parseFloat(r?.distance); no(!km || c.usual || Math.abs(km - c.km) <= 1, `climbing.json: ${id} is ${km} km in the calendar, ${c.km} km here`);
}
for (const [id, list] of Object.entries(CLIMBING.stages)) for (const [n, m] of Object.entries(list)) {
  const s = byId.get(id)?.stages?.find(s => s.stageNumber === +n); no(s, `climbing.json: ${id} has no stage ${n}`);
  if (s) { no(parseFloat(s.distance), `climbing.json: ${id} stage ${n} has no distance`); rate(m, parseFloat(s.distance), `${id} stage ${n}`); }
}
if (process.argv.includes('--missing')) console.log(`Label only, upcoming (${label.length}):\n  ${label.join('\n  ')}`);
if (bad.length) { console.error(`✗ home terrain: ${bad.length} problem(s)\n  ${bad.join('\n  ')}`); process.exit(1); }
console.log(`✓ home terrain: ${races.length} races — ${['course', 'total', 'label', 'none'].map(k => `${k} ${tally[k] || 0}`).join(', ')}`);
