/**
 * race.buzz — the "News and speculation" box on a race page.
 *
 * It is the ONLY place on the spoiler-free calendar that may mention a result of
 * the previous season (owner's decision, 2026-12-31). It never carries a result
 * of the live season. The box is closed by default and says what it may contain.
 * Rules: docs/race-content-rules.md, "buzz". Writer: scripts/set-race-buzz.js.
 *
 * Schema: race.buzz = { lastUpdated: 'YYYY-MM-DD',
 *   items: [{ kind, date, text, publisher, url }] }, newest first.
 */

export const BUZZ_KINDS = { news: 'News', talk: 'Talk', form: 'Form' };
export const MAX_ITEMS = 6;
const TEXT_MIN = 40, TEXT_MAX = 420;
const DAY = /^\d{4}-\d{2}-\d{2}$/;
// These go stale: the page is read for months and the archive for years.
const RELATIVE = /\b(this|last|next) (year|season|week|month|weekend)\b|\b(recently|currently|today|tomorrow|yesterday)\b/i;

const isDay = s => typeof s === 'string' && DAY.test(s) && !Number.isNaN(Date.parse(`${s}T00:00:00Z`))
  && new Date(`${s}T00:00:00Z`).toISOString().slice(0, 10) === s;

/** Everything that can be checked without a clock. → [problem] (empty: fine). */
export function buzzProblems(race) {
  const b = race.buzz, out = [];
  if (b == null) return out;
  if (typeof b !== 'object' || Array.isArray(b)) return ['not an object'];
  if (!isDay(b.lastUpdated)) out.push('lastUpdated is not a YYYY-MM-DD date');
  if (!Array.isArray(b.items)) return [...out, 'items is not an array'];
  if (b.items.length > MAX_ITEMS) out.push(`${b.items.length} items (at most ${MAX_ITEMS})`);
  b.items.forEach((x, i) => {
    const bad = why => out.push(`item ${i + 1}: ${why}`);
    if (!x || typeof x !== 'object') return bad('not an object');
    const extra = Object.keys(x).filter(k => !['kind', 'date', 'text', 'publisher', 'url'].includes(k));
    if (extra.length) bad(`unknown key ${extra.join(', ')}`);
    if (!Object.hasOwn(BUZZ_KINDS, x.kind)) bad(`kind must be one of ${Object.keys(BUZZ_KINDS).join(', ')}`);
    if (!isDay(x.date)) bad('date is not a YYYY-MM-DD date');
    // The guard against live-season results of this very race: nothing published on or after its first day.
    else if (race.raceDate && x.date >= race.raceDate) bad(`source dated ${x.date}, on or after the race starts (${race.raceDate})`);
    if (isDay(x.date) && isDay(b.lastUpdated) && x.date > b.lastUpdated) bad('source is newer than lastUpdated');
    if (typeof x.text !== 'string' || x.text.trim().length < TEXT_MIN || x.text.length > TEXT_MAX) bad(`text must be ${TEXT_MIN} to ${TEXT_MAX} characters`);
    else if (RELATIVE.test(x.text)) bad(`relative time phrase "${x.text.match(RELATIVE)[0]}": use an absolute date`);
    if (typeof x.publisher !== 'string' || !x.publisher.trim()) bad('publisher missing');
    if (!/^https:\/\/[^\s"<>]+\/[^\s"<>]+$/.test(x.url || '')) bad('url must be an https address of an article');
  });
  return out;
}

/** The extra checks at writing time. `now` is a Date. */
export function buzzWriteProblems(race, now) {
  const out = buzzProblems(race);
  // The day it already is in the easternmost time zone: a race in Australia starts "the day before" in UTC.
  const latest = new Date(now.getTime() + 14 * 3600e3).toISOString().slice(0, 10);
  if (race.raceDate && latest >= race.raceDate) out.push(`${race.id} starts on ${race.raceDate}: its box is closed to new text once the race may have started`);
  if (race.buzz?.lastUpdated > latest) out.push('lastUpdated is in the future');
  if (!race.buzz?.items?.length) out.push('no items: to remove a box use --clear');
  return out;
}
