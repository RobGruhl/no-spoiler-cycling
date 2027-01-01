#!/usr/bin/env node

/**
 * Results Subsystem Completeness Test
 *
 * Audits the results subsystem (post-race analysis pages at /results/)
 * against the race calendar and tracked-rider roster.
 *
 * Verifies, for every dimension that should have coverage by now:
 *   - Every past 4-5★ men's road race has a race result JSON + HTML
 *   - Every past racing stage of a past stage race has a stage result JSON + HTML
 *   - Every tracked rider with at least one race performance has a season page + seasonArc
 *   - Every principal WorldTour team featured in spring storylines appears in team narratives
 *   - The manifest at results/_assets/manifest.json matches what's on disk
 *   - No race page is a stub (very thin narrative / placeholder podium)
 *
 * In-progress races (e.g. Giro d'Italia during May) are handled specially:
 *   the overview is allowed to be a "race-in-progress" hub with relaxed
 *   podium/narrative requirements, and only stages with date <= today are
 *   expected to have published results.
 *
 * Error vs warning contract:
 *   A *missing* results JSON for a past race/stage is a backfill-in-progress
 *   gap, so it is a WARNING in the default (CI) mode and does not fail the run.
 *   It is promoted to an ERROR only under --strict (the nightly report). Genuine
 *   regressions — JSON present but HTML not rendered, missing forward cross-link,
 *   manifest drift, missing photo CSS — are ERRORS in both modes. This keeps
 *   unrelated pushes green during the day-or-two lag between a stage racing and
 *   its results being researched & published.
 *
 * Cyclocross World Championships and CX World Cup rounds are excluded —
 * they're national-team races with a different field from the tracked
 * road riders.
 *
 * Usage:
 *   node scripts/test-results-completeness.js              # summary, exits 1 on errors
 *   node scripts/test-results-completeness.js --strict     # warnings also fail
 *   node scripts/test-results-completeness.js --verbose    # show each entry's status
 *   node scripts/test-results-completeness.js --json       # machine-readable
 */

import fs from 'fs';
import path from 'path';
import { canonicalTeam } from '../lib/team-names.js';
import { talkProblems } from '../lib/race-buzz.js';

import season from '../lib/season.js';

// Active season (lib/season.js): DATA = its data directory, OUT = its output
// root — data/ + the repo root for the live season, data/seasons/<year>/ +
// <year>/ for an archive (NSC_SEASON=2026 / --season 2026).
const DATA = season.dataDir;
const OUT = season.outDir;
const lsJson = dir => (fs.existsSync(dir) ? fs.readdirSync(dir) : []).filter(f => f.endsWith('.json'));

const args = process.argv.slice(2);
const STRICT = args.includes('--strict');
const VERBOSE = args.includes('--verbose');
const JSON_OUT = args.includes('--json');

// ---- ANSI colour helpers (no external deps) ----
const c = {
  reset: '\x1b[0m', dim: '\x1b[2m', bold: '\x1b[1m',
  red: '\x1b[31m', green: '\x1b[32m', yellow: '\x1b[33m',
  blue: '\x1b[34m', magenta: '\x1b[35m', cyan: '\x1b[36m',
};
const useColour = !JSON_OUT && process.stdout.isTTY;
const paint = (s, code) => useColour ? code + s + c.reset : s;

// ---- Data ----
const RACE_DATA = JSON.parse(fs.readFileSync(path.join(DATA, 'race-data.json'), 'utf8'));
const RIDERS = JSON.parse(fs.readFileSync(path.join(DATA, 'riders.json'), 'utf8')).riders;
const OUTSIDERS = (() => { try { return JSON.parse(fs.readFileSync(path.join(DATA, 'outsiders.json'), 'utf8')).riders; } catch { return []; } })();
const ALL_TRACKED = [...RIDERS, ...OUTSIDERS];

const TODAY = new Date().toISOString().slice(0, 10);

// ---- Exclusion rules ----
const CX_WORLDS_MEN = `cx-world-championships-${season.year}-men`;
// Cyclocross races are national-team; don't expect every road rider to feature.
const isCyclocrossRace = id =>
  id.startsWith('cx-world-cup-') || id === CX_WORLDS_MEN;

