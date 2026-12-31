#!/usr/bin/env node

/**
 * Daily PRE-RACE work-list for the calendar-upkeep routine.
 *
 * Sibling of scripts/results-worklist.js and scripts/calendar-footage-worklist.js,
 * but it looks FORWARD: those two find work after a race has run, this one finds
 * what is still open about races that have not started yet, so the routine in
 * docs/daily-prerace-routine.md (scripts/prerace-apply.js) can check it. It only
 * FINDS work — it reads data, writes nothing, and makes no claim about any race.
 *
 * The routine is NARROW: it writes numbers and enum values only (a stage list
 * without place names, "checked" stamps) and hands everything else — a
 * broadcaster, a date, a start list, anything that needs a sentence — to a human
 * as a flag in data/prerace-flags.json. So a race is due only when there is
 * something the routine can still DO or FLAG for it, and a question that an open
 * flag already answers is not asked again.
 *
 * Live season only. The season comes from lib/season.js; an archive is refused
 * (an archived season has no "before the race" left to keep current).
 *
 * Three kinds of item
 *
 *   upcoming — a race that starts in [today .. today + window] (UTC, inclusive,
 *              default window 10), not cancelled, with at least one reason.
 *              reasons[]:
 *                no-stages          stage race with an empty / missing stages[]
 *                                   → the routine can add the published route
 *                broadcast-missing  rated >= 3 and at least one of US / CA / UK /
 *                                   AU has no broadcast.geos primary
 *                                   → the routine can flag a reported carrier
 *                course             a one-day road or gravel race whose page
 *                                   carries an editorialNotes item of kind
 *                                   "future" (a written promise to update) and
 *                                   lists no race-level distance
 *                                   → the routine can flag "course published"
 *                start-list         the page carries a "future" note or topRiders
 *                                   → the routine can flag "start list published"
 *              questions[] is the part of reasons[] that is open TODAY: not
 *              answered by a flag, and for start-list only from 3 days before
 *              the start (start lists are published in race week). flagged[]
 *              names the reasons a flag answers, with the flag id. missingGeos[]
 *              lists the absent regions (any rating), askGeos[] those still to
 *              research. A race with reasons but no open question is listed and
 *              never due.
 *              Re-check cadence (so a run does not re-research yesterday's work):
 *              due when raceDetails.lastFetched is missing or >= 3 days old, and
 *              always on the eve of the race unless already checked that day.
 *              The routine stamps raceDetails.lastFetched on every race it checks.
 *              NEVER due on the start day itself: the routine runs mid-afternoon
 *              UTC, when that day's race is under way or over, and researching it
 *              then means reading live reports. The race is still listed.
 *
 *   watch    — a race with dateProvisional: true, or a statusDetail on a race
 *              that is NOT cancelled, whose raceDate is in [today .. today + 120].
 *              reasons[]: date-provisional, status-story. Due once every 3 days,
 *              by statusDetail.lastChecked, and on the eve of the start unless
 *              already checked that day; never on the start day; not due while
 *              an open flag that settles or moves its date is waiting for a
 *              human (flagged[] names it). An open story-development flag does
 *              NOT stop it: the story is researched on. While any flag about
 *              the date is open the routine does not move the printed
 *              statusDetail.lastChecked; it records the day of its research on
 *              the flag (lastSeenOn) and the cadence counts from the later of
 *              the two (heldSince).
 *              A story RETIRES from the watch list once the date is settled and
 *              has stayed settled for two checks: dateProvisional is not true,
 *              statusDetail.settledOn is a date, and
 *              statusDetail.checksSinceSettled >= 2 (scripts/prerace-apply.js
 *              keeps both fields). The story stays on the page; it is simply no
 *              longer re-checked. counts.watchRetired says how many.
 *
 *   undated  — an entry of data/calendar-watchlist.json: a race known to exist
 *              this season but not on the calendar because no date is published.
 *              Surfaced only on Mondays (UTC); due unless checked in the last 3
 *              days; "overdue" once unchecked for 14 days or more. An entry whose
 *              expectedWindow has STARTED is never researched (a search would
 *              return reports of the race), and neither is an entry that HAS NO
 *              expectedWindow (nothing says when searching stops being safe):
 *              both are listed with noResearch set and reported in problems[] on
 *              every run instead. An entry with an open flag is not due either.
 *
 * Flags (data/prerace-flags.json)
 *
 *   An OPEN flag answers one question for one race until a human closes it
 *   (node scripts/prerace-apply.js flags --close <id> --as done|wrong): the
 *   route, the course, the start list, the broadcast regions its params name,
 *   the date story, an undated entry, or (cancellation-reported) everything. A
 *   start-list-published or course-published flag closed AS DONE keeps
 *   answering: the owner has dealt with it for this edition. Closed as wrong it
 *   answers nothing, and the routine does not raise the same finding from the
 *   same source again. A flag whose race has started is closed as expired by
 *   the routine. Which code answers what is FLAG_CODES in lib/prerace-core.js.
 *   flags[] lists the open flags of the live season, oldest first.
 *
 * The start day, and an announced date the calendar does not show yet
 *
 *   A date the organiser has announced while the UCI calendar — and so raceDate —
 *   still shows another is recorded either by the owner in
 *   statusDetail.announcedDate or by the routine as an open
 *   organiser-announced-date flag. The race may then be run on either day, so
 *   every "start day" rule uses the EARLIER of the two (firstStart): the eve
 *   check is the day before firstStart, and the race is never due on or after
 *   firstStart. While a statusDetail.announcedDate differs from raceDate, every
 *   run prints a problems[] entry, so a human hears about it until they agree.
 *
 * The queue (what the routine works through, in order)
 *
 *   Due items only, one entry per race (a race that is both upcoming and watch
 *   is one entry with both kinds, in the earlier of its two slots), most urgent
 *   first:
 *     1. upcoming, tier 1 — the eve of the start (firstStart is tomorrow): the
 *        one check that cannot wait for tomorrow
 *     2. watch items — a wrong date is the worst thing a calendar can show, and
 *        each is due at most every third day
 *     3. overdue undated items (Mondays)
 *     4. upcoming, tier 2 — starts in 2 or 3 days
 *     5. upcoming, tier 3 — starts in 4 to 10 days (and tier 4, beyond 10 days,
 *        only when --window is larger than 10)
 *     6. the other undated items (Mondays), nearest expected window first
 *   Inside one upcoming tier: higher rating first, then nearer start, then race
 *   id. The tier always wins over the rating: a 1-star race on its eve is
 *   ahead of a 5-star race two days out, which still has a tomorrow.
 *   --max N keeps the first N — and every tier-1 entry beyond N as well: an
 *   eve check has no later run. The rest are counted in counts.dropped and
 *   picked up by a later run.
 *
 * Deterministic: for a given --today and unchanged data files the output is
 * byte-identical. The wall clock is read only to default --today.
 *
 * JSON shape (--json)
 *
 *   {
 *     season, today, weekday,                       // 2027, "2027-01-04", "Monday"
 *     window:      { from, to, days },              // upcoming window
 *     watchWindow: { from, to, days },              // 120 days
 *     recheckDays, max,                             // 3, N | null
 *     counts: { upcoming, upcomingDue, watch, watchDue, watchRetired, undated,
 *               undatedDue, watchlistEntries, due, queued, dropped, problems,
 *               openFlags },
 *     queue:    [ { rank, id, name, kinds: ["watch","upcoming"|"undated"], date,
 *                   tier, rating, questions: [...] } ],   // tier 1 for a watch item on its eve
 *     upcoming: [ { kind: "upcoming", id, name, gender, discipline, category, rating,
 *                   raceFormat, raceDate, endDate, raceDay, daysToStart,
 *                   announcedDate, firstStart, tier,
 *                   reasons: [...], questions: [...], flagged: [{ reason, flag, open }],
 *                   missingGeos: [...], askGeos: [...],
 *                   lastChecked, due, nextCheck, startsToday, noResearch, queued } ],
 *     watch:    [ { kind: "watch", id, name, gender, raceDate, endDate, daysToStart,
 *                   announcedDate, firstStart,
 *                   reasons: [...], flagged: [{ reason, flag, open }], dateProvisional,
 *                   uciEntry, tier, settledOn, checksSinceSettled,
 *                   lastChecked, heldSince, due, nextCheck, noResearch, queued } ],
 *     undated:  [ { kind: "undated", id, name, gender, discipline, raceFormat, category,
 *                   location, rating, expectedWindow, flagged: [{ reason, flag, open }],
 *                   lastChecked, daysSinceCheck, overdue, due, noResearch, queued } ],
 *     flags:    [ { id, raceId, code, params, openedOn, lastSeenOn, days } ],
 *     problems: [ "..." ]   // data that needs a human to tidy up
 *   }
 *
 *   date in a queue entry is the raceDate (null for an undated race); tier is the
 *   upcoming tier (null for an entry that is only watch or undated, except a
 *   date story on its eve, which is tier 1); flagged[].open is false for a
 *   closed flag that still answers (start list, course); questions is
 *   what to research for it today ("route", "broadcast", "course", "start-list",
 *   "date", "undated"). nextCheck is the first day the item is due again (today
 *   when due; null when it will not come due before the race starts). noResearch
 *   is null, or the reason the race must not be researched today ("starts
 *   today", "the announced date is today", "the announced date has passed", "the
 *   expected window has started", "no expected window on file"). On a day other than Monday undated is [] and
 *   counts.watchlistEntries still says how many entries are on file. uciEntry is
 *   the uci.org competition-details URL the date story cites, or null.
 *
 *   problems[] reports: a raceDate that is not a real YYYY-MM-DD date (such a
 *   race is invisible to this list), a lastFetched / lastChecked stamp that is
 *   not a date or lies after --today (ignored: the item counts as never
 *   checked), every statusDetail.announcedDate that differs from its raceDate,
 *   an upcoming race with no course summary (the routine cannot write one), and
 *   an undated entry whose expected window has started or that has none. Every problem is a fixed
 *   sentence around ids and dates: none echoes a value it could not read.
 *
 * Usage:
 *   node scripts/prerace-worklist.js [--window N] [--today YYYY-MM-DD] [--max N] [--json]
 *
 *   Every flag is checked: an unknown argument, a flag given twice, or a flag
 *   without its value exits 2 and prints nothing to stdout. (--season YYYY is
 *   read by lib/season.js; an archived season is refused with exit 1.)
 */

