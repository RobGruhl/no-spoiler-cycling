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
 * left exactly as they are — hand-curate those with scripts/update-race.js —
 * with one exception: a `topRiders` that is an EMPTY array is deleted, on any
 * race. "No start list" is spelled by the key being absent, never by `[]`.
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

// parseRiderProgram(): how long after its start a race may plausibly still be
// printed in a rider's Program block (a Grand Tour runs 23 days).
const PROGRAM_STALE_DAYS = 30;
const isoDay = date => date.toISOString().slice(0, 10);
const shiftDays = (date, days) => new Date(date.getTime() + days * 86400000);
const isRealDate = iso => {
  const d = new Date(`${iso}T00:00:00Z`);
  return !Number.isNaN(d.getTime()) && isoDay(d) === iso;
};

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
 * ─── HOW A ROW GETS ITS YEAR ──────────────────────────────────────────────────
 * Rows carry dd.mm only. The year comes from the row's own race URL, whose
 * segment is "<base>-<pcs season>[-<event>]":
 *
 *   - the race is in calendar year <pcs season>, or
 *   - for a row dated September–December, possibly the calendar year BEFORE it:
 *     PCS files a winter cyclocross race under the season that ends in the
 *     spring (Zonhoven on 20.12.2026 is ".../cyclocross-zonhoven-2027").
 *
 * So a January–August row has one possible date and a September–December row
 * has two. Which of the two is decided, in this order, by
 *   1. the order of the block — PCS prints the rows chronologically, so a row
 *      can be neither earlier than the row above it nor later than the row
 *      below it (a "20.12" above a "03.01" of season 2027 is December 2026; a
 *      "09.10" below a "04.04" of season 2027 is October 2027);
 *   2. where the order leaves both open:
 *      November–December → the year before the season. The road season is
 *        over by then, so the row is a winter cyclocross race — whatever the
 *        clock says.
 *      September–October → both a road race of the season and a cyclocross
 *        race of the autumn before it are real possibilities, and only here
 *        the clock decides: the earlier date, unless it lies more than
 *        PROGRAM_STALE_DAYS before `now` (the block lists UPCOMING races; one
 *        that started a few weeks ago may still be printed, one that started
 *        months ago is not).
 *
 * The clock is NEVER used to move a row out of the years its URL allows. (It
 * used to be the only source: the year was found by walking forward from
 * "now minus 4 days", so a page that still printed a race which started more
 * than 4 days earlier got that row — and every row after it — dated a year
 * late, and a half-misdated page could replace a good programme.)
 *
 * status is 'error' — and `races` is EMPTY, so nothing can be stored from it —
 * when the page is not what this parser expects:
 *   - no "Program" heading, or more race links in the block than rows parsed;
 *   - a row whose URL carries no season, or whose dd.mm is not a date;
 *   - rows whose URL seasons cannot be put in chronological order (the date
 *     walk and the URLs contradict each other);
 *   - a row dated more than a year before `now` or more than two years after it
 *     (an archived or mislabelled page, not an upcoming programme).
 * mergeRaceProgram() keeps the stored programme for an 'error' scrape.
 *
 * Only rows dated in `year` (default: the active season) are returned in
 * `races`; the rest go to `otherSeason`. `stale` counts the rows that started
 * more than 4 days before `now` (information only — they are dated correctly).
 *
 * Each row: { raceName, raceSlug: <PCS base slug>, pcsEvent?, raceDate, raceClass }
 * — raceClass is null here because the block prints none.
 */
