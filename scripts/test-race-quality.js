#!/usr/bin/env node

/**
 * Race Quality Test Suite
 *
 * Validates race data quality including:
 * - Data completeness (required fields, terrain, rating)
 * - Race details (courseSummary, climbs, favorites)
 * - Broadcast quality (URLs are deep links, not root URLs)
 * - Link accessibility (optional, uses Playwright)
 * - Spoiler safety (optional, checks landing pages)
 *
 * Usage:
 *   node scripts/test-race-quality.js --race tour-down-under-2026
 *   node scripts/test-race-quality.js --from 2026-01-01 --to 2026-02-28
 *   node scripts/test-race-quality.js --race paris-roubaix-2026 --only broadcast
 *   node scripts/test-race-quality.js --race tdf-2026 --check-links
 *   node scripts/test-race-quality.js --all --compact
 *   node scripts/test-race-quality.js --race race-id --json
 */

import { readFileSync } from 'fs';
import { fileURLToPath } from 'url';
import { dirname, join } from 'path';
import {
  isValidUrl,
  isRootUrl,
  isProblematicRootUrl,
  isDeepLink,
  validateBroadcastUrl,
  validateRaceBroadcast
} from '../lib/url-validator.js';
import {
  generateReport,
  generateCompactSummary,
  generateJsonReport,
  printReport,
  printCompactSummary,
  colors,
  symbols
} from '../lib/test-reporter.js';
import { validateRace } from '../lib/race-schema.js';
import { loadRiderIndex, checkCrossRefs } from '../lib/race-cross-references.js';
import { scanRaceForSpoilers } from '../lib/spoiler-scanner.js';
import { execSync } from 'child_process';

import season from '../lib/season.js';

// The active season's race data: data/race-data.json for the live season,
// data/seasons/<year>/race-data.json with NSC_SEASON / --season (lib/season.js).
const dataPath = season.dataPath('race-data.json');

// Parse command line arguments
function parseArgs() {
  const args = process.argv.slice(2);
  const options = {
    raceId: null,
    fromDate: null,
    toDate: null,
    only: null,
    checkLinks: false,
    compact: false,
    json: false,
    all: false,
    verbose: false,
    strict: false,
    help: false
  };

  for (let i = 0; i < args.length; i++) {
    switch (args[i]) {
      case '--race':
        options.raceId = args[++i];
        break;
      case '--from':
        options.fromDate = args[++i];
        break;
      case '--to':
        options.toDate = args[++i];
        break;
      case '--only':
        options.only = args[++i];
        break;
      case '--check-links':
        options.checkLinks = true;
        break;
      case '--compact':
        options.compact = true;
        break;
      case '--json':
        options.json = true;
        break;
      case '--all':
        options.all = true;
        break;
      case '--verbose':
      case '-v':
        options.verbose = true;
        break;
      case '--strict':
        options.strict = true;
        break;
      case '--help':
      case '-h':
        options.help = true;
        break;
    }
  }

  return options;
}

function printHelp() {
  console.log(`
Race Quality Test Suite

Usage:
  node scripts/test-race-quality.js [options]

Options:
  --race <id>       Test a specific race by ID
  --from <date>     Test races from this date (YYYY-MM-DD)
  --to <date>       Test races until this date (YYYY-MM-DD)
  --all             Test all races
  --only <section>  Only run specific section: schema, crossrefs, data, details,
                    invariants, spoilers, broadcast, links
  --check-links     Actually test URL accessibility with Playwright
  --compact         Output compact one-line summaries
  --json            Output results as JSON
  --strict          Promote selected warnings to failures (empty stage[],
                    spoilerSafe gaps, spoiler keywords, etc.)
  --verbose, -v     Show detailed output
  --help, -h        Show this help

Examples:
  # Test a single race
  node scripts/test-race-quality.js --race tour-down-under-2026

  # Test January-February races
  node scripts/test-race-quality.js --from 2026-01-01 --to 2026-02-28

  # Test broadcast links only
  node scripts/test-race-quality.js --race paris-roubaix-2026 --only broadcast

  # Full test with link verification
  node scripts/test-race-quality.js --race tdf-2026 --check-links

  # Batch test all races with compact output
  node scripts/test-race-quality.js --all --compact
`);
}

/**
 * Load race data
 */
function loadRaceData() {
  const data = JSON.parse(readFileSync(dataPath, 'utf-8'));
  return data;
}

/**
 * Find races matching criteria
 */