// Principal WorldTour teams whose spring storylines we expect to see at least once
const PRINCIPAL_TEAMS = [
  'UAE Team Emirates',          // matches "UAE Team Emirates - XRG" etc.
  'Visma',                       // matches "Visma | Lease a Bike" / "Team Visma..."
  'Alpecin',                     // Alpecin-Premier Tech / Alpecin-Deceuninck
  'Lidl-Trek',                   // Lidl-Trek / Lidl - Trek
  'Soudal Quick-Step',           // Soudal Quick-Step / Soudal-Quick-Step
  'INEOS Grenadiers',
  'Red Bull',                    // Red Bull-Bora-Hansgrohe
  'Decathlon CMA CGM',
];

// ---- Helpers ----
function isPastRace(r) {
  return r.raceDate <= TODAY && r.gender === 'men' && (r.rating === 4 || r.rating === 5);
}

// Date-only past check. Forward "View Results" links are emitted by
// generate-race-details.js for ANY past race/stage that has results on disk
// (no gender/rating filter), so the cross-link assertion must mirror that —
// using isPastRace here made the error unreachable (gender/rating undefined).
function isPastDate(d) {
  return !!d && d <= TODAY;
}

function readJson(file) {
  try { return JSON.parse(fs.readFileSync(file, 'utf8')); } catch { return null; }
}

function findRider(id) { return ALL_TRACKED.find(r => r.id === id || r.slug === id) || null; }

// Detect stub / placeholder content in a race-result JSON
function isRaceStub(result) {
  if (!result) return true;
  // In-progress races are allowed thin podiums + narrative
  if (result.inProgress) {
    // Still require some prose
    return !(result.tldr && result.tldr.length > 80);
  }
  const tldrShort = !result.tldr || result.tldr.length < 80;
  const noPodium = !Array.isArray(result.podium) || result.podium.length < 1;
  const podiumOnlyPlaceholder = (result.podium || []).length === 1 && /pending|in progress|—/i.test(result.podium[0].team || '');
  const noNarrative = !result.narrative || !(result.narrative.headline || result.narrative.openingMoves || result.narrative.body);
  // Explicit stub marker
  const explicitStub = result.tldr && /\bstub\b|sourcing thin|pending full analysis|pending source coverage/i.test(result.tldr);
  return tldrShort || noPodium || podiumOnlyPlaceholder || noNarrative || explicitStub;
}

function isStageStub(result) {
  if (!result) return true;
  const tldrShort = !result.tldr || result.tldr.length < 40;
  const noNarrative = !result.narrative || !(result.narrative.body || result.narrative.headline);
  return tldrShort && noNarrative;
}

// ---- Section: Race overviews ----
function checkRaces() {
  const expected = RACE_DATA.races.filter(r => isPastRace(r) && !isCyclocrossRace(r.id));
  const expectedCx = RACE_DATA.races.filter(r => isPastRace(r) && r.id === CX_WORLDS_MEN);
  const errors = [];
  const warnings = [];
  const details = [];

  for (const race of [...expected, ...expectedCx]) {
    const jsonPath = path.join(DATA, 'results/races', `${race.id}.json`);
    const htmlPath = path.join(OUT, 'results/race', `${race.id}.html`);
    const hasJson = fs.existsSync(jsonPath);
    const hasHtml = fs.existsSync(htmlPath);
    const result = hasJson ? readJson(jsonPath) : null;
    const stub = result ? isRaceStub(result) : false;

    const entry = { id: race.id, name: race.name, date: race.raceDate, hasJson, hasHtml, stub };
    details.push(entry);

    // Missing JSON is a backfill-in-progress gap → warning in CI (non-strict),
    // promoted to an error under --strict (nightly report). Keeps unrelated
    // pushes green until the result is researched & published.
    if (!hasJson) warnings.push(`race missing JSON: ${race.id} (${race.name}, ${race.raceDate})`);
    // Hard error in all modes: data exists but the page didn't render (build regression).
    if (hasJson && !hasHtml) errors.push(`race JSON exists but HTML missing: ${race.id}`);
    // Warnings: stubs (could be hard error too, depending on strict mode)
    if (hasJson && stub) warnings.push(`race is a stub: ${race.id} (thin tldr/podium/narrative or marked as stub)`);
  }

  return { expected: expected.length + expectedCx.length, errors, warnings, details };
}

