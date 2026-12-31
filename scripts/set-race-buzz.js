#!/usr/bin/env node
/**
 * Write the "News and speculation" box (race.buzz) of upcoming races.
 *
 *   node scripts/set-race-buzz.js --file boxes.json [--dry-run]
 *   node scripts/set-race-buzz.js --clear <race-id>
 *
 * boxes.json: { "<race-id>": [ { kind, date, text, publisher, url }, ... ], ... }
 * An entry replaces that race's whole box. All entries are checked first and one
 * bad item refuses the file: nothing is written. Rules: docs/race-content-rules.md, "buzz".
 * Afterwards rebuild each page: node generate-race-details.js --race <race-id>
 */
import fs from 'fs';
import season from '../lib/season.js';
import { buzzWriteProblems } from '../lib/race-buzz.js';

const args = process.argv.slice(2);
const opt = name => (args.includes(name) ? args[args.indexOf(name) + 1] : null);
const file = opt('--file'), clear = opt('--clear'), dryRun = args.includes('--dry-run');
if (!file === !clear) { console.error('Usage: node scripts/set-race-buzz.js --file boxes.json [--dry-run] | --clear <race-id>'); process.exit(1); }
if (!dryRun) season.assertWritable('scripts/set-race-buzz.js');

const dataPath = season.dataPath('race-data.json');
const data = JSON.parse(fs.readFileSync(dataPath, 'utf8'));
const byId = new Map(data.races.map(r => [r.id, r]));
const now = new Date(), problems = [], touched = [];

if (clear) {
  const race = byId.get(clear);
  if (!race) problems.push(`${clear}: no such race`);
  else { delete race.buzz; touched.push(clear); }
} else {
  for (const [id, items] of Object.entries(JSON.parse(fs.readFileSync(file, 'utf8')))) {
    const race = byId.get(id);
    if (!race) { problems.push(`${id}: no such race`); continue; }
    const sorted = Array.isArray(items) ? [...items].sort((a, b) => String(b?.date).localeCompare(String(a?.date))) : items;
    race.buzz = { lastUpdated: now.toISOString().slice(0, 10), items: sorted };
    problems.push(...buzzWriteProblems(race, now).map(p => `${id}: ${p}`));
    touched.push(id);
  }
}
if (problems.length) { console.error(`REFUSED, nothing written:\n  ${problems.join('\n  ')}`); process.exit(2); }
if (!dryRun) fs.writeFileSync(dataPath, JSON.stringify(data, null, 2));
console.log(`${dryRun ? 'OK (dry run)' : 'Wrote'} ${touched.length} box(es):\n${touched.join('\n')}`);