import fs from 'fs';
import season from '../lib/season.js';
import { GEOS, BROADCAST_MIN_RATING, START_LIST_DAYS, answeredFor, isOpen, validateFlagsFile, uciUrlOf } from '../lib/prerace-core.js';

// ---- refuse an archive ------------------------------------------------------
if (season.isArchive) {
  console.error(`prerace-worklist: season ${season.year} is a frozen archive — pre-race upkeep applies only to the live season (${season.currentYear}). Unset NSC_SEASON / --season.`);
  process.exit(1);
}

// ---- arguments (strict: nothing falls back silently) ----------------------------
const USAGE = 'usage: node scripts/prerace-worklist.js [--window N] [--today YYYY-MM-DD] [--max N] [--json]';
const usage = msg => { console.error(`prerace-worklist: ${msg}\n${USAGE}`); process.exit(2); };

const VALUE_FLAGS = new Set(['--window', '--today', '--max', '--season']); // --season is consumed by lib/season.js
const BOOL_FLAGS = new Set(['--json']);
const given = new Map();
{
  const argv = process.argv.slice(2);
  for (let i = 0; i < argv.length; i++) {
    const a = argv[i];
    const eq = a.startsWith('--') ? a.indexOf('=') : -1;
    const name = eq > 0 ? a.slice(0, eq) : a;
    if (given.has(name)) usage(`${name} was given twice`);
    if (BOOL_FLAGS.has(name)) {
      if (eq > 0) usage(`${name} takes no value`);
      given.set(name, true);
    } else if (VALUE_FLAGS.has(name)) {
      const v = eq > 0 ? a.slice(eq + 1) : argv[++i];
      if (v === undefined || v === '' || v.startsWith('--')) usage(`${name} needs a value`);
      given.set(name, v);
    } else {
      usage(`unknown argument "${a}"`);
    }
  }
}
const JSON_OUT = given.has('--json');