function findRaces(data, options) {
  let races = data.races;

  if (options.raceId) {
    const race = races.find(r => r.id === options.raceId);
    if (!race) {
      console.error(`Race not found: ${options.raceId}`);
      process.exit(1);
    }
    return [race];
  }

  if (options.fromDate || options.toDate) {
    races = races.filter(r => {
      if (!r.raceDate) return false;
      const date = r.raceDate;
      if (options.fromDate && date < options.fromDate) return false;
      if (options.toDate && date > options.toDate) return false;
      return true;
    });
  }

  return races;
}

/**
 * Build a reporter-shaped section from a list of checks. Status rolls up
 * to the worst severity present (fail > warn > pass).
 */
function sectionFromChecks(name, checks) {
  let status = 'pass';
  for (const c of checks) {
    if (c.status === 'fail') { status = 'fail'; break; }
    if (c.status === 'warn' && status !== 'fail') status = 'warn';
  }
  return { name, status, checks };
}

/**
 * Strict-mode promotion: certain warn-level rules become failures so CI
 * can be tightened (--strict) without changing day-one defaults.
 * The patterns below are the categories the plan calls out for promotion.
 */
const STRICT_PROMOTE_LABELS = [
  /stage-race has stages/i,
  /spoilerSafe/i,
  /Spoiler keywords detected/i,
  /terrain values/i,
  /rating range/i,
  /Root URL check/i,
  /primary$/i, // per-geo "US primary" / "UK primary" subchecks
];
// race.editorialNotes lets a race acknowledge a thoroughly-researched gap
// and have the quality test treat that section's warns as accepted.
// Notes are rendered on the race page so users see the acknowledged gap.
// Mapping: editorialNote.kind ⇒ section name(s) it accepts warns for.
const NOTE_KIND_TO_SECTIONS = {
  broadcast: ['BROADCAST LINKS'],
  raceDetails: ['RACE DETAILS'],
  general: ['BROADCAST LINKS', 'RACE DETAILS', 'DATA COMPLETENESS', 'CROSS-REFS'],
  'data-limited': ['BROADCAST LINKS', 'RACE DETAILS', 'DATA COMPLETENESS', 'SCHEMA', 'CROSS-REFS'],
  future: ['BROADCAST LINKS', 'RACE DETAILS'],
  schema: ['SCHEMA'],
  crossRefs: ['CROSS-REFS'],
};

function applyEditorialNoteAcceptance(race, sections) {
  const notes = Array.isArray(race.editorialNotes) ? race.editorialNotes : [];
  const acceptedSections = new Set();
  // A cancelled race needs neither watch prep nor route detail — hold it to
  // schema/invariant/spoiler standards only.
  if (race.status === 'cancelled') {
    acceptedSections.add('BROADCAST LINKS');
    acceptedSections.add('RACE DETAILS');
  }
  for (const n of notes) {
    if (!n || !n.text || n.text.length < 20) continue; // must be substantive
    const targets = NOTE_KIND_TO_SECTIONS[n.kind] || [];
    targets.forEach(t => acceptedSections.add(t));
  }
  if (!acceptedSections.size) return;
  for (const sec of sections) {
    if (!acceptedSections.has(sec.name)) continue;
    // Demote all warn checks within this section (preserve fails). We do
    // this even when section.status is already pass — sections sometimes
    // contain warn checks without bumping their own status (e.g.,
    // missing keyClimbs doesn't promote RACE DETAILS to warn but still
    // contributes to the per-race warnCount).
    for (const c of sec.checks) {
      if (c.status === 'warn') c.status = 'pass';
      if (Array.isArray(c.subChecks)) {
        for (const sc of c.subChecks) {
          if (sc.status === 'warn') sc.status = 'pass';
        }
      }
    }
    // Recompute section status (in case all warns are now gone).
    let s = 'pass';
    for (const c of sec.checks) {
      if (c.status === 'fail') { s = 'fail'; break; }
      if (c.status === 'warn') s = 'warn';
    }
    sec.status = s;
  }
}

function applyStrictPromotion(sections) {
  const matches = (label) => STRICT_PROMOTE_LABELS.some(re => re.test(label));
  for (const sec of sections) {
    for (const c of sec.checks) {
      if (c.status === 'warn' && matches(c.label)) c.status = 'fail';
      if (Array.isArray(c.subChecks)) {
        for (const sc of c.subChecks) {
          if (sc.status === 'warn' && matches(sc.label)) sc.status = 'fail';
        }
      }
    }
    // Recompute section status after promotions
    let s = 'pass';
    for (const c of sec.checks) {
      if (c.status === 'fail') { s = 'fail'; break; }
      if (c.status === 'warn' && s !== 'fail') s = 'warn';
      if (Array.isArray(c.subChecks)) {
        for (const sc of c.subChecks) {
          if (sc.status === 'fail') { s = 'fail'; break; }
          if (sc.status === 'warn' && s !== 'fail') s = 'warn';
        }
      }
      if (s === 'fail') break;
    }
    if (s === 'fail') sec.status = 'fail';
    else if (s === 'warn' && sec.status === 'pass') sec.status = 'warn';
  }
}

