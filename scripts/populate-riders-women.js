#!/usr/bin/env node

/**
 * Populate women's races with their participating top riders
 * Reads riders-women.json and adds topRiders to women's races in race-data.json
 */

import { readFileSync, writeFileSync, existsSync } from 'fs';
import { fileURLToPath } from 'url';
import { dirname, join } from 'path';

import season from '../lib/season.js';

const __filename = fileURLToPath(import.meta.url);
const __dirname = dirname(__filename);

/**
 * Slug mapping for women's race names that differ between PCS and our race-data.json
 */
const RACE_SLUG_MAPPING = {
  // PCS slug -> site slug (the race id minus its "-<year>" suffix). Audited against
  // the 2027 calendar on 2026-12-30 — every pair below starts on the date PCS prints.
  'santos-women-s-tour': 'women-tour-down-under',
  'trofeo-felanitx-femina': 'trofeo-marratxi-felanitx',
  'trofeo-palma-femina': 'trofeo-palma-feminina',
  'surf-coast-classic-we': 'surf-coast-classic-women',
  'cadel-evans-great-ocean-we': 'cadel-evans-great-ocean-road-race-women',
  'setmana-ciclista-valenciana': 'setmana-volta-femenina-comunitat-valenciana',
  'omloop-het-nieuwsblad-we': 'omloop-nieuwsblad-women',
  'strade-bianche-donne': 'strade-bianche-women',
  'nokere-koerse-we': 'nokere-koerse-women',
  'classic-brugge-de-panne-we': 'ronde-van-brugge-women',
  'gent-wevelgem-women-elite': 'gent-wevelgem-women', // PCS prints "In Flanders Fields - In Wevelgem"
  'dwars-door-vlaanderen-we': 'dwars-door-vlaanderen-women',
  'ronde-van-vlaanderen-we': 'ronde-van-vlaanderen-women',
  'paris-roubaix-we': 'paris-roubaix-women',
  'brabantse-pijl-we': 'brabantse-pijl-women',
  'amstel-gold-race-we': 'amstel-gold-race-women',
  'la-fleche-wallonne-feminine': 'la-fleche-wallonne-women',
  'liege-bastogne-liege-femmes': 'liege-bastogne-liege-women',
  'giro-d-italia-women': 'giro-ditalia-women',
  // Not expressible here — the site id carries the year mid-id
  // (cx-world-cup-…-<year>-women) and findRaceId appends "-<year>" to a mapped
  // slug: PCS 'cyclocross-zonhoven-we', 'cyclocross-benidorm-we',
  // 'flandriencross-we', 'gp-adrie-van-der-poel-we'.
};

function loadRidersWomen() {
  const ridersPath = season.dataPath('riders-women.json');
  if (!existsSync(ridersPath)) {
    return { lastUpdated: null, riders: [] };
  }
  return JSON.parse(readFileSync(ridersPath, 'utf-8'));
}

function loadRaceData() {
  const raceDataPath = season.dataPath('race-data.json');
  if (!existsSync(raceDataPath)) {
    return { lastUpdated: null, races: [] };
  }
  return JSON.parse(readFileSync(raceDataPath, 'utf-8'));
}

function saveRaceData(raceData) {
  season.assertWritable('scripts/populate-riders-women.js');
  const raceDataPath = season.dataPath('race-data.json');
  raceData.lastUpdated = new Date().toISOString();
  writeFileSync(raceDataPath, JSON.stringify(raceData, null, 2));
  console.log(`Saved race data with ${raceData.races.length} races`);
}

/**
 * Find race ID from rider's race slug
 */
function findRaceId(raceSlug, raceIds) {
  // Direct match: slug-<season year>
  const directId = season.raceId(raceSlug);
  if (raceIds.has(directId)) {
    return directId;
  }

  // Try mapped slug
  const mappedSlug = RACE_SLUG_MAPPING[raceSlug];
  if (mappedSlug) {
    const mappedId = season.raceId(mappedSlug);
    if (raceIds.has(mappedId)) {
      return mappedId;
    }
  }

  // Try partial match (race ID contains the slug)
  for (const raceId of raceIds) {
    if (raceId.includes(raceSlug)) {
      return raceId;
    }
  }

  return null;
}

/**
 * Populate women's races with their participating top riders
 */
function populateWomenRaceRiders() {
  console.log('\nPopulating women\'s races with top riders...');

  const ridersData = loadRidersWomen();
  const raceData = loadRaceData();

  if (ridersData.riders.length === 0) {
    console.log('No riders found in riders-women.json');
    return;
  }

  // Filter to only women's races
  const womenRaces = raceData.races.filter(r => r.gender === 'women');

  console.log(`   Found ${ridersData.riders.length} women riders`);
  console.log(`   Found ${womenRaces.length} women's races`);

  // Build set of women's race IDs for quick lookup
  const womenRaceIds = new Set(womenRaces.map(r => r.id));

  // Build map: raceId -> array of riders
  const raceRidersMap = new Map();
  const unmatchedSlugs = new Set();

  for (const rider of ridersData.riders) {
    if (!rider.raceProgram || !rider.raceProgram.races) continue;

    for (const programRace of rider.raceProgram.races) {
      const raceId = findRaceId(programRace.raceSlug, womenRaceIds);

      if (raceId) {
        if (!raceRidersMap.has(raceId)) {
          raceRidersMap.set(raceId, []);
        }

        // Skip if rider already added to this race (dedup across slug paths)
        if (raceRidersMap.get(raceId).some(r => r.id === rider.id)) continue;

        // Add rider info (minimal data for display)
        raceRidersMap.get(raceId).push({
          id: rider.id,
          name: rider.name,
          team: rider.team,
          ranking: rider.ranking,
          nationality: rider.nationality,
          nationalityCode: rider.nationalityCode,
          specialties: rider.specialties
        });
      } else if (programRace.raceSlug) {
        unmatchedSlugs.add(programRace.raceSlug);
      }
    }
  }

  // Log unmatched slugs for debugging
  if (unmatchedSlugs.size > 0) {
    console.log('\n   Unmatched race slugs (need mapping):');
    for (const slug of unmatchedSlugs) {
      console.log(`      - ${slug}`);
    }
  }

  // Update women's races with topRiders
  let racesWithRiders = 0;
  let totalRiderSlots = 0;

  for (const race of raceData.races) {
    // Only update women's races
    if (race.gender !== 'women') continue;

    const riders = raceRidersMap.get(race.id);
    if (riders && riders.length > 0) {
      // Sort by ranking
      riders.sort((a, b) => (a.ranking || 999) - (b.ranking || 999));
      race.topRiders = riders;
      racesWithRiders++;
      totalRiderSlots += riders.length;
    } else {
      // Remove stale topRiders if no riders found
      delete race.topRiders;
    }
  }

  console.log(`\n   Races with riders: ${racesWithRiders}`);
  console.log(`   Total rider entries: ${totalRiderSlots}`);

  // Save updated race data
  saveRaceData(raceData);
  console.log('\nDone!');
}

// Run — refusing a frozen archive up front, before any work is done.
season.assertWritable('scripts/populate-riders-women.js');
populateWomenRaceRiders();