const ISO_DAY = /^\d{4}-\d{2}-\d{2}$/;
const isDay = s => typeof s === 'string' && ISO_DAY.test(s) && !isNaN(Date.parse(`${s}T00:00:00Z`)) &&
  new Date(`${s}T00:00:00Z`).toISOString().slice(0, 10) === s;

const WINDOW_DAYS = Number(given.get('--window') ?? '10');
if (!Number.isInteger(WINDOW_DAYS) || WINDOW_DAYS < 0) usage('--window must be a whole number of days (0 or more)');
// --today pins the run date (the routine passes its RUN_DATE); default is real UTC today.
const TODAY = given.get('--today') ?? new Date().toISOString().slice(0, 10);
if (!isDay(TODAY)) usage(`--today must be a real date as YYYY-MM-DD, got "${TODAY}"`);
const MAX = given.has('--max') ? Number(given.get('--max')) : null;
if (MAX !== null && (!Number.isInteger(MAX) || MAX < 1)) usage('--max must be a whole number, 1 or more');

const WATCH_DAYS = 120;          // how far ahead a date story is followed
const RECHECK_DAYS = 3;          // normal re-check interval
const IMMINENT_DAYS = 1;         // the eve of the race: always re-check
const UNDATED_OVERDUE_DAYS = 14; // an undated entry this stale jumps the queue
const SETTLED_CHECKS = 2;        // a settled date story retires after this many further checks
const WEEKDAYS = ['Sunday', 'Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday', 'Saturday'];

// ---- date helpers (UTC days, all on YYYY-MM-DD strings) --------------------------
const addDays = (iso, n) => { const t = new Date(`${iso}T00:00:00Z`); t.setUTCDate(t.getUTCDate() + n); return t.toISOString().slice(0, 10); };
const daysBetween = (a, b) => Math.round((Date.parse(`${b}T00:00:00Z`) - Date.parse(`${a}T00:00:00Z`)) / 86400000);
const weekdayOf = iso => WEEKDAYS[new Date(`${iso}T00:00:00Z`).getUTCDay()];

const WINDOW_TO = addDays(TODAY, WINDOW_DAYS);
const WATCH_TO = addDays(TODAY, WATCH_DAYS);
const WEEKDAY = weekdayOf(TODAY);
const IS_MONDAY = WEEKDAY === 'Monday';
const between = (d, from, to) => isDay(d) && d >= from && d <= to;
const byDateThenId = (a, b) => (a.sortDate < b.sortDate ? -1 : a.sortDate > b.sortDate ? 1 : a.id < b.id ? -1 : a.id > b.id ? 1 : 0);
// Upcoming tiers by days to the (first possible) start: the eve, 2-3 days, 4-10 days, beyond.
const tierOf = days => (days <= IMMINENT_DAYS ? 1 : days <= 3 ? 2 : days <= 10 ? 3 : 4);

// ---- data ---------------------------------------------------------------------
const RACE_DATA = JSON.parse(fs.readFileSync(season.dataPath('race-data.json'), 'utf8'));
const races = Array.isArray(RACE_DATA) ? RACE_DATA : RACE_DATA.races;
const raceById = new Map(races.map(r => [r.id, r]));
const problems = [];