/**
 * Per-race invariants — assertions that span fields or cross dataset history.
 *
 * - terrain⇔discipline gravel consistency
 * - past race spoilerSafe flag present
 * - past race retained topRiders since HEAD~1 (regression test for the
 *   populateRaceRiders wipe bug; only fires when run inside a git repo)
 */
function checkInvariants(race, context = {}, options = {}) {
  const checks = [];
  const todayIso = new Date().toISOString().slice(0, 10);
  const isPast = race.raceDate && race.raceDate < todayIso;

  // gravel terrain consistency: a gravel-discipline race should have
  // "gravel" in its terrain[]. The reverse is NOT a problem — a road
  // race can legitimately have gravel sectors (Strade Bianche style),
  // so terrain="gravel" + discipline="road" is allowed.
  const hasGravelTerrain = Array.isArray(race.terrain) && race.terrain.includes('gravel');
  const isGravelDiscipline = race.discipline === 'gravel';
  if (isGravelDiscipline) {
    checks.push({
      label: 'gravel terrain ⇔ discipline',
      status: hasGravelTerrain ? 'pass' : 'warn',
      value: hasGravelTerrain ? 'consistent' : `discipline="gravel" but terrain missing "gravel"`,
    });
  }

  // Past race spoilerSafe flag
  if (isPast) {
    const flag = race.raceDetails?.spoilerSafe;
    const ok = typeof flag === 'boolean';
    checks.push({
      label: 'past race spoilerSafe flag',
      status: ok ? 'pass' : 'warn',
      value: ok ? String(flag) : 'missing',
    });
  }

  // Wiped-startlist regression: past race that had topRiders in HEAD~1
  // must still have them now. Skipped if HEAD~1 isn't available.
  if (isPast && context.headPrevById) {
    const prev = context.headPrevById.get(race.id);
    if (prev?.topRiders?.length) {
      const now = (race.topRiders || []).length;
      const ok = now > 0;
      checks.push({
        label: 'topRiders preserved across refresh',
        status: ok ? 'pass' : 'fail',
        value: ok ? `${now} riders` : `wiped (had ${prev.topRiders.length} in HEAD~1)`,
      });
    }
  }

  if (checks.length === 0) {
    checks.push({ label: 'Invariants', status: 'pass', value: 'no applicable rules' });
  }

  return sectionFromChecks('INVARIANTS', checks);
}

/**
 * Read race-data.json from HEAD~1 (or HEAD if HEAD~1 not available) so the
 * wiped-topRiders regression check can compare. Returns a Map<id, race> or
 * null if git isn't available / repo state can't be read.
 */
function loadPrevRaceIndex() {
  try {
    const raw = execSync(`git show HEAD~1:${season.rel(dataPath)}`, {
      cwd: season.repoRoot,
      stdio: ['ignore', 'pipe', 'ignore'],
      maxBuffer: 64 * 1024 * 1024, // race-data.json is ~6MB and growing
    });
    const prev = JSON.parse(raw.toString('utf-8'));
    return new Map(prev.races.map(r => [r.id, r]));
  } catch {
    return null;
  }
}

/**
 * Dataset-level checks (run once, not per-race):
 *  - Unique race IDs
 *  - Unique (raceId, stageNumber) across stages
 * Returns a reporter-shaped section.
 */
