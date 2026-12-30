#!/usr/bin/env node

/**
 * Rider Utilities Library
 * Scraping functions for ProCyclingStats rider data
 */

import 'dotenv/config';
import { scrapeContent } from './firecrawl-utils.js';
import season from './season.js';
import { readFileSync, writeFileSync, mkdirSync, existsSync, createWriteStream } from 'fs';
import { fileURLToPath } from 'url';
import { dirname, join } from 'path';
import https from 'https';
import http from 'http';

const __filename = fileURLToPath(import.meta.url);
const __dirname = dirname(__filename);

// All rider/race files belong to the active season (lib/season.js).
const seasonFile = name => season.dataPath(name);

const PCS_BASE_URL = 'https://www.procyclingstats.com';

/**
 * Load riders data from file
 */
export function loadRiders() {
  const ridersPath = seasonFile('riders.json');
  if (!existsSync(ridersPath)) {
    return { lastUpdated: null, riders: [] };
  }
  return JSON.parse(readFileSync(ridersPath, 'utf-8'));
}

/**
 * Save riders data to file
 */
export function saveRiders(ridersData) {
  season.assertWritable('saveRiders');
  const ridersPath = seasonFile('riders.json');
  ridersData.lastUpdated = new Date().toISOString();
  writeFileSync(ridersPath, JSON.stringify(ridersData, null, 2));
  console.log(`✅ Saved ${ridersData.riders.length} riders to riders.json`);
}

export function loadOutsiders() {
  const outsidersPath = seasonFile('outsiders.json');
  if (!existsSync(outsidersPath)) return { lastUpdated: null, riders: [] };
  return JSON.parse(readFileSync(outsidersPath, 'utf-8'));
}

export function saveOutsiders(outsidersData) {
  season.assertWritable('saveOutsiders');
  const outsidersPath = seasonFile('outsiders.json');
  outsidersData.lastUpdated = new Date().toISOString();
  writeFileSync(outsidersPath, JSON.stringify(outsidersData, null, 2));
  console.log(`✅ Saved ${outsidersData.riders.length} outsiders to outsiders.json`);
}

/**
 * Scrape top N riders from PCS rankings
 * Returns array of basic rider info (name, slug, team, rank, points)
 */
export async function scrapeRankings(limit = 50) {
  console.log(`\n🏆 Scraping top ${limit} riders from PCS rankings...`);

  const result = await scrapeContent(`${PCS_BASE_URL}/rankings.php`);
  if (!result || !result.markdown) {
    console.error('❌ Failed to scrape rankings');
    return [];
  }

  const riders = [];
  const lines = result.markdown.split('\n');

  // Parse table rows - format: | rank | prev | change | links | [NAME](url) | [Team](url) | points |
  for (const line of lines) {
    if (!line.includes('/rider/')) continue;

    // Extract rider link: [NAME](https://www.procyclingstats.com/rider/slug)
    const riderMatch = line.match(/\[([^\]]+)\]\(https:\/\/www\.procyclingstats\.com\/rider\/([^)]+)\)/);
    if (!riderMatch) continue;

    const name = riderMatch[1];
    const slug = riderMatch[2];

    // Extract team: [Team Name](https://www.procyclingstats.com/team/...)
    const teamMatch = line.match(/\[([^\]]+)\]\(https:\/\/www\.procyclingstats\.com\/team\/[^)]+\)/);
    const team = teamMatch ? teamMatch[1] : 'Unknown';

    // Extract rank from start of line (first number in the table row)
    const rankMatch = line.match(/^\|\s*(\d+)\s*\|/);
    const rank = rankMatch ? parseInt(rankMatch[1]) : riders.length + 1;

    // Extract points (last number before closing |)
    const pointsMatch = line.match(/\|\s*\[?(\d+)\]?[^\|]*\|?\s*$/);
    const points = pointsMatch ? parseInt(pointsMatch[1]) : 0;

    riders.push({
      rank,
      name,
      slug,
      team,
      points,
      pcsUrl: `${PCS_BASE_URL}/rider/${slug}`
    });

    if (riders.length >= limit) break;
  }

  console.log(`   ✅ Found ${riders.length} riders`);
  return riders;
}

