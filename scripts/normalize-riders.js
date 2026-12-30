#!/usr/bin/env node
/**
 * Normalize the rider files of the active season to the house conventions.
 *
 *   node scripts/normalize-riders.js            dry run: report what would change
 *   node scripts/normalize-riders.js --write    apply
 *   node scripts/normalize-riders.js --check    dry run that exits 1 if anything would change
 *   (every mode exits 1 when one rider slug carries two different names — see `name`)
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
 *                     raceName → for a race on the calendar, the calendar's
 *                     own name ("Tour Down Under", "UCI Cyclocross World Cup
 *                     Zonhoven" — never PCS's "Santos Tour Down Under ME" or a
 *                     bare "UCI World Championship" for the cyclocross Worlds);
 *                     for a race the calendar does not carry, PCS's name minus
 *                     a trailing " ME" / " WE".
 *                     (All three rules live in toStoredRow, lib/race-slug-map.js,
 *                     which a PCS refresh goes through too.)
 *   status            'announced' exactly when the programme has rows.
 *   name              ONE spelling per rider slug across the five files. A rider
 *                     can sit in a road table and a cyclocross table; the two
 *                     records must name them the same way. Where the spellings
 *                     differ only by diacritics ("BACKSTEDT Zoe" / "BÄCKSTEDT
 *                     Zoe") the accented one is the faithful one and is written
 *                     to every file. Where they differ by more than that, the
 *                     script cannot know which is right: it FLAGS the slug,
 *                     changes nothing for it, and exits 1 (any mode) until a
 *                     human settles it.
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

// A name without its diacritics, for comparing spellings ("BÄCKSTEDT" ≈ "BACKSTEDT").
const fold = name => String(name || '').normalize('NFD').replace(/\p{M}/gu, '').replace(/\s+/g, ' ').trim().toLowerCase();
const accents = name => (String(name || '').normalize('NFD').match(/\p{M}/gu) || []).length;

// ---- load every file first: the name rule looks across them ----
const loaded = [];
for (const { name, gender } of FILES) {
  const abs = season.dataPath(name);
  if (!fs.existsSync(abs)) continue;
  loaded.push({ name, gender, abs, data: JSON.parse(fs.readFileSync(abs, 'utf8')), changes: [] });
}

// ---- per file: nationality, programme rows, status ----
for (const file of loaded) {
  const { gender, data } = file;
  const note = (rider, what) => file.changes.push(`${rider.slug || rider.id}: ${what}`);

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
}

// ---- across files: one slug, one spelling ----
const bySlug = new Map(); // slug → [{ file, rider }]
for (const file of loaded) {
  for (const rider of file.data.riders || []) {
    const slug = rider.slug || rider.id;
    if (!slug) continue;
    if (!bySlug.has(slug)) bySlug.set(slug, []);
    bySlug.get(slug).push({ file, rider });
  }
}
const conflicts = [];
for (const [slug, records] of bySlug) {
  const spellings = [...new Set(records.map(r => r.rider.name))];
  if (spellings.length < 2) continue;
  const where = records.map(r => `${JSON.stringify(r.rider.name)} in ${r.file.name}`).join(', ');
  if (new Set(spellings.map(fold)).size > 1) {
    conflicts.push(`${slug}: ${where} — the spellings differ by more than diacritics; settle it by hand`);
    continue;
  }
  // Same name, with and without its diacritics: the most accented spelling
  // wins (first file in FILES order on a tie).
  const best = spellings.reduce((a, b) => (accents(b) > accents(a) ? b : a));
  for (const { file, rider } of records) {
    if (rider.name === best) continue;
    file.changes.push(`${slug}: name ${JSON.stringify(rider.name)} → ${JSON.stringify(best)} (one slug, two spellings: ${where})`);
    rider.name = best;
  }
}

// ---- report / write ----
let total = 0;
for (const { name, abs, data, changes } of loaded) {
  total += changes.length;
  console.log(`${name}: ${changes.length ? `${changes.length} change(s)` : 'ok'}`);
  for (const c of changes) console.log(`   ${c}`);
  if (WRITE && changes.length) {
    data.lastUpdated = new Date().toISOString();
    fs.writeFileSync(abs, JSON.stringify(data, null, 2));
  }
}

console.log(`\n${WRITE ? 'Applied' : 'Would apply'} ${total} change(s).${!WRITE && total ? ' Run with --write to apply.' : ''}`);
if (conflicts.length) {
  console.error(`\n❌ ${conflicts.length} rider slug(s) spelled two ways across the rider files (not changed):`);
  for (const c of conflicts) console.error(`   ${c}`);
  process.exit(1);
}
if (CHECK && total) process.exit(1);