function checkDatasetInvariants(races) {
  const checks = [];

  // Unique race IDs
  const idCount = new Map();
  for (const r of races) idCount.set(r.id, (idCount.get(r.id) || 0) + 1);
  const dupIds = [...idCount.entries()].filter(([, n]) => n > 1).map(([id]) => id);
  checks.push({
    label: 'unique race IDs',
    status: dupIds.length === 0 ? 'pass' : 'fail',
    value: dupIds.length === 0 ? `${races.length} ids OK` : `dupes: ${dupIds.join(', ')}`,
  });

  // Every id names its season. The results spoiler gates key on race ids, so an
  // id reused across seasons would carry a reader's "I've watched this" consent
  // from one year into the next; the 404 page also routes old URLs by this year.
  const foreignIds = races.filter(r => !season.ownsId(r.id)).map(r => r.id);
  checks.push({
    label: `race IDs carry the season year (${season.year})`,
    status: foreignIds.length === 0 ? 'pass' : 'fail',
    value: foreignIds.length === 0 ? 'OK' : `missing year: ${foreignIds.slice(0, 8).join(', ')}${foreignIds.length > 8 ? ` … +${foreignIds.length - 8}` : ''}`,
  });

  // Unique (raceId, stageNumber)
  const stageDupes = [];
  for (const r of races) {
    if (!Array.isArray(r.stages)) continue;
    const seen = new Set();
    for (const s of r.stages) {
      if (s.stageNumber == null) continue;
      if (s.stageType === 'rest-day' && s.stageNumber === 0) continue; // multiple rest-days OK
      const key = `${r.id}#${s.stageNumber}`;
      if (seen.has(key)) stageDupes.push(key);
      seen.add(key);
    }
  }
  checks.push({
    label: 'unique (raceId, stageNumber)',
    status: stageDupes.length === 0 ? 'pass' : 'fail',
    value: stageDupes.length === 0 ? 'OK' : `dupes: ${stageDupes.slice(0, 5).join(', ')}`,
  });

  return sectionFromChecks('DATASET', checks);
}

/**
 * Check data completeness
 */
function checkDataCompleteness(race) {
  const checks = [];
  let sectionStatus = 'pass';

  // Required fields
  const requiredFields = ['id', 'name', 'raceDate', 'gender'];
  const missingRequired = requiredFields.filter(f => !race[f]);

  checks.push({
    label: 'Required fields',
    status: missingRequired.length === 0 ? 'pass' : 'fail',
    value: missingRequired.length === 0 ? 'all present' : `missing: ${missingRequired.join(', ')}`
  });

  if (missingRequired.length > 0) sectionStatus = 'fail';

  // Platform/URL status
  const hasPlatform = race.platform && race.platform !== 'TBD';
  const hasUrl = race.url && race.url !== 'TBD';
  const urlStatus = hasPlatform && hasUrl ? 'pass' :
                    hasPlatform || hasUrl ? 'warn' : 'info';

  checks.push({
    label: 'Platform/URL',
    status: urlStatus,
    value: hasPlatform ? (hasUrl ? 'populated' : 'platform only') : 'TBD'
  });

  // Terrain tags
  const hasTerrain = race.terrain && race.terrain.length > 0;
  checks.push({
    label: 'Terrain tags',
    status: hasTerrain ? 'pass' : 'warn',
    value: hasTerrain ? race.terrain.join(', ') : 'missing'
  });

  if (!hasTerrain && sectionStatus === 'pass') sectionStatus = 'warn';

  // Rating
  const hasRating = typeof race.rating === 'number';
  checks.push({
    label: 'Rating',
    status: hasRating ? 'pass' : 'warn',
    value: hasRating ? `${race.rating}★` : 'missing'
  });

  if (!hasRating && sectionStatus === 'pass') sectionStatus = 'warn';

  // Stages (only when raceFormat actually claims stage-race).
  // The earlier heuristic of "name contains 'tour'" produced false warnings
  // on one-day races like Paris-Tours or Tour de Finistère.
  const isStageRace = race.stages && race.stages.length > 0;
  const claimsStageRace = race.raceFormat === 'stage-race';
  if (isStageRace || claimsStageRace) {
    checks.push({
      label: 'Stages',
      status: isStageRace ? 'pass' : 'warn',
      value: isStageRace ? `${race.stages.length} stages` : 'missing (stage race?)'
    });

    if (claimsStageRace && !isStageRace && sectionStatus === 'pass') sectionStatus = 'warn';
  }

  return {
    name: 'DATA COMPLETENESS',
    status: sectionStatus,
    checks
  };
}

/**
 * Check race details quality
 */
