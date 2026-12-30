// Season resolver — the single source of truth for WHICH season a generator,
// script or test is working on, and where that season's data and output live.
//
// Layout
//   CURRENT season  data: data/{race-data,riders,...}.json, data/results/**
//                   output: the repo root (index.html, race-details/, results/, ...)
//   ARCHIVED season data: data/seasons/<year>/ (same file names and structure)
//                   output: <year>/ (same relative structure, plus its own
//                   shared.css + results/_assets snapshot — an archive is complete)
//
// Selecting a season
//   --season YYYY on the command line, or NSC_SEASON=YYYY in the environment.
//   Default: the current season = event.year in data/race-data.json.
//   A season that is neither current nor archived THROWS — there is no fallback,
//   because silently building the wrong year would overwrite the live site.
//
// Dependency-free on purpose (fs/path only) so every generator can import it.
//
// THIS FILE HAS NO SIDE EFFECTS: it only defines the helpers. lib/season.js
// re-exports them and resolves the active season at import time (its default
// export). Tools that must run while the layout is in flux — the rollover — import
// from here so a half-moved data directory cannot stop them from starting.

import fs from 'fs';
import path from 'path';
import { fileURLToPath } from 'url';

export const REPO_ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');

// The first season the site ever held. Its spoiler-gate localStorage keys were
// written before seasons existed, so it keeps the bare legacy key names (readers
// who unlocked that season stay unlocked in its archive). Every other season
// suffixes its year — see storageKey().
export const LEGACY_KEY_SEASON = 2026;

// localStorage key bases under the "nsc:results:" prefix.
//   season-scoped → would otherwise carry consent from one season into the next
//   id-scoped     → the caller appends a race/stage id, which already names its year
//   global        → a reader preference, deliberately shared by every season
const SEASON_SCOPED_KEYS = new Set(['all-clear', 'seen-rider', 'seen-teams']);
const ID_SCOPED_KEYS = new Set(['seen', 'seen-stage']);
const GLOBAL_KEYS = new Set(['dismissed']);

const YEAR_RE = /^\d{4}$/;

function toRoman(n) {
  const table = [[1000, 'M'], [900, 'CM'], [500, 'D'], [400, 'CD'], [100, 'C'], [90, 'XC'],
    [50, 'L'], [40, 'XL'], [10, 'X'], [9, 'IX'], [5, 'V'], [4, 'IV'], [1, 'I']];
  let out = '';
  for (const [v, s] of table) while (n >= v) { out += s; n -= v; }
  return out;
}

/** The season explicitly asked for (--season YYYY / --season=YYYY / NSC_SEASON), or null. */
export function requestedSeason(argv = process.argv, env = process.env) {
  let raw = null;
  let source = null;
  for (let i = 1; i < argv.length; i++) {
    const a = argv[i];
    if (a === '--season') { raw = argv[i + 1]; source = '--season'; break; }
    if (typeof a === 'string' && a.startsWith('--season=')) { raw = a.slice('--season='.length); source = '--season'; break; }
  }
  if (source === null && env.NSC_SEASON !== undefined && env.NSC_SEASON !== '') {
    raw = env.NSC_SEASON;
    source = 'NSC_SEASON';
  }
  if (source === null) return null;
  // `npm run <script> -- --season 2026` appends the flag to the LAST command of a
  // chained script only ("a && b && c --season 2026"): a and b would run on the
  // live season and c on 2026, and the mixed run exits 0. Refuse it. NSC_SEASON
  // reaches every command of the chain, so that is the one way in for npm scripts.
  if (source === '--season' && /&&|;/.test(env.npm_lifecycle_script || '') && String(env.NSC_SEASON ?? '') !== String(raw)) {
    throw new Error(`[season] --season does not reach every command of the chained npm script "${env.npm_lifecycle_event || '?'}" (npm appends it to the last command only). Use NSC_SEASON=${raw ?? 'YYYY'} npm run ${env.npm_lifecycle_event || '<script>'} instead; --season is for direct "node <file>" calls.`);
  }
  if (!YEAR_RE.test(String(raw ?? ''))) {
    throw new Error(`[season] ${source} must be a four-digit year, got ${JSON.stringify(raw ?? null)}`);
  }
  return Number(raw);
}

