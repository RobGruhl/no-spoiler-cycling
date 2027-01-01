#!/usr/bin/env node
/**
 * Season rollover — the once-a-year tool that archives the current season and
 * opens the next one.
 *
 *   node scripts/rollover-season.js --to 2027 --dry-run    preview, change nothing
 *   node scripts/rollover-season.js --to 2027              do it
 *   node scripts/rollover-season.js --to 2027 --accept-open-work
 *                                                          do it although the pre-flight found unfinished work
 *
 * Refuses unless --to is exactly the current season + 1 (the current season is
 * event.year in data/race-data.json) and data/seasons/<current>/ does not exist.
 * NSC_SEASON / --season are ignored: a rollover always acts on the live season.
 *
 * PRE-FLIGHT. An archive is frozen, and after the rollover the worklists and the
 * daily routines look at the new season only. Work still open in the season
 * being archived therefore stays open for good: results hubs marked
 * inProgress, footage waiting for review, results without a watchability score.
 * The script lists that work first and refuses to continue until it is drained
 * or --accept-open-work says the gap is accepted. (The 2026 season was archived
 * before this check existed, with exactly such work open.)
 *
 * What it does, in order:
 *   1. ARCHIVE THE DATA   data/{race-data,riders,riders-women,riders-cyclocross-*,
 *                         outsiders}.json and data/results/ move, untouched, to
 *                         data/seasons/<current>/.
 *   2. CLEAR THE OUTPUT   the current season's GENERATED pages are removed from
 *                         the repo root (index.html, riders*.html, 404.html, the
 *                         *.html under riders/, riders-women/, race-details/,
 *                         results/race/, results/rider/, plus results/teams.html).
 *                         results/_assets/manifest.json MOVES to <current>/results/
 *                         _assets/ (it is the archive's index, timestamp and all).
 *                         Hand-maintained
 *                         files — shared.css, results/_assets/{results.css,
 *                         inject-link.js}, about/privacy/site-info — stay.
 *                         The archive's pages are NOT written here: the normal
 *                         build produces them under <current>/ (see checklist).
 *   3. SEED THE NEW SEASON  an empty data/race-data.json for --to (this script is
 *                         the sanctioned writer of that file), last season's
 *                         riders carried over with their identity intact but
 *                         raceProgram reset (they are re-scraped later), an empty
 *                         outsiders.json, and an empty-but-valid data/results/.
 *   4. ROOT PAGES         refresh the "Past seasons" marker block in the
 *                         hand-maintained about / privacy / site-info pages.
 *
 * Shared, season-independent files (data/broadcasters.json,
 * data/broadcast-rights.json, lib/) are not touched.
 *
 * The move is not transactional, so every precondition is checked BEFORE the
 * first file is touched; run it on a clean git tree so `git status` shows
 * exactly what it did (and `git checkout`/`git clean` can undo it).
 *
 * INTERRUPTED RUN. If the script dies between step 1 and the end, the data is
 * half moved and every generator refuses to start. Running the rollover again
 * recognises that state and prints the recovery (restore the tree from git,
 * then run again); it never tries to guess its way forward.
 *
 * Imports lib/season-core.js, not lib/season.js: the latter resolves the active
 * season on import and would throw in exactly the half-moved state above.
 */

import fs from 'fs';
import path from 'path';
import { REPO_ROOT, readSeasonYear, listArchives } from '../lib/season-core.js';
import { syncRootPages } from '../lib/root-pages.js';
import { footageStatus, hasFootageUrl } from '../lib/footage-review.js';

const args = process.argv.slice(2);
const DRY = args.includes('--dry-run');
const ACCEPT_OPEN_WORK = args.includes('--accept-open-work');
const toIdx = args.indexOf('--to');
const TO_RAW = toIdx !== -1 ? args[toIdx + 1] : (args.find(a => a.startsWith('--to=')) || '').slice(5);

const SEASON_FILES = [
  'race-data.json',
  'riders.json',
  'riders-women.json',
  'riders-cyclocross-men.json',
  'riders-cyclocross-women.json',
  'outsiders.json',
];
// Rider tables carried into the new season (programme reset). outsiders.json is
// emptied instead: an outsider is a pick for one particular season.
const CARRIED_RIDER_FILES = ['riders.json', 'riders-women.json', 'riders-cyclocross-men.json', 'riders-cyclocross-women.json'];
const RESULT_KINDS = ['races', 'stages', 'riders'];