function checkRaceDetails(race) {
  const checks = [];
  let sectionStatus = 'pass';

  const details = race.raceDetails;

  // raceDetails present
  checks.push({
    label: 'raceDetails present',
    status: details ? 'pass' : 'warn',
    value: details ? 'yes' : 'no'
  });

  if (!details) {
    return {
      name: 'RACE DETAILS',
      status: 'warn',
      checks
    };
  }

  // courseSummary
  checks.push({
    label: 'courseSummary',
    status: details.courseSummary ? 'pass' : 'warn',
    value: details.courseSummary ? `${details.courseSummary.length} chars` : 'missing'
  });

  if (!details.courseSummary && sectionStatus === 'pass') sectionStatus = 'warn';

  // Key terrain features
  const hasClimbs = details.keyClimbs && details.keyClimbs.length > 0;
  const hasSectors = details.keySectors && details.keySectors.length > 0;
  const terrainStatus = hasClimbs || hasSectors ? 'pass' : 'warn';

  checks.push({
    label: 'keyClimbs/keySectors',
    status: terrainStatus,
    value: hasClimbs ? `${details.keyClimbs.length} climbs` :
           hasSectors ? `${details.keySectors.length} sectors` : 'none'
  });

  // Favorites
  const hasFavorites = details.favorites &&
    Object.values(details.favorites).some(arr => arr && arr.length > 0);

  checks.push({
    label: 'favorites',
    status: hasFavorites ? 'pass' : 'warn',
    value: hasFavorites ? Object.keys(details.favorites).filter(k =>
      details.favorites[k]?.length > 0).join(', ') : 'missing'
  });

  if (!hasFavorites && sectionStatus === 'pass') sectionStatus = 'warn';

  // Narratives/watchNotes
  const hasNarratives = details.narratives && details.narratives.length > 0;
  const hasWatchNotes = !!details.watchNotes;

  checks.push({
    label: 'narratives/watchNotes',
    status: hasNarratives || hasWatchNotes ? 'pass' : 'warn',
    value: hasNarratives ? `${details.narratives.length} narratives` :
           hasWatchNotes ? 'watchNotes only' : 'missing'
  });

  // For stage races, check stageDetails. Rest-day entries are excluded
  // from the denominator — they have no race action and don't need a
  // stageDetails block.
  if (race.stages && race.stages.length > 0) {
    const racingStages = race.stages.filter(s => s.stageType !== 'rest-day');
    const stagesWithDetails = racingStages.filter(s => s.stageDetails).length;
    const stageStatus = stagesWithDetails === racingStages.length ? 'pass' :
                        stagesWithDetails > 0 ? 'warn' : 'info';

    checks.push({
      label: 'stageDetails',
      status: stageStatus,
      value: `${stagesWithDetails}/${racingStages.length} stages`
    });

    if (stagesWithDetails < racingStages.length && sectionStatus === 'pass') {
      sectionStatus = stagesWithDetails > 0 ? 'warn' : sectionStatus;
    }
  }

  return {
    name: 'RACE DETAILS',
    status: sectionStatus,
    checks
  };
}

/**
 * Check broadcast quality
 */
function checkBroadcast(race) {
  const checks = [];
  let sectionStatus = 'pass';
  const warnings = [];
  const errors = [];

  const broadcast = race.broadcast;

  // broadcast.geos present
  checks.push({
    label: 'broadcast.geos',
    status: broadcast?.geos ? 'pass' : 'info',
    value: broadcast?.geos ? `${Object.keys(broadcast.geos).length} regions` : 'not set'
  });

  if (!broadcast?.geos) {
    return {
      name: 'BROADCAST LINKS',
      status: 'info',
      checks
    };
  }

  // Validate URLs using url-validator
  const validation = validateRaceBroadcast(broadcast);

  // At least one primary broadcaster
  const hasPrimary = Object.values(broadcast.geos).some(g => g.primary?.url);
  checks.push({
    label: 'Primary broadcasters',
    status: hasPrimary ? 'pass' : 'warn',
    value: hasPrimary ? 'present' : 'missing'
  });

  if (!hasPrimary && sectionStatus === 'pass') sectionStatus = 'warn';

  // Check for root URLs.
  // Day-one severity: warn (per plan); --strict promotes to fail via applyStrictPromotion.
  if (validation.rootUrls > 0) {
    checks.push({
      label: 'Root URL check',
      status: 'warn',
      value: `${validation.rootUrls} root URLs found`
    });
    if (sectionStatus === 'pass') sectionStatus = 'warn';
    validation.problems.filter(p => p.includes('root URL')).forEach(p => warnings.push(p));
  } else if (validation.totalUrls > 0) {
    checks.push({
      label: 'Root URL check',
      status: 'pass',
      value: 'all deep links'
    });
  }

  // URL validity summary
  if (validation.totalUrls > 0) {
    const validStatus = validation.invalidUrls === 0 ? 'pass' :
                        validation.invalidUrls < validation.totalUrls ? 'warn' : 'fail';
    checks.push({
      label: 'URL validity',
      status: validStatus,
      value: `${validation.validUrls}/${validation.totalUrls} valid`
    });

    if (validation.invalidUrls > 0) {
      validation.problems.filter(p => !p.includes('root URL')).forEach(p => warnings.push(p));
    }
  }

  // YouTube channels
  const youtubeChannels = broadcast.youtubeChannels;
  if (youtubeChannels && youtubeChannels.length > 0) {
    checks.push({
      label: 'YouTube channels',
      status: 'pass',
      value: youtubeChannels.map(c => c.handle || c.channel).join(', ')
    });
  }

  // Per-geo breakdown. Root URLs are warn by default (strict-promotes) —
  // but acceptable login-gated services (Peacock, Max, Discovery+, 7plus)
  // count as valid since they don't publish public deep links.
  const geoSubChecks = [];
  for (const [geo, geoData] of Object.entries(broadcast.geos)) {
    const primary = geoData.primary;
    if (primary?.url) {
      const urlValidation = validateBroadcastUrl(primary.url);
      const problematicRoot = isProblematicRootUrl(primary.url);
      const status = problematicRoot ? 'warn' : (urlValidation.valid ? 'pass' : 'warn');
      geoSubChecks.push({
        label: `${geo} primary`,
        status,
        value: `${primary.broadcaster}${problematicRoot ? ' (root URL)' : ''}`,
      });
    }
  }

  if (geoSubChecks.length > 0) {
    checks[checks.length - 1].subChecks = geoSubChecks;
  }

  return {
    name: 'BROADCAST LINKS',
    status: sectionStatus,
    checks,
    warnings,
    errors
  };
}