// ---- Section: Stages ----
function checkStages() {
  const expected = [];
  for (const race of RACE_DATA.races) {
    if (!isPastRace(race)) continue;
    if (isCyclocrossRace(race.id)) continue;
    const stages = race.stages || [];
    for (const s of stages) {
      if (s.stageType === 'rest-day') continue;
      // Strict less-than: a stage whose date equals TODAY (UTC) might still be in progress
      // (e.g. UTC date rolled over but the European race day hasn't started). Such stages
      // are surfaced on the next day's test run.
      if (!s.date || s.date >= TODAY) continue;
      expected.push({ raceId: race.id, raceName: race.name, stageNumber: s.stageNumber, date: s.date });
    }
  }
  const errors = [];
  const warnings = [];
  const details = [];
  for (const x of expected) {
    const stageId = `${x.raceId}-stage-${x.stageNumber}`;
    const jsonPath = path.join(DATA, 'results/stages', `${stageId}.json`);
    const htmlPath = path.join(OUT, 'results/race', `${stageId}.html`);
    const hasJson = fs.existsSync(jsonPath);
    const hasHtml = fs.existsSync(htmlPath);
    const result = hasJson ? readJson(jsonPath) : null;
    const stub = result ? isStageStub(result) : false;
    details.push({ ...x, hasJson, hasHtml, stub });
    // Missing JSON is a backfill-in-progress gap → warning in CI (non-strict),
    // promoted to an error under --strict (nightly report). Without this, every
    // push fails for the day or two between a stage racing and its results being
    // researched & published — which is what spammed CI failure emails.
    if (!hasJson) warnings.push(`stage missing JSON: ${stageId} (${x.raceName}, ${x.date})`);
    if (hasJson && !hasHtml) errors.push(`stage JSON exists but HTML missing: ${stageId}`);
    if (hasJson && stub) warnings.push(`stage is a stub: ${stageId}`);
  }
  return { expected: expected.length, errors, warnings, details };
}

// ---- Section: Riders ----
function checkRiders() {
  // Build the set of tracked riderIds that appear in any race or stage performance entry
  const performingRiders = new Set();
  for (const dir of ['results/races', 'results/stages']) {
    const d = path.join(DATA, dir);
    if (!fs.existsSync(d)) continue;
    for (const f of fs.readdirSync(d).filter(f => f.endsWith('.json'))) {
      const r = readJson(path.join(d, f));
      for (const p of (r?.riderPerformances || [])) {
        if (p.riderId && findRider(p.riderId)) performingRiders.add(p.riderId);
      }
    }
  }

  const ridersDir = path.join(DATA, 'results/riders');
  const errors = [];
  const warnings = [];
  const details = [];
  for (const rid of [...performingRiders].sort()) {
    const rider = findRider(rid);
    const slug = rider?.slug || rid;
    const jsonPath = path.join(ridersDir, `${rid}.json`);
    const htmlPath = path.join(OUT, 'results/rider', `${slug}.html`);
    const hasJson = fs.existsSync(jsonPath);
    const hasHtml = fs.existsSync(htmlPath);
    const data = hasJson ? readJson(jsonPath) : null;
    const arc = data?.seasonArc || '';
    const arcOk = arc.length >= 100;
    details.push({ riderId: rid, name: rider?.name || rid, hasJson, hasHtml, hasArc: !!arc, arcLength: arc.length, arcOk });
    // Hard error: HTML missing (means rider page doesn't render)
    if (!hasHtml) errors.push(`rider HTML missing: ${rid}`);
    // Warning: no seasonArc paragraph
    if (!hasJson) warnings.push(`rider has no seasonArc JSON: ${rid}`);
    else if (!arcOk) warnings.push(`rider seasonArc too short (<100 chars): ${rid} (${arc.length}ch)`);
  }
  return { expected: performingRiders.size, errors, warnings, details };
}