/**
 * Scrape rider profile info (nationality, photo, specialties)
 */
export async function scrapeRiderProfile(slug) {
  console.log(`\n👤 Scraping profile for ${slug}...`);

  const result = await scrapeContent(`${PCS_BASE_URL}/rider/${slug}`);
  if (!result || !result.markdown) {
    console.error(`❌ Failed to scrape profile for ${slug}`);
    return null;
  }

  const md = result.markdown;

  // Extract nationality from [Country](url) pattern near "Nationality:"
  let nationality = 'Unknown';
  let nationalityCode = 'XX';
  const natMatch = md.match(/Nationality:[\s\S]*?\[([^\]]+)\]\(https:\/\/www\.procyclingstats\.com\/nation\/([^)]+)\)/);
  if (natMatch) {
    nationality = natMatch[1];
    nationalityCode = natMatch[2].toUpperCase().slice(0, 2);
  }

  // Extract photo URL
  let photoUrl = null;
  const photoMatch = md.match(/!\[\]\((https:\/\/www\.procyclingstats\.com\/images\/riders\/[^)]+)\)/);
  if (photoMatch) {
    photoUrl = photoMatch[1];
  }

  // Extract weight and height
  let weight = null;
  let height = null;
  const weightMatch = md.match(/Weight:\s*(\d+)\s*kg/);
  if (weightMatch) weight = parseInt(weightMatch[1]);
  const heightMatch = md.match(/Height:\s*([\d.]+)\s*m/);
  if (heightMatch) height = parseFloat(heightMatch[1]);

  // Extract DOB
  let dateOfBirth = null;
  const dobMatch = md.match(/Date of birth:[\s\S]*?(\d{1,2})[a-z]*\s*(\w+)\s*(\d{4})/);
  if (dobMatch) {
    const months = { 'January': '01', 'February': '02', 'March': '03', 'April': '04',
                     'May': '05', 'June': '06', 'July': '07', 'August': '08',
                     'September': '09', 'October': '10', 'November': '11', 'December': '12' };
    const day = dobMatch[1].padStart(2, '0');
    const month = months[dobMatch[2]] || '01';
    const year = dobMatch[3];
    dateOfBirth = `${year}-${month}-${day}`;
  }

  // Extract specialties with points
  const specialties = [];
  const specialtyPatterns = [
    { pattern: /(\d+)\s*\[Onedayraces\]/, type: 'one-day' },
    { pattern: /(\d+)\s*\[GC\]/, type: 'gc-contender' },
    { pattern: /(\d+)\s*\[TT\]/, type: 'time-trialist' },
    { pattern: /(\d+)\s*\[Sprint\]/, type: 'sprinter' },
    { pattern: /(\d+)\s*\[Climber\]/, type: 'climber' },
    { pattern: /(\d+)\s*\[Hills\]/, type: 'puncheur' }
  ];

  for (const { pattern, type } of specialtyPatterns) {
    const match = md.match(pattern);
    if (match && parseInt(match[1]) > 1000) {
      specialties.push({ type, points: parseInt(match[1]) });
    }
  }

  // Sort by points and take top 3
  specialties.sort((a, b) => b.points - a.points);
  const topSpecialties = specialties.slice(0, 3).map(s => s.type);

  console.log(`   ✅ ${nationality}, specialties: ${topSpecialties.join(', ')}`);

  return {
    nationality,
    nationalityCode,
    photoUrl,
    weight,
    height,
    dateOfBirth,
    specialties: topSpecialties
  };
}

/**
 * Scrape rider's race program/calendar
 */