/**
 * Check link accessibility (requires Playwright)
 */
async function checkLinkAccessibility(race, options = {}) {
  const checks = [];
  let sectionStatus = 'pass';

  // Collect all URLs to test
  const urls = [];

  if (race.url && race.url !== 'TBD' && isValidUrl(race.url)) {
    urls.push({ url: race.url, label: 'Main URL' });
  }

  if (race.broadcast?.geos) {
    for (const [geo, geoData] of Object.entries(race.broadcast.geos)) {
      if (geoData.primary?.url && isValidUrl(geoData.primary.url)) {
        urls.push({
          url: geoData.primary.url,
          label: `${geo} ${geoData.primary.broadcaster}`
        });
      }
    }
  }

  if (urls.length === 0) {
    return {
      name: 'LINK ACCESSIBILITY',
      status: 'skip',
      checks: [{
        label: 'No URLs to test',
        status: 'skip',
        value: 'skipped'
      }]
    };
  }

  // Dynamic import of link-tester
  const { testBroadcastLink, testYouTubeLink, quickAccessCheck } = await import('../lib/link-tester.js');

  for (const { url, label } of urls) {
    try {
      let result;

      if (url.includes('youtube.com') || url.includes('youtu.be')) {
        result = await testYouTubeLink(url);
        checks.push({
          label,
          status: result.available ? 'pass' : 'fail',
          value: result.available ?
            `${result.spoilerSafe ? 'available' : 'SPOILER in title!'}` :
            result.errors.join(', ')
        });
      } else {
        // Use quick check by default, full check if verbose
        if (options.verbose) {
          result = await testBroadcastLink(url, { checkSpoilers: false });
        } else {
          result = await quickAccessCheck(url);
        }

        const statusText = result.accessible ?
          (result.regionLocked ? 'region-locked' : 'accessible') :
          `error: ${result.error || 'inaccessible'}`;

        checks.push({
          label,
          status: result.accessible ? 'pass' : 'warn',
          value: statusText
        });
      }

      if (!result.available && !result.accessible && sectionStatus === 'pass') {
        sectionStatus = 'warn';
      }

    } catch (error) {
      checks.push({
        label,
        status: 'fail',
        value: `test error: ${error.message}`
      });
      if (sectionStatus === 'pass') sectionStatus = 'warn';
    }
  }

  return {
    name: 'LINK ACCESSIBILITY',
    status: sectionStatus,
    checks
  };
}

/**
 * Check that broadcast URLs point to the expected race edition (not a prior
 * year). Lightweight Firecrawl-based scrape — only runs when --check-links
 * is set since it issues network calls.
 */
