/**
 * The gossip column, before and after a race.
 *
 * BEFORE: race.buzz in race-data.json — the "Dish, rumors and controversy" box on
 * a race page. It is the ONLY place on the spoiler-free calendar that may mention
 * a result of the previous season (owner's decision, 2026-12-31). It never carries
 * a result of the live season. The box is closed by default and says what it may
 * contain. Writer: scripts/set-race-buzz.js.
 *   race.buzz = { lastUpdated: 'YYYY-MM-DD', items: [{ kind, date, hook, text, publisher, url }] }
 *
 * AFTER: result.talk in data/results/{races,stages}/<id>.json — "The talk
 * afterwards" on a results page, behind the spoiler gate.
 *   result.talk = { checkedOn: 'YYYY-MM-DD', items: [same shape, no kind "form"] }
 *
 * Rules for both: docs/race-content-rules.md, "buzz" and "Results pages: talk".
 */

/** In the order the page prints them: the juiciest first. */
export const BUZZ_KINDS = { controversy: 'Controversy', rumor: 'Rumor', talk: 'Talk', news: 'News', form: 'Form' };
export const MAX_ITEMS = 8;
const TEXT_MIN = 40, TEXT_MAX = 420, HOOK_MIN = 10, HOOK_MAX = 70;
const KEYS = ['kind', 'date', 'hook', 'text', 'publisher', 'url'];
const DAY = /^\d{4}-\d{2}-\d{2}$/;
// These go stale: the page is read for months and the archive for years.
const RELATIVE = /\b(this|last|next) (year|season|week|month|weekend)\b|\b(recently|currently|today|tomorrow|yesterday)\b/i;

const isDay = s => typeof s === 'string' && DAY.test(s) && !Number.isNaN(Date.parse(`${s}T00:00:00Z`))
  && new Date(`${s}T00:00:00Z`).toISOString().slice(0, 10) === s;

/** A phrase quoted from a source may say "last year"; our own words may not. */
const ownWords = s => s.replace(/"[^"]*"|“[^”]*”/g, '""');

/** Juiciest kind first, newest first within a kind. Returns a new array. */
export function sortItems(items) {
  const rank = Object.keys(BUZZ_KINDS);
  return [...items].sort((a, b) => rank.indexOf(a?.kind) - rank.indexOf(b?.kind) || String(b?.date).localeCompare(String(a?.date)));
}

/** The shape of a list of items, whichever side of the race it is on. → [problem] */
function itemListProblems(items, kinds) {
  const out = [];
  if (items.length > MAX_ITEMS) out.push(`${items.length} items (at most ${MAX_ITEMS})`);
  items.forEach((x, i) => {
    const bad = why => out.push(`item ${i + 1}: ${why}`);
    if (!x || typeof x !== 'object') return bad('not an object');
    const extra = Object.keys(x).filter(k => !KEYS.includes(k));
    if (extra.length) bad(`unknown key ${extra.join(', ')}`);
    if (!kinds.includes(x.kind)) bad(`kind must be one of ${kinds.join(', ')}`);
    if (!isDay(x.date)) bad('date is not a YYYY-MM-DD date');
    if (typeof x.text !== 'string' || x.text.trim().length < TEXT_MIN || x.text.length > TEXT_MAX) bad(`text must be ${TEXT_MIN} to ${TEXT_MAX} characters`);
    else if (RELATIVE.test(ownWords(x.text))) bad(`relative time phrase "${ownWords(x.text).match(RELATIVE)[0]}": use an absolute date`);
    if (x.hook !== undefined) {
      if (typeof x.hook !== 'string' || x.hook.trim().length < HOOK_MIN || x.hook.length > HOOK_MAX) bad(`hook must be ${HOOK_MIN} to ${HOOK_MAX} characters`);
      else if (RELATIVE.test(ownWords(x.hook))) bad(`relative time phrase in the hook: "${ownWords(x.hook).match(RELATIVE)[0]}"`);
    }
    if (typeof x.publisher !== 'string' || !x.publisher.trim()) bad('publisher missing');
    if (!/^https:\/\/[^\s"<>]+\/[^\s"<>]+$/.test(x.url || '')) bad('url must be an https address of an article');
  });
  return out;
}
const missingHooks = items => items.flatMap((x, i) => (x?.hook === undefined ? [`item ${i + 1}: hook missing`] : []));