// Generated output at the repo root. Directories are emptied of *.html only —
// anything else in them (a static asset, say) is not ours to delete.
const OUTPUT_FILES = ['index.html', 'riders.html', 'riders-women.html', '404.html', 'results/teams.html'];
// The results manifest is the one generated file worth keeping as-is: it moves into the archive tree.
const MANIFEST = 'results/_assets/manifest.json';
const OUTPUT_HTML_DIRS = ['riders', 'riders-women', 'race-details', 'results/race', 'results/rider'];

const rel = p => path.relative(REPO_ROOT, p).split(path.sep).join('/');
const say = msg => console.log(msg);
const act = msg => console.log(`${DRY ? '[dry-run] would ' : ''}${msg}`);

function fail(msg) {
  console.error(`✗ rollover refused: ${msg}`);
  process.exit(1);
}

// ---- preconditions -------------------------------------------------------------
if (!/^\d{4}$/.test(String(TO_RAW || ''))) {
  console.error('Usage: node scripts/rollover-season.js --to YYYY [--dry-run] [--accept-open-work]');
  process.exit(2);
}
const TO = Number(TO_RAW);
const dataDir = path.join(REPO_ROOT, 'data');

// ---- interrupted earlier run? ---------------------------------------------------
// Recovery is the same in every half-moved state: put the tree back, run again.
const RECOVERY = y => [
  '  Recover (the rollover is meant to run on a clean git tree):',
  '    git status                      # confirm the only changes are the rollover\'s',
  '    git checkout -- .               # restore the moved / removed / edited tracked files  (DISCARDS all uncommitted changes)',
  `    git clean -fd data/seasons/${y} ${y} data/results    # drop what the interrupted run created`,
  `    node scripts/rollover-season.js --to ${TO} --dry-run   # then start again`,
].join('\n');
const liveRaceData = path.join(dataDir, 'race-data.json');
if (!fs.existsSync(liveRaceData)) {
  const stranded = listArchives(REPO_ROOT).filter(y => y === TO - 1);
  if (stranded.length) {
    fail(`data/race-data.json is missing but data/seasons/${TO - 1}/race-data.json exists — an earlier rollover to ${TO} was interrupted after the data move, before the new season was seeded.\n${RECOVERY(TO - 1)}`);
  }
  fail('data/race-data.json is missing, and no archive explains it — restore it from git before running a rollover');
}
const current = readSeasonYear(liveRaceData);
const archiveDir = path.join(dataDir, 'seasons', String(current));

if (current === TO && listArchives(REPO_ROOT).includes(TO - 1)) {
  // Seeding writes race-data.json first; anything it writes after that may be missing.
  const expected = [...['riders.json', 'riders-women.json', 'riders-cyclocross-men.json', 'riders-cyclocross-women.json', 'outsiders.json'],
    'results/races', 'results/stages', 'results/riders', 'results/watchability.json', 'results/watchability-notes.json'];
  const gone = expected.filter(f => !fs.existsSync(path.join(dataDir, f)));
  if (gone.length) {
    fail(`the rollover to ${TO} was interrupted while seeding the new season — missing: ${gone.map(f => 'data/' + f).join(', ')}.\n${RECOVERY(TO - 1)}`);
  }
  fail(`the ${TO} season is already live and ${TO - 1} is already archived — nothing to do (the next rollover is --to ${TO + 1})`);
}
if (TO !== current + 1) fail(`--to must be ${current + 1} (the current season is ${current}); got ${TO}`);
if (fs.existsSync(archiveDir)) fail(`${rel(archiveDir)}/ already exists — the ${current} season has been archived before`);
if (listArchives(REPO_ROOT).includes(TO)) fail(`data/seasons/${TO}/ exists — ${TO} is already an archive`);
for (const f of SEASON_FILES) {
  if (!fs.existsSync(path.join(dataDir, f))) fail(`expected season file missing: data/${f}`);
}
if (!fs.existsSync(path.join(dataDir, 'results'))) fail('expected data/results/ missing');
const archiveOut = path.join(REPO_ROOT, String(current));
if (fs.existsSync(archiveOut) && fs.readdirSync(archiveOut).length) {
  fail(`${current}/ already exists at the repo root and is not empty — move it aside first`);
}

const readJson = f => JSON.parse(fs.readFileSync(f, 'utf8'));
const writeJson = (f, obj, { trailingNewline = false } = {}) => {
  fs.mkdirSync(path.dirname(f), { recursive: true });
  fs.writeFileSync(f, JSON.stringify(obj, null, 2) + (trailingNewline ? '\n' : ''));
};