/** event.year of a season's race-data.json. Throws when the file or the year is missing. */
export function readSeasonYear(raceDataPath) {
  let data;
  try {
    data = JSON.parse(fs.readFileSync(raceDataPath, 'utf8'));
  } catch (e) {
    throw new Error(`[season] cannot read ${raceDataPath}: ${e.message}`);
  }
  const y = data?.event?.year;
  if (!Number.isInteger(y) || y < 1900 || y > 9999) {
    throw new Error(`[season] ${raceDataPath} has no integer event.year (got ${JSON.stringify(y)})`);
  }
  return y;
}

/** Archived years found under data/seasons/, ascending. */
export function listArchives(root = REPO_ROOT) {
  const dir = path.join(root, 'data', 'seasons');
  if (!fs.existsSync(dir)) return [];
  return fs.readdirSync(dir, { withFileTypes: true })
    .filter(d => d.isDirectory() && YEAR_RE.test(d.name) && fs.existsSync(path.join(dir, d.name, 'race-data.json')))
    .map(d => Number(d.name))
    .sort((a, b) => a - b);
}

/**
 * Resolve a season. `year` overrides argv/env (used by tools that walk several
 * seasons, e.g. the site link test and the rollover script).
 */
export function resolveSeason({ year, argv = process.argv, env = process.env, root = REPO_ROOT } = {}) {
  const currentYear = readSeasonYear(path.join(root, 'data', 'race-data.json'));
  const archives = listArchives(root);
  if (archives.includes(currentYear)) {
    throw new Error(`[season] ${currentYear} is both the current season (data/race-data.json) and an archive (data/seasons/${currentYear}/) — fix the data layout`);
  }

  const asked = year !== undefined && year !== null ? Number(year) : requestedSeason(argv, env);
  if (asked !== null && !Number.isInteger(asked)) {
    throw new Error(`[season] invalid season ${JSON.stringify(year)}`);
  }
  const resolved = asked === null ? currentYear : asked;
  const isArchive = resolved !== currentYear;

  if (isArchive && !archives.includes(resolved)) {
    const known = [currentYear + ' (current)', ...archives.map(String)].join(', ');
    throw new Error(`[season] unknown season ${resolved}: no data/seasons/${resolved}/race-data.json. Known seasons: ${known}`);
  }

  const dataDir = isArchive ? path.join(root, 'data', 'seasons', String(resolved)) : path.join(root, 'data');
  const outDir = isArchive ? path.join(root, String(resolved)) : root;

  if (isArchive) {
    const fileYear = readSeasonYear(path.join(dataDir, 'race-data.json'));
    if (fileYear !== resolved) {
      throw new Error(`[season] data/seasons/${resolved}/race-data.json says event.year ${fileYear}`);
    }
  }

  const rootHref = (depth = 0) => '../'.repeat(depth + (isArchive ? 1 : 0));
  // The last day of the season. An archive's clock is frozen here (see now()).
  const seasonEnd = `${resolved}-12-31`;
  const ownsId = id => new RegExp(`(^|-)${resolved}(-|$)`).test(String(id || ''));

  const season = {
    year: resolved,
    currentYear,
    isArchive,
    archives,
    repoRoot: root,
    dataDir,
    outDir,
    /** Last day of the season, YYYY-MM-DD. */
    seasonEnd,
    /**
     * The build clock. The live season reads the wall clock. An ARCHIVE is frozen
     * at its season's last day, so rebuilding it in any later year gives the same
     * pages: rider ages, "is this race past", build stamps. Generators must take
     * "now" from here, never from `new Date()`.
     */
    now: () => (isArchive ? new Date(`${seasonEnd}T00:00:00Z`) : new Date()),
    /** now() as YYYY-MM-DD (UTC). */
    today: () => (isArchive ? seasonEnd : new Date().toISOString().slice(0, 10)),
    /** Roman numeral for the masthead ("Season MMXXVI"). */
    roman: toRoman(resolved),
    /** Two-digit year for document codes ("NSC/CAL/26"). */
    yy: String(resolved).slice(-2),

    /** Absolute path inside this season's data directory. */
    dataPath: (...segs) => path.join(dataDir, ...segs),
    /** Absolute path inside this season's output directory. */
    outPath: (...segs) => path.join(outDir, ...segs),
    /** Absolute path to a season-independent file under data/ (broadcasters, rights). */
    sharedDataPath: (...segs) => path.join(root, 'data', ...segs),
    /** Repo-relative form of an absolute path, for log lines and worklists. */
    rel: abs => path.relative(root, abs).split(path.sep).join('/'),

    /** Relative prefix from a page `depth` directories below the SEASON root to the season root. */
    seasonHref: (depth = 0) => '../'.repeat(depth),
    /** Relative prefix from a page `depth` directories below the SEASON root to the SITE root. */
    rootHref,
    /** Relative link to the live season's calendar. */
    liveHref: (depth = 0) => `${rootHref(depth)}index.html`,
    /** Relative link from a page of THIS season to an archived season's calendar. */
    archiveHref: (archiveYear, depth = 0) => `${rootHref(depth)}${archiveYear}/index.html`,

    /**
     * localStorage key for the results spoiler gates.
     *   storageKey('all-clear')  → "nsc:results:all-clear"        (2026, legacy)
     *                              "nsc:results:all-clear:2027"   (every other season)
     *   storageKey('seen-rider') → append ":" + slug
     *   storageKey('seen')       → append ":" + raceId (ids name their own year)
     * Consent given in one season must never unlock another.
     */
    storageKey(base) {
      const key = `nsc:results:${base}`;
      if (GLOBAL_KEYS.has(base) || ID_SCOPED_KEYS.has(base)) return key;
      if (SEASON_SCOPED_KEYS.has(base)) return resolved === LEGACY_KEY_SEASON ? key : `${key}:${resolved}`;
      throw new Error(`[season] unknown results storage key "${base}"`);
    },

    /**
     * Guard for scripts that WRITE season data. An archive is frozen: it is
     * written once by the rollover and never curated again, so a data writer
     * pointed at one (NSC_SEASON left set in a shell, say) must stop rather
     * than quietly edit history. Deliberate repairs set NSC_ARCHIVE_WRITE=1.
     */
    assertWritable(what = 'this script') {
      if (isArchive && env.NSC_ARCHIVE_WRITE !== '1') {
        throw new Error(`[season] ${what} writes season data, and ${resolved} is a frozen archive (data/seasons/${resolved}/). Unset NSC_SEASON / --season to work on the ${currentYear} season, or set NSC_ARCHIVE_WRITE=1 for a deliberate archive repair.`);
      }
    },

    /** The archived year an id belongs to ("paris-roubaix-2026" → 2026), or null. */
    archiveOwning(id) {
      return archives.find(y => new RegExp(`(^|-)${y}(-|$)`).test(String(id || ''))) ?? null;
    },

    /** "<slug>-<year>" — the conventional race id for this season. */
    raceId: slug => `${slug}-${resolved}`,

    /**
     * True when an id carries this season's year as a whole token
     * ("paris-roubaix-2027", "cx-world-championships-2027-men"). Race and stage
     * ids must, because the per-race gate keys rely on ids being unique across
     * seasons and the 404 page routes old URLs to an archive by that year.
     */
    ownsId,
    assertOwnsId(id) {
      if (!ownsId(id)) {
        throw new Error(`[season] id "${id}" does not carry the season year ${resolved} (expected e.g. "${String(id).replace(/-\d{4}(?=-|$)/, '')}-${resolved}")`);
      }
      // …and no OTHER season's year: "x-2026-2027" would be claimed by both.
      const other = archives.find(y => y !== resolved && new RegExp(`(^|-)${y}(-|$)`).test(String(id)));
      if (other !== undefined) {
        throw new Error(`[season] id "${id}" also carries the archived season year ${other} — an id must name exactly one season`);
      }
      return id;
    },
  };
  return Object.freeze(season);
}