export function parseRiderProgram(markdown, { year = season.year, now = new Date() } = {}) {
  const md = String(markdown || '');
  const out = { status: 'ok', found: false, races: [], otherSeason: [], problems: [], raceLinks: 0, stale: 0 };
  const fail = problem => {
    out.status = 'error';
    out.problems.push(problem);
    out.races = [];
    out.otherSeason = [];
    return out;
  };
  const head = md.match(/^#{2,4}\s*Program\s*$/m);
  if (!head) return fail('no "Program" heading on the page');
  out.found = true;
  let block = md.slice(head.index + head[0].length);
  const stop = block.search(/\n#{1,4} |\nH2H riders with same races/);
  if (stop >= 0) block = block.slice(0, stop);
  out.raceLinks = (block.match(/procyclingstats\.com\/race\/[^)\s]*\/startlist/g) || []).length
    || (block.match(/\]\(https:\/\/www\.procyclingstats\.com\/race\//g) || []).length;

  // ---- 1. read the rows: dd.mm, name, and what the URL says ----
  const rowRe = /^-\s*(\d{2})\.(\d{2})\s*\n+\[([^\]]+)\]\(https:\/\/www\.procyclingstats\.com\/race\/([^/)\s]+)(?:\/[^)\s]*)?\)/gm;
  const rows = [];
  let m;
  while ((m = rowRe.exec(block))) {
    const [, dd, mm, raceName, segment] = m;
    // "<base>-<season>[-<event>]": where a slug holds two 4-digit tokens, the
    // season is the one closest to the year we expect.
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
    rows.push({ dd, mm, raceName: raceName.trim(), segment, base, event, pcsSeason });
  }
  if (out.raceLinks > 0 && rows.length === 0) {
    return fail(`${out.raceLinks} race link(s) in the Program block but no row parsed — the row format changed`);
  }
  if (out.raceLinks > rows.length) {
    // A partial parse must not replace a full programme. (On every page saved
    // so far the two numbers are equal: one startlist link per row.)
    return fail(`${out.raceLinks} race link(s) in the Program block but only ${rows.length} row(s) parsed — some rows are in a format this parser does not read`);
  }

  // ---- 2. the dates each row's URL allows ----
  const unreadable = [];
  for (const r of rows) {
    const label = `${r.base} (${r.dd}.${r.mm})`;
    if (r.pcsSeason === null) { unreadable.push(`${label}: no season in the race URL "${r.segment}"`); continue; }
    const winter = Number(r.mm) >= 9; // Sep–Dec: possibly the cyclocross winter before the season year
    r.clockDecides = Number(r.mm) <= 10; // Sep–Oct: road and cyclocross both race then
    r.candidates = (winter ? [r.pcsSeason - 1, r.pcsSeason] : [r.pcsSeason])
      .map(y => `${y}-${r.mm}-${r.dd}`)
      .filter(isRealDate);
    if (!r.candidates.length) unreadable.push(`${label}: not a date in PCS season ${r.pcsSeason}`);
  }
  if (unreadable.length) return fail(`cannot date ${unreadable.length} row(s) from their URL — ${unreadable.join('; ')}`);

  // ---- 3. reconcile with the order of the block (the date walk) ----
  // Backward: the latest date each row may take and still leave every row below
  // it a date that is not earlier.
  let ceiling = '9999-12-31';
  for (let i = rows.length - 1; i >= 0; i--) {
    const r = rows[i];
    const ok = r.candidates.filter(c => c <= ceiling);
    if (!ok.length) {
      const below = rows[i + 1];
      return fail(`rows out of order — ${r.base} (${r.dd}.${r.mm}, PCS season ${r.pcsSeason}) is printed above ${below.base} (${below.dd}.${below.mm}, PCS season ${below.pcsSeason}), which is earlier; URL seasons and row order cannot be reconciled`);
    }
    r.ceiling = ceiling = ok[ok.length - 1];
  }
  // Forward: each row takes a date not earlier than the row above it. Where two
  // remain: Nov–Dec the earlier (winter) one; Sep–Oct the earlier one unless it
  // is stale beyond belief.
  const staleFloor = isoDay(shiftDays(now, -PROGRAM_STALE_DAYS));
  let floor = '0000-01-01';
  for (const r of rows) {
    const ok = r.candidates.filter(c => c >= floor && c <= r.ceiling);
    // Cannot be empty: r.ceiling is itself a candidate, and the row above chose
    // a date ≤ its own ceiling ≤ this one.
    r.raceDate = r.clockDecides ? (ok.find(c => c >= staleFloor) || ok[ok.length - 1]) : ok[0];
    floor = r.raceDate;
  }

  // ---- 4. sanity against the clock ----
  const tooOld = isoDay(shiftDays(now, -366));
  const tooFar = isoDay(shiftDays(now, 731));
  const offClock = rows.filter(r => r.raceDate < tooOld || r.raceDate > tooFar);
  if (offClock.length) {
    return fail(`${offClock.length} row(s) dated outside ${tooOld}…${tooFar} by their URL season (read on ${isoDay(now)}) — ${offClock.slice(0, 3).map(r => `${r.base} ${r.raceDate}`).join('; ')}; not an upcoming programme`);
  }

  const startedBefore = isoDay(shiftDays(now, -4));
  for (const r of rows) {
    if (r.raceDate < startedBefore) out.stale++;
    const row = { raceName: r.raceName, raceSlug: r.base, raceDate: r.raceDate, raceClass: null };
    if (r.event && r.event !== r.base) row.pcsEvent = r.event;
    (Number(r.raceDate.slice(0, 4)) === year ? out.races : out.otherSeason).push(row);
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
 *          'error'          the scrape failed, the page no longer has the
 *                           expected shape, or its rows cannot be dated from
 *                           their URLs (`error` says which; see
 *                           parseRiderProgram) — NEVER store this;
 *                           mergeRaceProgram() keeps the old programme.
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
  if (parsed.status === 'error') {
    console.error(`❌ ${slug}: PCS programme not usable (${parsed.problems.join('; ')})`);
    return { status: 'error', error: parsed.problems.join('; ') || 'unrecognised page', races: [] };
  }
  if (parsed.stale) console.log(`   ℹ️ ${parsed.stale} row(s) on the page started more than 4 days ago (dated from their URL season)`);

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
 * Download rider photo to local directory.
 * NOT called by anything in this library: rider photos were removed from the
 * site in 2026-07 pending licensing. Kept only for scripts/fetch-rider-photos.js
 * (see its header) — do not wire it back into a scrape.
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
 * A scraped value that means "PCS did not tell us": the placeholders the
 * scrapers fall back to ("Unknown" nationality or team, "XX" country code), and
 * null / undefined / "" / an empty list / a number that is not one.
 */
export function isMissingValue(value) {
  if (value === null || value === undefined) return true;
  if (typeof value === 'number') return !Number.isFinite(value);
  if (typeof value === 'string') return ['', 'unknown', 'xx'].includes(value.trim().toLowerCase());
  if (Array.isArray(value)) return value.length === 0;
  return false;
}

/**
 * Fold a freshly scraped rider record into the stored one.
 *
 *   - a scraped field replaces the stored one only when it carries a value
 *     (see isMissingValue): a profile page that lost its "Nationality:" line, a
 *     ranking row with no team link, or a specialty block the regexes no longer
 *     read must not blank what is already on file;
 *   - a stored field the scraper does not produce at all survives;
 *   - `raceProgram` is taken as given — the caller has already been through
 *     mergeRaceProgram(), the only code allowed to replace a programme.
 *
 * No stored record → the scraped one as it is. Pure; returns a new object.
 */
export function mergeRiderRecord(existing, fresh) {
  if (!existing) return fresh;
  if (!fresh) return existing;
  const out = { ...existing };
  for (const [key, value] of Object.entries(fresh)) {
    if (key === 'raceProgram') {
      if (value) out.raceProgram = value;
    } else if (!isMissingValue(value)) {
      out[key] = value;
    } else if (!(key in existing)) {
      out[key] = value; // both sides empty: keep the scraper's explicit null
    }
  }
  return out;
}

/**
 * Scrape complete rider data (profile + program).
 * `existing` is the rider's stored record, if any: its programme is kept when
 * the scrape comes back empty or broken (mergeRaceProgram), and each of its
 * fields is kept when the scrape has nothing for it (mergeRiderRecord).
 * Returns null when the profile page could not be scraped — the caller keeps
 * the stored record.
 *
 * No photo is fetched or stored: rider photos were removed from the site in
 * 2026-07 pending licensing (CLAUDE.md; scripts/fetch-rider-photos.js header).
 */
export async function scrapeFullRider(slug, rank = null, team = null, points = null, { existing = null, gender = 'men' } = {}) {
  const profile = await scrapeRiderProfile(slug);
  if (!profile) return null;

  const scraped = await scrapeRiderProgram(slug, { gender });
  const merged = mergeRaceProgram(existing?.raceProgram, scraped);
  if (!merged.replaced) console.log(`   🔒 ${slug}: programme not replaced — ${merged.reason}`);
  // No stored programme and no usable scrape: an honest "not announced", never the error object.
  const program = merged.program || { status: 'not-announced', lastFetched: new Date().toISOString(), races: [] };

  const fresh = {
    id: slug,
    slug,
    // The slug-derived name is a guess ("Tadej Pogacar"); it never replaces a stored name.
    name: existing?.name || formatRiderName(slug),
    team: team || 'Unknown',
    ranking: rank,
    points,
    nationality: profile.nationality,
    nationalityCode: profile.nationalityCode,
    dateOfBirth: profile.dateOfBirth,
    weight: profile.weight,
    height: profile.height,
    specialties: profile.specialties,
    pcsUrl: `${PCS_BASE_URL}/rider/${slug}`,
    raceProgram: program
  };

  const record = mergeRiderRecord(existing, fresh);
  if (existing) {
    const kept = Object.keys(fresh).filter(k => k !== 'raceProgram' && isMissingValue(fresh[k]) && !isMissingValue(existing[k]));
    if (kept.length) console.log(`   🔒 ${slug}: nothing scraped for ${kept.join(', ')} — stored value(s) kept`);
  }
  return record;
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
 * Scrape and add/update a single rider in riders.json.
 * A failed scrape changes nothing; a scraped field with no value keeps the
 * stored one (mergeRiderRecord). `write: false` returns the record without saving.
 */
export async function updateRider(slug, rank = null, name = null, team = null, points = null, { write = true } = {}) {
  console.log(`\n🔄 Updating rider: ${slug}...`);

  const ridersData = loadRiders();
  // Find existing rider index (its programme survives an empty or failed scrape)
  const existingIdx = ridersData.riders.findIndex(r => r.slug === slug);
  const fullRider = await scrapeFullRider(slug, rank, team, points, { existing: ridersData.riders[existingIdx] || null });

  if (!fullRider) {
    console.error(`❌ Failed to scrape ${slug}${existingIdx >= 0 ? ' — stored record left as it is' : ''}`);
    return null;
  }

  // A name the caller supplies wins; otherwise the stored name (or, for a new rider, the slug).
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

  if (write) saveRiders(ridersData);
  return fullRider;
}

/**
 * Scrape all top N riders and save to riders.json.
 *
 * The file is rebuilt from the ranking, so what the ranking page and the rider
 * pages do NOT deliver must not cost stored data:
 *   - a ranking page with fewer than `limit` rows is a broken scrape — nothing
 *     is written (every stored rider below the cut would silently vanish);
 *   - a rider in the ranking whose own page could not be scraped KEEPS the
 *     stored record (with the fresh rank, points and team from the ranking row);
 *     only a rider with no stored record is left out, and is named in the log;
 *   - a scraped field with no value keeps the stored one (mergeRiderRecord).
 * A stored rider who is no longer in the top `limit` does leave the file — that
 * is what a ranking table is.
 *
 * `write: false` returns the data without saving it.
 */
export async function scrapeAllRiders(limit = 50, delayMs = 2000, { write = true } = {}) {
  console.log(`\n🚴 Starting full scrape of top ${limit} riders...`);
  console.log('─'.repeat(50));

  // Get rankings first
  const rankings = await scrapeRankings(limit);
  if (rankings.length === 0) {
    console.error('❌ No rankings data, aborting');
    return null;
  }
  if (rankings.length < limit) {
    console.error(`❌ The ranking page returned ${rankings.length} rider(s), ${limit} were asked for — a short page would drop stored riders. Nothing written.`);
    return null;
  }

  const riders = [];
  const keptStored = [];
  const lost = [];
  // Stored records, by slug: a rider's programme is only replaced by a scrape
  // that actually returned one (mergeRaceProgram).
  const existingBySlug = new Map(loadRiders().riders.map(r => [r.slug || r.id, r]));

  for (let i = 0; i < rankings.length; i++) {
    const basic = rankings[i];
    console.log(`\n[${i + 1}/${rankings.length}] ${basic.name}`);

    const existing = existingBySlug.get(basic.slug) || null;
    let fullRider = null;
    try {
      // scrapeRankings() reports 0 points when it could not read the number: not a value.
      fullRider = await scrapeFullRider(basic.slug, basic.rank, basic.team, basic.points || null, { existing });
    } catch (err) {
      console.error(`   ❌ ${basic.slug}: ${err.message}`);
    }
    if (fullRider) {
      // Use actual name from rankings instead of formatted slug
      if (!isMissingValue(basic.name)) fullRider.name = basic.name;
      riders.push(fullRider);
    } else if (existing) {
      // The rider page failed; the ranking row did not. Keep the stored record.
      riders.push(mergeRiderRecord(existing, { name: basic.name, team: basic.team, ranking: basic.rank, points: basic.points || null }));
      keptStored.push(basic.slug);
      console.log(`   🔒 ${basic.slug}: scrape failed — stored record kept (rank and points from the ranking)`);
    } else {
      lost.push(basic.slug);
      console.log(`   ⚠️ ${basic.slug}: scrape failed and no stored record — not in the file this run`);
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

  if (write) saveRiders(ridersData);

  console.log('\n' + '─'.repeat(50));
  console.log(`✅ Scrape complete: ${riders.length} riders ${write ? 'saved' : '(not written)'}${keptStored.length ? ` — ${keptStored.length} kept from the stored file after a failed scrape: ${keptStored.join(', ')}` : ''}${lost.length ? ` — ${lost.length} new rider(s) could not be scraped: ${lost.join(', ')}` : ''}`);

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
 * Last, on EVERY race (any scope, any discipline, raced or not): a `topRiders`
 * that is an empty array is deleted — an emptied list must not be left behind
 * as `[]` (report.emptied lists the race ids).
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
  const report = { scopes: [], racesWithRiders: 0, entries: 0, refused: [], emptied: [] };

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

  // An empty start list is no start list. Whatever emptied it (a filter in an
  // older script, a hand edit, a race no scope owns), the key goes.
  for (const race of raceData.races) {
    if (Array.isArray(race.topRiders) && race.topRiders.length === 0) {
      delete race.topRiders;
      report.emptied.push(race.id);
    }
  }
  if (report.emptied.length) log(`\n   🧹 removed an empty topRiders array from ${report.emptied.length} race(s): ${report.emptied.join(', ')}`);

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
  mergeRiderRecord,
  scrapeFullRider,
  updateRider,
  scrapeAllRiders,
  linkRidersToRaces,
  populateRaceRiders,
  populateRaceRidersWithReport,
  updateRaceRiders
};
