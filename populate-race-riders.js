#!/usr/bin/env node

/**
 * Populate races with their participating top riders
 * Reads riders.json and adds topRiders to races in race-data.json
 */

import { readFileSync, writeFileSync, existsSync } from 'fs';
import { fileURLToPath } from 'url';
import { dirname, join } from 'path';

import season from './lib/season.js';

const __filename = fileURLToPath(import.meta.url);
const __dirname = dirname(__filename);

/**
 * Slug mapping for race names that differ between PCS and our race-data.json
 */
const RACE_SLUG_MAPPING = {
  // PCS slug -> site slug (the race id minus its "-<year>" suffix). Men's races only:
  // a men's programme must never resolve to a women's race. Audited against the
  // 2027 calendar on 2026-12-30 — every pair below starts on the date PCS prints.
  // Keep this table identical in populate-race-riders.js and lib/rider-utils.js.
  //
  // Explicit entries matter even where the substring fallback in findRaceId would
  // find *a* race: 'great-ocean-road-race', 'tre-valli-varesine' and
  // 'world-championship' all fall through to a WOMEN'S id without them.
  'ruta-de-la-ceramica-gran-premio-castellon': 'gran-premio-castellon',
  'gp-de-valence': 'clasica-comunitat-valenciana',
  'colombia-21': 'tour-colombia',
  'trofeo-ses-salines-felanitx': 'trofeo-ses-salines',
  'race-torquay': 'surf-coast-classic-men',
  'deia-trophy': 'trofeo-serra-tramuntana',
  'trofeo-pollenca-port-d-andratx': 'trofeo-pollenca-andratx',
  'great-ocean-road-race': 'cadel-evans-great-ocean-road-race',
  'mechelen2': 'muscat-classic', // PCS's slug for the Muscat Classic
  'vuelta-a-la-comunidad-valenciana': 'volta-comunitat-valenciana',
  'vuelta-ciclista-a-la-region-de-murcia': 'vuelta-a-murcia',
  'tour-cycliste-international-la-provence': 'tour-de-la-provence',
  'clasica-jaen-paraiso-interior': 'clasica-jaen',
  'vuelta-ciclista-andalucia-ruta-del-sol': 'vuelta-a-andalucia-ruta-del-sol',
  // Men's Omloop Nieuwsblad. (Was pointed at omloop-van-het-hageland as a 2026
  // stand-in; that id is a WOMEN'S race.)
  'omloop-het-nieuwsblad': 'omloop-nieuwsblad',
  'la-drome-classic': 'faun-drome-classic',
  'kuurne-brussel-kuurne': 'kuurne-brussels-kuurne',
  'classic-brugge-de-panne': 'ronde-van-brugge',
  'e3-harelbeke': 'e3-saxo-classic',
  'gran-camino': 'o-gran-camino',
  'gp-de-plumelec': 'gp-du-morbihan',
  'dauphine': 'tour-auvergne-rhone-alpes',
  'tour-of-belgium': 'baloise-belgium-tour',
  'san-sebastian': 'donostia-san-sebastian-klasikoa',
  'cyclassics-hamburg': 'adac-cyclassics',
  'bretagne-classic': 'bretagne-classic-ouest-france',
  'gp-quebec': 'gp-de-quebec',
  'gp-montreal': 'gp-de-montreal',
  'world-championship-itt': 'world-championships-men-s-tt',
  'world-championship': 'world-championships-men-s-road-race',
  'uec-road-european-championships-me': 'european-championships-men-s-road-race',
  'tre-valli-varesine': 'tre-valle-varesine', // the men's id is spelled "valle"
  // Not expressible here — the site id carries the year mid-id, and findRaceId
  // appends "-<year>" to a mapped slug: PCS 'cyclocross-zonhoven-we',
  // 'flandriencross-we', 'gp-adrie-van-der-poel', 'world-championship-cx'
  // (cx-…-<year>-men) and 'uci-gravel-world-championships' (…-<year>-men).
  // data/riders.json stores the full site id as raceSlug for those rows.
};

function loadRiders() {
  const ridersPath = season.dataPath('riders.json');
  if (!existsSync(ridersPath)) {
    return { lastUpdated: null, riders: [] };
  }
  return JSON.parse(readFileSync(ridersPath, 'utf-8'));
}

function loadOutsiders() {
  const outsidersPath = season.dataPath('outsiders.json');
  if (!existsSync(outsidersPath)) {
    return { lastUpdated: null, riders: [] };
  }
  return JSON.parse(readFileSync(outsidersPath, 'utf-8'));
}