async function checkBroadcastEditions(race) {
  const checks = [];
  const warnings = [];
  let sectionStatus = 'pass';

  const targets = [];
  if (race.broadcast?.geos) {
    for (const [geo, geoData] of Object.entries(race.broadcast.geos)) {
      if (geoData.primary?.url && geoData.primary.url.startsWith('http')) {
        targets.push({ geo, label: `${geo} ${geoData.primary.broadcaster || 'primary'}`, url: geoData.primary.url });
      }
      (geoData.alternatives || []).forEach((alt, i) => {
        if (alt?.url && alt.url.startsWith('http')) {
          targets.push({ geo, label: `${geo} alt[${i}] ${alt.broadcaster || ''}`.trim(), url: alt.url });
        }
      });
    }
  }

  if (targets.length === 0) {
    return {
      name: 'EDITION MATCH',
      status: 'skip',
      checks: [{ label: 'No broadcast URLs', status: 'skip', value: 'skipped' }]
    };
  }

  const { checkBroadcastEdition } = await import('../lib/broadcast-edition-checker.js');

  for (const t of targets) {
    try {
      const res = await checkBroadcastEdition(t.url, race);
      const status = res.status === 'match' ? 'pass'
                  : res.status === 'stale' ? 'warn'
                  : res.status === 'error' ? 'warn'
                  : 'info';
      const value = res.status === 'stale'
        ? `STALE — ${res.evidence[0] || 'wrong-edition page'}`
        : res.status;
      checks.push({ label: t.label, status, value });
      if (res.status === 'stale') {
        warnings.push(`${t.label}: ${res.evidence.join('; ')}`);
        if (sectionStatus === 'pass') sectionStatus = 'warn';
      }
    } catch (e) {
      checks.push({ label: t.label, status: 'warn', value: `check error: ${e.message}` });
      if (sectionStatus === 'pass') sectionStatus = 'warn';
    }
  }

  return {
    name: 'EDITION MATCH',
    status: sectionStatus,
    checks,
    warnings
  };
}

/**
 * Run all checks for a race
 */
async function runRaceTests(race, options, context = {}) {
  const sections = [];
  const allWarnings = [];
  const allErrors = [];

  // Determine which sections to run
  const runSection = (name) => !options.only || options.only === name;

  // ── Schema (lib/race-schema.js) ─────────────────────────────────────
  if (runSection('schema')) {
    const result = validateRace(race, { strict: options.strict });
    sections.push(sectionFromChecks('SCHEMA', result.checks));
  }

  // ── Cross-references (lib/race-cross-references.js) ─────────────────
  if (runSection('crossrefs')) {
    const idx = context.riderIndex || loadRiderIndex();
    const result = checkCrossRefs(race, idx);
    if (result.checks.length) sections.push(sectionFromChecks('CROSS-REFS', result.checks));
  }

  // ── Invariants (per-race) ───────────────────────────────────────────
  if (runSection('invariants')) {
    sections.push(checkInvariants(race, context, options));
  }

  // ── Spoiler scan (lib/spoiler-scanner.js) ───────────────────────────
  if (runSection('spoilers')) {
    const result = scanRaceForSpoilers(race);
    if (result.checks.length) {
      const sec = sectionFromChecks('SPOILERS', result.checks);
      // Strict mode promotes spoiler warns to failures (per plan)
      if (options.strict) {
        for (const c of sec.checks) if (c.status === 'warn') c.status = 'fail';
        if (sec.checks.some(c => c.status === 'fail')) sec.status = 'fail';
      }
      sections.push(sec);
    }
  }

  // Data completeness
  if (runSection('data')) {
    sections.push(checkDataCompleteness(race));
  }

  // Race details
  if (runSection('details')) {
    sections.push(checkRaceDetails(race));
  }

  // Broadcast quality
  if (runSection('broadcast')) {
    const broadcastResult = checkBroadcast(race);
    sections.push(broadcastResult);
    if (broadcastResult.warnings) allWarnings.push(...broadcastResult.warnings);
    if (broadcastResult.errors) allErrors.push(...broadcastResult.errors);
  }

  // Link accessibility (optional)
  if (options.checkLinks && runSection('links')) {
    const linkResult = await checkLinkAccessibility(race, options);
    sections.push(linkResult);

    const editionResult = await checkBroadcastEditions(race);
    sections.push(editionResult);
    if (editionResult.warnings) allWarnings.push(...editionResult.warnings);
  }

  // ── Editorial-note acceptance ────────────────────────────────────────
  // race.editorialNotes[].kind matches the section name (lowercased) AND
  // the warning was researched/acknowledged → demote section warn to pass.
  // Notes are surfaced on the race page so users see the acknowledged gap.
  applyEditorialNoteAcceptance(race, sections);

  // ── Strict mode: promote selected warns → fails across all sections ──
  if (options.strict) applyStrictPromotion(sections);

  // Calculate summary
  let passCount = 0, warnCount = 0, failCount = 0;

  for (const section of sections) {
    if (section.status === 'pass') passCount++;
    else if (section.status === 'warn') warnCount++;
    else if (section.status === 'fail') failCount++;

    for (const check of section.checks) {
      if (check.status === 'pass') passCount++;
      else if (check.status === 'warn') warnCount++;
      else if (check.status === 'fail') failCount++;
    }
  }

  const overallStatus = failCount > 0 ? 'fail' :
                        warnCount > 0 ? 'warn' : 'pass';

  return {
    race: {
      id: race.id,
      name: race.name,
      raceDate: race.raceDate
    },
    sections,
    summary: {
      status: overallStatus,
      passCount,
      warnCount,
      failCount,
      details: `${failCount} errors, ${warnCount} warnings`,
      warnings: allWarnings,
      errors: allErrors
    }
  };
}

