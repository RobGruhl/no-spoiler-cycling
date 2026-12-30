#!/usr/bin/env node

/**
 * THE populate entry point: rebuild `topRiders` (race start lists) in
 * race-data.json from the rider tables — every table, in one run, in a fixed
 * order, and without one pass deleting another's rows:
 *
 *   1. data/riders.json + data/outsiders.json   → men's road races
 *   2. data/riders-women.json                   → women's road races
 *   3. data/riders-cyclocross-men.json          → men's cyclocross races
 *      data/riders-cyclocross-women.json        → women's cyclocross races
 *
 * Usage:
 *   node populate-race-riders.js                    everything (the normal run)
 *   node populate-race-riders.js --scope women      one scope: men | women | cyclocross
 *   node populate-race-riders.js --dry-run          report only, write nothing
 *   node populate-race-riders.js --force            allow a scope to lose ALL its upcoming start lists
 *
 * Each race belongs to exactly one scope (its discipline + gender); a scope
 * rewrites only its own upcoming races and leaves past races alone. Races no
 * table owns (gravel, mixed relays) are never touched — except that an EMPTY
 * `topRiders` array is deleted wherever it is found (no start list = no key,
 * never `[]`). The logic lives in
 * lib/rider-utils.js populateRaceRiders(); slug → race matching in
 * lib/race-slug-map.js.
 */

import season from './lib/season.js';
import { loadRaceData, saveRaceData, populateRaceRidersWithReport } from './lib/rider-utils.js';

const args = process.argv.slice(2);
const DRY = args.includes('--dry-run');
const scopeIdx = args.indexOf('--scope');
const scope = scopeIdx !== -1 ? args[scopeIdx + 1] : 'all';

if (args.includes('--help')) {
  console.log('Usage: node populate-race-riders.js [--scope all|men|women|cyclocross] [--dry-run] [--force]');
  process.exit(0);
}

// Refuse a frozen archive up front, before any work is done.
if (!DRY) season.assertWritable('populate-race-riders.js');

const raceData = loadRaceData();
const before = JSON.stringify(raceData.races.map(r => r.topRiders || null));
const { report } = populateRaceRidersWithReport({ raceData, scope, allowWipe: args.includes('--force') });
const changed = JSON.stringify(raceData.races.map(r => r.topRiders || null)) !== before;

if (report.scopes.every(s => s.riders === 0)) {
  console.log('\n❌ No riders found in the rider tables — nothing written');
  process.exit(1);
}

if (DRY) {
  console.log(`\n(dry run — ${changed ? 'start lists WOULD change' : 'no change'}; nothing written)`);
} else if (!changed) {
  console.log('\n✅ Start lists already up to date — race-data.json not rewritten');
} else {
  saveRaceData(raceData);
  console.log('\n✅ Done!');
}

// A refused scope (it would have lost every upcoming start list) is an error
// for the caller, even though the other scopes were written.
if (report.refused.length) {
  console.error(`\n${report.refused.length} scope(s) refused: ${report.refused.join(', ')} — see above`);
  process.exit(1);
}