const WATCHLIST_PATH = season.sharedDataPath('calendar-watchlist.json');
let watchlistEntries = [];
if (fs.existsSync(WATCHLIST_PATH)) {
  let parsed;
  try { parsed = JSON.parse(fs.readFileSync(WATCHLIST_PATH, 'utf8')); }
  catch (e) { console.error(`prerace-worklist: ${season.rel(WATCHLIST_PATH)} is not valid JSON — ${e.message}`); process.exit(1); }
  if (!parsed || !Array.isArray(parsed.entries)) { console.error(`prerace-worklist: ${season.rel(WATCHLIST_PATH)} has no entries[] array`); process.exit(1); }
  watchlistEntries = parsed.entries;
} else {
  problems.push(`${season.rel(WATCHLIST_PATH)} is missing — no undated races are being followed`);
}

// ---- flags: the questions a human already holds ------------------------------------------
const FLAGS_PATH = season.sharedDataPath('prerace-flags.json');
let allFlags = [];
if (fs.existsSync(FLAGS_PATH)) {
  let parsed;
  try { parsed = JSON.parse(fs.readFileSync(FLAGS_PATH, 'utf8')); }
  catch (e) { console.error(`prerace-worklist: ${season.rel(FLAGS_PATH)} is not valid JSON — ${e.message}`); process.exit(1); }
  const bad = validateFlagsFile(parsed);
  if (bad.length) { console.error(`prerace-worklist: ${season.rel(FLAGS_PATH)} is malformed — ${bad.slice(0, 3).join('; ')}`); process.exit(1); }
  allFlags = parsed.flags.filter(f => season.ownsId(f.raceId));
}
const openFlags = allFlags.filter(isOpen).sort((a, b) => (a.openedOn < b.openedOn ? -1 : a.openedOn > b.openedOn ? 1 : a.id < b.id ? -1 : 1));
// reasons → the flag that answers each, for one race
const flaggedOf = (id, pairs) => { const a = answeredFor(allFlags, id); return pairs.filter(([, q]) => a.all || a[q]).map(([reason, q]) => ({ reason, flag: a.by[q] || a.by.all, open: a.all || !!a.open[q] })); };

// A "last checked" stamp as a UTC day. A stamp that is not a date, or lies after
// TODAY, cannot be trusted: it is reported and ignored (the item counts as never
// checked), because a future stamp would otherwise silence every check.
function stampDay(raw, where) {
  if (raw === undefined || raw === null || raw === '') return null;
  const s = typeof raw === 'string' ? raw.slice(0, 10) : '';
  if (!isDay(s)) { problems.push(`${where} is not a date — ignored, treated as never checked`); return null; }
  if (s > TODAY) { problems.push(`${where} ${s} is later than today (${TODAY}) — ignored, treated as never checked`); return null; }
  return s;
}

// ---- every race: a date this list can read, and an announced date that disagrees -----
// announced.get(id) is the organiser's announced date when it is a real day.
const announced = new Map();
for (const race of races) {
  if (race.status === 'cancelled') continue;
  if (!isDay(race.raceDate)) {
    problems.push(`${race.id}: raceDate is not a real YYYY-MM-DD date — the race is invisible to this work-list until it is fixed`);
    continue;
  }
  const a = race.statusDetail && typeof race.statusDetail === 'object' ? race.statusDetail.announcedDate : undefined;
  if (a === undefined || a === null) continue;
  if (!isDay(a)) { problems.push(`${race.id}: statusDetail.announcedDate is not a real YYYY-MM-DD date — ignored`); continue; }
  announced.set(race.id, a);
  if (a === race.raceDate) problems.push(`${race.id}: statusDetail.announcedDate equals raceDate (${a}) — the two agree, so settle the date and remove announcedDate`);
  else if (a < TODAY && race.raceDate >= TODAY) problems.push(`${race.id}: the announced date ${a} has passed while the calendar still lists ${race.raceDate} — the race may already have been run, so it is not researched; settle the date by hand`);
  else problems.push(`${race.id}: the organiser has announced ${a}, the calendar (and the UCI calendar at the last check) still shows ${race.raceDate} — needs a human until the two agree`);
}
// An organiser-announced date the routine could only flag counts the same for every "start day" rule.
for (const f of openFlags) {
  if (f.code !== 'organiser-announced-date' || !isDay(f.params.date)) continue;
  const race = raceById.get(f.raceId);
  if (!race || race.status === 'cancelled' || !isDay(race.raceDate)) continue;
  const cur = announced.get(f.raceId);
  if (!cur || f.params.date < cur) announced.set(f.raceId, f.params.date);
}
// The earliest day the race may start: the listed date, or an earlier announced one.
const firstStartOf = race => { const a = announced.get(race.id); return a && a < race.raceDate ? a : race.raceDate; };
// Why a race must not be researched today (null = it may be).
const noResearchOf = race => {
  const a = announced.get(race.id);
  if (race.raceDate === TODAY) return 'starts today';
  if (a === TODAY) return 'the announced date is today';
  if (a && a < TODAY) return 'the announced date has passed';
  return null;
};