/**
 * Main entry point
 */
async function main() {
  const options = parseArgs();

  if (options.help) {
    printHelp();
    process.exit(0);
  }

  if (!options.raceId && !options.fromDate && !options.toDate && !options.all) {
    console.error('Error: Must specify --race, --from/--to, or --all');
    console.error('Run with --help for usage information');
    process.exit(1);
  }

  // Load data
  const data = loadRaceData();
  const races = findRaces(data, options);

  // A brand-new season (right after scripts/rollover-season.js) has no races yet.
  // That is a valid state, not a failure — there is simply nothing to test.
  if (data.races.length === 0 && !options.raceId) {
    console.log(`${colors.green}✓${colors.reset} Season ${season.year} has no races yet (${season.rel(dataPath)}) — nothing to test.`);
    process.exit(0);
  }

  if (races.length === 0) {
    console.error('No races found matching criteria');
    process.exit(1);
  }

  console.log(`Testing ${races.length} race${races.length > 1 ? 's' : ''}...`);
  if (options.checkLinks) {
    console.log(`${colors.yellow}Note: Link accessibility tests require Playwright${colors.reset}`);
  }
  if (options.strict) {
    console.log(`${colors.cyan}Strict mode: warnings promoted to failures for selected rules${colors.reset}`);
  }
  console.log('');

  // ── Dataset-level checks (run once on the whole dataset) ──────────────
  let datasetFail = 0;
  if (options.all && (!options.only || options.only === 'invariants' || options.only === 'dataset')) {
    const dsSection = checkDatasetInvariants(data.races);
    const fails = dsSection.checks.filter(c => c.status === 'fail');
    if (options.compact) {
      const icon = fails.length ? `${colors.red}✗${colors.reset}` : `${colors.green}✓${colors.reset}`;
      console.log(`${icon} ${colors.bold}DATASET${colors.reset} [${dsSection.checks.length - fails.length} pass, ${fails.length} fail]`);
      for (const f of fails) console.log(`     - ${f.label}: ${f.value}`);
    } else {
      printReport({ race: { name: 'Dataset-level invariants', id: '(all races)' }, sections: [dsSection], summary: { status: dsSection.status, passCount: dsSection.checks.filter(c => c.status === 'pass').length, warnCount: 0, failCount: fails.length, warnings: [], errors: fails.map(f => `${f.label}: ${f.value}`) } });
      console.log('');
    }
    datasetFail = fails.length;
  }

  // Shared context for per-race tests — riderIndex + HEAD~1 race map.
  // HEAD~1 lookup is cheap (one git command) and lets `--race` invocations
  // also catch the wiped-startlist regression.
  const context = {
    riderIndex: loadRiderIndex(),
    headPrevById: loadPrevRaceIndex(),
  };

  // Run tests
  const allResults = [];
  let totalPass = 0, totalWarn = 0, totalFail = 0;

  for (const race of races) {
    const results = await runRaceTests(race, options, context);
    allResults.push(results);

    if (results.summary.status === 'pass') totalPass++;
    else if (results.summary.status === 'warn') totalWarn++;
    else totalFail++;

    // Output results
    if (options.json) {
      // JSON mode - output at end
    } else if (options.compact) {
      printCompactSummary(results);
    } else {
      printReport(results);
      console.log('');
    }
  }

  // Final summary for batch tests
  if (races.length > 1) {
    console.log('');
    console.log(`${colors.bold}Summary:${colors.reset} ${totalPass} pass, ${totalWarn} warn, ${totalFail} fail`);
  }

  // JSON output
  if (options.json) {
    const jsonOutput = races.length === 1 ?
      generateJsonReport(allResults[0]) :
      allResults.map(r => generateJsonReport(r));
    console.log(JSON.stringify(jsonOutput, null, 2));
  }

  // Exit with error code if any per-race or dataset-level failures
  process.exit((totalFail > 0 || datasetFail > 0) ? 1 : 0);
}

main().catch(error => {
  console.error(`Error: ${error.message}`);
  process.exit(1);
});