// ---- Section: Teams ----
function checkTeamCoverage() {
  // Collect every team name mentioned in teamStories[] across all race result JSONs
  const seen = new Map(); // matchKey → [ {raceId, team} ]
  for (const f of lsJson(path.join(DATA, 'results/races'))) {
    const result = readJson(path.join(DATA, 'results/races', f));
    if (!result?.teamStories) continue;
    const raceId = f.replace('.json', '');
    for (const story of result.teamStories) {
      const team = story.team || '';
      for (const key of PRINCIPAL_TEAMS) {
        if (team.toLowerCase().includes(key.toLowerCase().split('-')[0]) ||
            team.toLowerCase().includes(key.toLowerCase().split(' ')[0])) {
          if (!seen.has(key)) seen.set(key, []);
          seen.get(key).push({ raceId, team });
          break;
        }
      }
    }
  }
  const errors = [];
  const warnings = [];
  const details = [];
  // Spelling drift: every team name in teamStories[] should be the house
  // spelling from lib/team-names.js (the teams page groups by it; the daily
  // routine writes whatever the source article used). Soft warning only —
  // fix with: node scripts/normalize-team-names.js --write
  const drift = new Map();
  for (const f of lsJson(path.join(DATA, 'results/races'))) {
    const result = readJson(path.join(DATA, 'results/races', f));
    if (!result?.teamStories) continue;
    const meta = RACE_DATA.races.find(r => r.id === f.replace('.json', ''));
    for (const story of result.teamStories) {
      if (!story.team) continue;
      const c = canonicalTeam(story.team, { gender: meta?.gender, date: result.raceDate || meta?.raceDate });
      if (c.name !== story.team && !c.former) drift.set(`${story.team} → ${c.name}`, (drift.get(`${story.team} → ${c.name}`) || 0) + 1);
    }
  }
  // A season with no race results yet (right after a rollover) has nothing to
  // cover — eight "no coverage" warnings there would be noise, and would fail
  // --strict for no reason.
  if (lsJson(path.join(DATA, 'results/races')).length === 0) {
    return { expected: 0, errors, warnings, details };
  }
  for (const [k, n] of drift) warnings.push(`team name not house spelling (${n}×): ${k} — run scripts/normalize-team-names.js --write`);
  for (const team of PRINCIPAL_TEAMS) {
    const appearances = seen.get(team) || [];
    details.push({ team, appearances: appearances.length, racesFeatured: appearances.map(a => a.raceId).slice(0, 6) });
    if (appearances.length === 0) {
      warnings.push(`team has no narrative coverage in any race result: ${team}`);
    } else if (appearances.length < 3) {
      warnings.push(`team has thin coverage (only ${appearances.length} race(s)): ${team}`);
    }
  }
  return { expected: PRINCIPAL_TEAMS.length, errors, warnings, details };
}