// ---- upcoming -------------------------------------------------------------------
const hasGeo = (race, g) => { const b = race.broadcast?.geos?.[g]?.primary?.broadcaster; return !!b && b !== 'TBD'; };
const notesOf = (race, kind) => (Array.isArray(race.editorialNotes) ? race.editorialNotes : [])
  .filter(n => n && n.kind === kind && typeof n.text === 'string' && n.text.trim())
  .map(n => n.text);

// First day from TODAY on which an upcoming race is due again, given when it was
// last checked: every RECHECK_DAYS, plus the eve of the race, never on or after
// the first day it may start, and only on a day it has an open question.
function upcomingSchedule(lastChecked, firstStart, openOn) {
  const dueOn = day => {
    const toStart = daysBetween(day, firstStart);
    if (toStart < 1) return false;
    if (!openOn(day).length) return false;
    if (!lastChecked) return true;
    return daysBetween(lastChecked, day) >= (toStart <= IMMINENT_DAYS ? 1 : RECHECK_DAYS);
  };
  for (let day = TODAY; day < firstStart; day = addDays(day, 1)) {
    if (dueOn(day)) return { due: day === TODAY, nextCheck: day };
  }
  return { due: false, nextCheck: null };
}

// reason → the question the routine researches for it
const QUESTION = { 'no-stages': 'route', 'broadcast-missing': 'broadcast', course: 'course', 'start-list': 'start-list' };

const upcoming = [];
for (const race of races) {
  if (race.status === 'cancelled' || !isDay(race.raceDate)) continue;
  const firstStart = firstStartOf(race);
  // Listed while the race has not passed its listed date and may start inside the window.
  if (race.raceDate < TODAY || firstStart > WINDOW_TO) continue;

  const isStageRace = race.raceFormat === 'stage-race';
  const hasFutureNote = notesOf(race, 'future').length > 0;
  const missingGeos = GEOS.filter(g => !hasGeo(race, g));
  const reasons = [];
  if (isStageRace && !(Array.isArray(race.stages) && race.stages.length)) reasons.push('no-stages');
  if ((Number(race.rating) || 0) >= BROADCAST_MIN_RATING && missingGeos.length) reasons.push('broadcast-missing');
  // "course": only where the page has no distance yet. A page that lists one already states a course, and a
  // cyclocross circuit has none to report: there the question could only produce a flag with nothing to do.
  const hasDistance = typeof race.distance === 'number' && race.distance > 0;
  if (!isStageRace && hasFutureNote && !hasDistance && race.discipline !== 'cyclocross') reasons.push('course');
  if (hasFutureNote || (Array.isArray(race.topRiders) && race.topRiders.length)) reasons.push('start-list');
  const summary = race.raceDetails?.courseSummary;
  if (typeof summary !== 'string' || !summary.trim()) problems.push(`${race.id}: starts on ${race.raceDate} and has no course summary — the routine cannot write one; needs a human`);
  if (!reasons.length) continue;

  // What a flag already answers. A broadcast region is answered one by one.
  const answered = answeredFor(allFlags, race.id);
  const askGeos = answered.all ? [] : missingGeos.filter(g => !answered.geos.has(g));
  const isAnswered = r => answered.all || (r === 'broadcast-missing' ? askGeos.length === 0 : answered[QUESTION[r]]);
  const flagged = reasons.filter(isAnswered).map(r => {
    const key = answered.all ? 'all' : r === 'broadcast-missing' ? missingGeos.map(g => `broadcast:${g}`).find(k => answered.by[k]) : QUESTION[r];
    return { reason: r, flag: answered.by[key] || null, open: !!answered.open[key] };
  });
  const openOn = day => reasons.filter(r => !isAnswered(r) && (r !== 'start-list' || daysBetween(day, firstStart) <= START_LIST_DAYS)).map(r => QUESTION[r]);

  const lastChecked = stampDay(race.raceDetails?.lastFetched, `${race.id}: raceDetails.lastFetched`);
  const toFirstStart = daysBetween(TODAY, firstStart);
  upcoming.push({
    kind: 'upcoming', id: race.id, name: race.name, gender: race.gender || null,
    discipline: race.discipline || null, category: race.category || null, rating: race.rating ?? null,
    raceFormat: race.raceFormat || null, raceDate: race.raceDate, endDate: race.endDate || null,
    raceDay: race.raceDay || null, daysToStart: daysBetween(TODAY, race.raceDate),
    announcedDate: announced.get(race.id) || null, firstStart, tier: tierOf(Math.max(toFirstStart, 0)),
    reasons, questions: openOn(TODAY), flagged, missingGeos, askGeos,
    lastChecked, ...upcomingSchedule(lastChecked, firstStart, openOn),
    startsToday: race.raceDate === TODAY, noResearch: noResearchOf(race), queued: false,
  });
}
upcoming.sort((a, b) => byDateThenId({ sortDate: a.raceDate, id: a.id }, { sortDate: b.raceDate, id: b.id }));

// ---- watch ------------------------------------------------------------------------
// Due every `every` days by the last check, and on the eve of the start whatever the interval (unless
// already checked that day); never on or after the first day the race may start.
const intervalSchedule = (lastChecked, every, firstStart) => {
  const first = lastChecked ? addDays(lastChecked, every) : TODAY;
  const eve = addDays(firstStart, -1);
  let next = first < TODAY ? TODAY : first;
  if (next > eve && eve >= TODAY && lastChecked !== eve) next = eve;
  if (next >= firstStart) return { due: false, nextCheck: null };
  return { due: next === TODAY, nextCheck: next };
};