/** Everything that can be checked without a clock. → [problem] (empty: fine). */
export function buzzProblems(race) {
  const b = race.buzz, out = [];
  if (b == null) return out;
  if (typeof b !== 'object' || Array.isArray(b)) return ['not an object'];
  if (!isDay(b.lastUpdated)) out.push('lastUpdated is not a YYYY-MM-DD date');
  if (!Array.isArray(b.items)) return [...out, 'items is not an array'];
  out.push(...itemListProblems(b.items, Object.keys(BUZZ_KINDS)));
  b.items.forEach((x, i) => {
    if (!isDay(x?.date)) return;
    // The guard against live-season results of this very race: nothing published on or after its first day.
    if (race.raceDate && x.date >= race.raceDate) out.push(`item ${i + 1}: source dated ${x.date}, on or after the race starts (${race.raceDate})`);
    if (isDay(b.lastUpdated) && x.date > b.lastUpdated) out.push(`item ${i + 1}: source is newer than lastUpdated`);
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
  // Boxes written before 2027-01-01 have no hooks: they stay valid on the page, but no new text goes in without one.
  else if (Array.isArray(race.buzz.items)) out.push(...missingHooks(race.buzz.items));
  return out;
}

/** True when a box still has the older, dry shape (an item without a hook). */
export const isOldBox = race => !!race.buzz?.items?.some(x => !x.hook);

/** result.talk of a results page. `day` is the day of the race or stage. → [problem] */
export function talkProblems(result, day) {
  const t = result.talk, out = [];
  if (t == null) return out;
  if (typeof t !== 'object' || Array.isArray(t)) return ['not an object'];
  if (!isDay(t.checkedOn)) out.push('checkedOn is not a YYYY-MM-DD date');
  if (!Array.isArray(t.items)) return [...out, 'items is not an array'];
  out.push(...itemListProblems(t.items, Object.keys(BUZZ_KINDS).filter(k => k !== 'form')), ...missingHooks(t.items));
  t.items.forEach((x, i) => {
    if (!isDay(x?.date)) return;
    if (day && x.date < day) out.push(`item ${i + 1}: source dated ${x.date}, before the race (${day})`);
    if (isDay(t.checkedOn) && x.date > t.checkedOn) out.push(`item ${i + 1}: source is newer than checkedOn`);
  });
  return out;
}

const esc = s => String(s ?? '').replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));

/** "The talk afterwards" on a results page; '' when there is nothing to tell. Its style travels with it. */
export function renderTalk(result) {
  const items = Array.isArray(result.talk?.items) ? sortItems(result.talk.items) : [];
  if (!items.length) return '';
  return `<section class="r-section r-talk">
      <style>.r-talk .tk-list{display:grid;gap:12px}.r-talk .tk{padding:14px 18px;border-left:3px solid var(--ink-3);background:var(--paper-2)}.r-talk .tk-controversy{border-left-color:var(--signal)}.r-talk .tk-rumor{border-left-color:var(--uci-yellow)}.r-talk .tk-kind{font-size:10.5px;letter-spacing:.18em;font-weight:600;text-transform:uppercase;color:var(--ink-3)}.r-talk h3{font-family:var(--font-sans);font-size:18px;line-height:1.3;margin:6px 0;color:var(--ink)}.r-talk p{font-family:var(--font-sans);font-size:15px;line-height:1.55;margin:0;color:var(--ink)}.r-talk .tk-src{margin-top:8px;font-size:11px;color:var(--ink-3)}.r-talk .tk-src a{color:var(--ink-2);border-bottom:1px solid var(--rule-soft)}</style>
      <div class="r-section-head">
        <span class="r-eyebrow mono">§ · Dish, rumors and controversy</span>
        <h2 class="r-h2">The talk afterwards</h2>
      </div>
      <div class="tk-list">${items.map(x => `
        <article class="tk tk-${esc(x.kind)}">
          <div class="tk-kind mono">${esc(BUZZ_KINDS[x.kind] || 'Talk')}</div>
          <h3>${esc(x.hook)}</h3>
          <p>${esc(x.text)}</p>
          <div class="tk-src mono"><a href="${esc(x.url)}" rel="noopener nofollow">${esc(x.publisher)}</a> · ${esc(x.date)}</div>
        </article>`).join('')}
      </div>
    </section>`;
}