export async function scrapeRiderProgram(slug) {
  console.log(`\n📅 Scraping program for ${slug}...`);

  const result = await scrapeContent(`${PCS_BASE_URL}/rider/${slug}/calendar`);
  if (!result || !result.markdown) {
    console.error(`❌ Failed to scrape program for ${slug}`);
    return { status: 'error', races: [] };
  }

  const md = result.markdown;
  const races = [];
  // Only rows dated in the active season count as that season's programme.
  const PROGRAM_DATE_RE = new RegExp(`\\|\\s*(${season.year}-\\d{2}-\\d{2})\\s*\\|`);

  // Find the "Upcoming program" table
  // Format: | <season year>-03-07 | [Race Name](url) | Class |
  const lines = md.split('\n');
  let inUpcomingTable = false;

  for (const line of lines) {
    if (line.includes('Upcoming program')) {
      inUpcomingTable = true;
      continue;
    }
    if (inUpcomingTable && line.includes('Program in the current season')) {
      break; // End of upcoming program table
    }

    if (!inUpcomingTable) continue;
    if (!line.includes('/race/')) continue;

    // Extract date
    const dateMatch = line.match(PROGRAM_DATE_RE);
    if (!dateMatch) continue;

    // Extract race name and URL
    const raceMatch = line.match(/\[([^\]]+)\]\(https:\/\/www\.procyclingstats\.com\/race\/([^/]+)\/\d+\)/);
    if (!raceMatch) continue;

    // Extract class (1.UWT, 2.UWT, etc.)
    const classMatch = line.match(/\|\s*([\d.]+UWT|[\d.]+Pro)\s*\|?\s*$/);

    races.push({
      raceName: raceMatch[1],
      raceSlug: raceMatch[2],
      raceDate: dateMatch[1],
      raceClass: classMatch ? classMatch[1] : null
    });
  }

  const status = races.length > 0 ? 'announced' : 'not-announced';
  console.log(`   ✅ ${races.length} races in program (${status})`);

  return {
    status,
    lastFetched: new Date().toISOString(),
    races
  };
}

/**
 * Download rider photo to local directory
 */
export async function downloadRiderPhoto(photoUrl, slug) {
  if (!photoUrl) return null;

  const photosDir = season.outPath('riders', 'photos');
  if (!existsSync(photosDir)) {
    mkdirSync(photosDir, { recursive: true });
  }

  const photoPath = join(photosDir, `${slug}.jpg`);

  console.log(`📷 Downloading photo for ${slug}...`);

  return new Promise((resolve, reject) => {
    const protocol = photoUrl.startsWith('https') ? https : http;
    const file = createWriteStream(photoPath);

    protocol.get(photoUrl, (response) => {
      if (response.statusCode === 301 || response.statusCode === 302) {
        // Handle redirect
        protocol.get(response.headers.location, (redirectResponse) => {
          redirectResponse.pipe(file);
          file.on('finish', () => {
            file.close();
            console.log(`   ✅ Saved to ${photoPath}`);
            resolve(`riders/photos/${slug}.jpg`);
          });
        }).on('error', reject);
      } else {
        response.pipe(file);
        file.on('finish', () => {
          file.close();
          console.log(`   ✅ Saved to ${photoPath}`);
          resolve(`riders/photos/${slug}.jpg`);
        });
      }
    }).on('error', reject);
  });
}

/**
 * Scrape complete rider data (profile + program)
 */
export async function scrapeFullRider(slug, rank = null, team = null, points = null) {
  const profile = await scrapeRiderProfile(slug);
  if (!profile) return null;

  const program = await scrapeRiderProgram(slug);

  // Download photo
  let localPhotoPath = null;
  if (profile.photoUrl) {
    try {
      localPhotoPath = await downloadRiderPhoto(profile.photoUrl, slug);
    } catch (e) {
      console.error(`   ⚠️ Failed to download photo: ${e.message}`);
    }
  }

  return {
    id: slug,
    slug,
    name: formatRiderName(slug),
    team: team || 'Unknown',
    ranking: rank,
    points,
    nationality: profile.nationality,
    nationalityCode: profile.nationalityCode,
    dateOfBirth: profile.dateOfBirth,
    weight: profile.weight,
    height: profile.height,
    specialties: profile.specialties,
    photoUrl: localPhotoPath || profile.photoUrl,
    pcsUrl: `${PCS_BASE_URL}/rider/${slug}`,
    raceProgram: program
  };
}

