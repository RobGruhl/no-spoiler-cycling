#!/usr/bin/env node

/**
 * Refresh rider race programmes from ProCyclingStats, then rebuild the race
 * start lists.
 *
 *   node scripts/update-rider-programs.js                      men: riders.json + outsiders.json
 *   node scripts/update-rider-programs.js --gender women       riders-women.json
 *   node scripts/update-rider-programs.js --only slug,slug     just these riders
 *   node scripts/update-rider-programs.js --dry-run            scrape + report, write nothing
 *
 * Each call costs one Firecrawl scrape per rider.
 *
 * SAFETY (the reason this script was rewritten): a programme is only ever
 * replaced through mergeRaceProgram() in lib/rider-utils.js, which
 *   - REFUSES to replace a non-empty programme with an empty scrape, and keeps
 *     the stored programme when the scrape fails or the PCS page is no longer in
 *     the expected format (the old parser returned 0 races for every rider after
 *     PCS changed its page, which would have wiped every programme and then
 *     every start list);
 *   - honours the programme rule documented at the top of lib/rider-utils.js
 *     (rows listed in raceProgram.excluded stay out; "announced" rows stay in).
 * And if EVERY rider with a stored programme came back empty or broken, nothing
 * is written at all and the script exits 1 — that is a broken scraper, not
 * news. The count is taken among riders that HAD a stored programme: a rider
 * whose stored programme was already empty is "replaced" by any scrape, even an
 * empty one, and must not mask the failure. (Applies from 3 such riders up, so
 * a one-rider --only run is not held to it.)
 *
 * Start lists are rebuilt for every scope (men, women, cyclocross) in one pass,
 * and only when the rider file was actually written.
 */

import { scrapeRiderProgram, mergeRaceProgram, loadRiders, saveRiders, loadOutsiders, saveOutsiders, populateRaceRiders, loadRaceData, saveRaceData } from '../lib/rider-utils.js';
import { buildRaceIndex } from '../lib/race-slug-map.js';
import season from '../lib/season.js';
import { readFileSync, writeFileSync, existsSync } from 'fs';

const args = process.argv.slice(2);
const DRY = args.includes('--dry-run');
const argVal = name => (args.indexOf(name) !== -1 ? args[args.indexOf(name) + 1] : null);
const gender = argVal('--gender') || 'men';
const only = argVal('--only') ? new Set(argVal('--only').split(',').map(s => s.trim()).filter(Boolean)) : null;

if (!['men', 'women'].includes(gender)) {
  console.error(`❌ invalid --gender ${gender} (use men|women)`);
  process.exit(1);
}

// Refuse a frozen archive BEFORE the first scrape: the save helpers would refuse
// too, but only after ~65 paid Firecrawl calls.
if (!DRY) season.assertWritable('scripts/update-rider-programs.js');

const delay = ms => new Promise(resolve => setTimeout(resolve, ms));

function loadWomen() {
  const p = season.dataPath('riders-women.json');
  if (!existsSync(p)) return { lastUpdated: null, riders: [] };
  return JSON.parse(readFileSync(p, 'utf-8'));
}

function saveWomen(data) {
  season.assertWritable('scripts/update-rider-programs.js');
  data.lastUpdated = new Date().toISOString();
  writeFileSync(season.dataPath('riders-women.json'), JSON.stringify(data, null, 2));
  console.log(`✅ Saved ${data.riders.length} riders to riders-women.json`);
}

// hadProgramme / replacedHadProgramme: riders that came in WITH stored rows, and
// how many of those got their programme replaced by a scrape that returned rows.
const stats = { scraped: 0, replaced: 0, refused: 0, failed: 0, hadProgramme: 0, replacedHadProgramme: 0 };