// ---- Section: Cross-links (calendar → results) ----
// Asserts that every past stage/race with results data has a forward
// "View Results" link in the spoiler-safe calendar HTML. Catches the
// regression class that prompted plan ok-i-found-the-ancient-grove.
function checkCrossLinks() {
  const errors = [];
  const warnings = [];
  const details = [];

  const stagesDir = path.join(DATA, 'results/stages');
  const racesDir = path.join(DATA, 'results/races');
  const ridersDir = path.join(DATA, 'results/riders');
  const calendarStagesDir = path.join(OUT, 'race-details');
  const calendarRidersDir = path.join(OUT, 'riders');
  const calendarRidersWomenDir = path.join(OUT, 'riders-women');

  // Stage cross-links: each past stage results JSON must be linked from its
  // calendar-side stage detail page.
  if (fs.existsSync(stagesDir)) {
    for (const f of fs.readdirSync(stagesDir).filter(f => f.endsWith('.json'))) {
      const m = f.match(/^(.+?)-stage-(\d+)\.json$/);
      if (!m) continue;
      const [, raceId, stageN] = m;
      const stageData = readJson(path.join(stagesDir, f));
      const stageDate = stageData?.stageDate;
      // Only require the link if the stage has a generated calendar HTML page.
      const calendarHtml = path.join(calendarStagesDir, `${raceId}-stage-${stageN}.html`);
      if (!fs.existsSync(calendarHtml)) {
        details.push({ kind: 'stage', id: `${raceId}-S${stageN}`, hasCalendarHtml: false, hasLink: null });
        continue;
      }
      const html = fs.readFileSync(calendarHtml, 'utf8');
      const expectedHref = `../results/race/${raceId}-stage-${stageN}.html`;
      const hasLink = html.includes(expectedHref);
      details.push({ kind: 'stage', id: `${raceId}-S${stageN}`, date: stageDate, hasCalendarHtml: true, hasLink });
      if (isPastDate(stageDate) && !hasLink) {
        errors.push(`past stage missing forward link in calendar HTML: ${raceId}-stage-${stageN}`);
      }
    }
  }

  // Race overview cross-links
  if (fs.existsSync(racesDir)) {
    for (const f of fs.readdirSync(racesDir).filter(f => f.endsWith('.json'))) {
      const raceId = f.replace('.json', '');
      const raceData = readJson(path.join(racesDir, f));
      const calendarHtml = path.join(calendarStagesDir, `${raceId}.html`);
      if (!fs.existsSync(calendarHtml)) {
        details.push({ kind: 'race', id: raceId, hasCalendarHtml: false, hasLink: null });
        continue;
      }
      const html = fs.readFileSync(calendarHtml, 'utf8');
      const expectedHref = `../results/race/${raceId}.html`;
      const hasLink = html.includes(expectedHref);
      details.push({ kind: 'race', id: raceId, date: raceData?.raceDate, hasCalendarHtml: true, hasLink });
      if (isPastDate(raceData?.raceDate) && !hasLink) {
        errors.push(`past race missing forward link in calendar HTML: ${raceId}`);
      }
    }
  }

  // Rider cross-links — assert every results-side rider page has a forward
  // link from its calendar-side counterpart.
  if (fs.existsSync(ridersDir)) {
    for (const f of fs.readdirSync(ridersDir).filter(f => f.endsWith('.json'))) {
      const slug = f.replace('.json', '');
      const candidates = [
        path.join(calendarRidersDir, `${slug}.html`),
        path.join(calendarRidersWomenDir, `${slug}.html`),
      ];
      const calendarHtml = candidates.find(p => fs.existsSync(p));
      if (!calendarHtml) {
        warnings.push(`rider has season JSON but no calendar-side page: ${slug}`);
        details.push({ kind: 'rider', id: slug, hasCalendarHtml: false, hasLink: null });
        continue;
      }
      const html = fs.readFileSync(calendarHtml, 'utf8');
      const expectedHref = `../results/rider/${slug}.html`;
      const hasLink = html.includes(expectedHref);
      details.push({ kind: 'rider', id: slug, hasCalendarHtml: true, hasLink });
      if (!hasLink) {
        errors.push(`rider with season data missing forward link from calendar page: ${slug}`);
      }
    }
  }

  return { errors, warnings, details };
}