const now = new Date().toISOString();
const currentData = readJson(path.join(dataDir, 'race-data.json'));
const counts = {
  races: (currentData.races || []).length,
  results: Object.fromEntries(RESULT_KINDS.map(k => {
    const d = path.join(dataDir, 'results', k);
    return [k, fs.existsSync(d) ? fs.readdirSync(d).filter(f => f.endsWith('.json')).length : 0];
  })),
};

say(`Season rollover ${current} → ${TO}${DRY ? '   (dry run — nothing will change)' : ''}`);
say(`  ${current}: ${counts.races} races · results ${counts.results.races} races / ${counts.results.stages} stages / ${counts.results.riders} riders`);
say('');

// ---- 0. pre-flight: work still open in the season about to be frozen ---------------
{
  const lsJson = kind => {
    const d = path.join(dataDir, 'results', kind);
    return fs.existsSync(d) ? fs.readdirSync(d).filter(f => f.endsWith('.json')).map(f => f.slice(0, -5)).sort() : [];
  };
  const raceResults = lsJson('races');
  const stageResults = lsJson('stages');

  // (a) stage-race hubs still marked in progress (their page says "Stages published so far")
  const inProgress = raceResults.filter(id => {
    try { return readJson(path.join(dataDir, 'results', 'races', `${id}.json`)).inProgress === true; } catch { return false; }
  });

  // (b) footage the routine found that no one has approved or rejected
  let pendingFootage = 0;
  for (const race of currentData.races || []) {
    if (hasFootageUrl(race) && footageStatus(race) === 'pending') pendingFootage++;
    for (const stage of race.stages || []) if (hasFootageUrl(stage) && footageStatus(stage) === 'pending') pendingFootage++;
  }

  // (c) results with no watchability score (same units as scripts/score-watchability-worklist.js
  //     and scripts/score-tours-worklist.js)
  let scores = {};
  try { scores = readJson(path.join(dataDir, 'results', 'watchability.json')); } catch { /* none yet */ }
  const ratingOf = Object.fromEntries((currentData.races || []).map(r => [r.id, r.rating || 0]));
  const isHub = id => stageResults.some(sid => sid.startsWith(`${id}-stage-`));
  const unscored = raceResults.filter(id => !isHub(id) && scores.races?.[id] == null).length
    + stageResults.filter(sid => scores.stages?.[sid] == null).length;
  const toursUnscored = raceResults.filter(id => isHub(id) && (ratingOf[id] || 0) >= 3 && scores.tours?.[id] == null).length;

  const open = [];
  if (inProgress.length) open.push(`${inProgress.length} results hub(s) still inProgress: ${inProgress.slice(0, 6).join(', ')}${inProgress.length > 6 ? ', …' : ''}\n        → node scripts/results-worklist.js --window 400   (then refresh them: /race-rider-team-results)`);
  if (pendingFootage) open.push(`${pendingFootage} footage link(s) pending review — they will never render in the archive\n        → node scripts/review-footage.js --list   (then --approve / --reject)`);
  if (unscored) open.push(`${unscored} result(s) without a watchability score\n        → node scripts/score-watchability-worklist.js   (docs/WATCHABILITY.md)`);
  if (toursUnscored) open.push(`${toursUnscored} stage race(s) without a tour watchability score\n        → node scripts/score-tours-worklist.js`);

  say(`0. Pre-flight — work still open in ${current}`);
  if (!open.length) {
    say('   ✓ nothing open: no in-progress hubs, no pending footage, every result scored');
  } else {
    for (const o of open) say(`   ! ${o}`);
    say(`   After the rollover ${current} is a frozen archive and the worklists and daily routines look at ${TO} only,`);
    say(`   so this work would stay open (repairing it later needs NSC_SEASON=${current} NSC_ARCHIVE_WRITE=1 and a rebuild).`);
    if (!DRY && !ACCEPT_OPEN_WORK) {
      fail(`${open.length} kind(s) of open work in ${current} — drain them first, or re-run with --accept-open-work to archive the season as it is`);
    }
    say(DRY ? '   (dry run: the real run will REFUSE here unless --accept-open-work is given)' : '   --accept-open-work given: archiving the season as it is');
  }
  say('');
}

// ---- 1. archive the data -------------------------------------------------------
say(`1. Archive ${current} data → ${rel(archiveDir)}/`);
// Read the rider tables now; they are about to move.
const carried = Object.fromEntries(CARRIED_RIDER_FILES.map(f => [f, readJson(path.join(dataDir, f))]));
const outsidersShape = readJson(path.join(dataDir, 'outsiders.json'));