const watch = [];
let watchRetired = 0;
for (const race of races) {
  if (race.status === 'cancelled') continue;
  const provisional = race.dateProvisional === true;
  const story = race.statusDetail && typeof race.statusDetail === 'object' ? race.statusDetail : null;
  if (!provisional && !story) continue;
  if (provisional && !story) problems.push(`${race.id}: dateProvisional is true but there is no statusDetail telling the story`);
  if (provisional && isDay(race.raceDate) && race.raceDate < TODAY) problems.push(`${race.id}: still dateProvisional although its listed date (${race.raceDate}) has passed — settle the date by hand`);
  if (!between(race.raceDate, TODAY, WATCH_TO)) continue;

  // A settled story that has stayed settled for SETTLED_CHECKS further checks is no longer followed.
  const settledOn = !provisional && story && isDay(story.settledOn) ? story.settledOn : null;
  const checksSinceSettled = settledOn && Number.isInteger(story.checksSinceSettled) ? story.checksSinceSettled : 0;
  if (settledOn && checksSinceSettled >= SETTLED_CHECKS) { watchRetired++; continue; }

  const reasons = [];
  if (provisional) reasons.push('date-provisional');
  if (story) reasons.push('status-story');
  const firstStart = firstStartOf(race);
  const lastChecked = stampDay(story?.lastChecked, `${race.id}: statusDetail.lastChecked`);
  // An open flag that settles or moves the date is with a human: the story is not re-researched until it
  // is closed. News in the story (story-development) stops nothing.
  const flagged = flaggedOf(race.id, [['date-story', 'date']]);
  // While a flag about the date is open the printed stamp stands still; the routine keeps the day of its
  // last research on the flag, and the interval counts from the later of the two.
  const held = answeredFor(allFlags, race.id).heldSince;
  const heldSince = held && held <= TODAY ? held : null;
  const researched = heldSince && (!lastChecked || heldSince > lastChecked) ? heldSince : lastChecked;
  // … and a provisional date without a story has nothing the routine could stamp: it is a problem line (above), not work.
  const sched = flagged.length || !story ? { due: false, nextCheck: null } : intervalSchedule(researched, RECHECK_DAYS, firstStart);
  watch.push({
    kind: 'watch', id: race.id, name: race.name, gender: race.gender || null,
    raceDate: race.raceDate, endDate: race.endDate || null, daysToStart: daysBetween(TODAY, race.raceDate),
    announcedDate: announced.get(race.id) || null, firstStart,
    reasons, flagged, dateProvisional: provisional, uciEntry: uciUrlOf(race), tier: tierOf(Math.max(daysBetween(TODAY, firstStart), 0)),
    settledOn, checksSinceSettled: settledOn ? checksSinceSettled : null,
    lastChecked, heldSince, due: sched.due, nextCheck: sched.nextCheck, noResearch: noResearchOf(race), queued: false,
  });
}
watch.sort((a, b) => byDateThenId({ sortDate: a.raceDate, id: a.id }, { sortDate: b.raceDate, id: b.id }));

// ---- undated (data/calendar-watchlist.json) -------------------------------------------
const liveEntries = [];
for (const e of watchlistEntries) {
  if (!e || typeof e.id !== 'string' || !e.id) { problems.push('calendar-watchlist.json: an entry has no id'); continue; }
  if (!season.ownsId(e.id)) continue; // another season's entry — not this run's business
  if (raceById.has(e.id)) { problems.push(`calendar-watchlist.json: ${e.id} is already on the calendar — delete the watchlist entry`); continue; }
  if (!e.name || !e.known || !e.missing) problems.push(`calendar-watchlist.json: ${e.id} lacks name / known / missing`);
  if (!Array.isArray(e.sources) || e.sources.length === 0) problems.push(`calendar-watchlist.json: ${e.id} has no sources`);
  const hasWindow = e.expectedWindow && isDay(e.expectedWindow.from) && isDay(e.expectedWindow.to);
  if (hasWindow && e.expectedWindow.from <= TODAY) problems.push(`calendar-watchlist.json: ${e.id}: its expected window started on ${e.expectedWindow.from} and it still has no date — it is no longer researched; settle the entry by hand`);
  if (!hasWindow) problems.push(`calendar-watchlist.json: ${e.id}: no expectedWindow on file — not researched (nothing says when a search would start returning reports of the race); add the window (from, to) by hand`);
  liveEntries.push(e);
}

