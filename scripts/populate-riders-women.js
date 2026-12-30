#!/usr/bin/env node

/**
 * Populate WOMEN'S ROAD races with their participating top riders
 * (data/riders-women.json → topRiders on women's road races in race-data.json).
 *
 * This is the women-only slice of the one populate path; the normal run is
 * `node populate-race-riders.js`, which does men, women and cyclocross together.
 * Running this alone is safe: it rewrites only upcoming women's road races and
 * cannot remove a men's or a cyclocross start list.
 *
 *   node scripts/populate-riders-women.js [--dry-run] [--force]
 *
 * Logic: lib/rider-utils.js populateRaceRiders({ scope: 'women' }).
 * PCS slug → site race: lib/race-slug-map.js (PCS_TO_SITE.women) — the mapping
 * a PCS refresh of the women's file goes through; add new pairs there.
 */

import season from '../lib/season.js';
import { loadRaceData, saveRaceData, populateRaceRidersWithReport } from '../lib/rider-utils.js';

const DRY = process.argv.includes('--dry-run');

// Refuse a frozen archive up front, before any work is done.
if (!DRY) season.assertWritable('scripts/populate-riders-women.js');

const raceData = loadRaceData();
const before = JSON.stringify(raceData.races.map(r => r.topRiders || null));
const { report } = populateRaceRidersWithReport({ raceData, scope: 'women', allowWipe: process.argv.includes('--force') });
const changed = JSON.stringify(raceData.races.map(r => r.topRiders || null)) !== before;

if (report.scopes.every(s => s.riders === 0)) {
  console.log('\nNo riders found in riders-women.json — nothing written');
  process.exit(1);
}

if (DRY) {
  console.log(`\n(dry run — ${changed ? 'start lists WOULD change' : 'no change'}; nothing written)`);
} else if (!changed) {
  console.log('\nStart lists already up to date — race-data.json not rewritten');
} else {
  saveRaceData(raceData);
  console.log('\nDone!');
}

// A refused scope (it would have lost every upcoming start list) is an error
// for the caller, even though the other scopes were written.
if (report.refused.length) {
  console.error(`\n${report.refused.length} scope(s) refused: ${report.refused.join(', ')} — see above`);
  process.exit(1);
}