if (!DRY) fs.mkdirSync(archiveDir, { recursive: true });
for (const f of SEASON_FILES) {
  act(`move data/${f} → ${rel(path.join(archiveDir, f))}`);
  if (!DRY) fs.renameSync(path.join(dataDir, f), path.join(archiveDir, f));
}
act(`move data/results/ → ${rel(path.join(archiveDir, 'results'))}/`);
if (!DRY) fs.renameSync(path.join(dataDir, 'results'), path.join(archiveDir, 'results'));
if (fs.existsSync(path.join(dataDir, 'routes'))) { // course files (docs/route-views.md)
  act(`move data/routes/ → ${rel(path.join(archiveDir, 'routes'))}/`);
  if (!DRY) fs.renameSync(path.join(dataDir, 'routes'), path.join(archiveDir, 'routes'));
}
if (fs.existsSync(path.join(dataDir, 'local-tables.json'))) { // the food or drink line on each race page
  act(`move data/local-tables.json → ${rel(path.join(archiveDir, 'local-tables.json'))}`);
  if (!DRY) fs.renameSync(path.join(dataDir, 'local-tables.json'), path.join(archiveDir, 'local-tables.json'));
}
if (fs.existsSync(path.join(dataDir, 'climbing.json'))) { // climbing totals (docs/home-terrain.md)
  act(`move data/climbing.json → ${rel(path.join(archiveDir, 'climbing.json'))}`);
  if (!DRY) fs.renameSync(path.join(dataDir, 'climbing.json'), path.join(archiveDir, 'climbing.json'));
}

// ---- 2. clear the generated output from the root ---------------------------------
say('');
say(`2. Remove ${current}'s generated pages from the repo root`);
let removed = 0;
for (const f of OUTPUT_FILES) {
  const abs = path.join(REPO_ROOT, f);
  if (!fs.existsSync(abs)) continue;
  act(`remove ${f}`);
  if (!DRY) fs.rmSync(abs);
  removed++;
}
if (fs.existsSync(path.join(REPO_ROOT, MANIFEST))) {
  act(`move ${MANIFEST} → ${current}/${MANIFEST}`);
  if (!DRY) {
    fs.mkdirSync(path.dirname(path.join(archiveOut, MANIFEST)), { recursive: true });
    fs.renameSync(path.join(REPO_ROOT, MANIFEST), path.join(archiveOut, MANIFEST));
  }
}
for (const d of OUTPUT_HTML_DIRS) {
  const abs = path.join(REPO_ROOT, d);
  if (!fs.existsSync(abs)) continue;
  const html = fs.readdirSync(abs).filter(f => f.endsWith('.html'));
  act(`remove ${html.length} page(s) from ${d}/`);
  removed += html.length;
  if (DRY) continue;
  for (const f of html) fs.rmSync(path.join(abs, f));
  // Drop the directory only if nothing else lives in it.
  if (fs.readdirSync(abs).length === 0) fs.rmdirSync(abs);
  else say(`   kept ${d}/ (holds non-generated files: ${fs.readdirSync(abs).join(', ')})`);
}

// ---- 3. seed the new season ------------------------------------------------------
say('');
say(`3. Seed the ${TO} season in data/`);
const seedRaceData = {
  lastUpdated: now,
  event: { name: `UCI Elite Cycling Calendar ${TO}`, location: 'Worldwide', year: TO },
  races: [],
};
act(`write data/race-data.json (event.year ${TO}, 0 races)`);
if (!DRY) writeJson(path.join(dataDir, 'race-data.json'), seedRaceData);

for (const f of CARRIED_RIDER_FILES) {
  const src = carried[f];
  const riders = (src.riders || []).map(r => ({ ...r, raceProgram: { status: 'unannounced', races: [] } }));
  act(`write data/${f} (${riders.length} riders carried over, raceProgram reset)`);
  if (!DRY) writeJson(path.join(dataDir, f), { ...src, lastUpdated: now, riders });
}
act('write data/outsiders.json (empty)');
if (!DRY) writeJson(path.join(dataDir, 'outsiders.json'), { ...outsidersShape, lastUpdated: now, riders: [] });