function loadRaceData() {
  const raceDataPath = season.dataPath('race-data.json');
  if (!existsSync(raceDataPath)) {
    return { lastUpdated: null, races: [] };
  }
  return JSON.parse(readFileSync(raceDataPath, 'utf-8'));
}

function saveRaceData(raceData) {
  season.assertWritable('populate-race-riders.js');
  const raceDataPath = season.dataPath('race-data.json');
  raceData.lastUpdated = new Date().toISOString();
  writeFileSync(raceDataPath, JSON.stringify(raceData, null, 2));
  console.log(`✅ Saved race data with ${raceData.races.length} races`);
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
 * Populate races with their participating top riders
 */
function populateRaceRiders() {
  console.log('\n🚴 Populating races with top riders...');

  const ridersData = loadRiders();
  const outsidersData = loadOutsiders();
  const raceData = loadRaceData();

  if (ridersData.riders.length === 0) {
    console.log('❌ No riders found in riders.json');
    return;
  }

  console.log(`   📊 Found ${ridersData.riders.length} ranked riders`);
  console.log(`   ✦ Found ${outsidersData.riders.length} outsiders`);
  console.log(`   📊 Found ${raceData.races.length} races`);

  // Build set of all race IDs for quick lookup
  const raceIds = new Set(raceData.races.map(r => r.id));

  // Build map: raceId -> array of riders
  const raceRidersMap = new Map();
  const unmatchedSlugs = new Set();

  // Combined source: ranked riders first (carry ranking), then outsiders (no ranking, isOutsider flag)
  const allSources = [
    ...ridersData.riders.map(r => ({ ...r, _isOutsider: false })),
    ...outsidersData.riders.map(r => ({ ...r, _isOutsider: true }))
  ];

  for (const rider of allSources) {
    if (!rider.raceProgram || !rider.raceProgram.races) continue;

    for (const programRace of rider.raceProgram.races) {
      const raceId = findRaceId(programRace.raceSlug, raceIds);

      if (raceId) {
        if (!raceRidersMap.has(raceId)) {
          raceRidersMap.set(raceId, []);
        }

        // Add rider info (minimal data for display)
        const entry = {
          id: rider.id,
          name: rider.name,
          team: rider.team,
          ranking: rider.ranking,
          nationality: rider.nationality,
          nationalityCode: rider.nationalityCode,
          specialties: rider.specialties
        };
        if (rider._isOutsider) {
          entry.isOutsider = true;
          if (rider.outsiderNote) entry.outsiderNote = rider.outsiderNote;
        }
        raceRidersMap.get(raceId).push(entry);
      } else {
        unmatchedSlugs.add(programRace.raceSlug);
      }
    }
  }

  // Log unmatched slugs for debugging
  if (unmatchedSlugs.size > 0) {
    console.log('\n   ⚠️  Unmatched race slugs (need mapping):');
    for (const slug of unmatchedSlugs) {
      console.log(`      - ${slug}`);
    }
  }

  // Update races with topRiders.
  // Past-race gate: rider programs are forward-looking, so leave past races
  // alone — curated historical startlists (e.g. Strade Bianche, Tour Down
  // Under) must survive a refresh.
  const todayIso = new Date().toISOString().slice(0, 10);
  let racesWithRiders = 0;
  let totalRiderSlots = 0;
  let pastSkipped = 0;

  for (const race of raceData.races) {
    const isPast = race.raceDate && race.raceDate < todayIso;
    const riders = raceRidersMap.get(race.id);

    if (isPast) {
      if (race.topRiders?.length) racesWithRiders++;
      pastSkipped++;
      continue;
    }

    if (riders && riders.length > 0) {
      riders.sort((a, b) => (a.ranking || 999) - (b.ranking || 999));
      race.topRiders = riders;
      racesWithRiders++;
      totalRiderSlots += riders.length;
    } else {
      delete race.topRiders;
    }
  }

  if (pastSkipped) console.log(`   🔒 Preserved curated startlists on ${pastSkipped} past races`);

  console.log(`\n   ✅ ${racesWithRiders} races have top riders`);
  console.log(`   ✅ ${totalRiderSlots} total rider participations linked`);

  // Log races with most riders
  const topRaces = raceData.races
    .filter(r => r.topRiders)
    .sort((a, b) => b.topRiders.length - a.topRiders.length)
    .slice(0, 10);

  if (topRaces.length > 0) {
    console.log('\n   📊 Races with most top riders:');
    topRaces.forEach(r => {
      console.log(`      ${r.name}: ${r.topRiders.length} riders`);
    });
  }

  saveRaceData(raceData);
  console.log('\n✅ Done!');
}

// Run it
populateRaceRiders();
