#!/usr/bin/env node
/**
 * Normalize the rider files of the active season to the house conventions.
 *
 *   node scripts/normalize-riders.js            dry run: report what would change
 *   node scripts/normalize-riders.js --write    apply
 *   node scripts/normalize-riders.js --check    dry run that exits 1 if anything would change
 *
 * Files: data/riders.json, riders-women.json, outsiders.json,
 *        riders-cyclocross-men.json, riders-cyclocross-women.json
 *
 * What it enforces (idempotent — a second run changes nothing):
 *   nationalityCode   the ISO 3166-1 alpha-2 code of `nationality`, from the one
 *                     table in lib/nationality.js. An unknown nationality name
 *                     STOPS the script: add it to that table, never guess.
 *   raceProgram rows  raceSlug → the site slug (or the full race id where the
 *                     year sits mid-id) when the race is on the calendar, through
 *                     lib/race-slug-map.js with the file's peloton. A race the
 *                     calendar does not carry keeps its PCS slug.
 *                     raceClass → the calendar's category for a race on the
 *                     calendar; otherwise PCS's cyclocross codes become the
 *                     site's (CDM → CX.WC, CM → CX.WCh, C1 → CX.C1, C2 → CX.C2).
 *                     raceName → for a cyclocross race on the calendar, the
 *                     calendar's name ("UCI Cyclocross World Cup Zonhoven"), so a
 *                     road rider's programme never shows a bare "UCI World
 *                     Championship" for the cyclocross Worlds.
 *                     (All three rules live in toStoredRow, lib/race-slug-map.js,
 *                     which a PCS refresh goes through too.)
 *   status            'announced' exactly when the programme has rows.
 *
 * Team names are NOT handled here — that is scripts/normalize-team-names.js
 * (the registry in lib/team-names.js). Programme CONTENT (which races are in)
 * is editorial: see THE PROGRAMME RULE at the top of lib/rider-utils.js.
 */

import fs from 'fs';
import season from '../lib/season.js';
import { isoForNationality } from '../lib/nationality.js';
import { buildRaceIndex, toStoredRow } from '../lib/race-slug-map.js';

const WRITE = process.argv.includes('--write');
const CHECK = process.argv.includes('--check');
if (WRITE) season.assertWritable('scripts/normalize-riders.js');

const FILES = [
  { name: 'riders.json', gender: 'men' },
  { name: 'outsiders.json', gender: 'men' },
  { name: 'riders-women.json', gender: 'women' },
  { name: 'riders-cyclocross-men.json', gender: 'men' },
  { name: 'riders-cyclocross-women.json', gender: 'women' },
];

const raceData = JSON.parse(fs.readFileSync(season.dataPath('race-data.json'), 'utf8'));
const index = buildRaceIndex(raceData.races);

let total = 0;
for (const { name, gender } of FILES) {
  const abs = season.dataPath(name);
  if (!fs.existsSync(abs)) continue;
  const data = JSON.parse(fs.readFileSync(abs, 'utf8'));
  const changes = [];
  const note = (rider, what) => changes.push(`${rider.slug || rider.id}: ${what}`);

  for (const rider of data.riders || []) {
    // ---- nationality ----
    if (rider.nationality) {
      const iso = isoForNationality(rider.nationality); // throws on an unknown name
      if (rider.nationalityCode !== iso) {
        note(rider, `nationalityCode ${rider.nationalityCode ?? '(none)'} → ${iso} (${rider.nationality})`);
        rider.nationalityCode = iso;
      }
    }

    // ---- programme rows ----
    const program = rider.raceProgram;
    if (!program || !Array.isArray(program.races)) continue;
    program.races = program.races.map(row => {
      const { row: out } = toStoredRow(row, { gender, index });
      const diffs = ['raceSlug', 'raceClass', 'raceName'].filter(k => (row[k] ?? null) !== (out[k] ?? null));
      if (diffs.length) note(rider, `${row.raceDate} ${diffs.map(k => `${k} ${JSON.stringify(row[k] ?? null)} → ${JSON.stringify(out[k] ?? null)}`).join(', ')}`);
      return out;
    });
    const status = program.races.length ? 'announced' : 'not-announced';
    if (program.status !== status) {
      note(rider, `status ${program.status} → ${status}`);
      program.status = status;
    }
  }

  total += changes.length;
  console.log(`${name}: ${changes.length ? `${changes.length} change(s)` : 'ok'}`);
  for (const c of changes) console.log(`   ${c}`);
  if (WRITE && changes.length) {
    data.lastUpdated = new Date().toISOString();
    fs.writeFileSync(abs, JSON.stringify(data, null, 2));
  }
}

console.log(`\n${WRITE ? 'Applied' : 'Would apply'} ${total} change(s).${!WRITE && total ? ' Run with --write to apply.' : ''}`);
if (CHECK && total) process.exit(1);