const undated = [];
if (IS_MONDAY) {
  for (const e of liveEntries) {
    const lastChecked = stampDay(e.lastChecked, `calendar-watchlist.json: ${e.id}: lastChecked`);
    const daysSinceCheck = lastChecked ? daysBetween(lastChecked, TODAY) : null;
    const win = e.expectedWindow && isDay(e.expectedWindow.from) && isDay(e.expectedWindow.to)
      ? { from: e.expectedWindow.from, to: e.expectedWindow.to } : null;
    // Once the window the race is expected in has started, a search returns reports of the race; and
    // without a window nothing says when that is, so such an entry is not researched at all.
    const started = !!win && win.from <= TODAY;
    const noResearch = started ? 'the expected window has started' : !win ? 'no expected window on file' : null;
    const flagged = flaggedOf(e.id, [['undated', 'undated']]);
    const stale = daysSinceCheck === null || daysSinceCheck >= RECHECK_DAYS;
    undated.push({
      kind: 'undated', id: e.id, name: e.name || null, gender: e.gender || null,
      discipline: e.discipline || null, raceFormat: e.raceFormat || null, category: e.category || null,
      location: e.location || null, rating: e.rating ?? null,
      expectedWindow: win, flagged,
      lastChecked, daysSinceCheck,
      overdue: daysSinceCheck === null || daysSinceCheck >= UNDATED_OVERDUE_DAYS,
      due: stale && !noResearch && !flagged.length, noResearch, queued: false,
    });
  }
  // Nearest expected window first; an entry with no window sorts last.
  undated.sort((a, b) => byDateThenId({ sortDate: a.expectedWindow?.from || '9999-99-99', id: a.id }, { sortDate: b.expectedWindow?.from || '9999-99-99', id: b.id }));
}

// ---- queue --------------------------------------------------------------------------
// One entry per race; a race that is both watch and upcoming takes the earlier
// of its two slots and carries both kinds (in the order it was enqueued).
const ordered = [];
const slot = new Map();
const enqueue = (item, kind, date) => {
  const at = slot.get(item.id);
  if (at !== undefined) {
    if (!ordered[at].kinds.includes(kind)) ordered[at].kinds.push(kind);
    if (kind === 'upcoming') ordered[at].tier = item.tier;
    return;
  }
  slot.set(item.id, ordered.length);
  ordered.push({ id: item.id, name: item.name, kinds: [kind], date, tier: kind === 'upcoming' || item.tier === 1 ? item.tier : null, rating: item.rating ?? raceById.get(item.id)?.rating ?? null, questions: [] });
};
// Inside a tier: higher rating first, then nearer start, then id.
const byRating = (a, b) => ((Number(b.rating) || 0) - (Number(a.rating) || 0)) || byDateThenId({ sortDate: a.firstStart, id: a.id }, { sortDate: b.firstStart, id: b.id });
const dueTier = t => upcoming.filter(u => u.due && u.tier === t).sort(byRating);

for (const u of dueTier(1)) enqueue(u, 'upcoming', u.raceDate);
for (const w of watch) if (w.due && w.tier === 1) enqueue(w, 'watch', w.raceDate);
const eveCount = ordered.length;                         // everything so far is on its eve: there is no later run for it
for (const w of watch) if (w.due) enqueue(w, 'watch', w.raceDate);
for (const u of undated) if (u.due && u.overdue) enqueue(u, 'undated', null);
for (const t of [2, 3, 4]) for (const u of dueTier(t)) enqueue(u, 'upcoming', u.raceDate);
for (const u of undated) if (u.due && !u.overdue) enqueue(u, 'undated', null);

const upById = new Map(upcoming.map(u => [u.id, u]));
for (const q of ordered) {
  if (q.kinds.includes('upcoming')) q.questions.push(...upById.get(q.id).questions);
  if (q.kinds.includes('watch')) q.questions.push('date');
  if (q.kinds.includes('undated')) q.questions.push('undated');
}
const queue = (MAX === null ? ordered : ordered.slice(0, Math.max(MAX, eveCount))).map((q, i) => ({ rank: i + 1, ...q }));
const queuedIds = new Set(queue.map(q => q.id));
for (const item of [...upcoming, ...watch, ...undated]) item.queued = item.due && queuedIds.has(item.id);

const out = {
  season: season.year,
  today: TODAY,
  weekday: WEEKDAY,
  window: { from: TODAY, to: WINDOW_TO, days: WINDOW_DAYS },
  watchWindow: { from: TODAY, to: WATCH_TO, days: WATCH_DAYS },
  recheckDays: RECHECK_DAYS,
  max: MAX,
  counts: {
    upcoming: upcoming.length, upcomingDue: upcoming.filter(x => x.due).length,
    watch: watch.length, watchDue: watch.filter(x => x.due).length, watchRetired,
    undated: undated.length, undatedDue: undated.filter(x => x.due).length,
    watchlistEntries: liveEntries.length,
    due: ordered.length, queued: queue.length, dropped: ordered.length - queue.length,
    problems: problems.length, openFlags: openFlags.length,
  },
  queue,
  upcoming,
  watch,
  undated,
  flags: openFlags.map(f => ({ id: f.id, raceId: f.raceId, code: f.code, params: f.params, openedOn: f.openedOn, lastSeenOn: f.lastSeenOn, days: daysBetween(f.openedOn, TODAY) })),
  problems,
};

