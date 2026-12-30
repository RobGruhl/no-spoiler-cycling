#!/usr/bin/env node

/**
 * Daily PRE-RACE work-list for the calendar-upkeep routine.
 *
 * Sibling of scripts/results-worklist.js and scripts/calendar-footage-worklist.js,
 * but it looks FORWARD: those two find work after a race has run, this one finds
 * the promises the calendar made about races that have not started yet ("the
 * route is not announced", "the start list is provisional", "date provisional")
 * so the routine in docs/daily-prerace-routine.md can keep them. It only FINDS
 * work — it reads data, writes nothing, and makes no claim about any race.
 *
 * Live season only. The season comes from lib/season.js; an archive is refused
 * (an archived season has no "before the race" left to keep current).
 *
 * Three kinds of item
 *
 *   upcoming — a race that starts in [today .. today + window] (UTC, inclusive,
 *              default window 10), not cancelled, with at least one gap.
 *              reasons[]:
 *                no-stages          stage race with an empty / missing stages[]
 *                no-broadcast       rated >= 3 and NONE of US / CA / UK / AU has a
 *                                   broadcast.geos primary
 *                broadcast-partial  rated >= 3, at least one (not all) of the four
 *                                   is missing, and the page carries an
 *                                   editorialNotes item of kind "broadcast" — the
 *                                   note that tells the reader the missing
 *                                   regions will be added
 *                future-note        an editorialNotes item of kind "future" — a
 *                                   written promise to update (text in futureNotes[])
 *                no-course-summary  no raceDetails.courseSummary
 *              missingGeos[] lists which of the four regions are absent (any
 *              rating) and broadcastNotes[] the text of the broadcast notes.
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
 *              reasons[]: date-provisional, status-story. Due at most once every
 *              3 days, by statusDetail.lastChecked; never on the start day.
 *              A story RETIRES from the watch list once the date is settled and
 *              has stayed settled for two checks: dateProvisional is not true,
 *              statusDetail.settledOn is a date, and
 *              statusDetail.checksSinceSettled >= 2 (the routine's recipe W
 *              keeps both fields). The story stays on the page; it is simply no
 *              longer re-checked. counts.watchRetired says how many.
 *
 *   undated  — an entry of data/calendar-watchlist.json: a race known to exist
 *              this season but not on the calendar because no date is published.
 *              Surfaced only on Mondays (UTC); due unless checked in the last 3
 *              days; "overdue" once unchecked for 14 days or more.
 *
 * The start day, and an announced date the calendar does not show yet
 *
 *   statusDetail.announcedDate (optional, YYYY-MM-DD) records a date the
 *   organiser has announced while the UCI calendar — and so raceDate — still
 *   shows another. The race may then be run on either day, so every "start day"
 *   rule uses the EARLIER of the two (firstStart): the eve check is the day
 *   before firstStart, and the race is never due on or after firstStart. While
 *   the two dates differ, every run prints a problems[] entry, so a human hears
 *   about it until they agree.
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
 *   --max N keeps the first N; the rest are counted in counts.dropped and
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
 *               undatedDue, watchlistEntries, due, queued, dropped, problems },
 *     queue:    [ { rank, id, name, kinds: ["watch","upcoming"|"undated"], date,
 *                   tier, rating } ],
 *     upcoming: [ { kind: "upcoming", id, name, gender, discipline, category, rating,
 *                   raceFormat, raceDate, endDate, raceDay, daysToStart,
 *                   announcedDate, firstStart, tier,
 *                   reasons: [...], missingGeos: [...], futureNotes: [...],
 *                   broadcastNotes: [...],
 *                   lastChecked, due, nextCheck, startsToday, noResearch, queued } ],
 *     watch:    [ { kind: "watch", id, name, gender, raceDate, endDate, daysToStart,
 *                   announcedDate, firstStart,
 *                   reasons: [...], dateProvisional, headline,
 *                   settledOn, checksSinceSettled,
 *                   lastChecked, due, nextCheck, noResearch, queued } ],
 *     undated:  [ { kind: "undated", id, name, gender, discipline, raceFormat, category,
 *                   location, rating, known, missing, caution, expectedWindow, sources,
 *                   lastChecked, daysSinceCheck, overdue, due, queued } ],
 *     problems: [ "..." ]   // data that needs a human or the routine to tidy up
 *   }
 *
 *   date in a queue entry is the raceDate (null for an undated race); tier is the
 *   upcoming tier (null for an entry that is only watch or undated). nextCheck
 *   is the first day the item is due again (today when due; null when it will
 *   not come due before the race starts). noResearch is null, or the reason the
 *   race must not be researched today ("starts today", "the announced date is
 *   today", "the announced date has passed"). On a day other than Monday undated
 *   is [] and counts.watchlistEntries still says how many entries are on file.
 *
 *   problems[] also reports: a raceDate that is not a real YYYY-MM-DD date (such
 *   a race is invisible to this list), a lastFetched / lastChecked stamp that is
 *   not a date or lies after --today (ignored: the item counts as never
 *   checked), and every announcedDate that differs from its raceDate.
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
const GEOS = ['US', 'CA', 'UK', 'AU'];
const BROADCAST_MIN_RATING = 3;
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

// A "last checked" stamp as a UTC day. A stamp that is not a date, or lies after
// TODAY, cannot be trusted: it is reported and ignored (the item counts as never
// checked), because a future stamp would otherwise silence every check.
function stampDay(raw, where) {
  if (raw === undefined || raw === null || raw === '') return null;
  const s = typeof raw === 'string' ? raw.slice(0, 10) : '';
  if (!isDay(s)) { problems.push(`${where} ${JSON.stringify(raw)} is not a date — ignored, treated as never checked`); return null; }
  if (s > TODAY) { problems.push(`${where} ${s} is later than today (${TODAY}) — ignored, treated as never checked`); return null; }
  return s;
}

// ---- every race: a date this list can read, and an announced date that disagrees -----
// announced.get(id) is the organiser's announced date when it is a real day.
const announced = new Map();
for (const race of races) {
  if (race.status === 'cancelled') continue;
  if (!isDay(race.raceDate)) {
    problems.push(`${race.id}: raceDate ${JSON.stringify(race.raceDate ?? null)} is not a real YYYY-MM-DD date — the race is invisible to this work-list until it is fixed`);
    continue;
  }
  const a = race.statusDetail && typeof race.statusDetail === 'object' ? race.statusDetail.announcedDate : undefined;
  if (a === undefined || a === null) continue;
  if (!isDay(a)) { problems.push(`${race.id}: statusDetail.announcedDate ${JSON.stringify(a)} is not a real YYYY-MM-DD date — ignored`); continue; }
  announced.set(race.id, a);
  if (a === race.raceDate) problems.push(`${race.id}: statusDetail.announcedDate equals raceDate (${a}) — the two agree, so settle the date and remove announcedDate (runbook recipe D1)`);
  else if (a < TODAY && race.raceDate >= TODAY) problems.push(`${race.id}: the announced date ${a} has passed while the calendar still lists ${race.raceDate} — the race may already have been run, so it is not researched; settle the date by hand`);
  else problems.push(`${race.id}: the organiser has announced ${a}, the calendar (and the UCI calendar at the last check) still shows ${race.raceDate} — needs a human until the two agree`);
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
// the first day it may start.
function upcomingSchedule(lastChecked, firstStart) {
  const dueOn = day => {
    const toStart = daysBetween(day, firstStart);
    if (toStart < 1) return false;
    if (!lastChecked) return true;
    return daysBetween(lastChecked, day) >= (toStart <= IMMINENT_DAYS ? 1 : RECHECK_DAYS);
  };
  for (let day = TODAY; day < firstStart; day = addDays(day, 1)) {
    if (dueOn(day)) return { due: day === TODAY, nextCheck: day };
  }
  return { due: false, nextCheck: null };
}

const upcoming = [];
for (const race of races) {
  if (race.status === 'cancelled' || !isDay(race.raceDate)) continue;
  const firstStart = firstStartOf(race);
  // Listed while the race has not passed its listed date and may start inside the window.
  if (race.raceDate < TODAY || firstStart > WINDOW_TO) continue;

  const reasons = [];
  if (race.raceFormat === 'stage-race' && !(Array.isArray(race.stages) && race.stages.length)) reasons.push('no-stages');
  const missingGeos = GEOS.filter(g => !hasGeo(race, g));
  const broadcastNotes = notesOf(race, 'broadcast');
  const rated = (Number(race.rating) || 0) >= BROADCAST_MIN_RATING;
  if (rated && missingGeos.length === GEOS.length) reasons.push('no-broadcast');
  else if (rated && missingGeos.length > 0 && broadcastNotes.length) reasons.push('broadcast-partial');
  const futureNotes = notesOf(race, 'future');
  if (futureNotes.length) reasons.push('future-note');
  const summary = race.raceDetails?.courseSummary;
  if (typeof summary !== 'string' || !summary.trim()) reasons.push('no-course-summary');
  if (!reasons.length) continue;

  const lastChecked = stampDay(race.raceDetails?.lastFetched, `${race.id}: raceDetails.lastFetched`);
  const toFirstStart = daysBetween(TODAY, firstStart);
  upcoming.push({
    kind: 'upcoming', id: race.id, name: race.name, gender: race.gender || null,
    discipline: race.discipline || null, category: race.category || null, rating: race.rating ?? null,
    raceFormat: race.raceFormat || null, raceDate: race.raceDate, endDate: race.endDate || null,
    raceDay: race.raceDay || null, daysToStart: daysBetween(TODAY, race.raceDate),
    announcedDate: announced.get(race.id) || null, firstStart, tier: tierOf(Math.max(toFirstStart, 0)),
    reasons, missingGeos, futureNotes, broadcastNotes,
    lastChecked, ...upcomingSchedule(lastChecked, firstStart),
    startsToday: race.raceDate === TODAY, noResearch: noResearchOf(race), queued: false,
  });
}
upcoming.sort((a, b) => byDateThenId({ sortDate: a.raceDate, id: a.id }, { sortDate: b.raceDate, id: b.id }));

// ---- watch ------------------------------------------------------------------------
// Due every `every` days by the last check, never on or after the first day the race may start.
const intervalSchedule = (lastChecked, every, firstStart) => {
  const first = lastChecked ? addDays(lastChecked, every) : TODAY;
  const next = first < TODAY ? TODAY : first;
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
  const sched = intervalSchedule(lastChecked, RECHECK_DAYS, firstStart);
  watch.push({
    kind: 'watch', id: race.id, name: race.name, gender: race.gender || null,
    raceDate: race.raceDate, endDate: race.endDate || null, daysToStart: daysBetween(TODAY, race.raceDate),
    announcedDate: announced.get(race.id) || null, firstStart,
    reasons, dateProvisional: provisional, headline: story?.headline || null,
    settledOn, checksSinceSettled: settledOn ? checksSinceSettled : null,
    lastChecked, due: sched.due, nextCheck: sched.nextCheck, noResearch: noResearchOf(race), queued: false,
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
  liveEntries.push(e);
}

const undated = [];
if (IS_MONDAY) {
  for (const e of liveEntries) {
    const lastChecked = stampDay(e.lastChecked, `calendar-watchlist.json: ${e.id}: lastChecked`);
    const daysSinceCheck = lastChecked ? daysBetween(lastChecked, TODAY) : null;
    const win = e.expectedWindow && isDay(e.expectedWindow.from) && isDay(e.expectedWindow.to)
      ? { from: e.expectedWindow.from, to: e.expectedWindow.to } : null;
    undated.push({
      kind: 'undated', id: e.id, name: e.name || null, gender: e.gender || null,
      discipline: e.discipline || null, raceFormat: e.raceFormat || null, category: e.category || null,
      location: e.location || null, rating: e.rating ?? null,
      known: e.known || null, missing: e.missing || null, caution: e.caution || null,
      expectedWindow: win, sources: Array.isArray(e.sources) ? e.sources : [],
      lastChecked, daysSinceCheck,
      overdue: daysSinceCheck === null || daysSinceCheck >= UNDATED_OVERDUE_DAYS,
      due: daysSinceCheck === null || daysSinceCheck >= RECHECK_DAYS, queued: false,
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
  ordered.push({ id: item.id, name: item.name, kinds: [kind], date, tier: kind === 'upcoming' ? item.tier : null, rating: item.rating ?? raceById.get(item.id)?.rating ?? null });
};
// Inside a tier: higher rating first, then nearer start, then id.
const byRating = (a, b) => ((Number(b.rating) || 0) - (Number(a.rating) || 0)) || byDateThenId({ sortDate: a.firstStart, id: a.id }, { sortDate: b.firstStart, id: b.id });
const dueTier = t => upcoming.filter(u => u.due && u.tier === t).sort(byRating);

for (const u of dueTier(1)) enqueue(u, 'upcoming', u.raceDate);
for (const w of watch) if (w.due) enqueue(w, 'watch', w.raceDate);
for (const u of undated) if (u.due && u.overdue) enqueue(u, 'undated', null);
for (const t of [2, 3, 4]) for (const u of dueTier(t)) enqueue(u, 'upcoming', u.raceDate);
for (const u of undated) if (u.due && !u.overdue) enqueue(u, 'undated', null);

const queue = (MAX === null ? ordered : ordered.slice(0, MAX)).map((q, i) => ({ rank: i + 1, ...q }));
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
    problems: problems.length,
  },
  queue,
  upcoming,
  watch,
  undated,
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
  const upText = u => `${u.reasons.join(', ')} · ${checked(u)}`;
  const watchText = w => `${w.reasons.join(', ')}${w.settledOn ? ` · settled ${w.settledOn}, ${w.checksSinceSettled}/${SETTLED_CHECKS} checks since` : ''} · ${checked(w)}`;

  // One line per race: a race that is both a watch item and upcoming is printed once.
  const upById = new Map(upcoming.map(u => [u.id, u]));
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
  for (const u of undated) add(u.id, u.queued, u.due, `UNDATED  ${state(u.due)} ${u.id.padEnd(46)} (no date) ${u.overdue ? 'OVERDUE · ' : ''}${u.lastChecked ? `checked ${u.lastChecked}` : 'never checked'} — missing: ${u.missing || '?'}`);
  // Queue order first (Array.prototype.sort is stable, so the rest keep watch → upcoming → undated).
  lines.sort((a, b) => a.rank - b.rank);

  console.log(`Season ${out.season}  ·  ${TODAY} ${WEEKDAY}  ·  upcoming ${TODAY} .. ${WINDOW_TO}  ·  watch .. ${WATCH_TO}`);
  console.log(`${c.upcoming} upcoming (${c.upcomingDue} due)  ·  ${c.watch} watch (${c.watchDue} due${c.watchRetired ? `, ${c.watchRetired} retired` : ''})  ·  ${c.undated} undated (${c.undatedDue} due)  ·  queue ${c.queued}${MAX === null ? '' : ` (max ${MAX})`}${c.dropped ? `, ${c.dropped} dropped` : ''}`);
  for (const l of lines) console.log(l.text);
  if (!IS_MONDAY && c.watchlistEntries) {
    const toMonday = (8 - new Date(`${TODAY}T00:00:00Z`).getUTCDay()) % 7 || 7;
    console.log(`  ${'·'.padEnd(4)} UNDATED  ${c.watchlistEntries} race(s) on the watchlist — surfaced on Mondays (next ${addDays(TODAY, toMonday)})`);
  }
  for (const p of problems) console.log(`  WARN ${p}`);
}
