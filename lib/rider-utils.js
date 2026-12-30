#!/usr/bin/env node

/**
 * Rider Utilities Library
 * ProCyclingStats (PCS) scraping for rider data, and the linking of rider
 * programmes to race start lists (`topRiders` in race-data.json).
 *
 * ─── THE PROGRAMME RULE (one rule for every rider file) ───────────────────────
 * Applies to data/riders.json, riders-women.json, outsiders.json and the two
 * riders-cyclocross-*.json files alike.
 *
 *   A rider's raceProgram.races =
 *       the rows PCS prints in the rider page's "Program" block
 *     + races the TEAM or the RIDER has announced (rows marked source: "announced")
 *     − rows the research marks as explicitly UNDECIDED / TBC / "might" /
 *       "the team decides later" / reported by a single outlet and unconfirmed.
 *
 *   What stays in: a "provisional programme" or a "likely" start that the team or
 *   the rider themselves published, and a PCS row nobody has contradicted, even
 *   when PCS is its only source.
 *   What stays out: anything from the last line above — even when PCS prints it.
 *   A row that is left out is recorded in raceProgram.excluded
 *   ([{ raceSlug, raceDate, reason }]) so the next PCS refresh does not put it back.
 *
 *   Row fields: raceName, raceSlug (site slug — see lib/race-slug-map.js),
 *   raceDate (start date, YYYY-MM-DD), raceClass, and optionally source.
 *   Nothing in a programme may state or imply a result.
 *
 *   mergeRaceProgram() below is the only code that replaces a stored programme
 *   with a scraped one, and it enforces the rule: it filters `excluded`, keeps
 *   upcoming "announced" rows PCS does not print, and REFUSES to replace a
 *   non-empty programme with an empty scrape.
 *
 * ─── START LISTS ─────────────────────────────────────────────────────────────
 * populateRaceRiders() writes `topRiders` for every table in one pass:
 *   riders.json + outsiders.json   → men's ROAD races      (PCS ranking)
 *   riders-women.json              → women's ROAD races    (PCS ranking)
 *   riders-cyclocross-men.json     → men's CYCLOCROSS races   (UCI cyclocross ranking)
 *   riders-cyclocross-women.json   → women's CYCLOCROSS races (UCI cyclocross ranking)
 * A road-table rider is never listed on a cyclocross or gravel race, whatever
 * their programme says: the number shown next to a name must be the ranking of
 * the discipline being raced. Races no table owns (gravel, mixed relays) are
 * left exactly as they are — hand-curate those with scripts/update-race.js.
 */