/**
 * Format rider name from slug
 * "tadej-pogacar" -> "Tadej Pogačar" (best effort, special chars may be lost)
 */
function formatRiderName(slug) {
  return slug
    .split('-')
    .map(word => word.charAt(0).toUpperCase() + word.slice(1))
    .join(' ');
}

/**
 * Scrape and add/update a single rider in riders.json
 */
export async function updateRider(slug, rank = null, name = null, team = null, points = null) {
  console.log(`\n🔄 Updating rider: ${slug}...`);

  const ridersData = loadRiders();
  const fullRider = await scrapeFullRider(slug, rank, team, points);

  if (!fullRider) {
    console.error(`❌ Failed to scrape ${slug}`);
    return null;
  }

  // Use provided name or formatted slug
  if (name) fullRider.name = name;

  // Find existing rider index
  const existingIdx = ridersData.riders.findIndex(r => r.slug === slug);

  if (existingIdx >= 0) {
    ridersData.riders[existingIdx] = fullRider;
    console.log(`   ✅ Updated existing rider`);
  } else {
    ridersData.riders.push(fullRider);
    console.log(`   ✅ Added new rider`);
  }

  // Sort by ranking
  ridersData.riders.sort((a, b) => (a.ranking || 999) - (b.ranking || 999));

  saveRiders(ridersData);
  return fullRider;
}

/**
 * Scrape all top N riders and save to riders.json
 */
export async function scrapeAllRiders(limit = 50, delayMs = 2000) {
  console.log(`\n🚴 Starting full scrape of top ${limit} riders...`);
  console.log('─'.repeat(50));

  // Get rankings first
  const rankings = await scrapeRankings(limit);
  if (rankings.length === 0) {
    console.error('❌ No rankings data, aborting');
    return null;
  }

  const riders = [];

  for (let i = 0; i < rankings.length; i++) {
    const basic = rankings[i];
    console.log(`\n[${i + 1}/${rankings.length}] ${basic.name}`);

    const fullRider = await scrapeFullRider(basic.slug, basic.rank, basic.team, basic.points);
    if (fullRider) {
      // Use actual name from rankings instead of formatted slug
      fullRider.name = basic.name;
      riders.push(fullRider);
    }

    // Delay between requests to be nice to PCS
    if (i < rankings.length - 1) {
      await new Promise(resolve => setTimeout(resolve, delayMs));
    }
  }

  const ridersData = {
    lastUpdated: new Date().toISOString(),
    riders
  };

  saveRiders(ridersData);

  console.log('\n' + '─'.repeat(50));
  console.log(`✅ Scrape complete: ${riders.length} riders saved`);

  return ridersData;
}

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

/**
 * Match rider race programs to race-data.json race IDs
 */
export function linkRidersToRaces(ridersData, raceData) {
  console.log('\n🔗 Linking riders to races...');

  // Build a map of race slugs to race IDs
  const raceMap = new Map();
  for (const race of raceData.races) {
    // Try to match by name similarity
    const simpleName = race.name.toLowerCase()
      .replace(/[^a-z0-9]/g, '-')
      .replace(/-+/g, '-')
      .replace(/^-|-$/g, '');
    raceMap.set(simpleName, race.id);

    // Also try without year
    const nameNoYear = race.name.toLowerCase()
      .replace(new RegExp(`\\s*${season.year}\\s*`, 'g'), '')
      .replace(/[^a-z0-9]/g, '-')
      .replace(/-+/g, '-')
      .replace(/^-|-$/g, '');
    raceMap.set(nameNoYear, race.id);
  }

  let totalLinks = 0;

  for (const rider of ridersData.riders) {
    if (!rider.raceProgram || !rider.raceProgram.races) continue;

    for (const programRace of rider.raceProgram.races) {
      // Try to find matching race ID
      const raceId = raceMap.get(programRace.raceSlug);
      if (raceId) {
        programRace.raceId = raceId;
        totalLinks++;
      }
    }
  }

  console.log(`   ✅ Linked ${totalLinks} race participations`);
  return ridersData;
}