// ---- Section: Photos / placeholders ----
// Rider photos were removed pending licensing (2026-07). Rider pages and cards
// now render generated initials placeholders (see lib/site-chrome.js). This
// section therefore checks that (a) no rider still carries a photoUrl pointing
// at a removed image, and (b) the generated placeholders actually render.
function checkPhotos() {
  const errors = [];
  const warnings = [];
  const details = [];

  const rostersToCheck = [
    { path: 'riders.json', label: 'men' },
    { path: 'riders-women.json', label: 'women' },
    { path: 'outsiders.json', label: 'outsiders' },
  ];

  // Guard against a stale photoUrl re-appearing (e.g. fetch-rider-photos re-run).
  for (const roster of rostersToCheck) {
    const fp = path.join(DATA, roster.path);
    if (!fs.existsSync(fp)) continue;
    const data = readJson(fp);
    for (const r of (data?.riders || [])) {
      const slug = r.slug || r.id;
      if (r.photoUrl) {
        warnings.push(`rider still has photoUrl (photos removed pending licensing): ${slug} (${roster.label})`);
        details.push({ kind: 'photo', id: slug, roster: roster.label, photoUrl: r.photoUrl });
      }
    }
  }

  // Placeholders must render in the generated index. Absence means the
  // placeholder wiring is broken and cards would show empty photo frames.
  const riderIndexHtml = path.join(OUT, 'riders.html');
  if (fs.existsSync(riderIndexHtml)) {
    const html = fs.readFileSync(riderIndexHtml, 'utf8');
    const count = (html.match(/class="rider-ph"/g) || []).length;
    if (count === 0) {
      errors.push(`riders.html has no rider placeholders ("rider-ph") — placeholder rendering is broken`);
    }
    details.push({ kind: 'placeholder', id: 'riders.html', placeholders: count });
  }

  return { expected: details.length, errors, warnings, details };
}

// ---- Section: Manifest ----
function checkManifest() {
  const errors = [];
  const warnings = [];
  const manifestPath = path.join(OUT, 'results/_assets/manifest.json');
  if (!fs.existsSync(manifestPath)) {
    errors.push(`manifest missing: ${season.rel(manifestPath)} — run npm run build:assets`);
    return { errors, warnings, details: null };
  }
  const m = readJson(manifestPath);
  const racesDisk = new Set(lsJson(path.join(DATA, 'results/races')).map(f => f.replace('.json', '')));
  const stagesDisk = new Set(lsJson(path.join(DATA, 'results/stages')).map(f => f.replace('.json', '')));
  const ridersDisk = new Set(lsJson(path.join(DATA, 'results/riders')).map(f => f.replace('.json', '')));
  const manifestRaces = new Set(m.races || []);
  const manifestStages = new Set(m.stages || []);
  const manifestRiders = new Set(m.riders || []);

  const missingFromManifest = (disk, mani, kind) => {
    for (const x of disk) if (!mani.has(x)) warnings.push(`${kind} on disk but missing from manifest: ${x}`);
  };
  const orphanedInManifest = (disk, mani, kind) => {
    for (const x of mani) if (!disk.has(x)) errors.push(`${kind} in manifest but JSON missing: ${x}`);
  };

  missingFromManifest(racesDisk, manifestRaces, 'race');
  missingFromManifest(stagesDisk, manifestStages, 'stage');
  // Rider check is fuzzier — a rider in the manifest might come from race performances rather than a JSON file
  orphanedInManifest(racesDisk, manifestRaces, 'race');
  orphanedInManifest(stagesDisk, manifestStages, 'stage');

  return {
    errors, warnings,
    details: {
      manifestRaces: manifestRaces.size, racesDisk: racesDisk.size,
      manifestStages: manifestStages.size, stagesDisk: stagesDisk.size,
      manifestRiders: manifestRiders.size, ridersDisk: ridersDisk.size,
    },
  };
}