import 'dotenv/config';
import { scrapeContent } from './firecrawl-utils.js';
import season from './season.js';
import { isoForNationality } from './nationality.js';
import { buildRaceIndex, resolveRace, toStoredRow } from './race-slug-map.js';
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
    // ISO code from the NAME (lib/nationality.js). Never from the PCS nation slug:
    // its first two letters are not a country code ("denmark" → DE = Germany).
    // An unknown name throws on purpose.
    nationalityCode = isoForNationality(nationality);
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
    { pattern: /(\d+)\s*\[Oneday(?:races)?\]/, type: 'one-day' }, // PCS relabelled "Onedayraces" → "Oneday"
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
 * Parse the "#### Program" block of a PCS rider page (pure — no network).
 *
 * What https://www.procyclingstats.com/rider/<slug> serves (checked 2026-12-30;
 * /rider/<slug>/calendar serves the same page, /program serves nothing usable):
 *
 *   #### Program
 *
 *   - 15.02
 *
 *   [UAE Tour](https://www.procyclingstats.com/race/uae-tour-2027/startlist)
 *
 *   [more](https://www.procyclingstats.com/rider-in-race/tadej-pogacar/uae-tour)
 *
 *   ...
 *   H2H riders with same races on program:      (or the next "#### " heading)
 *
 * The heading is printed even when the rider has no programme, so a page WITHOUT
 * it is a format change (found: false), not an empty programme.
 *
 * Rows carry dd.mm only and the block lists UPCOMING races in order, so the year
 * is found by walking forward from the scrape date. The race URL segment is
 * "<base>-<pcs season>[-<event>]"; a winter (cyclocross) race in December of
 * year Y belongs to PCS season Y+1, which the walk handles and the URL confirms.
 * Only rows dated in `year` (default: the active season) are returned in `races`.
 *
 * Each row: { raceName, raceSlug: <PCS base slug>, pcsEvent?, raceDate, raceClass }
 * — raceClass is null here because the block prints none.
 */
export function parseRiderProgram(markdown, { year = season.year, now = new Date() } = {}) {
  const md = String(markdown || '');
  const out = { found: false, races: [], otherSeason: [], problems: [], raceLinks: 0 };
  const head = md.match(/^#{2,4}\s*Program\s*$/m);
  if (!head) {
    out.problems.push('no "Program" heading on the page');
    return out;
  }
  out.found = true;
  let block = md.slice(head.index + head[0].length);
  const stop = block.search(/\n#{1,4} |\nH2H riders with same races/);
  if (stop >= 0) block = block.slice(0, stop);
  out.raceLinks = (block.match(/procyclingstats\.com\/race\/[^)\s]*\/startlist/g) || []).length
    || (block.match(/\]\(https:\/\/www\.procyclingstats\.com\/race\//g) || []).length;

  const rowRe = /^-\s*(\d{2})\.(\d{2})\s*\n+\[([^\]]+)\]\(https:\/\/www\.procyclingstats\.com\/race\/([^/)\s]+)(?:\/[^)\s]*)?\)/gm;
  // The cursor starts a few days back: a race that started this week is still listed.
  let cursor = new Date(now.getTime() - 4 * 86400000).toISOString().slice(0, 10);
  let m;
  while ((m = rowRe.exec(block))) {
    const [, dd, mm, raceName, segment] = m;
    // "<base>-<season>[-<event>]": take the season token closest to the year we expect.
    let base = segment, event = null, pcsSeason = null;
    for (const t of segment.matchAll(/-(\d{4})(?=-|$)/g)) {
      const n = Number(t[1]);
      if (pcsSeason === null || Math.abs(n - year) < Math.abs(pcsSeason - year)) {
        pcsSeason = n;
        base = segment.slice(0, t.index);
        event = segment.slice(t.index + 5).replace(/^-/, '') || null;
      }
    }
    if (pcsSeason === null) {
      // PCS files a few races under "<base>-<season><digit>" (seen:
      // "tour-de-france-femmes-20271"). Read the season, drop the stray digit.
      const odd = segment.match(/^(.*?)-(\d{4})\d$/);
      if (odd) { base = odd[1]; pcsSeason = Number(odd[2]); }
    }
    let y = Number(cursor.slice(0, 4));
    let raceDate = `${y}-${mm}-${dd}`;
    if (raceDate < cursor) raceDate = `${++y}-${mm}-${dd}`;
    cursor = raceDate;
    if (pcsSeason !== null && y !== pcsSeason && y !== pcsSeason - 1) {
      out.problems.push(`${base}: dated ${raceDate} but PCS files it under season ${pcsSeason}`);
    }
    const row = { raceName: raceName.trim(), raceSlug: base, raceDate, raceClass: null };
    if (event && event !== base) row.pcsEvent = event;
    (y === year ? out.races : out.otherSeason).push(row);
  }
  if (out.raceLinks > 0 && out.races.length + out.otherSeason.length === 0) {
    out.problems.push(`${out.raceLinks} race link(s) in the Program block but no row parsed — the row format changed`);
  }
  return out;
}

/**
 * Scrape a rider's programme from PCS and return it in STORED form.
 *
 *   gender     the rider's peloton — decides which race a PCS slug maps to
 *   raceIndex  buildRaceIndex(races) (default: the active season's calendar)
 *
 * Returns { status, lastFetched, races } where
 *   status 'announced'      rows found
 *          'not-announced'  the Program block is there and empty
 *          'error'          the scrape failed or the page no longer has the
 *                           expected shape (`error` says which) — NEVER store
 *                           this; mergeRaceProgram() keeps the old programme.
 * raceSlug is the site slug where the race is on the calendar (through
 * lib/race-slug-map.js), otherwise the PCS slug.
 */
export async function scrapeRiderProgram(slug, { gender = 'men', raceIndex = null, now = new Date() } = {}) {
  console.log(`\n📅 Scraping program for ${slug}...`);

  const result = await scrapeContent(`${PCS_BASE_URL}/rider/${slug}`);
  if (!result || !result.markdown) {
    console.error(`❌ Failed to scrape program for ${slug}`);
    return { status: 'error', error: 'scrape failed', races: [] };
  }

  const parsed = parseRiderProgram(result.markdown, { year: season.year, now });
  for (const p of parsed.problems) console.log(`   ⚠️ ${p}`);
  if (!parsed.found || (parsed.raceLinks > 0 && parsed.races.length + parsed.otherSeason.length === 0)) {
    console.error(`❌ ${slug}: PCS page not in the expected format (${parsed.problems.join('; ')})`);
    return { status: 'error', error: parsed.problems.join('; ') || 'unrecognised page', races: [] };
  }

  const index = raceIndex || buildRaceIndex(loadRaceData().races);
  const races = [];
  const offCalendar = [];
  for (const row of parsed.races) {
    const { row: stored, race } = toStoredRow(row, { gender, index });
    races.push(stored);
    if (!race) offCalendar.push(row.pcsEvent ? `${row.raceSlug} (${row.pcsEvent})` : row.raceSlug);
  }

  const status = races.length > 0 ? 'announced' : 'not-announced';
  console.log(`   ✅ ${races.length} races in program (${status})${parsed.otherSeason.length ? `, ${parsed.otherSeason.length} row(s) outside ${season.year} ignored` : ''}`);
  if (offCalendar.length) console.log(`   ℹ️ not on the ${season.year} calendar (kept under the PCS slug): ${offCalendar.join(', ')}`);

  return {
    status,
    lastFetched: new Date().toISOString(),
    races
  };
}

/**
 * Fold a freshly scraped programme into the stored one — the ONLY way a stored
 * programme is replaced (see THE PROGRAMME RULE at the top of this file).
 *
 *   - scrape failed / page unrecognised        → keep the old programme
 *   - scrape is empty, old programme is not    → REFUSE: keep the old programme
 *     (this is the guard that stops a parser break from wiping every programme
 *     and, through populateRaceRiders, every start list)
 *   - otherwise: scraped rows, minus rows listed in `excluded`, plus the old
 *     upcoming rows marked source "announced" that PCS does not print. A scraped
 *     row with no class inherits the class the same stored row carried.
 *
 * Returns { program, replaced, reason } — `reason` is set when the old one was kept.
 */
export function mergeRaceProgram(oldProgram, scraped, { today = season.today() } = {}) {
  const oldRaces = oldProgram?.races || [];
  if (!scraped || scraped.status === 'error' || !Array.isArray(scraped.races)) {
    return { program: oldProgram, replaced: false, reason: `scrape failed (${scraped?.error || 'no data'})` };
  }
  if (scraped.races.length === 0 && oldRaces.length > 0) {
    return { program: oldProgram, replaced: false, reason: `empty scrape refused — keeping the ${oldRaces.length} stored race(s)` };
  }

  const excluded = Array.isArray(oldProgram?.excluded) ? oldProgram.excluded : [];
  const isExcluded = r => excluded.some(x => x.raceSlug === r.raceSlug);
  const key = r => `${r.raceSlug}|${r.raceDate}`;
  const oldByKey = new Map(oldRaces.map(r => [key(r), r]));

  const races = scraped.races.filter(r => !isExcluded(r)).map(r => {
    const prev = oldByKey.get(key(r));
    return !r.raceClass && prev?.raceClass ? { ...r, raceClass: prev.raceClass } : r;
  });
  for (const r of oldRaces) {
    if (r.source === 'announced' && r.raceDate >= today && !races.some(n => n.raceSlug === r.raceSlug)) races.push(r);
  }
  races.sort((a, b) => (a.raceDate || '').localeCompare(b.raceDate || ''));

  const program = {
    status: races.length > 0 ? 'announced' : 'not-announced',
    lastFetched: scraped.lastFetched || new Date().toISOString(),
    races,
  };
  if (excluded.length) program.excluded = excluded;
  return { program, replaced: true, reason: null };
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
 * Scrape complete rider data (profile + program).
 * `existing` is the rider's stored record, if any: its programme is kept when
 * the scrape comes back empty or broken (mergeRaceProgram).
 */
export async function scrapeFullRider(slug, rank = null, team = null, points = null, { existing = null, gender = 'men' } = {}) {
  const profile = await scrapeRiderProfile(slug);
  if (!profile) return null;

  const scraped = await scrapeRiderProgram(slug, { gender });
  const merged = mergeRaceProgram(existing?.raceProgram, scraped);
  if (!merged.replaced) console.log(`   🔒 ${slug}: programme not replaced — ${merged.reason}`);
  // No stored programme and no usable scrape: an honest "not announced", never the error object.
  const program = merged.program || { status: 'not-announced', lastFetched: new Date().toISOString(), races: [] };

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
  // Find existing rider index (its programme survives an empty or failed scrape)
  const existingIdx = ridersData.riders.findIndex(r => r.slug === slug);
  const fullRider = await scrapeFullRider(slug, rank, team, points, { existing: ridersData.riders[existingIdx] || null });

  if (!fullRider) {
    console.error(`❌ Failed to scrape ${slug}`);
    return null;
  }

  // Use provided name or formatted slug
  if (name) fullRider.name = name;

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
  // Stored records, by slug: a rider's programme is only replaced by a scrape
  // that actually returned one (mergeRaceProgram).
  const existingBySlug = new Map(loadRiders().riders.map(r => [r.slug || r.id, r]));

  for (let i = 0; i < rankings.length; i++) {
    const basic = rankings[i];
    console.log(`\n[${i + 1}/${rankings.length}] ${basic.name}`);

    const fullRider = await scrapeFullRider(basic.slug, basic.rank, basic.team, basic.points, { existing: existingBySlug.get(basic.slug) || null });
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

/** Load one of the season's rider tables ({ riders: [] } when the file is absent). */
function loadRiderTable(name) {
  const p = seasonFile(name);
  if (!existsSync(p)) return { lastUpdated: null, riders: [] };
  return JSON.parse(readFileSync(p, 'utf-8'));
}

/**
 * Which rider table feeds which races. A race belongs to exactly one scope
 * (its discipline + gender), so no scope can touch another's start lists.
 *   rankingSystem  travels with each topRiders entry so the race page can label
 *                  the number honestly ("PCS #4" vs "UCI CX #4").
 */
export const POPULATE_SCOPES = Object.freeze([
  { key: 'men', label: "men's road", tables: ['riders.json', 'outsiders.json'], gender: 'men', discipline: 'road', rankingSystem: null },
  { key: 'women', label: "women's road", tables: ['riders-women.json'], gender: 'women', discipline: 'road', rankingSystem: null },
  { key: 'cyclocross-men', group: 'cyclocross', label: "men's cyclocross", tables: ['riders-cyclocross-men.json'], gender: 'men', discipline: 'cyclocross', rankingSystem: 'uci-cyclocross' },
  { key: 'cyclocross-women', group: 'cyclocross', label: "women's cyclocross", tables: ['riders-cyclocross-women.json'], gender: 'women', discipline: 'cyclocross', rankingSystem: 'uci-cyclocross' },
]);

/**
 * Populate races with their participating riders (`topRiders`).
 *
 *   raceData  race-data.json contents (default: loaded from the active season)
 *   scope     'all' (default) | 'men' | 'women' | 'cyclocross' — which scopes to run.
 *             Order is always men, women, cyclocross; a partial run only ever
 *             touches the races its own scope owns.
 *   tables    { 'riders.json': data, ... } in-memory overrides for a table that
 *             was just refreshed and not yet re-read from disk
 *   quiet     suppress the summary log
 *   allowWipe a scope that would lose ALL its upcoming start lists is refused
 *             (its races are left as they are, report.refused names it) unless
 *             this is true
 *
 * For every race a scope owns: upcoming → topRiders is rebuilt from the table
 * (or removed when nobody in the table has it on their programme); already
 * raced → left untouched, because programmes are forward-looking and a curated
 * historical start list must survive a refresh.
 *
 * Mutates and returns raceData. populateRaceRidersWithReport() does the same
 * and also returns the per-scope counts ({ raceData, report }).
 */
export function populateRaceRiders(options = {}) {
  return populateRaceRidersWithReport(options).raceData;
}

export function populateRaceRidersWithReport({ raceData = null, scope = 'all', tables = {}, quiet = false, allowWipe = false } = {}) {
  const log = quiet ? () => {} : (...a) => console.log(...a);
  if (!raceData) raceData = loadRaceData();
  const scopes = POPULATE_SCOPES.filter(s => scope === 'all' || s.key === scope || s.group === scope);
  if (!scopes.length) throw new Error(`[populate] unknown scope "${scope}" (use all | men | women | cyclocross)`);

  log(`\n🚴 Populating race start lists (${scopes.map(s => s.label).join(', ')})...`);
  const index = buildRaceIndex(raceData.races);
  const todayIso = season.today();
  const report = { scopes: [], racesWithRiders: 0, entries: 0, refused: [] };

  for (const sc of scopes) {
    const owned = raceData.races.filter(r => r.discipline === sc.discipline && r.gender === sc.gender);
    const ownedIds = new Set(owned.map(r => r.id));
    const byRace = new Map();
    const unmatched = new Map(); // slug → [rider slugs]
    const otherDiscipline = [];
    let riderCount = 0;

    for (const tableName of sc.tables) {
      const isOutsiderTable = tableName === 'outsiders.json';
      const data = tables[tableName] || loadRiderTable(tableName);
      for (const rider of data.riders || []) {
        riderCount++;
        for (const row of rider.raceProgram?.races || []) {
          const race = resolveRace(row, { gender: sc.gender, index });
          if (!race) {
            if (row.raceSlug) {
              if (!unmatched.has(row.raceSlug)) unmatched.set(row.raceSlug, []);
              unmatched.get(row.raceSlug).push(rider.slug || rider.id);
            }
            continue;
          }
          if (!ownedIds.has(race.id)) {
            // On the calendar, but not this table's discipline (a road rider's
            // cyclocross or gravel start): shown on the rider page, never listed here.
            otherDiscipline.push(`${rider.slug || rider.id} → ${race.id}`);
            continue;
          }
          if (!byRace.has(race.id)) byRace.set(race.id, []);
          const list = byRace.get(race.id);
          if (list.some(e => e.id === rider.id)) continue; // two rows, one race
          const entry = {
            id: rider.id,
            name: rider.name,
            team: rider.team,
            ranking: rider.ranking,
            nationality: rider.nationality,
            nationalityCode: rider.nationalityCode,
            specialties: rider.specialties,
          };
          if (sc.rankingSystem) entry.rankingSystem = sc.rankingSystem;
          if (isOutsiderTable) {
            entry.isOutsider = true;
            if (rider.outsiderNote) entry.outsiderNote = rider.outsiderNote;
          }
          list.push(entry);
        }
      }
    }

    // Second line of defence behind mergeRaceProgram(): a run that would remove
    // EVERY upcoming start list this scope currently has is a broken table (all
    // programmes empty), not news. Leave the scope's races untouched and say so.
    const upcoming = owned.filter(r => !(r.raceDate && r.raceDate < todayIso));
    const had = upcoming.filter(r => r.topRiders?.length).length;
    const will = upcoming.filter(r => byRace.get(r.id)?.length).length;
    if (had > 0 && will === 0 && !allowWipe) {
      report.scopes.push({ key: sc.key, label: sc.label, riders: riderCount, races: owned.length, withRiders: had, entries: 0, pastSkipped: 0, cleared: 0, unmatched: [...unmatched.keys()], otherDiscipline, refused: true });
      report.refused.push(sc.key);
      report.racesWithRiders += had;
      log(`\n   ❌ ${sc.label}: REFUSED — no programme row in ${sc.tables.join(' / ')} matches a race, which would remove all ${had} upcoming start list(s). Nothing changed for this scope. (Check the rider file; pass allowWipe / --force only if this is really intended.)`);
      continue;
    }

    let withRiders = 0, entries = 0, pastSkipped = 0, cleared = 0;
    for (const race of owned) {
      if (race.raceDate && race.raceDate < todayIso) {
        if (race.topRiders?.length) withRiders++;
        pastSkipped++;
        continue;
      }
      const list = byRace.get(race.id);
      if (list?.length) {
        // Ranked riders by ranking, outsiders (no ranking) after them.
        list.sort((a, b) => (a.ranking || 999) - (b.ranking || 999));
        race.topRiders = list;
        withRiders++;
        entries += list.length;
      } else if (race.topRiders) {
        delete race.topRiders;
        cleared++;
      }
    }

    report.scopes.push({ key: sc.key, label: sc.label, riders: riderCount, races: owned.length, withRiders, entries, pastSkipped, cleared, unmatched: [...unmatched.keys()], otherDiscipline });
    report.racesWithRiders += withRiders;
    report.entries += entries;

    log(`\n   ${sc.label}: ${riderCount} riders → ${withRiders} of ${owned.length} races, ${entries} entries${cleared ? `, ${cleared} stale list(s) removed` : ''}`);
    if (pastSkipped) log(`      🔒 preserved the start lists of ${pastSkipped} past race(s)`);
    if (otherDiscipline.length) log(`      ↷ ${otherDiscipline.length} programme row(s) point at another discipline's race and are not listed: ${otherDiscipline.join('; ')}`);
    if (unmatched.size) {
      log(`      ⚠️ programme rows with no ${sc.gender}'s race on the calendar (add to lib/race-slug-map.js if the race exists):`);
      for (const [slug, who] of unmatched) log(`         - ${slug} (${[...new Set(who)].join(', ')})`);
    }
  }

  log(`\n   ✅ ${report.racesWithRiders} races have start lists, ${report.entries} entries`);
  const topRaces = raceData.races
    .filter(r => r.topRiders)
    .sort((a, b) => b.topRiders.length - a.topRiders.length)
    .slice(0, 10);
  if (topRaces.length) {
    log('\n   📊 Races with most riders:');
    topRaces.forEach(r => log(`      ${r.name}: ${r.topRiders.length} riders`));
  }

  return { raceData, report };
}

/**
 * Run the full rider-to-race population (every scope) and save.
 */
export async function updateRaceRiders() {
  const updatedRaceData = populateRaceRiders({ raceData: loadRaceData() });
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
  parseRiderProgram,
  scrapeRiderProgram,
  mergeRaceProgram,
  downloadRiderPhoto,
  scrapeFullRider,
  updateRider,
  scrapeAllRiders,
  linkRidersToRaces,
  populateRaceRiders,
  populateRaceRidersWithReport,
  updateRaceRiders
};