// ---- output ---------------------------------------------------------------------------
if (JSON_OUT) {
  console.log(JSON.stringify(out, null, 2));
} else {
  const c = out.counts;
  const rankOf = new Map(queue.map(q => [q.id, q.rank]));
  // "#3" = third in today's queue · "drop" = due but beyond --max · "·" = not due today
  const mark = (queued, due, id) => (queued ? `#${rankOf.get(id)}` : due ? 'drop' : '·').padEnd(4);
  const checked = item => {
    const last = item.lastChecked ? `checked ${item.lastChecked}` : 'never checked';
    if (item.due) return last;
    if (item.noResearch) return `${last}, ${item.noResearch} — not researched`;
    return `${last}, ${item.nextCheck ? `next ${item.nextCheck}` : 'not due again before the start'}`;
  };
  const inDays = n => (n === 0 ? 'today' : `in ${n}d`);
  const when = item => `(${item.raceDate}, ${inDays(item.daysToStart)}${item.announcedDate && item.announcedDate !== item.raceDate ? `; announced ${item.announcedDate}` : ''})`;
  const held = item => {
    const open = (item.flagged || []).filter(f => f.open !== false).map(f => f.reason), done = (item.flagged || []).filter(f => f.open === false).map(f => f.reason);
    return `${open.length ? ` · with a human: ${open.join(', ')}` : ''}${done.length ? ` · dealt with: ${done.join(', ')}` : ''}`;
  };
  const upText = u => `${u.questions.length ? u.questions.join(', ') : `nothing to ask today (${u.reasons.join(', ')})`}${u.askGeos.length && u.questions.includes('broadcast') ? ` [${u.askGeos.join(' ')}]` : ''}${held(u)} · ${checked(u)}`;
  const watchText = w => `${w.reasons.join(', ')}${held(w)}${w.heldSince ? ` · researched ${w.heldSince}, page stamp held by an open flag` : ''}${w.settledOn ? ` · settled ${w.settledOn}, ${w.checksSinceSettled}/${SETTLED_CHECKS} checks since` : ''} · ${checked(w)}`;

  // One line per race: a race that is both a watch item and upcoming is printed once.
  const watchIds = new Set(watch.map(w => w.id));
  const lines = [];
  const add = (id, queued, due, text) => lines.push({ rank: queued ? rankOf.get(id) : Infinity, text: `  ${mark(queued, due, id)} ${text}` });
  const state = due => (due ? 'due ' : 'wait');
  for (const w of watch) {
    const u = upById.get(w.id);
    if (u) {
      const due = w.due || u.due, queued = w.queued || u.queued;
      add(w.id, queued, due, `WATCH+UP ${state(due)} ${w.id.padEnd(46)} ${when(u)} ${(u.gender || '').padEnd(5)} ${u.rating || '?'}★ — watch${w.due ? '' : ' (not due)'}: ${watchText(w)} | upcoming${u.due ? '' : ' (not due)'}: ${upText(u)}`);
    } else {
      add(w.id, w.queued, w.due, `WATCH    ${state(w.due)} ${w.id.padEnd(46)} ${when(w)} — ${watchText(w)}`);
    }
  }
  for (const u of upcoming) {
    if (watchIds.has(u.id)) continue;
    add(u.id, u.queued, u.due, `UPCOMING ${state(u.due)} ${u.id.padEnd(46)} ${when(u)} ${(u.gender || '').padEnd(5)} ${u.rating || '?'}★ — ${upText(u)}`);
  }
  for (const u of undated) add(u.id, u.queued, u.due, `UNDATED  ${state(u.due)} ${u.id.padEnd(46)} (no date) ${u.overdue ? 'OVERDUE · ' : ''}${u.lastChecked ? `checked ${u.lastChecked}` : 'never checked'}${u.noResearch ? ` — ${u.noResearch}: not researched` : ''}${held(u)}`);
  // Queue order first (Array.prototype.sort is stable, so the rest keep watch → upcoming → undated).
  lines.sort((a, b) => a.rank - b.rank);

  console.log(`Season ${out.season}  ·  ${TODAY} ${WEEKDAY}  ·  upcoming ${TODAY} .. ${WINDOW_TO}  ·  watch .. ${WATCH_TO}`);
  console.log(`${c.upcoming} upcoming (${c.upcomingDue} due)  ·  ${c.watch} watch (${c.watchDue} due${c.watchRetired ? `, ${c.watchRetired} retired` : ''})  ·  ${c.undated} undated (${c.undatedDue} due)  ·  queue ${c.queued}${MAX === null ? '' : ` (max ${MAX})`}${c.dropped ? `, ${c.dropped} dropped` : ''}`);
  for (const l of lines) console.log(l.text);
  if (!IS_MONDAY && c.watchlistEntries) {
    const toMonday = (8 - new Date(`${TODAY}T00:00:00Z`).getUTCDay()) % 7 || 7;
    console.log(`  ${'·'.padEnd(4)} UNDATED  ${c.watchlistEntries} race(s) on the watchlist — surfaced on Mondays (next ${addDays(TODAY, toMonday)})`);
  }
  // Open flags by code; the full list: node scripts/prerace-apply.js flags
  const byCode = new Map();
  for (const f of out.flags) byCode.set(f.code, (byCode.get(f.code) || 0) + 1);
  if (out.flags.length) console.log(`  FLAGS ${out.flags.length} open (oldest ${out.flags[0].openedOn}) — ${[...byCode].map(([code, n]) => `${code} ${n}`).join(' · ')}`);
  for (const p of problems) console.log(`  WARN ${p}`);
}