// ---- Section: Spoiler gates (season-scoped localStorage keys) ----
// SAFETY CRITICAL. A reader who ticked "I'm caught up" in one season must not
// find another season's results pre-unlocked. lib/season.js#storageKey decides
// the key names; this asserts every generated results page actually uses them:
//   - the season's own all-clear key, and no other season's
//   - rider / teams "seen" keys scoped the same way
//   - the "stop asking" checkbox names this season
function checkGateKeys() {
  const errors = [];
  const warnings = [];
  const allClear = season.storageKey('all-clear');
  const seenRider = season.storageKey('seen-rider');
  const seenTeams = season.storageKey('seen-teams');
  const label = `for the rest of the ${season.year} season`;
  const pages = [];
  for (const dir of ['results/race', 'results/rider']) {
    const d = path.join(OUT, dir);
    if (!fs.existsSync(d)) continue;
    for (const f of fs.readdirSync(d).filter(f => f.endsWith('.html'))) pages.push({ rel: `${dir}/${f}`, kind: dir === 'results/rider' ? 'rider' : 'race' });
  }
  if (fs.existsSync(path.join(OUT, 'results/teams.html'))) pages.push({ rel: 'results/teams.html', kind: 'teams' });

  for (const p of pages) {
    const html = fs.readFileSync(path.join(OUT, p.rel), 'utf8');
    const keys = [...html.matchAll(/'(nsc:results:[^']*)'/g)].map(m => m[1]);
    if (!keys.includes(allClear)) errors.push(`${p.rel}: gate does not use this season's all-clear key "${allClear}"`);
    for (const k of keys) {
      if (/^nsc:results:all-clear(:|$)/.test(k) && k !== allClear) errors.push(`${p.rel}: gate reads another season's key "${k}"`);
      if (/^nsc:results:seen-rider(:|$)/.test(k) && k !== `${seenRider}:`) errors.push(`${p.rel}: rider gate key "${k}" is not season-scoped (expected "${seenRider}:")`);
      if (/^nsc:results:seen-teams(:|$)/.test(k) && k !== seenTeams) errors.push(`${p.rel}: teams gate key "${k}" is not season-scoped (expected "${seenTeams}")`);
    }
    if (p.kind === 'rider' && !keys.includes(`${seenRider}:`)) errors.push(`${p.rel}: rider gate key "${seenRider}:" not found`);
    if (p.kind === 'teams' && !keys.includes(seenTeams)) errors.push(`${p.rel}: teams gate key "${seenTeams}" not found`);
    if (!html.includes(label)) errors.push(`${p.rel}: "stop asking" checkbox does not name the ${season.year} season`);
    if (!html.includes('id="spoiler-gate"') || !html.includes('<div id="content" hidden>')) errors.push(`${p.rel}: spoiler gate markup missing`);
  }
  return { expected: pages.length, errors: errors.slice(0, 40), warnings, details: null };
}

// ---- Section: The talk afterwards (result.talk) ----
// Optional; a section that is there must be well formed (lib/race-buzz.js).
function checkTalk() {
  const errors = [], details = [];
  for (const [dir, day] of [['results/races', r => r.raceDate], ['results/stages', r => r.stageDate]]) {
    for (const f of lsJson(path.join(DATA, dir))) {
      const r = readJson(path.join(DATA, dir, f));
      if (!r?.talk) continue;
      details.push({ id: f.replace('.json', '') });
      // Never print an item: this output can end up where the owner reads it.
      for (const p of talkProblems(r, day(r))) errors.push(`talk section of ${f.replace('.json', '')}: ${p}`);
    }
  }
  return { expected: details.length, errors, warnings: [], details };
}

// ---- Run all checks ----
function run() {
  const sections = {
    races: checkRaces(),
    stages: checkStages(),
    riders: checkRiders(),
    teams: checkTeamCoverage(),
    crossLinks: checkCrossLinks(),
    photos: checkPhotos(),
    manifest: checkManifest(),
    gateKeys: checkGateKeys(),
    talk: checkTalk(),
  };

  // Under --strict (nightly report), promote backfill-in-progress warnings to
  // errors so the nightly run still surfaces missing results data and the
  // seasonArc regression class from plan ok-i-found-the-ancient-grove. In
  // non-strict CI these stay warnings so unrelated pushes don't fail (and stop
  // spamming failure emails) just because yesterday's stage isn't backfilled yet.
  if (STRICT) {
    const promote = (section, prefix) => {
      const warns = section.warnings || [];
      const promoted = warns.filter(w => w.startsWith(prefix));
      section.errors = (section.errors || []).concat(promoted);
      section.warnings = warns.filter(w => !w.startsWith(prefix));
    };
    promote(sections.riders, 'rider has no seasonArc JSON:');
    promote(sections.races, 'race missing JSON:');
    promote(sections.stages, 'stage missing JSON:');
  }

  // Output
  if (JSON_OUT) {
    console.log(JSON.stringify({ today: TODAY, sections }, null, 2));
  } else {
    print(sections);
  }

  // Exit code
  const totalErrors = Object.values(sections).reduce((a, s) => a + (s.errors?.length || 0), 0);
  const totalWarnings = Object.values(sections).reduce((a, s) => a + (s.warnings?.length || 0), 0);
  if (totalErrors > 0) process.exit(1);
  if (STRICT && totalWarnings > 0) process.exit(1);
  process.exit(0);
}