/**
 * Load race data from file
 */
export function loadRaceData() {
  const raceDataPath = seasonFile('race-data.json');
  if (!existsSync(raceDataPath)) {
    return { lastUpdated: null, races: [] };
  }
  return JSON.parse(readFileSync(raceDataPath, 'utf-8'));
}

/**
 * Save race data to file
 */
export function saveRaceData(raceData) {
  season.assertWritable('saveRaceData');
  const raceDataPath = seasonFile('race-data.json');
  raceData.lastUpdated = new Date().toISOString();
  writeFileSync(raceDataPath, JSON.stringify(raceData, null, 2));
  console.log(`✅ Saved race data with ${raceData.races.length} races`);
}

/**
 * Find race ID from rider's race slug
 * Tries direct match first, then uses mapping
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
 * Adds topRiders array to each race in race-data.json
 */
export function populateRaceRiders(ridersData = null, raceData = null, outsidersData = null) {
  console.log('\n🚴 Populating races with top riders...');

  if (!ridersData) ridersData = loadRiders();
  if (!raceData) raceData = loadRaceData();
  if (!outsidersData) outsidersData = loadOutsiders();

  const raceIds = new Set(raceData.races.map(r => r.id));
  const raceRidersMap = new Map();

  // Combined source: ranked first, then outsiders (carry isOutsider flag)
  const allSources = [
    ...ridersData.riders.map(r => ({ ...r, _isOutsider: false })),
    ...outsidersData.riders.map(r => ({ ...r, _isOutsider: true })),
  ];

  for (const rider of allSources) {
    if (!rider.raceProgram || !rider.raceProgram.races) continue;

    for (const programRace of rider.raceProgram.races) {
      const raceId = findRaceId(programRace.raceSlug, raceIds);
      if (!raceId) continue;
      if (!raceRidersMap.has(raceId)) raceRidersMap.set(raceId, []);
      const entry = {
        id: rider.id,
        name: rider.name,
        team: rider.team,
        ranking: rider.ranking,
        nationality: rider.nationality,
        nationalityCode: rider.nationalityCode,
        specialties: rider.specialties,
      };
      if (rider._isOutsider) {
        entry.isOutsider = true;
        if (rider.outsiderNote) entry.outsiderNote = rider.outsiderNote;
      }
      raceRidersMap.get(raceId).push(entry);
    }
  }

  // Past-race gate: rider programs are forward-looking, so for races that
  // have already happened we leave existing topRiders untouched (curated
  // historical startlists must survive a refresh).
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

  console.log(`   ✅ ${racesWithRiders} races have top riders`);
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

  return raceData;
}

/**
 * Run the full rider-to-race population and save
 */
export async function updateRaceRiders() {
  const ridersData = loadRiders();
  const raceData = loadRaceData();

  const updatedRaceData = populateRaceRiders(ridersData, raceData);
  saveRaceData(updatedRaceData);

  return updatedRaceData;
}

// Export default for CLI usage
export default {
  loadRiders,
  saveRiders,
  loadRaceData,
  saveRaceData,
  scrapeRankings,
  scrapeRiderProfile,
  scrapeRiderProgram,
  downloadRiderPhoto,
  scrapeFullRider,
  updateRider,
  scrapeAllRiders,
  linkRidersToRaces,
  populateRaceRiders,
  updateRaceRiders
};