async function refreshGroup(group, label, raceIndex) {
  const changes = [];
  const selected = only ? group.filter(r => only.has(r.slug || r.id)) : group;
  for (let i = 0; i < selected.length; i++) {
    const rider = selected[i];
    const oldRaces = rider.raceProgram?.races || [];
    const oldRaceSet = new Set(oldRaces.map(r => r.raceSlug + '-' + r.raceDate));
    if (oldRaces.length) stats.hadProgramme++;

    console.log(`[${label} ${i + 1}/${selected.length}] ${rider.name}`);

    try {
      const scraped = await scrapeRiderProgram(rider.slug, { gender, raceIndex });
      stats.scraped++;
      const { program, replaced, reason } = mergeRaceProgram(rider.raceProgram, scraped);

      if (!replaced) {
        if (scraped.status === 'error') stats.failed++; else stats.refused++;
        console.log(`   🔒 programme NOT replaced — ${reason}`);
      } else {
        stats.replaced++;
        // mergeRaceProgram only replaces a non-empty programme when the scrape
        // itself returned rows — that, not "replaced", is the sign of a working scraper.
        if (oldRaces.length && scraped.races.length) stats.replacedHadProgramme++;
        const newRaces = program.races || [];
        const addedRaces = newRaces.filter(r => !oldRaceSet.has(r.raceSlug + '-' + r.raceDate));
        const newSet = new Set(newRaces.map(r => r.raceSlug + '-' + r.raceDate));
        const removed = oldRaces.filter(r => !newSet.has(r.raceSlug + '-' + r.raceDate));
        if (addedRaces.length > 0) {
          changes.push({ rider: rider.name, ranking: rider.ranking, added: addedRaces.map(r => r.raceName) });
          console.log(`   +${addedRaces.length} new: ${addedRaces.map(r => r.raceSlug).join(', ')}`);
        }
        if (removed.length) console.log(`   −${removed.length} no longer listed: ${removed.map(r => r.raceSlug).join(', ')}`);
        if (!addedRaces.length && !removed.length) console.log('   no changes');
        if (DRY) {
          for (const r of newRaces) console.log(`      ${r.raceDate}  ${r.raceSlug.padEnd(46)} ${(r.raceClass || '—').padEnd(7)} ${r.raceName}`);
        }
        rider.raceProgram = program;
      }
    } catch (err) {
      stats.failed++;
      console.log('   ERROR:', err.message);
    }

    if (i < selected.length - 1) await delay(1500);
  }
  return changes;
}

async function updateAllPrograms() {
  const raceData = loadRaceData();
  const raceIndex = buildRaceIndex(raceData.races);

  let changes;
  let save;
  const tables = {};

  if (gender === 'women') {
    const womenData = loadWomen();
    console.log(`🔄 Updating race programs for ${womenData.riders.length} women${only ? ` (only: ${[...only].join(', ')})` : ''}${DRY ? ' — DRY RUN' : ''}...\n`);
    changes = await refreshGroup(womenData.riders, 'W', raceIndex);
    save = () => saveWomen(womenData);
    tables['riders-women.json'] = womenData;
  } else {
    const ridersData = loadRiders();
    const outsidersData = loadOutsiders();
    console.log(`🔄 Updating race programs for ${ridersData.riders.length} ranked riders + ${outsidersData.riders.length} outsiders${only ? ` (only: ${[...only].join(', ')})` : ''}${DRY ? ' — DRY RUN' : ''}...\n`);
    changes = await refreshGroup(ridersData.riders, 'R', raceIndex);
    if (outsidersData.riders.length > 0) {
      console.log('');
      await delay(1500);
      changes.push(...await refreshGroup(outsidersData.riders, 'O', raceIndex));
    }
    save = () => {
      saveRiders(ridersData);
      if (outsidersData.riders.length > 0) saveOutsiders(outsidersData);
    };
    tables['riders.json'] = ridersData;
    tables['outsiders.json'] = outsidersData;
  }

  console.log('\n' + '═'.repeat(60));
  console.log('📊 SUMMARY: Program Changes\n');
  console.log(`scraped ${stats.scraped} · replaced ${stats.replaced} · empty scrape refused ${stats.refused} · failed ${stats.failed} · riders with a stored programme ${stats.hadProgramme}, of which refreshed ${stats.replacedHadProgramme}\n`);

  if (changes.length === 0) {
    console.log('No new races announced since last check.');
  } else {
    changes.forEach(c => {
      console.log(`${c.ranking ?? '✦'}. ${c.rider}:`);
      c.added.forEach(race => console.log(`   + ${race}`));
    });
  }

  // Every stored programme came back empty or broken → the scraper is what broke.
  // Checked before anything is written, dry run or not.
  if (stats.hadProgramme >= 3 && stats.replacedHadProgramme === 0) {
    console.error(`\n❌ None of the ${stats.hadProgramme} riders with a stored programme returned one. PCS has probably changed its page again (see parseRiderProgram in lib/rider-utils.js). Nothing written.`);
    process.exit(1);
  }

  if (DRY) {
    console.log('\n(dry run — rider files and race-data.json not written)');
    return changes;
  }

  save();

  console.log('\n🚴 Updating race attendance...');
  const updatedRaceData = populateRaceRiders({ raceData, tables });
  saveRaceData(updatedRaceData);

  return changes;
}

updateAllPrograms();