function print(sections) {
  const totalErrors = Object.values(sections).reduce((a, s) => a + (s.errors?.length || 0), 0);
  const totalWarnings = Object.values(sections).reduce((a, s) => a + (s.warnings?.length || 0), 0);

  console.log(paint(`═══ Results Subsystem Completeness — ${season.year}${season.isArchive ? ' (archive)' : ''} ═══`, c.bold));
  console.log(`As of ${TODAY} · ${ALL_TRACKED.length} tracked riders · ${RACE_DATA.races.length} total races on calendar\n`);

  printSection('Race overviews',      sections.races,    'race');
  printSection('Stages',              sections.stages,   'stage');
  printSection('Rider season pages',  sections.riders,   'rider');
  printSection('Team narrative coverage', sections.teams, 'team');
  printSection('Cross-links (calendar → results)', sections.crossLinks, null);
  printSection('Photos',              sections.photos,   'photo');
  printSection('Manifest consistency',sections.manifest, null);
  printSection('Spoiler gates (season keys)', sections.gateKeys, null);
  printSection('The talk afterwards', sections.talk, null);

  console.log(paint('═══ Summary ═══', c.bold));
  const stat = (k, n, code) => paint(`${k}: ${n}`, code);
  console.log(`  ${stat('errors', totalErrors, totalErrors ? c.red : c.green)}    ${stat('warnings', totalWarnings, totalWarnings ? c.yellow : c.green)}`);
  if (totalErrors === 0 && totalWarnings === 0) {
    console.log(paint('\n  ✓ All checks pass.', c.green + c.bold));
  } else if (totalErrors === 0) {
    console.log(paint(`\n  ✓ No errors. ${totalWarnings} soft warning(s).`, c.yellow));
    if (STRICT) console.log(paint('    Running in --strict mode — warnings will fail the run.', c.dim));
  } else {
    console.log(paint(`\n  ✗ ${totalErrors} error(s) — completeness gaps to address.`, c.red + c.bold));
  }
}

function printSection(title, section, _kind) {
  const errCount = section.errors?.length || 0;
  const warnCount = section.warnings?.length || 0;
  const exp = section.expected != null ? `expected ${section.expected}` : '';
  let head;
  if (errCount === 0 && warnCount === 0) head = paint(`✓ ${title}${exp ? ' (' + exp + ')' : ''}`, c.green);
  else if (errCount === 0) head = paint(`! ${title}${exp ? ' (' + exp + ')' : ''} — ${warnCount} warning(s)`, c.yellow);
  else head = paint(`✗ ${title}${exp ? ' (' + exp + ')' : ''} — ${errCount} error(s), ${warnCount} warning(s)`, c.red);
  console.log(head);

  for (const e of (section.errors || [])) console.log(paint(`    error  · ${e}`, c.red));
  for (const w of (section.warnings || [])) console.log(paint(`    warn   · ${w}`, c.yellow));

  if (VERBOSE && Array.isArray(section.details)) {
    for (const d of section.details) {
      const ok = (d.hasJson === undefined || d.hasJson) && (d.hasHtml === undefined || d.hasHtml) && !d.stub;
      const mark = ok ? paint('✓', c.green) : paint('•', c.dim);
      const summary = [
        d.id || d.raceId || d.riderId || d.team,
        d.name && d.name !== d.id ? `(${d.name})` : '',
        d.stageNumber != null ? `S${d.stageNumber}` : '',
        d.date || '',
        d.appearances != null ? `${d.appearances} appearance(s)` : '',
        d.arcLength != null ? `arc ${d.arcLength}ch` : '',
      ].filter(Boolean).join(' ');
      console.log(`    ${mark} ${summary}`);
    }
  }
  console.log('');
}

run();