for (const k of RESULT_KINDS) {
  act(`create data/results/${k}/.gitkeep`);
  if (!DRY) {
    fs.mkdirSync(path.join(dataDir, 'results', k), { recursive: true });
    fs.writeFileSync(path.join(dataDir, 'results', k, '.gitkeep'), '');
  }
}
// Shapes lib/watchability.js and scripts/score-watchability-merge.js read/write.
act('write data/results/watchability.json + watchability-notes.json (empty)');
if (!DRY) {
  writeJson(path.join(dataDir, 'results', 'watchability.json'), {
    generatedBy: 'opus-subagents',
    generatedAt: now.slice(0, 10),
    rubric: 'docs/WATCHABILITY.md',
    races: {},
    stages: {},
    tours: {},
  }, { trailingNewline: true });
  writeJson(path.join(dataDir, 'results', 'watchability-notes.json'), { generatedBy: 'opus-subagents', notes: {} }, { trailingNewline: true });
}

// ---- 4. root pages -----------------------------------------------------------------
say('');
say('4. Refresh "Past seasons" in the hand-maintained root pages');
const archivesAfter = [...new Set([...listArchives(REPO_ROOT), current])].sort((a, b) => a - b);
for (const r of syncRootPages(REPO_ROOT, archivesAfter, { dryRun: DRY })) {
  if (r.missing) say(`   ! ${r.file} not found`);
  else if (r.missingMarker) say(`   ! ${r.file} has no <!-- past-seasons:start/end --> markers — add the link by hand`);
  else act(`${r.changed ? 'update' : 'leave (already current)'} ${r.file}`);
}

// ---- checklist ---------------------------------------------------------------------
say('');
say(DRY ? 'Dry run complete — nothing was changed.' : `✓ ${current} archived, ${TO} seeded (${removed} generated files removed from the root).`);
say('');
say('Follow-up checklist');
say('  [ ] Daily cloud routines (results 19:23 UTC, footage 08:23 UTC) commit to main: pause them, or `git fetch` and rebase right before pushing — a routine commit made against the old layout will conflict with the move');
say(`  [ ] Build the archive FIRST: NSC_SEASON=${current} npm run build:archive   (404.html reads the archive's rider pages)`);
say('  [ ] Build the live season:  npm run build:all && npm run build:results');
say(`  [ ] Test the archive:       NSC_SEASON=${current} npm test && NSC_SEASON=${current} npm run test:smoke && NSC_SEASON=${current} npm run test:results`);
say('  [ ] Test the live season:   npm test && npm run test:smoke && npm run test:results && npm run test:site-links && npm run test:archives');
say(`  [ ] Open ${current}/index.html (banner + link back) and index.html ("Past seasons: ${current}") in a browser`);
say(`  [ ] Results gates: confirm ${TO} pages use the :${TO} localStorage keys (npm run test:results checks this)`);
say(`  [ ] Add the ${TO} calendar with scripts/add-race.js (ids must carry the season year, e.g. "paris-roubaix-${TO}", "cx-world-championships-${TO}-men")`);
say(`  [ ] Re-scrape rider rankings/programmes (riders were carried over with raceProgram reset; rank and points shown on the ${TO} rider pages are still last season's until then)`);
say(`  [ ] Research helpers: lib/perplexity-utils.js and lib/firecrawl-utils.js take the year as a parameter — pass ${TO} explicitly (or update their defaults), or previews are researched from the ${current} edition`);
say(`  [ ] data/broadcast-rights.json is shared and keyed by year — add ${TO} facts as they are verified`);
say(`  [ ] lib/team-names.js is shared — record a rename as the new \`name\` plus \`former: [{ name, until }]\`; never edit a past name (the ${current} archive shows the name valid at its season end)`);
say(`  [ ] Daily cloud routines: check their trigger prompts and path guards for the new season (docs/daily-*-routine.md)`);
say(`  [ ] Path guard: .github/scripts/check-paths.mjs must allow 404.html, ${current}/** and data/seasons/${current}/** — change the canon in ~/Projects/cycling-agent first, then re-copy (CLAUDE.md)`);
say(`  [ ] Commit EVERYTHING the rollover and the builds produced, in one change: data/ (new season + data/seasons/${current}/), ${current}/ (the archive's pages and asset snapshot), the root pages and 404.html. GitHub Pages serves the repo root, so an uncommitted ${current}/ is a missing archive`);
say(`  [ ] From here on ${current}/ and data/seasons/${current}/ are frozen: rebuild only on purpose (NSC_SEASON=${current} npm run build:archive); data repairs need NSC_ARCHIVE_WRITE=1`);
say('  [ ] If this run was interrupted: run the rollover again — it detects the half-moved state and prints the recovery');
