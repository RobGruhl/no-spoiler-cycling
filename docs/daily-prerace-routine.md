# Daily pre-race upkeep routine (runbook)

> **STATUS: DRAFT — not created, not enabled, not approved (2026-12-30).** No cloud trigger exists for this routine. It was dry-run twice in a scratch copy by independent agents and judged "ready with fixes" both times; the second round's findings below are OPEN. Do not create or enable a trigger from this file until they are closed and the owner has approved the routine and its cost.
>
> Open findings from the second re-check (majors first):
> 1. **A race id containing a list word blocks the commit.** The commit-body and Slack checks run the result word list over text that must contain race ids; `figueira-champions-classic-2027` hits "champions" and the run aborts every day that race is due. Strip ids before matching.
> 2. **The result word list does not generalise.** It catches the 20 sentences it was fitted to and 1 of 25 fresh ones ("after winning the previous edition", "finished fourth", "titleholder" all pass). The only real guard on new prose is the agent's own re-read. Add a structural rule for backward-looking sentences ("previous / last edition", "last time"), or narrow what prose the routine may write at all.
> 3. **The scan judges kept text, not just new text.** A changed string is scanned whole, so appending one sentence to an existing story that contains an innocent phrase the list dislikes ("since 2026") fails, and 87 races carry such strings. Scan only sentences this run wrote.
> 4. A date change on a race that already has stages passes the self-check with stage dates left outside the new window.
> 5. The "date is open" detector knows few phrasings (12 of 17 common ones pass), and an organiser-announced date leaves other strings on the page untouched.
> 6. Undated watch-list entries are still queued for research once their expected window has started (research then returns reports of the race).
> 7. The two rows of the "research call fails" table contradict each other for two unreachable pages in a row.
> 8. The URL-path scan uses English result words only; the date story's sources are French and Dutch.
> 9. Clearing `dateProvisional` with no date change does not require a fresh UCI source.
> 10. A race that is both a watch and an upcoming item gets one of its two stamps; guardrail 4 forbids `spoilerSafe` while recipe U sets it.
>
> The work-list script (`scripts/prerace-worklist.js`) and the content rules (`docs/race-content-rules.md`) are usable on their own in a manual session; finding 6 is the only one that touches the script.

Authoritative, self-contained runbook for the scheduled cloud routine *"daily pre-race upkeep."* It runs unattended in a fresh GitHub checkout and **commits straight to `main`**, so it depends on **nothing outside this repo**: every command it needs is inlined below, and the writing rules it follows are in `docs/race-content-rules.md`.

It is the third daily routine. The other two work **after** a race: `docs/daily-stage-backfill-routine.md` publishes results behind the spoiler gate, `docs/daily-calendar-footage-routine.md` queues spoiler-safe highlights. This one works **before** a race. The calendar makes promises about races that have not started ("the route is not announced yet", "the start list is provisional", "broadcasters will be added once published", "date provisional") and this routine keeps them:

- **Upcoming races** (start within the next 10 days) that still have a gap: a stage race with no stage list, a race rated 3 or more with a broadcaster missing for any of US / CA / UK / AU, an editorial note of kind `future`, or no course summary.
- **Date stories** (`dateProvisional`, or a `statusDetail` on a race that is still on): re-checked at most every third day while the race is within 120 days, until the date has been settled for two checks.
- **Undated races** in `data/calendar-watchlist.json`, known to exist but not on the calendar because no date is published: re-checked on Mondays.

It runs at **14:23 UTC**, between the footage routine (08:23) and the results routine (19:23). It works through at most **8 races a run** and costs about **$1 to $3 a run**, roughly **$40 to $90 a month**, almost all of it Claude tokens (see "Cost expectations").

> The cloud checkout does **not** contain `.claude/commands/*` (gitignored) or the Toolbelt. Use the in-repo wrappers `lib/perplexity-utils.js` and `lib/firecrawl-utils.js` only.

## ⚠️ The spoiler model here: you write prose onto the spoiler-free calendar, and no test reads it

- **Every word this routine writes is published** on a page whose reader has not watched the race. The footage routine writes a URL that is quarantined until a human approves it; this routine has **no quarantine**. What it commits is live on the next deploy.
- **`npm test` does not scan pre-race text.** The spoiler scan in `lib/spoiler-scanner.js` only covers races whose `raceDate` is in the past, and a `future` editorial note turns the broadcast and race-detail warnings into passes. For a race that has not started, `npm test` proves the JSON is well-formed and nothing else.
- So the guard is two things: **`docs/race-content-rules.md`**, which you read before writing, and the **self-check in Phase 4**, which prints and reads every string you wrote. Neither can tell whether a fact is true. That rests on the sourcing bar in Phase 2.
- **You will read results while researching.** Pages about earlier editions are full of them, and the previous season's results are exactly what a reader must not be told. Reading them cannot be avoided; writing them is the failure. Never search for a result, a winner or a race report.
- **A race is never researched on a day it may start.** At 14:23 UTC that day's race is under way or over, and any search returns live reports. That means the listed date and, when the organiser has announced a different date that the UCI calendar does not show yet, that announced date too. The work-list lists such a race but never marks it due, and the self-check fails a write to one.
- When in doubt, write nothing: a page that still says "not announced yet" for one more day is a non-event; a leaked result or a wrong date is not.

## Hard guardrails (non-negotiable)

1. **Follow `docs/race-content-rules.md`.** No outcome of any race of the live season or the previous season, anywhere, in any field. Riders named only on an announced start, by rider type and current team in the house spelling. Nothing invented.
2. **Write `data/race-data.json` only through `scripts/update-race.js`** (and `scripts/add-race.js` for an undated race that gets a date). Never open it in an editor. It is 1.9 MB: read one race at a time with the helper in Phase 3.
3. **Touch nothing else** except `data/calendar-watchlist.json`, `data/broadcast-rights.json` (only to record a verified carrier), and the generated `index.html` and `race-details/<id>*.html` of the races you changed. Never results JSON or anything under `data/results/` or `results/`, never `lib/`, `scripts/`, the generators, `.github/`, `package.json`, the rider files (`data/riders*.json`, `data/outsiders.json`, `riders*/`), `data/seasons/` or any `<year>/` archive.
4. **Never the footage fields**: `platform`, `url`, a stage's `url` / `platform` / `review`, `raceDetails.spoilerSafe`. They belong to the footage routine.
5. **Never rewrite an existing stage list.** `stages` is replaced whole by `update-race.js`, with its stage details and footage records. This routine only **adds** stages to a race that has none.
6. **Never edit `topRiders` on a road or cyclocross race.** There it is derived from the rider tables and rebuilt by the owner's rider refresh; an edit here would be silently undone. Update `raceDetails.favorites` and report the difference (recipe L).
7. **Sourcing bar**: at least two sources from different domains for any date, route or start-list fact, the official organiser or the UCI first. `raceDate` changes only when the organiser **and** the UCI calendar show the same date. A date the organiser has announced and the UCI does not show yet goes into `statusDetail.announcedDate`, never into `raceDate`. See Phase 2.
8. **Requires `PERPLEXITY_API_KEY` and `FIRECRAWL_API_KEY`.** Phase 0 checks that both are present and, on a day with work, that both actually work, before any research.
9. **The gates in Phase 4 are a hard stop.** Self-check clean, `npm test` 0 fail, `npm run test:smoke` and `npm run test:site-links` green, or revert and commit nothing.
10. **The Slack report never carries a result.** It may name races and the *kind* of information added (route, start list, broadcasters, date change). Rider names appear in exactly one place: the start-list line under "Needs a human" (recipe L), as names only. See Phase 6.

## Phase 0 — Preflight + find the work

Preflight **before spending anything**: a missing key or push credential should fail in the first minute, not after paid research that cannot be published.

**One run date.** Every date this run writes or compares (the work-list's "today", every stamp, the cost report) is the single `RUN_DATE` fixed in step 0. Each Bash call is a fresh shell, so it lives in a file: start every block that needs it with `. /tmp/prerace/run.env`. Never call `date` or `new Date()` for a calendar day anywhere else. To rehearse another day, add `export RUN_DATE=YYYY-MM-DD` as the first line of the step 0 block; nothing else needs to change.

```bash
# 0. The run's working folder and its one date (UTC).
rm -rf /tmp/prerace && mkdir -p /tmp/prerace/before /tmp/prerace/payloads
echo "RUN_DATE=${RUN_DATE:-$(date -u +%F)}" > /tmp/prerace/run.env
. /tmp/prerace/run.env && echo "run date: $RUN_DATE"

# 1. API keys present? (guardrail 8)
node -e "process.exit(process.env.PERPLEXITY_API_KEY && process.env.FIRECRAWL_API_KEY ? 0 : 1)" \
  || { echo "PREFLIGHT_FAIL: missing PERPLEXITY_API_KEY / FIRECRAWL_API_KEY"; exit 1; }   # → Phase 6 failure line

npm ci

# 2. Can we push to main? If not, do not pay for research we cannot publish.
git config user.name  "no-spoiler-cycling upkeep"
git config user.email "noreply@anthropic.com"
git push --dry-run origin main \
  || { echo "PREFLIGHT_FAIL: cannot push to main (auth)"; exit 1; }   # → Phase 6; do NOT retry with other credentials
```

The cost ledger uses a **fixed literal path** (`/tmp/nsc-cost.jsonl`), as in the other two runbooks: an exported variable would not reach the research commands and the report would say "$0". Truncate it here and pass the path inline in Phases 2 and 6.

```bash
. /tmp/prerace/run.env
: > /tmp/nsc-cost.jsonl                                   # fresh cost ledger for this run

# 3. Snapshot what is on main now. Phase 4's self-check compares against it.
cp data/race-data.json data/calendar-watchlist.json data/broadcast-rights.json /tmp/prerace/before/

# 4. The work-list for RUN_DATE. --max 8 is MAX_PER_RUN (Phase 1).
node scripts/prerace-worklist.js --today "$RUN_DATE" --window 10 --max 8 --json > /tmp/prerace/worklist.json \
  || { echo "WORKLIST_FAIL"; exit 1; }                    # → Phase 6 failure line (exit 2 = a bad flag, exit 1 = bad data)
cat /tmp/prerace/worklist.json
```

Work-list shape (full description in the header of `scripts/prerace-worklist.js`): `{ season, today, weekday, window, watchWindow, recheckDays, max, counts:{upcoming, upcomingDue, watch, watchDue, watchRetired, undated, undatedDue, watchlistEntries, due, queued, dropped, problems}, queue:[{rank, id, name, kinds, date, tier, rating}], upcoming:[…], watch:[…], undated:[…], problems:[…] }`. `queue` is today's slice, in order. Each queue entry names one race and its `kinds` (`upcoming`, `watch`, `undated`); the detail for that race is the item with the same `id` in the list of that name (`reasons`, `futureNotes`, `missingGeos`, `broadcastNotes`, `lastChecked`, `announcedDate`, or for an undated race `known`, `missing`, `caution`, `sources`).

`problems[]` is printed on every run, whatever is due. **Copy every entry into the Slack report's "Needs a human" line, every day**: that is how the owner keeps hearing that an organiser has announced a date the UCI calendar does not show yet, until the two agree.

### The checker (one file, used by Phases 3, 4, 5 and 6)

All of the routine's mechanical checks live in **one** node file, extracted here from the block below, so the word lists exist in exactly one place and cannot drift between a recipe and the gate. Extract it on every run, whatever is due.

| Command | What it does | Used in |
|---|---|---|
| `node /tmp/prerace/check.mjs words <payload.json> [--story]` | reads every string of a payload for result language and relative-time phrases **before** you apply it (`--story` for a `statusDetail` patch: no relative-time check) | Phase 3 |
| `node /tmp/prerace/check.mjs datestrings <race-id> [<old raceDate> [<old endDate>]]` | prints every string of a race that still states an old date or says the date is open | recipe D1 |
| `RACE_IDS="…" node /tmp/prerace/check.mjs` | the self-check: everything this run changed, against the step-3 snapshot | Phase 4a |
| `node /tmp/prerace/check.mjs text <file>` | reads a plain-text file (commit body, Slack report) for result language | Phases 5, 6 |
| `node /tmp/prerace/check.mjs replay` | puts this run's checked changes back after a rejected push | Phase 5 |

```bash
# Extract the checker from this runbook, byte for byte. Do not retype it.
sed -n '/^\/\/ >>> check\.mjs/,/^\/\/ <<< check\.mjs/p' docs/daily-prerace-routine.md > /tmp/prerace/check.mjs
node --check /tmp/prerace/check.mjs && node /tmp/prerace/check.mjs text /tmp/prerace/run.env >/dev/null && echo "CHECKER_OK" \
  || { echo "PREFLIGHT_FAIL: the checker does not run"; exit 1; }   # → Phase 6 failure line
```

The block itself, about 320 lines between the `// >>> check.mjs` and `// <<< check.mjs` markers. **Skip it when reading this runbook**: you do not need its code to run the routine. The table above says what each mode does, and the "Reading a `FAIL`" list in Phase 4a explains its messages. The next section of the runbook starts after the closing marker.

```js
// >>> check.mjs — the routine extracts this block to /tmp/prerace/check.mjs (Phase 0). Never copy it by hand or edit it during a run.
// Modes:  selfcheck (default) · words <payload.json> [--story] · text <file> · datestrings <race-id> [<old-date> [<old-end-date>]] · replay
import fs from 'fs';
import crypto from 'crypto';
import { execFileSync } from 'child_process';

const DIR = process.env.PRERACE_DIR || '/tmp/prerace';
const DATA = process.env.PRERACE_DATA || 'data';
const BEFORE = `${DIR}/before`, SAVED = `${DIR}/after`;
const FILES = ['race-data.json', 'calendar-watchlist.json', 'broadcast-rights.json'];
const [mode = 'selfcheck', ...argv] = process.argv.slice(2);
const die = msg => { console.error(`check: ${msg}`); process.exit(2); };
const load = (dir, f) => JSON.parse(fs.readFileSync(`${dir}/${f}`, 'utf8'));
const isDay = s => typeof s === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(s) && !isNaN(Date.parse(`${s}T00:00:00Z`)) && new Date(`${s}T00:00:00Z`).toISOString().slice(0, 10) === s;
const RUN_DATE = process.env.RUN_DATE || ((fs.existsSync(`${DIR}/run.env`) ? fs.readFileSync(`${DIR}/run.env`, 'utf8') : '').match(/^RUN_DATE=(\S+)$/m) || [])[1];
if (!isDay(RUN_DATE)) die(`no run date — ${DIR}/run.env must hold RUN_DATE=YYYY-MM-DD (Phase 0, step 0)`);

const { TEAMS } = await import(`${process.cwd()}/lib/team-names.js`);
const { ENUMS } = await import(`${process.cwd()}/lib/race-schema.js`);
const V = await import(`${process.cwd()}/lib/url-validator.js`);
const after = load(DATA, 'race-data.json');
const YEAR = after.event.year, PREV = YEAR - 1;

// ---------------------------------------------------------------------------------------------
// THE WORD LISTS. This is the only copy: the self-check, the payload pre-check ("words") and the
// URL-path scan all read these two constants. A hit means REWRITE THE SENTENCE WITHOUT THE WORD,
// or drop the string. Deliberately strict; team and race names are removed before matching.
// ---------------------------------------------------------------------------------------------
const RESULT = [
  /\bwon\b(?!['’]t)/i, /\bwins\b/i, /\bwinners?\b/i, /\bvictor(y|ies|ious)\b/i, /\bpodiums?\b/i, /\bchampions?\b/i,
  /\btriumph\w*/i, /\b(beat|beats|beaten|defeated|defeats|outsprinted|outkicked)\b/i, /\bdominated\b(?! by)/i, /\bcrown(s|ed)?\b/i,
  /\b(defending|reigning|title[- ]holders?|title defen[cs]e)\b/i, /\bdefend(s|ed|ing)?\s+(his|her|their)\s+(title|crown|jersey)\b/i,
  /\b(streak|unbeaten|undefeated|hat[- ]trick)\b/i, /\b(runners?[- ]up|(second|third) place|finished (first|second|third|\d+(st|nd|rd|th)))\b/i,
  /\b(took|takes|claimed|claims|sealed|clinched|landed) the (\d{4} )?(win|stage|title|overall|edition|race|jersey)\b/i,
  /\b(record[- ]holder|holds the record|most (wins|titles|victories)|record (number|tally|haul) of)\b/i,
  /\b(first|second|third|fourth|fifth|\d+(st|nd|rd|th)) (win|title|victory|success)\b/i,
  /\bin a row\b/i, /\bback[- ]to[- ]back\b/i, /\b(consecutive|successive)\b/i, /\bretain(s|ed|ing)?\b/i, /\brainbow\b/i,
  /\bleader['’]?s['’]? jersey\b/i, /\b(series|overall|world cup|race|gc|points) leader\b/i,
  /\b(leads?|leading|led|tops?|topped) the (overall|general classification|classification|gc|rankings?|series|standings|world cup)\b/i,
  /\bstandings\b/i, /\bsuccess(es)?\b/i, /\bsolo(ed|ing)\b/i, /\brostrum\b/i, /\b(top|lowest|highest|middle) step\b/i, /\bmedal(s|list|lists)?\b/i,
  /\bnot lost\b/i, /\bfresh from\b/i, /%\s*record\b/i, /\bbest of the rest\b/i,
  // the previous season's year used as "that edition" or as a time reference ("on 23 December 2026" is a date and passes)
  new RegExp(`\\b${PREV}\\s+(edition|race|title|season|running|event|championships?|worlds|winner)\\b`, 'i'),
  new RegExp(`\\b(edition|race|title|running|event|championships?)\\s+(of|in)\\s+${PREV}\\b`, 'i'),
  new RegExp(`\\b(in|since|during)\\s+${PREV}\\b`, 'i'),
];
// Relative time. Not applied inside statusDetail (a dated, sourced news story).
const RELATIVE = /\b(ago|yesterday|today|tomorrow|recently|currently|nowadays|at present|previous season|(this|last|next) (year|season|winter|spring|summer|autumn|fall|month|week|weekend))\b/i;

const esc = s => s.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
const NAMES = [...new Set([...TEAMS.flatMap(t => [t.name, ...(t.aliases || []), ...(t.former || []).flatMap(f => [f.name, ...(f.aliases || [])])]), ...after.races.map(r => r.name)])]
  .filter(n => n && n.length >= 5).sort((a, b) => b.length - a.length);
const NAME_RE = new RegExp(NAMES.map(esc).join('|'), 'gi');
const wordHits = (s, relative) => {
  const t = s.replace(NAME_RE, ' '); const out = [];
  for (const re of RESULT) { const m = t.match(re); if (m) out.push(`result language "${m[0]}"`); }
  if (relative) { const m = t.match(RELATIVE); if (m) out.push(`relative-time phrase "${m[0]}"`); }
  return out;
};
// A URL is published as a link, so its path is read too: a slug can state a result.
const urlHits = u => {
  let p = u; try { const x = new URL(u); p = x.pathname + ' ' + x.search; } catch { /* scan it as text */ }
  try { p = decodeURIComponent(p); } catch { /* keep it undecoded */ }
  return wordHits(p.replace(/[-_/+.=&?~%]+/g, ' '), false).map(h => `${h} in the URL path — use a different source or link`);
};
const leaves = (v, p, out) => { if (typeof v === 'string') out.push([p, v]); else if (Array.isArray(v)) v.forEach((x, i) => leaves(x, `${p}[${i}]`, out)); else if (v && typeof v === 'object') for (const [k, x] of Object.entries(v)) leaves(x, p ? `${p}.${k}` : k, out); return out; };
const isUrl = s => /^https?:\/\//.test(s);
const isData = s => /^\d{4}-\d{2}-\d{2}(T[\d:.]+Z)?$/.test(s) || /^[a-z0-9]+(-[a-z0-9]+)*$/.test(s);
const hitsOf = (path, s, relative) => (isUrl(s) ? urlHits(s) : isData(s) ? [] : wordHits(s, relative));

// ---- a date that changed: where the old one, or "the date is in doubt" wording, is still written ----
const MONTHS = ['January', 'February', 'March', 'April', 'May', 'June', 'July', 'August', 'September', 'October', 'November', 'December'];
const oldDateRe = iso => {
  const [, m, d] = iso.split('-').map(Number); const M = MONTHS[m - 1], Ms = M.slice(0, 3), ord = '(?:st|nd|rd|th)?';
  const d2 = String(d).padStart(2, '0'), m2 = String(m).padStart(2, '0');
  return new RegExp([iso, `\\b0?${d}${ord}(?:\\s+of)?\\s+${M}\\b`, `\\b${M}\\s+0?${d}${ord}\\b`, `\\b0?${d}${ord}\\s+${Ms}\\b`, `\\b${Ms}\\.?\\s+0?${d}${ord}\\b`, `\\b${d2}[/.]${m2}\\b`, `\\b${m2}/${d2}\\b`].join('|'), 'i');
};
const sentences = s => s.split(/(?<=[.!?:;])\s+/);
// "must rewrite": the sentence says the date is open. "provisional" and friends count only in a sentence about a date,
// so "the start list is still provisional" is left alone.
const DOUBT_ALWAYS = /\b(settled date|final date|new date|date provisional|provisional date)\b/i;
const DOUBT_WITH_DATE = /\b(provisional|not (yet )?(been )?(settled|confirmed|fixed)|unsettled|unconfirmed|to be confirmed|tbc)\b/i;
const dateDoubt = s => sentences(s).some(x => DOUBT_ALWAYS.test(x) || (DOUBT_WITH_DATE.test(x) && /\bdates?\b/i.test(x)));
const DOUBT_BROAD = /\b(provisional|settled|unsettled|unconfirmed|to be confirmed|tbc|final date|new date)\b/i;
// The story of the move keeps the old date (it is history), and so does the one note that records the move.
const keepsOldDate = (path, s) => /^statusDetail\.(whatHappened|why|reaction|sources)\b/.test(path) || (/^editorialNotes\[\d+\]\.text$/.test(path) && /^Date (changed|confirmed)\./.test(s));

if (mode === 'words') {
  const file = argv.find(a => !a.startsWith('--')); if (!file) die('usage: check.mjs words <payload.json> [--story]');
  const story = argv.includes('--story'); let bad = 0;
  for (const [p, s] of leaves(JSON.parse(fs.readFileSync(file, 'utf8')), '', []))
    for (const h of hitsOf(p, s, !story && !/(^|\.)statusDetail\b/.test(p))) { bad++; console.log(`  HIT ${p}: ${h}`); }
  console.log(bad ? `words: ${bad} hit(s) in ${file} — rewrite the sentence without the word, or drop it` : `words: no hit in ${file}. A word list is not a verdict: re-read the text against section 5 of docs/race-content-rules.md.`);
  process.exit(bad ? 1 : 0);
}

if (mode === 'text') {
  // A plain-text file that leaves the run (the commit body, the Slack report): the result list, line by line.
  const file = argv[0]; if (!file) die('usage: check.mjs text <file>'); let bad = 0;
  fs.readFileSync(file, 'utf8').split('\n').forEach((line, i) => { for (const h of wordHits(line, false)) { bad++; console.log(`  HIT line ${i + 1}: ${h}`); } });
  console.log(bad ? `text: ${bad} hit(s) in ${file} — reword; this text must carry no result` : `text: no hit in ${file}`);
  process.exit(bad ? 1 : 0);
}

if (mode === 'datestrings') {
  // <old-date> given: a date CHANGED. No date given: the listed date was CONFIRMED unchanged, so only the wording is looked for.
  const [id, ...olds] = argv; const race = after.races.find(r => r.id === id);
  if (!race || !olds.every(isDay)) die('usage: check.mjs datestrings <race-id> [<old raceDate YYYY-MM-DD> [<old endDate>]]');
  const res = olds.map(oldDateRe); let must = 0, read = 0;
  for (const [p, s] of leaves(race, '', [])) {
    if (isUrl(s) || isData(s)) continue;
    const old = res.some(re => re.test(s)), strict = dateDoubt(s), broad = DOUBT_BROAD.test(s);
    if (!old && !strict && !broad) continue;
    if ((old || strict) && !keepsOldDate(p, s)) { must++; console.log(`MUST REWRITE  ${p}  (${[old && 'old date', strict && 'date-in-doubt wording'].filter(Boolean).join(' + ')})\n    ${s}\n`); }
    else { read++; console.log(`READ          ${p}  (${keepsOldDate(p, s) ? 'history of the move: may keep the old date, must not say the date is still open' : 'wording to judge'})\n    ${s}\n`); }
  }
  console.log(`datestrings ${id}: ${must} string(s) the self-check will fail until rewritten, ${read} to read.`);
  process.exit(0);
}

const canon = v => JSON.stringify(v, (k, x) => (x && typeof x === 'object' && !Array.isArray(x) ? Object.fromEntries(Object.keys(x).sort().map(key => [key, x[key]])) : x));

if (mode === 'replay') {
  // After `git reset --hard origin/main`: put this run's checked changes back on top of the new main,
  // race by race, and only where main did not change the same race (or the same small file) meanwhile.
  for (const f of FILES) if (!fs.existsSync(`${SAVED}/${f}`)) die(`${SAVED}/${f} is missing — nothing was saved by a passing self-check, so there is nothing to replay`);
  const B = load(BEFORE, 'race-data.json'), A = load(SAVED, 'race-data.json'), U = after;
  const bBy = new Map(B.races.map(r => [r.id, r])), uBy = new Map(U.races.map(r => [r.id, r]));
  const todo = [], skipped = [];
  for (const a of A.races) {
    const b = bBy.get(a.id); if (b && canon(b) === canon(a)) continue;
    const u = uBy.get(a.id);
    if (b ? (u && canon(u) === canon(b)) : !u) todo.push(a); else skipped.push(a.id);
  }
  const fileTodo = [], fileSkipped = [];
  for (const f of FILES.slice(1)) {
    const b = fs.readFileSync(`${BEFORE}/${f}`, 'utf8'), a = fs.readFileSync(`${SAVED}/${f}`, 'utf8'), u = fs.readFileSync(`${DATA}/${f}`, 'utf8');
    if (a === b) continue;
    if (u === b) fileTodo.push(f); else fileSkipped.push(f);
  }
  for (const f of FILES) fs.copyFileSync(`${DATA}/${f}`, `${BEFORE}/${f}`);   // the new baseline is what main holds now
  fs.mkdirSync(`${DIR}/payloads`, { recursive: true });
  for (const a of todo) {
    const u = uBy.get(a.id), file = `${DIR}/payloads/replay-${a.id}.json`;
    if (u) {
      const { id, ...rest } = a;
      const gone = (u.topRiders || []).map(x => x.id).filter(x => !(a.topRiders || []).some(y => y.id === x));
      fs.writeFileSync(file, JSON.stringify(gone.length ? { removeTopRiders: gone, ...rest } : rest, null, 2));
      execFileSync('node', ['scripts/update-race.js', '--id', a.id, '--file', file], { stdio: 'pipe' });
    } else {
      fs.writeFileSync(file, JSON.stringify(a, null, 2));
      execFileSync('node', ['scripts/add-race.js', '--file', file], { stdio: 'pipe' });
    }
  }
  for (const f of fileTodo) fs.copyFileSync(`${SAVED}/${f}`, `${DATA}/${f}`);
  const now = load(DATA, 'race-data.json');
  const wrong = todo.filter(a => canon(now.races.find(r => r.id === a.id)) !== canon(a)).map(a => a.id);
  console.log(`replay: ${todo.length} race(s) re-applied${todo.length ? ` (${todo.map(a => a.id).join(', ')})` : ''}, ${fileTodo.length} file(s) re-applied${fileTodo.length ? ` (${fileTodo.join(', ')})` : ''}`);
  if (skipped.length) console.log(`REPLAY_SKIPPED races (main changed them during the run): ${skipped.join(' ')}`);
  if (fileSkipped.length) console.log(`REPLAY_SKIPPED files (main changed them during the run): ${fileSkipped.join(' ')}`);
  if (wrong.length) { console.log(`REPLAY_FAILED: ${wrong.join(' ')} did not come back identical — revert and stop`); process.exit(1); }
  console.log(`RACE_IDS="${todo.map(a => a.id).join(' ')}"`);
  process.exit(0);
}

if (mode !== 'selfcheck') die(`unknown mode "${mode}" — selfcheck | words | text | datestrings | replay`);

// ---------------------------------------------------------------------------------------------
// selfcheck: everything this run changed, against the Phase 0 snapshot
// ---------------------------------------------------------------------------------------------
const before = load(BEFORE, 'race-data.json');
const ALLOWED = new Set((process.env.RACE_IDS || '').split(/[\s,]+/).filter(Boolean));
const prev = new Map(before.races.map(r => [r.id, r]));
const weekday = d => ['Sunday', 'Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday', 'Saturday'][new Date(`${d}T00:00:00Z`).getUTCDay()];
const hostOf = u => { try { return new URL(u).host.replace(/^www\./, ''); } catch { return ''; } };
const isUci = u => /(^|\.)uci\.org$/.test(hostOf(u));
// Races whose topRiders a rider table owns (lib/rider-utils.js POPULATE_SCOPES): road and cyclocross, men and women.
const tableOwned = r => ['road', 'cyclocross'].includes(r.discipline) && ['men', 'women'].includes(r.gender);
const fails = [], printed = []; const fail = (id, msg) => fails.push(`${id}: ${msg}`);
const scan = (id, path, s, relative) => { for (const h of hitsOf(path, s, relative)) fail(id, `${h} in ${path}`); };
// What the page builders need to know. A raceDetails.lastFetched stamp is not rendered, so it alone rebuilds nothing.
const unstamped = r => JSON.stringify({ ...r, raceDetails: r.raceDetails && { ...r.raceDetails, lastFetched: null } });
const indexRow = r => JSON.stringify([r.name, r.raceDate, r.endDate, r.location, r.category, r.rating, r.terrain, r.prestige, r.gender, r.discipline, r.raceFormat, r.status, !!r.dateProvisional, (r.stages || []).length,
  Object.entries(r.broadcast?.geos || {}).map(([g, v]) => [g, v.primary?.broadcaster])]);
const changed = [], pageIds = []; let rebuildIndex = false;
for (const r of after.races) {
  const old = prev.get(r.id);
  if (old && JSON.stringify(old) === JSON.stringify(r)) continue;
  changed.push(r.id);
  if (!old || unstamped(old) !== unstamped(r)) pageIds.push(r.id);
  if (!old || indexRow(old) !== indexRow(r)) rebuildIndex = true;
  if (!ALLOWED.has(r.id)) fail(r.id, ALLOWED.size ? 'changed, but it is not in RACE_IDS — a stray write' : 'changed, but RACE_IDS is empty — set RACE_IDS to every race this run wrote to');
  const d = r.statusDetail, od = old?.statusDetail;
  // never on a start day, never after it
  for (const day of [r.raceDate, old?.raceDate, d?.announcedDate, od?.announcedDate].filter(isDay))
    if (day <= RUN_DATE) { fail(r.id, `written on or after a day it may start (${day}; run date ${RUN_DATE}) — a race is never researched or changed from its start day on`); break; }
  // every new string: shown, then read for result language and relative time
  const seen = new Set(old ? leaves(old, '', []).map(([, s]) => s) : []);
  for (const [p, s] of leaves(r, '', [])) {
    if (seen.has(s)) continue;
    if (!isData(s)) printed.push(`  NEW ${r.id} · ${p}\n      ${s}`);
    scan(r.id, p, s, !p.startsWith('statusDetail'));
  }
  // stamps carry the run date
  if (r.raceDetails?.lastFetched !== old?.raceDetails?.lastFetched && !String(r.raceDetails?.lastFetched || '').startsWith(`${RUN_DATE}T`)) fail(r.id, `raceDetails.lastFetched "${r.raceDetails?.lastFetched}" is not a stamp of the run date ${RUN_DATE}`);
  if (d && d.lastChecked !== od?.lastChecked && d.lastChecked !== RUN_DATE) fail(r.id, `statusDetail.lastChecked "${d.lastChecked}" is not the run date ${RUN_DATE}`);
  // structure
  if (weekday(r.raceDate) !== r.raceDay) fail(r.id, `raceDay "${r.raceDay}" does not match raceDate ${r.raceDate} (${weekday(r.raceDate)})`);
  if (r.endDate && r.endDate < r.raceDate) fail(r.id, `endDate ${r.endDate} is before raceDate ${r.raceDate}`);
  if ((!old || old.description !== r.description) && r.description && (/\b(19|20)\d\d\b/.test(r.description) || r.description.trim().split(/(?<=[.!?])\s+/).length > 1)) fail(r.id, 'description must be ONE sentence with no year');
  for (const k of old ? ['name', 'gender', 'discipline', 'raceFormat', 'category', 'rating', 'platform', 'url', 'type', 'prestige'] : [])
    if (JSON.stringify(old[k]) !== JSON.stringify(r[k])) fail(r.id, `protected field "${k}" changed — out of scope for this routine`);
  if (tableOwned(r) && JSON.stringify(old?.topRiders || []) !== JSON.stringify(r.topRiders || [])) fail(r.id, 'topRiders changed on a race a rider table owns — it is derived from rider programmes and would be rebuilt; update raceDetails.favorites and report under "Needs a human" (recipe L)');
  if (old && Array.isArray(old.stages) && old.stages.length && JSON.stringify(old.stages) !== JSON.stringify(r.stages)) fail(r.id, 'existing stages[] were modified — this routine only ADDS stages to a race that has none');
  const last = r.endDate || r.raceDate; let prevDate = '';
  for (const s of (!old || !(old.stages || []).length) ? (r.stages || []) : []) {
    const tag = `stage ${s.stageNumber}`;
    if (!Number.isInteger(s.stageNumber) || !/^\d{4}-\d{2}-\d{2}$/.test(s.date || '') || !ENUMS.STAGE_TYPE_ENUM.has(s.stageType)) fail(r.id, `${tag}: needs integer stageNumber, date YYYY-MM-DD and a stageType from lib/race-schema.js`);
    else if (s.date < r.raceDate || s.date > last) fail(r.id, `${tag}: date ${s.date} is outside the race window ${r.raceDate} .. ${last}`);
    if (s.date < prevDate) fail(r.id, `${tag}: stage dates go backwards`); prevDate = s.date || prevDate;
    if ((s.url && s.url !== 'TBD') || (s.platform && s.platform !== 'TBD')) fail(r.id, `${tag}: url/platform must be "TBD" — footage belongs to the footage routine`);
  }
  if (r.status === 'cancelled' && (!r.statusNote || !r.statusDetail)) fail(r.id, 'cancelled race needs statusNote AND statusDetail');
  if (r.status === 'cancelled' && (r.editorialNotes || []).some(n => n.kind === 'future')) fail(r.id, 'cancelled race still carries a "future" note promising an update');
  if (r.dateProvisional === true && !d) fail(r.id, 'dateProvisional needs a statusDetail');
  const provNote = (r.editorialNotes || []).some(n => /^date provisional/i.test(n.text || ''));
  if (r.status !== 'cancelled' && provNote !== (r.dateProvisional === true)) fail(r.id, provNote ? 'a note still begins "Date provisional." but dateProvisional is not set' : 'dateProvisional needs a general note that begins "Date provisional."');
  // the story
  if (d && JSON.stringify(d) !== JSON.stringify(od)) {
    if (new Set((d.sources || []).map(x => hostOf(x.url)).filter(Boolean)).size < 2) fail(r.id, 'statusDetail needs sources from at least 2 distinct domains');
    if (!/^\d{4}-\d{2}-\d{2}$/.test(d.lastChecked || '')) fail(r.id, 'statusDetail.lastChecked must be YYYY-MM-DD');
    const quotes = [d.headline, d.whatHappened, d.why, d.whatNext, ...(d.reaction || []).map(x => x.text)].flatMap(t => (t || '').match(/"[^"]+"/g) || []);
    if (quotes.length > 1 || quotes.some(q => q.split(/\s+/).length > 20)) fail(r.id, `statusDetail carries ${quotes.length} direct quote(s) — at most one, of 20 words or fewer; paraphrase the rest`);
    const oldUrls = new Set((od?.sources || []).map(x => x.url));
    for (const s of d.sources || []) if (!oldUrls.has(s.url) && s.title) fail(r.id, `new source ${hostOf(s.url)} carries a title — omit "title" on new sources (it is not shown, and a headline is where a result hides)`);
    for (const s of od?.sources || []) if (!(d.sources || []).some(x => x.url === s.url)) fail(r.id, `source ${s.url} was dropped from statusDetail — keep the story's sources and append`);
    if (od && (od.reaction || []).length > (d.reaction || []).length) fail(r.id, 'statusDetail.reaction lost entries — keep the story and append (recipe W)');
    if (d.announcedDate !== undefined) {
      if (!isDay(d.announcedDate) || d.announcedDate === r.raceDate) fail(r.id, 'statusDetail.announcedDate must be a real date that differs from raceDate — once the two agree, change raceDate (D1) and remove it');
      if (r.dateProvisional !== true) fail(r.id, 'statusDetail.announcedDate is set but dateProvisional is not true');
    }
  }
  // a date that changed or was settled
  const dateChanged = !!old && (old.raceDate !== r.raceDate || (old.endDate || null) !== (r.endDate || null));
  const settledNow = !!old && old.dateProvisional === true && r.dateProvisional !== true && r.status !== 'cancelled';
  if (dateChanged && r.status !== 'cancelled') {
    if (!d) fail(r.id, 'raceDate/endDate changed without a statusDetail — a date change always records who announced it and its two sources (recipe D1)');
    else {
      if (!(d.sources || []).some(s => isUci(s.url) && s.date === RUN_DATE)) fail(r.id, `a date change needs a uci.org source read on this run (its "date" must be ${RUN_DATE})`);
      const oldUrls = new Set((od?.sources || []).map(x => x.url));
      const fresh = (d.sources || []).some(s => !isUci(s.url) && hostOf(s.url) && (!oldUrls.has(s.url) || (od?.lastChecked && (s.date || '') >= od.lastChecked)));
      if (!fresh && !(od?.announcedDate && od.announcedDate === r.raceDate)) fail(r.id, 'a date change needs an organiser-side (non-UCI) source added on this run, or an announcedDate recorded on an earlier run that equals the new date');
      if (r.dateProvisional === true) fail(r.id, 'raceDate changed but dateProvisional is still true — a date changes only when organiser and UCI agree, and then it is settled');
    }
  }
  if ((dateChanged || settledNow) && r.status !== 'cancelled') {
    if (od && d && d.headline === od.headline) fail(r.id, `statusDetail.headline is unchanged ("${d.headline}") although the date was ${dateChanged ? 'changed' : 'settled'}`);
    const res = [old.raceDate !== r.raceDate && old.raceDate, old.endDate && old.endDate !== r.endDate && old.endDate].filter(isDay).map(oldDateRe);
    for (const [p, s] of leaves(r, '', [])) {
      if (isUrl(s) || isData(s) || keepsOldDate(p, s)) continue;
      if (res.some(re => re.test(s))) fail(r.id, `${p} still states the old date — rewrite it (run: check.mjs datestrings ${r.id} ${old.raceDate})`);
      else if (dateDoubt(s)) fail(r.id, `${p} still says the date is open ("provisional" / "not settled" / "final date" wording) — rewrite it`);
    }
  }
  // broadcast
  for (const [geo, g] of Object.entries(r.broadcast?.geos || {})) for (const e of [g.primary, ...(g.alternatives || [])].filter(Boolean)) {
    const was = old?.broadcast?.geos?.[geo];
    if ([was?.primary, ...(was?.alternatives || [])].some(x => x && JSON.stringify(x) === JSON.stringify(e))) continue; // untouched entry
    const problems = V.getUrlProblems(e.url).filter(() => !(V.isRootUrl(e.url) && !V.isProblematicRootUrl(e.url)));
    if (problems.length) fail(r.id, `${geo} broadcast url: ${problems.join('; ')}`);
    const years = (String(e.url).match(/(?<!\d)(19|20)\d\d(?!\d)/g) || []).filter(y => Number(y) !== YEAR);
    if (years.length) fail(r.id, `${geo} broadcast url carries ${years.join(', ')} — a previous edition's page`);
    if (!e.broadcaster || !e.notes) fail(r.id, `${geo} broadcast entry needs broadcaster and notes (the basis for the listing)`);
  }
}
for (const id of prev.keys()) if (!after.races.some(r => r.id === id)) fails.push(`${id}: race REMOVED from race-data.json — this routine never deletes a race`);
// RACE_IDS names races. A watchlist id there is harmless (its file is checked below); anything else is a typo.
const listIds = new Set([...load(BEFORE, FILES[1]).entries, ...load(DATA, FILES[1]).entries].map(e => e.id));
for (const id of ALLOWED) if (!after.races.some(r => r.id === id) && !listIds.has(id)) fails.push(`${id}: listed in RACE_IDS but there is no such race`);
// the two small shared files: every new string, same language gate
const fileChanged = {}; const watchlistIds = [];
for (const f of FILES.slice(1)) {
  const was = load(BEFORE, f), now = load(DATA, f);
  fileChanged[f] = JSON.stringify(was) !== JSON.stringify(now);
  const seen = new Set(leaves(was, '', []).map(([, s]) => s));
  for (const [p, s] of leaves(now, '', [])) { if (seen.has(s)) continue; if (!isData(s)) printed.push(`  NEW ${f} · ${p}\n      ${s}`); scan(f, p, s, false); }
  if (f === 'calendar-watchlist.json') {
    const wasBy = new Map((was.entries || []).map(e => [e.id, e])), nowBy = new Map((now.entries || []).map(e => [e.id, e]));
    for (const id of new Set([...wasBy.keys(), ...nowBy.keys()])) {
      const a = wasBy.get(id), b = nowBy.get(id);
      if (JSON.stringify(a) === JSON.stringify(b)) continue;
      watchlistIds.push(id);
      if (b && b.lastChecked !== a?.lastChecked && b.lastChecked !== RUN_DATE) fail(f, `${id}: lastChecked "${b.lastChecked}" is not the run date ${RUN_DATE}`);
      if (!b && !after.races.some(r => r.id === id) && !ALLOWED.has(id)) { /* confirmed off for the season: fine, reported in Slack */ }
    }
    for (const id of nowBy.keys()) if (after.races.some(r => r.id === id)) fail(f, `${id} is on the calendar and still on the watchlist — delete the entry`);
  } else {
    const had = new Set((was.entries || []).map(e => JSON.stringify(e)));
    for (const e of (now.entries || []).filter(x => !had.has(JSON.stringify(x)))) {
      const raceId = `${e.raceFamily}-${e.year}`;
      if (!after.races.some(r => r.id === raceId)) fail(f, `entry ${e.raceFamily} / ${e.year} / ${e.geo} matches no race ("${raceId}") — the registry can only hold races whose id ends in the season year; remove the entry (recipe B)`);
      if (e.verifiedOn !== RUN_DATE) fail(f, `entry ${e.raceFamily} / ${e.geo}: verifiedOn "${e.verifiedOn}" is not the run date ${RUN_DATE}`);
    }
  }
}
// Fingerprint of exactly what was checked; Phase 5 refuses to commit anything else.
const sha = crypto.createHash('sha256');
for (const f of FILES) sha.update(fs.readFileSync(`${DATA}/${f}`));
const ok = fails.length === 0;
const msgIds = [...new Set([...changed, ...watchlistIds])];
fs.writeFileSync(`${DIR}/build.env`, [
  `RUN_DATE=${RUN_DATE}`, `CHANGED_IDS="${changed.join(' ')}"`, `PAGE_IDS="${pageIds.join(' ')}"`, `REBUILD_INDEX=${rebuildIndex ? 1 : 0}`,
  `WATCHLIST_CHANGED=${fileChanged['calendar-watchlist.json'] ? 1 : 0}`, `RIGHTS_CHANGED=${fileChanged['broadcast-rights.json'] ? 1 : 0}`,
  `WATCHLIST_IDS="${watchlistIds.join(' ')}"`, `MSG_IDS="${msgIds.join(' ')}"`,
  `SELFCHECK=${ok ? 'OK' : 'FAIL'}`, `DATA_SHA=${sha.digest('hex')}`,
].join('\n') + '\n');
if (ok) { fs.mkdirSync(SAVED, { recursive: true }); for (const f of FILES) fs.copyFileSync(`${DATA}/${f}`, `${SAVED}/${f}`); }   // what a replay puts back (Phase 5)
if (printed.length) { console.log(`Every new string this run wrote (${printed.length}) — read each one against section 5 of docs/race-content-rules.md before 4b:`); for (const x of printed) console.log(x); }
console.log(`self-check ${RUN_DATE}: ${changed.length} race(s) changed${changed.length ? ` (${changed.join(', ')})` : ''}, ${pageIds.length} page(s) to rebuild, index ${rebuildIndex ? 'yes' : 'no'}, watchlist ${watchlistIds.length ? watchlistIds.join(', ') : 'unchanged'}, ${fails.length} problem(s)`);
for (const x of fails) console.log(`  FAIL ${x}`);
process.exit(ok ? 0 : 1);
// <<< check.mjs
```

If `counts.queued === 0`: skip to **Phase 6** and post the 0-item report, with `problems[]` under "Needs a human". A quiet day still reports; silence is a failure signal.

**Only when the queue is non-empty**, three more checks before research:

```bash
# 5. Is main already failing a gate? Then nothing this run writes could be published.
npm test && npm run test:smoke && npm run test:site-links \
  || { echo "PREFLIGHT_FAIL: main already fails a gate before any change"; exit 1; }   # → Phase 6 failure line, naming the gate
```

**Live key checks.** A key can be present but revoked, rotated or out of credit, and neither wrapper throws: `perplexitySearch` returns `{ results: [], error }` and `scrapeContent` returns `null`, which look exactly like "nothing new" and would make every item a silent no-change, every day, while the routine stamps each race as checked. Two cheap calls (about $0.006 together) prove both keys work:

```bash
# 6. Perplexity
NSC_COST_LEDGER=/tmp/nsc-cost.jsonl node -e "
import('./lib/perplexity-utils.js').then(async m => {
  const r = await m.perplexitySearch('professional cycling race calendar', { maxResults: 1 });
  if (r.error || !(r.results || []).length) { console.log('PREFLIGHT_FAIL: Perplexity key rejected or no results — ' + String(r.error || 'empty').slice(0, 120)); process.exit(1); }
  console.log('PERPLEXITY_KEY_OK');
})" || exit 1   # → Phase 6: post "⚠️ daily pre-race upkeep failed: Perplexity API key rejected — rotate it in the cloud environment" and STOP
```

```bash
# 7. Firecrawl: one scrape of a page that is always up, so a failure can only be the key, the credit or the service.
NSC_COST_LEDGER=/tmp/nsc-cost.jsonl node -e "
import('./lib/firecrawl-utils.js').then(async m => {
  const r = await m.scrapeContent('https://example.com/', { formats: ['markdown'] });
  if (!r) {
    const rows = require('fs').readFileSync('/tmp/nsc-cost.jsonl', 'utf8').trim().split('\n').map(l => { try { return JSON.parse(l); } catch { return {}; } }).filter(x => x.provider === 'firecrawl');
    console.log('PREFLIGHT_FAIL: Firecrawl scrape failed — API status ' + ((rows.pop() || {}).status ?? 'none (no response)')); process.exit(1);
  }
  console.log('FIRECRAWL_KEY_OK');
})" || exit 1   # → Phase 6: post "⚠️ daily pre-race upkeep failed: Firecrawl API key rejected or out of credit — check it in the cloud environment" and STOP
```

On any `PREFLIGHT_FAIL` write nothing, research nothing, and post that failure line.

### When a research call fails during the run

There are two different failures and they are handled differently. Getting this wrong either hides an outage (every race stamped "checked" on a dead key) or leaves one race due every day forever (its organiser's site blocks the scraper).

| What you see | What it is | What to do |
|---|---|---|
| A Perplexity result with an `error` field; `SCRAPE_API_FAILURE` from the 2b command (Firecrawl answered 401, 402, 403 or 429, or did not answer at all); or `SCRAPE_PAGE_UNREACHABLE` twice in a row on two different hosts | **The API is failing**: key, credit, rate limit or the service itself | **Do not stamp** the race you are on. **Stop researching**: start no further race. Finish Phases 4 to 6 for the races already completed. In Slack list every race not completed under "Skipped" with the reason `research call failed`, and add a "Needs a human" line naming the API and the status. |
| `SCRAPE_PAGE_UNREACHABLE` for one URL while the other calls for the race worked | **One page is unreachable**: it blocks the scraper, times out or is gone | Try one other page that carries the same fact (another page of the organiser, the UCI entry). If that fails too, **write nothing about that fact**, finish the rest of the race, **stamp it** (recipe S) and list it in Slack under "Skipped" with the reason `official page unreachable`. It comes back on the normal cadence, not every day. |

Never read a failed call as "nothing found", and never write a fact whose primary page you could not read.

## Phase 1 — Pick the slice

`MAX_PER_RUN = 8` races. The slice is the work-list's `queue`, in `rank` order. Do not re-sort it and do not add to it. The script has already put it in this order:

1. upcoming races on the **eve of their start** (tier 1): the one check that cannot wait for tomorrow;
2. **watch** items (date stories), each due at most every third day;
3. **overdue undated** entries (Mondays only, unchecked for 14 days or more);
4. upcoming races that start in **2 or 3 days** (tier 2);
5. upcoming races that start in **4 to 10 days** (tier 3);
6. the other undated entries (Mondays only).

Inside one upcoming tier the higher-rated race comes first, then the nearer start. The tier always wins over the rating: a 1-star race on its eve is ahead of a 5-star race two days out, because the 5-star race still has a tomorrow.

Watch and undated items count toward the eight. A race that is both `watch` and `upcoming` is one entry: do both parts. If `counts.dropped > 0`, say `+K due, next run` in Slack; nothing is lost, the cadence brings them back.

Group work that shares sources and research it once: the men's and women's editions of one event, the two races of one postponement story, two undated entries from the same federation. Each race still gets its own write.

Per race, what the `kinds` and `reasons` ask for:

| In the item | The question to answer |
|---|---|
| `future-note` | Read `futureNotes[]`. Is each promise still open? If the thing it waits for is published, bring it onto the page and replace or drop the note. |
| `no-stages` | Has the organiser officially published the route? If yes, add the stages. |
| `no-broadcast` | Can a carrier for any of `missingGeos[]` be verified? If yes, add it. Fill other missing regions too if the same research settles them. |
| `broadcast-partial` | The page lists some regions and its broadcast note (`broadcastNotes[]`) tells the reader the others will follow. Spend **one** research pass (one broadcast query, plus the scrape that verifies a hit) on the regions in `missingGeos[]`. Add what meets the bar and rewrite the broadcast note so it names only what is still missing. Nothing verifiable: change nothing. |
| `no-course-summary` | Write `raceDetails.courseSummary` from the organiser's route information. |
| `date-provisional`, `status-story` (watch) | Has the organiser or the UCI said anything since `lastChecked`? Is the listed date still the date on the UCI calendar (Phase 2c)? |
| `undated` | Has what `missing` names been published? Mind `caution`. |

## Phase 2 — Research each race

**Prefix every research command** with `NSC_COST_LEDGER=/tmp/nsc-cost.jsonl`, on the same command line, so the call is counted. `<YEAR>` is the season year: `season` in the work-list.

### 2a. Perplexity discovery (in-repo wrapper)

```bash
NSC_COST_LEDGER=/tmp/nsc-cost.jsonl node -e "
import('./lib/perplexity-utils.js').then(async m => {
  const r = await m.perplexitySearch('<Race> <YEAR> official route stages start list', { recency: 'month', maxResults: 6 });
  if (r.error) { console.log('RESEARCH_ERROR: ' + r.error); process.exit(1); }
  console.log('answer:', r.answer || '(none)');
  (r.results||[]).forEach((x,i)=>{console.log(i+1,x.title);console.log('  ',x.url);console.log('  ',(x.snippet||'').slice(0,240));});
});
"
```

`answer` is usually null; read `results[].snippet`. The options are `recency` (`day` | `week` | `month` | `year`) and `allowDomains` (an array of domains to restrict the search to). Useful queries, one concern each:

- route: `<Race> <YEAR> official route stages announced`
- start list: `<Race> <YEAR> start list teams riders confirmed`
- broadcast: `<Race> <YEAR> TV broadcast live stream United States Canada UK Australia`
- date story: `<Race> <YEAR> date change organiser statement` with `recency: 'week'`
- undated: `<Race> <YEAR> dates announced UCI calendar`

Never put "result", "winner", "report", "standings" or "highlights" in a query. **Do not open**: a page whose title is a race report; a results, standings or rankings page; or the results, standings or rankings **tab** of an official hub. The UCI's series hubs and many organisers' sites open on a results tab, and a search hit can deep-link to one (`tab=results`, `/results`, `/standings`, `/rankings`, `/classifications`): open the calendar, route or start-list page instead, or skip the hit. If a snippet about how a race finished comes back anyway, it is not material for this routine.

### 2b. Firecrawl: read the primary source itself

```bash
NSC_COST_LEDGER=/tmp/nsc-cost.jsonl node -e "
import('./lib/firecrawl-utils.js').then(async m => {
  const rows = () => { try { return require('fs').readFileSync('/tmp/nsc-cost.jsonl', 'utf8').trim().split('\n').map(l => { try { return JSON.parse(l); } catch { return {}; } }).filter(x => x.provider === 'firecrawl'); } catch { return []; } };
  const before = rows().length;
  const r = await m.scrapeContent('<official organiser / UCI page URL>', { formats: ['markdown'] });
  const now = rows(); const api = now.length > before ? now[now.length - 1].status : null;      // null: Firecrawl did not answer
  const page = r && r.metadata ? r.metadata.statusCode : null;
  if (api === null || [401, 402, 403, 429].includes(api)) { console.log('SCRAPE_API_FAILURE status=' + (api ?? 'none')); process.exit(1); }
  if (!r || (page && page >= 400)) { console.log('SCRAPE_PAGE_UNREACHABLE api=' + api + ' page=' + (page ?? 'none')); process.exit(1); }
  console.log((r.markdown || r.content || '').slice(0, 6000));
});
"
```

`SCRAPE_API_FAILURE` and `SCRAPE_PAGE_UNREACHABLE` are the two cases of "When a research call fails during the run" in Phase 0. Neither means the page says nothing.

### 2c. The UCI calendar entry (a named step: every date fact needs it)

The date bar below depends on "the UCI calendar". This is how to find a race's entry and read its date. Do it for every watch item on every check, for an undated race when a date is reported, and before any date change.

**Step 1: find the entry.** The UCI publishes its calendar as JSON, free and without a key. Fetch it once per run and discipline (`ROA` road, `CRO` cyclocross, `GRA` gravel; for another discipline replace `ROA` everywhere in the block, in the URL and in the file name) and search it by name:

```bash
[ -s /tmp/prerace/uci-ROA.json ] || curl -s -m 25 -A "Mozilla/5.0" "https://www.uci.org/api/calendar/upcoming?discipline=ROA" -o /tmp/prerace/uci-ROA.json
node -e '
const j = JSON.parse(require("fs").readFileSync(process.argv[1], "utf8")); const q = process.argv[2].toLowerCase(); const seen = new Set();
for (const m of j.items || []) for (const d of m.items || []) for (const c of d.items || []) {
  const url = c.detailsLink && c.detailsLink.url;
  if (!url || !String(c.name).toLowerCase().includes(q) || seen.has(url)) continue;
  seen.add(url); console.log(`${c.dates} | ${c.name} | ${c.venue || ""}, ${c.country || ""} | https://www.uci.org${url}`);
}
if (!seen.size) console.log("UCI_NO_MATCH — try a shorter part of the name; the UCI lists a race under its registered title");
' /tmp/prerace/uci-ROA.json "<part of the race name>" 2>/dev/null || { rm -f /tmp/prerace/uci-ROA.json; echo "UCI_FEED_UNAVAILABLE"; }
```

Each line is one entry: its dates, registered name, venue and its page `https://www.uci.org/competition-details/<YEAR>/<DISC>/<number>`. On `UCI_FEED_UNAVAILABLE` (the cloud network may not allow `uci.org` directly), find the entry with one Perplexity query instead, `perplexitySearch('<Race> <YEAR> UCI calendar', { maxResults: 5, allowDomains: ['uci.org'] })`, and take the `competition-details` URL from the results.

**Step 2: make sure it is the right entry.** One event often has several: the men's and the women's race are **separate entries with the same name** (Tour Down Under has two, with different dates), and the under-23 and junior versions of a classic sit beside the elite one. A cyclocross World Cup round is the opposite case: one entry that holds both the men's and the women's race. The feed does not say which is which. Scrape the entry's page with the 2b command and read its category line ("Men Elite", "Women Elite", and the class such as `1.UWT` or `1.WWT`) before you rely on it. A race that already has a `statusDetail` carries its UCI entry in `sources[]`: use that URL.

**Step 3: read the date.** For a check that ends in "nothing changed", the feed line of the confirmed entry is enough. Before any **write** that states a date (recipes D1, D2, U) scrape the `competition-details` page itself on this run and read the date there; that page is the UCI source you cite, with `"date"` set to the run date. If the feed and the page disagree, neither is settled: recipe D2.

Do not open the results or standings tab of a UCI page (2a).

### 2d. Source hierarchy and the bar per fact

Prefer in this order, and always cite the page itself, never a site root:

1. **The organiser's official site**: route, roadbook, stage pages, start list, where-to-watch page.
2. **The UCI calendar** (`uci.org`, step 2c): date, category, whether the race is registered at all.
3. **Team and rider announcements**: who starts.
4. **Specialist press** as the independent second source: cyclingnews.com, escapecollective.com, domestiquecycling.com, cyclinguptodate.com, velo.outsideonline.com, lequipe.fr, sporza.be, wielerflits.nl.
5. **Race databases** (procyclingstats.com, firstcycling.com): a hint where to look, never a source on their own. They are known to show stale dates for postponed races.

Avoid as a source: Wikipedia, social-media aggregators, how-to-watch listicles, and any broadcaster's own event page as proof of that broadcaster's rights.

| Fact | Minimum before it is written |
|---|---|
| A date (new, moved, confirmed) | The organiser or its federation **and** the UCI calendar entry (2c) show the same date. Both, no substitute. |
| A route or stage list | The organiser's official publication, plus one report from a different domain that matches it. |
| A start-list fact (a rider starts, or does not) | The official start list, or an announcement by the race, the team or the rider, plus one other domain. |
| A broadcaster for a region | One of the two bases in `docs/race-content-rules.md` (confirmed for this edition, or a multi-year agreement that names the race), checked against a broadcaster-independent source. |
| A cancellation | A statement by the organiser or the UCI, plus one independent report. |

If the bar is not met, **write nothing about that fact**. The race is still "checked": stamp it (Phase 3, recipe S) so it is not researched again tomorrow, and list it under "No change" in Slack. Two cases are not "bar not met" but a date in doubt, recipe D2: the organiser has announced a date and the UCI entry still shows the old one; or the UCI entry shows a different date than the page and the organiser has said nothing.

**Budget per race**: at most 3 Perplexity queries and 3 scrapes (the UCI feed in 2c is free and does not count). Most checks end after one query that shows nothing new since `lastChecked`. Stop there.

## Phase 3 — Write (only through the scripts)

Read `docs/race-content-rules.md` before the first write of a run. Section 3 of it (how `update-race.js` merges) decides how every payload below is built.

**Mechanics that apply to every recipe**

```bash
# Read ONE race (never open data/race-data.json itself). The stage list is shown as a count; topRidersOwner says whether recipe L may touch topRiders.
node -e '
const r = JSON.parse(require("fs").readFileSync("data/race-data.json","utf8")).races.find(r => r.id === process.argv[1]);
if (!r) { console.error("no such race"); process.exit(1); }
const owned = ["road", "cyclocross"].includes(r.discipline) && ["men", "women"].includes(r.gender);
console.log(JSON.stringify({ ...r, stages: `${(r.stages||[]).length} stage(s)`, topRiders: (r.topRiders||[]).map(x => `${x.id} (${x.name})`),
  topRidersOwner: owned ? `rider table (${r.discipline}, ${r.gender}) — never edit topRiders in this routine` : "none — topRiders may be edited (recipe L)" }, null, 2));
' <race-id>
```

- Write every payload to `/tmp/prerace/payloads/<race-id>-<what>.json` with a quoted heredoc (`cat > … <<'JSON'`), then apply it with `node scripts/update-race.js --id <race-id> --file <payload>`.
- **Before you apply a payload that contains prose, run the word check on it**: `node /tmp/prerace/check.mjs words <payload>` (add `--story` for a `statusDetail` patch). It uses the same lists as the Phase 4 gate, so you can reword as often as needed here; after a write you get one correction (Phase 4a). A clean word check is not a verdict: re-read the text against section 5 of the rules.
- Run with `--dry-run` first whenever the payload contains `stages`, `editorialNotes` or `statusDetail`: those three are replaced whole.
- Keep a running list of every race id you write to, stamps included. Phase 4 needs it as `RACE_IDS`.
- A block that uses `$RUN_DATE` starts with `. /tmp/prerace/run.env`. The self-check fails a stamp that does not carry the run date.
- These blocks rely on bash. For a local run under zsh, run them with `bash -c '…'`.

### S — Stamp a race as checked (every race you researched, changed or not)

```bash
. /tmp/prerace/run.env
node scripts/update-race.js --id <race-id> --set "raceDetails={\"lastFetched\":\"${RUN_DATE}T$(date -u +%H:%M:%S).000Z\"}"
```

`raceDetails` is deep-merged, so this changes one timestamp and nothing else. It is not printed on the page. It is what makes the work-list skip the race tomorrow. **Do not stamp a race when the API was failing** (a wrapper `error`, `SCRAPE_API_FAILURE`, a rate limit): leave it due. **Do stamp** a race whose research worked but found nothing, or where a single page was unreachable (Phase 0, "When a research call fails during the run"). For a watch item the stamp is `statusDetail.lastChecked` (recipe W); for an undated entry it is `lastChecked` in the watchlist (recipe U).

### N — Replace or drop an editorial note

`editorialNotes` is replaced whole, so build the new array from the current one. This helper removes every note of one kind (or, with `"prefix:<text>"` in place of the kind, every note whose text begins with `<text>`), keeps the rest untouched, and appends the notes in a file (or nothing, with `-`):

```bash
cat > /tmp/prerace/payloads/<race-id>-newnotes.json <<'JSON'
[ { "kind": "future", "text": "The route is final and published by the organiser. The start list is still provisional: the riders named here are those announced by the race or their teams, and the page will be updated when the official start list is released." } ]
JSON
node -e '
const fs = require("fs"); const [id, kind, addFile, out] = process.argv.slice(1);
const race = JSON.parse(fs.readFileSync("data/race-data.json","utf8")).races.find(r => r.id === id);
const drop = n => (kind.startsWith("prefix:") ? (n.text || "").startsWith(kind.slice(7)) : n.kind === kind);
const keep = (race.editorialNotes || []).filter(n => !drop(n));
const add = addFile === "-" ? [] : JSON.parse(fs.readFileSync(addFile, "utf8"));
fs.writeFileSync(out, JSON.stringify({ editorialNotes: [...keep, ...add] }, null, 2));
' <race-id> future /tmp/prerace/payloads/<race-id>-newnotes.json /tmp/prerace/payloads/<race-id>-notes.json
node /tmp/prerace/check.mjs words /tmp/prerace/payloads/<race-id>-newnotes.json
node scripts/update-race.js --id <race-id> --file /tmp/prerace/payloads/<race-id>-notes.json --dry-run   # then without --dry-run
```

When to do what with the `future` note (rules, section "The `future` note"):

- Part of the promise is kept: **replace** it with a note that says only what is still open.
- Everything it promised is now on the page: **drop** it (`-`), or put a `general` note in its place that says where the facts came from.
- Nothing changed: leave it alone.
- Never drop it to make the page look finished, and never leave it saying "not announced" after you have put the announced thing on the page.

Use the same helper with kind `broadcast` when a broadcast listing changes what the `broadcast` note says. To rewrite one note among several of the same kind, use `"prefix:<its first words>"`.

### R — Add stages (only to a race that has none, only from an officially published route)

```bash
cat > /tmp/prerace/payloads/<race-id>-stages.json <<'JSON'
{
  "stages": [
    { "stageNumber": 1, "name": "Stage 1: Start Town → Finish Town", "stageType": "hilly", "terrain": ["hilly"], "distance": 164.9,
      "date": "<YYYY-MM-DD>", "platform": "TBD", "url": "TBD",
      "description": "One sentence on the day's route, from the organiser's stage page." }
  ],
  "distance": 874,
  "raceDetails": { "courseSummary": "The route is officially published: … (what the organiser published, stage by stage in two or three sentences)." }
}
JSON
node /tmp/prerace/check.mjs words /tmp/prerace/payloads/<race-id>-stages.json
node scripts/update-race.js --id <race-id> --file /tmp/prerace/payloads/<race-id>-stages.json --dry-run   # then without --dry-run
```

- **All stages in one payload.** `stageNumber`, `date`, `stageType` on every one. `stageType` is `flat` | `hilly` | `mountain` | `itt` | `ttt` | `prologue` | `summit-finish` | `rest-day` (a prologue or rest day is `stageNumber: 0`).
- Every `date` lies inside the race's `raceDate .. endDate`. If the published route starts or ends on a different day than the page, that is a date change: recipe D1 applies first, with its own bar. If the bar is not met, do not add the stages; report "route published, dates differ from the calendar" under "Needs a human".
- `platform` and `url` are `"TBD"` on every stage.
- `stageDetails` is optional. Add it (route, the day's climbs, stage-level `watchNotes`) only from the organiser's stage pages; a stage with `stageDetails` gets its own page, which Phase 4 builds.
- Rewrite `raceDetails.courseSummary` so it no longer describes the traditional layout as a placeholder, and update the `future` note (recipe N).
- The word list is strict about phrases that route prose uses innocently. Write "two mountain stages, one day after the other" (not "back-to-back" or "consecutive"), "whoever finishes first" (not "the stage winner"), "the overall classification" (not "the standings").
- If the race already has stages and the published route differs from them, change nothing and report it under "Needs a human" (guardrail 5).

### B — Add or replace a broadcast region

Check the landing URL first. It must pass the validator and must not be a previous edition's page:

```bash
node -e "
import('./lib/url-validator.js').then(m => {
  const u = process.argv[1];
  const p = m.getUrlProblems(u).filter(() => !(m.isRootUrl(u) && !m.isProblematicRootUrl(u)));
  console.log(p.length ? 'BAD: ' + p.join('; ') : 'OK'); process.exit(p.length ? 1 : 0);
})" "<url>"
```

```bash
cat > /tmp/prerace/payloads/<race-id>-broadcast.json <<'JSON'
{
  "broadcast": {
    "lastUpdated": "<RUN_DATE>T14:23:00.000Z",
    "geos": {
      "UK": { "primary": { "broadcaster": "TNT Sports / HBO Max", "broadcasterId": "hbo-max-uk", "type": "streaming",
        "url": "https://www.hbomax.com/gb/en", "coverage": "live", "subscription": true,
        "notes": "<the basis: confirmed for this edition by <source>, or the multi-year agreement that names the race; and what the link is>" } }
    },
    "notes": "<one or two sentences: which regions are confirmed and on what basis, which are still unknown>"
  }
}
JSON
node /tmp/prerace/check.mjs words /tmp/prerace/payloads/<race-id>-broadcast.json
node scripts/update-race.js --id <race-id> --file /tmp/prerace/payloads/<race-id>-broadcast.json
```

- `broadcast` is deep-merged: regions you do not send are kept. To **replace** a region's carrier, send its `primary` with **every** key (`broadcaster`, `broadcasterId`, `type`, `url`, `coverage`, `subscription`, `notes`), or a key of the old carrier survives.
- **`broadcasterId`**: the id from `data/broadcasters.json` when the broadcaster is listed there. For a broadcaster that is **not** listed, send `"broadcasterId": ""` (the empty string), always: an omitted key is kept by the deep merge, so on a replaced region the old carrier's id would stay. The rules doc says the same.
- Broadcaster ids: `node -e "const b=require('./data/broadcasters.json').licensedBroadcasters;for(const [g,v] of Object.entries(b))console.log(g,[v.primary,v.alternatives,v.fta].flat().filter(Boolean).map(x=>x.id).join(', '))"`. Existing listings to copy the shape from: read a race that already has that region.
- **A FloBikes event page is not evidence of US rights.** FloSports publishes event pages for races where it holds Canada-only rights. Verify US and CA separately against a broadcaster-independent listing.
- The link is this edition's event page if it exists, otherwise the broadcaster's cycling landing page. Never an event URL with an earlier year or an earlier edition's id in it.
- Update the `broadcast` editorial note (recipe N with kind `broadcast`) so the page does not contradict itself: it names the regions that are still missing, or is dropped when all four are listed.
- **Record a verified carrier**, only when it was confirmed for **this edition** against a broadcaster-independent source (not when the listing rests on a multi-year agreement alone). Apply the broadcast payload first, then:

```bash
. /tmp/prerace/run.env
node -e '
const fs = require("fs"); const [id, geo, broadcaster, source, runDate] = process.argv.slice(1);
if (!/^\d{4}-\d{2}-\d{2}$/.test(runDate || "")) { console.error("RUN_DATE missing — start the block with . /tmp/prerace/run.env"); process.exit(1); }
const data = JSON.parse(fs.readFileSync("data/race-data.json", "utf8")); const year = data.event.year;
const race = data.races.find(r => r.id === id); if (!race) { console.error("no such race"); process.exit(1); }
if (!id.endsWith("-" + year)) { console.log(`RIGHTS_SKIPPED: ${id} does not end in -${year}. The registry test rebuilds a race id as raceFamily-year, so no entry could ever match this race. Write NO entry; name the confirming source in the broadcast note instead.`); process.exit(0); }
const norm = s => (s || "").toLowerCase().replace(/[^a-z0-9]/g, ""); const listed = race.broadcast?.geos?.[geo]?.primary?.broadcaster;
if (!norm(listed) || !(norm(listed).includes(norm(broadcaster)) || norm(broadcaster).includes(norm(listed)))) { console.error(`the race lists "${listed}" for ${geo}, not "${broadcaster}" — the registry and the race must name the same carrier`); process.exit(1); }
const f = "data/broadcast-rights.json"; const r = JSON.parse(fs.readFileSync(f, "utf8"));
const e = { raceFamily: id.slice(0, -("-" + year).length), year, geo, broadcaster, source, verifiedOn: runDate };
r.entries = r.entries.filter(x => !(x.raceFamily === e.raceFamily && Number(x.year) === year && x.geo === geo)); r.entries.push(e);
fs.writeFileSync(f, JSON.stringify(r, null, 2) + "\n"); console.log("recorded " + JSON.stringify(e));
' <race-id> UK "TNT Sports / HBO Max" "<independent source and what it shows>" "$RUN_DATE"
```

`npm test` fails when a race's primary broadcaster for a region contradicts the registry, so the helper refuses an entry that does not match the race. **Ids that do not end in the season year get no registry entry** (`RIGHTS_SKIPPED`): the cyclocross World Cup rounds and championships and the gravel championships carry the year in the middle (`cx-world-cup-benidorm-2027-men`), and an entry for them would be a permanent "no matching race" warning that is never enforced. For those races the broadcast note is the record: say which independent source confirmed the carrier, and on which date.

### W — Watch item: the story, when nothing changed and when something did

`statusDetail` is replaced whole. **Always build it with this helper, for every change to a story, on every race that already has one**: it starts from the current object, so the story, its reactions and its sources are kept and only appended to. It sets `lastChecked` to the run date, applies the keys of a patch file, appends `addReaction` and `addSources`, drops `title` from new sources, sets the `date` of every source you re-read today, and keeps the two fields that let a settled story retire. Never hand-write a whole `statusDetail` for a race that has one: the self-check fails a story that lost a source or a reaction.

```bash
# Nothing changed since lastChecked: refresh the stamp, and the date of each source you re-read today (the UCI entry, always).
. /tmp/prerace/run.env
node -e '
const fs = require("fs"); const [id, patchFile, out, runDate, ...reread] = process.argv.slice(1);
if (!/^\d{4}-\d{2}-\d{2}$/.test(runDate || "")) { console.error("RUN_DATE missing — start the block with . /tmp/prerace/run.env"); process.exit(1); }
const race = JSON.parse(fs.readFileSync("data/race-data.json","utf8")).races.find(r => r.id === id);
if (!race) { console.error("no such race"); process.exit(1); }
const patch = patchFile === "-" ? {} : JSON.parse(fs.readFileSync(patchFile, "utf8"));
for (const k of ["reaction", "sources", "lastChecked", "settledOn", "checksSinceSettled"]) if (k in patch) { console.error(`the patch may not set "${k}" — use addReaction / addSources; the rest is kept by this helper`); process.exit(1); }
const cur = race.statusDetail || {}; const next = { ...cur };
for (const [k, v] of Object.entries(patch)) { if (k === "addSources" || k === "addReaction") continue; if (v === null) delete next[k]; else next[k] = v; }
const reaction = [...(cur.reaction || []), ...(patch.addReaction || [])]; if (reaction.length) next.reaction = reaction;
const sources = (cur.sources || []).map(s => ({ ...s }));
for (const { title, ...s } of patch.addSources || []) if (!sources.some(x => x.url === s.url)) sources.push(s);   // a new source carries no title
for (const u of reread) { const s = sources.find(x => x.url === u); if (!s) { console.error("re-read source is not in sources[]: " + u); process.exit(1); } s.date = runDate; }
next.sources = sources;
// A settled story is followed for two more checks; then the work-list retires it (the story stays on the page).
if (race.dateProvisional === true || race.status === "cancelled") { delete next.settledOn; delete next.checksSinceSettled; }
else if (!cur.settledOn) { next.settledOn = runDate; next.checksSinceSettled = 0; }
else if (cur.lastChecked !== runDate) next.checksSinceSettled = (cur.checksSinceSettled || 0) + 1;
next.lastChecked = runDate;
fs.writeFileSync(out, JSON.stringify({ statusDetail: next }, null, 2));
' <race-id> - /tmp/prerace/payloads/<race-id>-status.json "$RUN_DATE" <url of the UCI entry you re-read> [<url of another source you re-read> …]
node scripts/update-race.js --id <race-id> --file /tmp/prerace/payloads/<race-id>-status.json --dry-run   # then without --dry-run
```

On a nothing-changed check do not edit the text. A sentence such as "on 30 December 2026 the UCI calendar still showed 11 April" stays true as a dated statement; what tells the reader the story is current is "last checked" and the date beside the UCI source, both of which the helper has just set.

When something **did** happen (a statement, a decision, a new option on the table), write a patch file and pass it instead of `-`:

```bash
cat > /tmp/prerace/payloads/<race-id>-statuspatch.json <<'JSON'
{
  "whatHappened": "<the existing text, kept word for word, plus what happened since: who said what, on which date>",
  "whatNext": "<rewritten: what is now known about the next step>",
  "addReaction": [ { "who": "<Name, role>", "text": "<paraphrase, with the date and where it was said>" } ],
  "addSources": [ { "publisher": "<Publisher>", "url": "https://…", "date": "<YYYY-MM-DD>" } ]
}
JSON
node /tmp/prerace/check.mjs words /tmp/prerace/payloads/<race-id>-statuspatch.json --story
```

Patch keys: `headline`, `whatHappened`, `why`, `whatNext`, `announcedDate` replace the current value (`null` removes the key); `addReaction` and `addSources` append. Rules for the text (rules doc, "`statusDetail`"): sourced, attributed, paraphrased, at most **one** short direct quote in the whole object, absolute dates, no result. **Keep the story**: add to `whatHappened`, do not start over. **New sources carry no `title`**: a headline is not shown on the page (the publisher is) and it is the likeliest place for a result or a quote to slip in. A source whose URL path states a result fails the self-check: cite a different page.

### D1 — A new date (organiser AND the UCI entry agree)

Preconditions, all of them: the organiser (or its federation) and the UCI `competition-details` page show the same date; you scraped that UCI page **on this run** (2c, step 3); the race has no `stages` (if it has, their dates no longer fit and this routine may not rewrite them: do **not** apply the change, report it under "Needs a human"); neither the old nor the new date is today or earlier.

```bash
node -e 'console.log(new Date(process.argv[1] + "T12:00:00Z").toLocaleDateString("en-US", { weekday: "long", timeZone: "UTC" }))' <new YYYY-MM-DD>   # → raceDay
node scripts/update-race.js --id <race-id> --set 'raceDate=<new YYYY-MM-DD>' --set 'raceDay=<Weekday>' --set 'dateProvisional=false'
# stage race without stages: also  --set 'endDate=<new YYYY-MM-DD>'
```

Then, in the same run, **all four steps**:

1. **Story** (recipe W with a patch; a date change always has a story, so the reader can see who moved the race and the self-check can see the two sources). The patch carries a new `headline` (the old one says the date is open; the self-check fails an unchanged headline), `whatHappened` with the decision added (who announced it, on which date), a rewritten `whatNext` that states the settled date and says nothing about the old one, `"announcedDate": null`, and the organiser's page in `addSources` unless it is already a source. Pass the UCI entry's URL as a re-read source; if the story does not have it yet, put it in `addSources` with `"date"` set to the run date. A race that had no `statusDetail` gets one here, from the same patch (`headline`, `whatHappened`, `whatNext`, both sources).
2. **Notes** (recipe N with `"prefix:Date provisional"` in place of the kind, so the race's other notes are kept): remove the note that begins "Date provisional." and add `[ { "kind": "general", "text": "Date changed. The race moved from <old date> to <new date>, confirmed by the organiser and on the UCI calendar." } ]`. The note **must begin with "Date changed."**: it is the one string outside the story that may still state the old date.
3. **Every other string that states the old date or says the date is open. Mandatory.** Both provisional races on the calendar today say so in their course summary, a narrative, the `future` note and the headline, and a date change that leaves those behind publishes a page that contradicts itself.

   ```bash
   node /tmp/prerace/check.mjs datestrings <race-id> <old raceDate> [<old endDate>]
   ```

   It prints every string of the race that contains the old date in any common form ("11 April", "April 11th", "11 Apr", "11/04", ISO) or wording that the date is open ("provisional", "not settled", "final date", "new date", "to be confirmed"). Rewrite **every** `MUST REWRITE` string: `raceDetails.courseSummary`, `raceDetails.narratives` (send the whole array), `raceDetails.watchNotes`, the `future` note and any other note (recipe N with a `prefix:`), `statusDetail.headline` and `whatNext` (step 1), `statusNote` and `notes` if present. Change only the sentences about the date and copy the rest of each string exactly. Read every `READ` line: the story's history may keep the old date, but must not say the date is still open. Run the command again until it reports `0 string(s) the self-check will fail`. Phase 4 fails the race if one is left.
4. **Report**: the rider files hold their own copy of each race date and this routine may not touch them. Add a "Needs a human" line: rider programme pages still show the old date until rider programmes are refreshed locally.

If the race's date is confirmed **unchanged** (the organiser has said it stays and the UCI entry still shows it): clear the flag with `--set 'dateProvisional=false'`, do step 1 (new headline, no date change), replace the "Date provisional." note with `"Date confirmed. <who confirmed it, on which date>."`, and run step 3 as `node /tmp/prerace/check.mjs datestrings <race-id>` (no date: it then looks for the wording only).

After D1 the story is settled. The helper in recipe W counts the next two checks and the work-list then retires the race from the watch list; the story stays on the page as the record.

### D2 — A date in doubt (the organiser and the UCI calendar do not agree, or a clash is reported)

**Never change `raceDate` here.** What to write depends on what the race already has:

- **The race already has a `statusDetail`** (it is a watch item): **recipe W with a patch, nothing else.** Add what happened to `whatHappened`, rewrite `whatNext`, append the new source and any reaction. Do not write a new story: the existing one, its reactions and its sources stay. If the "Date provisional." note no longer describes the situation, replace it (recipe N with `"prefix:Date provisional"`) with one that still begins "Date provisional.".
- **The race has no `statusDetail` yet**: set the flag first (`node scripts/update-race.js --id <race-id> --set 'dateProvisional=true'`), then build the story with recipe W and a patch that carries all of `headline`, `whatHappened`, `why`, `whatNext`, `addReaction` and `addSources` (at least two domains; shape and example in the rules doc), then add a `general` note that begins "Date provisional." and points to the Status section (recipe N with `"prefix:Date provisional"`, which leaves every other note in place). From the next run the race is a watch item.

**The organiser has announced a date and the UCI entry does not show it yet.** This is the one case where a page can sit on a date its organiser has replaced, so it is escalated until it is resolved:

1. Do **not** change `raceDate`. Record the organiser's date in the story: the patch (either bullet above) carries `"announcedDate": "<YYYY-MM-DD>"`, `whatHappened` says who announced which date and when and that the UCI calendar still showed `<listed date>` on the run date, and `whatNext` says the page keeps the listed date until the UCI calendar shows the new one. `dateProvisional` is `true` and the "Date provisional." note says the same in one sentence. Add the organiser's announcement to `addSources` and pass the UCI entry as a re-read source.
2. From then on the work-list prints `the organiser has announced <date>, the calendar … still shows <date> — needs a human until the two agree` in `problems[]` on **every** run, due or not, and you copy it into Slack's "Needs a human" line on every run (Phase 6). On the run that writes `announcedDate`, add the line yourself.
3. The work-list treats the **earlier** of the two dates as the start: the race is checked on the eve of that day and is never due on or after it. Do not research the race on either date.
4. When the UCI entry shows the announced date: recipe D1 (its patch removes `announcedDate`). If the organiser withdraws the announcement: a W patch with `"announcedDate": null`.

### C — A race is cancelled

Bar: a statement by the organiser or the UCI, plus one independent report. A postponement to a later date **in the same season** is not a cancellation (D1 or D2). A postponement to a later season is.

```bash
cat > /tmp/prerace/payloads/<race-id>-cancelled.json <<'JSON'
{
  "status": "cancelled",
  "statusNote": "Cancelled: <who announced it, on which date, and why, in one sentence>.",
  "dateProvisional": false,
  "editorialNotes": []
}
JSON
node /tmp/prerace/check.mjs words /tmp/prerace/payloads/<race-id>-cancelled.json
node scripts/update-race.js --id <race-id> --file /tmp/prerace/payloads/<race-id>-cancelled.json --dry-run   # then without --dry-run
```

Then the story, **with recipe W and a patch** (it works whether or not the race already has a `statusDetail`, and keeps an existing story's reactions and sources): `headline` ("Why there is no <Race> in <YEAR>"), `whatHappened`, `why`, `whatNext`, `addReaction`, `addSources` from at least two domains. Apply the cancellation payload first, so the helper sees a cancelled race.

`editorialNotes` is emptied because its notes promise updates that will not come. The page shows the banner and the story and drops the broadcast section by itself. Do not try to delete the race or its other fields. A cancelled race leaves the work-list.

### L — The start list is published

The promise on most pages is that rider notes will follow the official start list. A race page names riders in two places, and this routine may only write one of them:

- **`raceDetails.favorites`**: prose written for this race. This routine keeps it in step with the start list.
- **`topRiders`**: the ranked-rider table. For **road and cyclocross races, men and women, it is derived data**. `populate-race-riders.js` rebuilds it for every upcoming race from the riders' programmes in the rider tables (`lib/rider-utils.js`, `populateRaceRiders`: "upcoming → topRiders is rebuilt from the table"). A rider removed here comes back at the owner's next rider refresh, and a rider added here disappears. The durable way to keep a non-starter out is an entry in that rider's `raceProgram.excluded`, in files this routine may not touch (guardrail 3). So on those races `topRiders` is **never edited**; the difference is reported and the owner records it.
- **Races no rider table owns** (gravel, and the mixed relays: `topRidersOwner: none` in the race printout) are never rebuilt, so there a hand edit lasts and is allowed.

Scope: the riders **already named on the page**, not the whole peloton.

1. From the race printout, take every rider named in `raceDetails.favorites` and every entry of `topRiders` (shown as `id (name)`). Check each against the official start list.
2. **`favorites`, every race**: remove a named rider who is not on the start list (send the whole array for that key, without them; an empty array if nobody is left). Do not say why they are absent. A rider on the list who is one of the race's announced leaders may be named, by type and team only (rules, rule 4).
3. **`topRiders`, a race a table owns**: change nothing. Count the `topRiders` entries that are not on the start list and report, under "Needs a human" in Slack: `<race-id> — start list published — N programme riders are not on it: <Name>, <Name>`. Names only: no reason, no comment, nothing about form. With N = 0 there is nothing to report.
4. **`topRiders`, a race no table owns**: remove a listed rider who is not on the start list with `"removeTopRiders": ["<id>"]`. Add a rider only on a **mixed relay** (a road event), copying `id`, `name`, `team`, `ranking`, `nationality`, `nationalityCode`, `specialties` from the road rider tables (read-only). Never add a road-table rider to a **gravel** race: the number shown beside a name must be the ranking of the discipline being raced.
5. **The `future` note** (recipe N), so the page says what is true:
   - a race a table owns, N = 0: drop the `future` note and add `{ "kind": "general", "text": "The official start list was published by the organiser on <date> and the favourites notes follow it. The ranked-rider list on this page is built from riders' announced programmes. Late changes are still possible." }`
   - a race a table owns, N > 0: the promise is only half kept, so **replace** the `future` note with one that says what is still open: `{ "kind": "future", "text": "The official start list was published by the organiser on <date> and the favourites notes follow it. The ranked-rider list on this page is built from riders' announced programmes and has not yet been matched to the start list; it will be updated." }` The race then stays on the work-list, and each later check repeats steps 1 to 3 until N is 0.
   - a race no table owns: drop the `future` note and add a `general` note that the rider notes follow the official start list, with its publication date.

```bash
cat > /tmp/prerace/payloads/<race-id>-startlist.json <<'JSON'
{ "raceDetails": { "favorites": { "sprinters": [ "<the full array for this key, as it should now read>" ] } } }
JSON
node /tmp/prerace/check.mjs words /tmp/prerace/payloads/<race-id>-startlist.json
node scripts/update-race.js --id <race-id> --file /tmp/prerace/payloads/<race-id>-startlist.json
# only for a race no rider table owns, add to the payload:  "removeTopRiders": ["<rider-id>"]
```

The self-check fails any change to `topRiders` on a race a rider table owns.

### U — Undated races (`data/calendar-watchlist.json`)

This small file is edited directly (two-space JSON, trailing newline), or with these helpers.

```bash
# Checked, nothing new: bump lastChecked to the run date. Several ids at once is fine.
. /tmp/prerace/run.env
node -e '
const fs = require("fs"); const f = "data/calendar-watchlist.json"; const [runDate, ...ids] = process.argv.slice(1);
if (!/^\d{4}-\d{2}-\d{2}$/.test(runDate || "") || !ids.length) { console.error("usage: <RUN_DATE> <id> [<id> …] — start the block with . /tmp/prerace/run.env"); process.exit(1); }
const w = JSON.parse(fs.readFileSync(f, "utf8"));
for (const id of ids) if (!w.entries.some(e => e.id === id)) { console.error("no such watchlist entry: " + id); process.exit(1); }
for (const e of w.entries) if (ids.includes(e.id)) e.lastChecked = runDate;
fs.writeFileSync(f, JSON.stringify(w, null, 2) + "\n");
' "$RUN_DATE" <id> [<id> …]
```

Something new but not yet a confirmed date (dates floated, a venue named): also rewrite the entry's `known` and `missing` so the next check starts from the truth, and add the source (`{ "publisher", "url" }`, no title).

**A date is published** (organiser or federation **and** the UCI entry agree, step 2c with a scrape of the entry on this run): add the race, then delete the entry.

```bash
cat > /tmp/prerace/payloads/<race-id>-new.json <<'JSON'
{
  "id": "<the entry's id>", "name": "<the entry's name>",
  "raceDate": "<YYYY-MM-DD>", "endDate": "<YYYY-MM-DD, stage races only>",
  "gender": "<entry>", "discipline": "<entry>", "raceFormat": "<entry>", "category": "<entry>", "rating": <entry>,
  "location": "<Country>", "locationDetail": "<Town, Region>",
  "terrain": ["<from the published course; see below>"],
  "description": "<ONE evergreen sentence: what the race is and where. No year, no date, no rider.>",
  "raceDetails": { "lastFetched": "<RUN_DATE>T14:23:00.000Z", "spoilerSafe": true,
    "courseSummary": "<only what is confirmed for this edition, and a plain statement of what is not published yet>" },
  "editorialNotes": [
    { "kind": "general", "text": "Added to the calendar when its date was published: <who confirmed it, when>." },
    { "kind": "future", "text": "<what is not published yet (route, start list) and that the page will be updated>" },
    { "kind": "broadcast", "text": "Broadcast details for this edition have not yet been verified for this page, so no viewing links are shown. They will be added once coverage is confirmed." }
  ]
}
JSON
node /tmp/prerace/check.mjs words /tmp/prerace/payloads/<race-id>-new.json
node scripts/add-race.js --file /tmp/prerace/payloads/<race-id>-new.json --dry-run   # then without --dry-run
node -e '
const fs = require("fs"); const f = "data/calendar-watchlist.json"; const ids = process.argv.slice(1);
const w = JSON.parse(fs.readFileSync(f, "utf8")); w.entries = w.entries.filter(e => !ids.includes(e.id));
fs.writeFileSync(f, JSON.stringify(w, null, 2) + "\n");
' <race-id>
```

`add-race.js` sets `raceDay`, `platform` and `url` itself and inserts the race in date order. `lastFetched` carries the run date. `terrain` comes from the published course (enum in `lib/race-schema.js`); if the course is not published, use the single value the race's established venue justifies and say in the `future` note that the course is not announced. Leave `stages` out until the route is published (recipe R on a later run). A race whose date is today or earlier is never added: report it under "Needs a human".

**Confirmed off for the season**: delete the entry with the same helper and say so in Slack. It was never on the calendar, so there is nothing else to change.

## Phase 4 — Gates (hard stop), with the page rebuild they need

Run all four, in this order. The page gates read generated HTML, so the touched pages are rebuilt in 4c before them.

### 4a. Self-check: every string this run wrote

Set `RACE_IDS` to every race id you wrote to this run (stamps and new races included), space-separated, and run the checker written in Phase 0:

```bash
RACE_IDS="<id> <id> …" node /tmp/prerace/check.mjs
```

It compares the data files with the Phase 0 snapshot and, for each changed race:

- **prints every new string with its path**, then reads it for result language and relative-time phrases (and reads the decoded path of every new URL the same way);
- validates the structure the tests do not: weekday, stage dates inside the race window, `statusDetail` sources and quote count, a story that lost a source or a reaction, a new source with a `title`, the "Date provisional." note against the flag, broadcast URLs, registry entries that match no race;
- enforces the run date: every stamp carries `RUN_DATE`, and no race is written on or after a day it may start (listed date or `announcedDate`);
- after a **date change**: requires a `statusDetail` with a `uci.org` source dated today and an organiser-side source added on this run (or an `announcedDate` recorded earlier that equals the new date), a changed headline, and **no string left** that states the old date or says the date is open;
- refuses changes to protected fields, to an existing stage list, and to `topRiders` on a race a rider table owns;
- refuses a changed race that is not in `RACE_IDS`, and refuses any change at all when `RACE_IDS` is empty.

It also writes `/tmp/prerace/build.env` (read by 4c and Phase 5) and, when it passes, saves the checked files to `/tmp/prerace/after/` (read by a replay in Phase 5).

**Then read the printed strings yourself, each one, against the checklist in section 5 of `docs/race-content-rules.md`, before 4b.** This step is not optional and the exit code does not replace it. The checker is a word list and a set of shape checks. It cannot tell whether a fact is true, and it cannot see a result stated without one of its words ("crossed the line alone in Roubaix"). Passing it does not make a sentence safe; the rules do. If a printed string states or implies how a race of the live or the previous season finished, remove it even though the checker passed.

Reading a `FAIL`:

- **`result language "…"`**: rewrite the sentence so the word is gone, or drop the string. Do not argue with the gate, and do not swap in a synonym that says the same thing: if the sentence states how a race of the live or previous season finished, delete it. The list is strict on purpose and **stricter than the rules doc**: the rules allow dated history up to the season before last ("X won the 2023 and 2025 editions"), and this gate fails "won" all the same, because a word list cannot tell 2025 from 2026. In this routine such a sentence is rewritten without the word or left out. It also catches innocent uses, which are rewritten too: "the stage winner takes the first leader's jersey" → "whoever finishes first wears the first jersey of the race"; "back-to-back mountain stages" → "two mountain stages, one day after the other"; "the crown of the road" → "the raised centre of the road"; "the World Cup standings" → "the World Cup classification". Team and race names are ignored by the check.
- **`relative-time phrase`**: use "this edition", "the previous edition" or an absolute date ("ago", "this season", "last winter" and the like all fail).
- **`… in the URL path`**: the link's own address states a result. Use a different source or landing page.
- **`still states the old date` / `still says the date is open`**: recipe D1, step 3.
- **`new source … carries a title`, `source … was dropped`, `reaction lost entries`**: the story was not built with the recipe W helper. Rebuild it with the helper.
- **Anything structural** (weekday, stage window, protected field, `topRiders`, stray write, removed race, a stamp that is not the run date, a write on a start day): the write was wrong. Fix it with a corrected `update-race.js` payload if that is possible; if it is not (a stage list overwritten, a race removed), go straight to the revert below.

You may fix wording failures **once** through `update-race.js` and re-run 4a. If it still fails, revert. Any write after 4a has passed means 4a runs again: Phase 5 compares a fingerprint of the data files with the one the self-check took and refuses to commit if they differ.

### 4b. Regression suite

```bash
npm test          # must end with 0 fail; also runs the footage-review and broadcast-rights checks
```

### 4c. Rebuild exactly the pages this run changed

```bash
. /tmp/prerace/build.env
[ "$SELFCHECK" = OK ] || { echo "the self-check has not passed — do not build"; exit 1; }
for id in $PAGE_IDS; do
  if node -e 'const r=JSON.parse(require("fs").readFileSync("data/race-data.json","utf8")).races.find(r=>r.id===process.argv[1]);process.exit(r&&(r.stages||[]).length?0:1)' "$id"; then
    node generate-race-details.js --stages "$id"      # race page + every stage page
  else
    node generate-race-details.js --race "$id"        # race page only
  fi
done
[ "$REBUILD_INDEX" = 1 ] && node generate-page.js     # a date, status, broadcaster or stage count changed, or a race was added
echo "pages: ${PAGE_IDS:-none} · index: $REBUILD_INDEX"
```

A race that only got its `raceDetails.lastFetched` stamp is not in `PAGE_IDS`: the stamp is not printed anywhere, so there is nothing to rebuild. Never run `npm run build:all` here: the generators stamp the build date into every page, and a full build changes about a thousand files.

### 4d. Page gates

```bash
npm run test:smoke        # every race and stage page exists and renders its data
npm run test:site-links   # every internal link resolves, live season and archives
```

**Any failure in 4b or 4d, a structural failure in 4a that cannot be corrected, or a second failure of 4a: revert and stop.**

```bash
git checkout -- . && git clean -fd race-details      # cloud checkout only: this discards every uncommitted change in the tree
```

Then go to Phase 6 and post a failure line. **Commit nothing.** A reverted run loses its stamps too, so tomorrow's work-list brings the same races back.

## Phase 5 — Stage precisely, commit, push to `main`

The build commands ran in 4c, because the page gates need the pages. What is left is to stage **only** what this run changed. Do not `git add` a directory.

**First write the commit body**, to `/tmp/prerace/commit-body.txt`: one line per id in `MSG_IDS` (print it with `. /tmp/prerace/build.env; echo $MSG_IDS`; it is every changed race plus every watchlist entry this run touched), in the form `<id>: <kinds>`, where the kinds are the ones Phase 6 lists and a race that was only checked is `re-checked, no change`. No other lines, no rider names, never a result. The block below refuses to commit a body that is missing, still holds a `<` placeholder, lacks a line for an id, has a line for an id this commit does not change, or fails the word list.

```bash
git config user.name  "no-spoiler-cycling upkeep"
git config user.email "noreply@anthropic.com"
. /tmp/prerace/build.env                              # RUN_DATE, CHANGED_IDS, PAGE_IDS, REBUILD_INDEX, WATCHLIST_CHANGED, RIGHTS_CHANGED, WATCHLIST_IDS, MSG_IDS, SELFCHECK, DATA_SHA
BODY=/tmp/prerace/commit-body.txt

# Guard 0 — commit only what the self-check read. Any write after 4a means Phase 4 starts again.
[ "$SELFCHECK" = OK ] || { echo "ABORT: the self-check did not pass"; exit 1; }
NOW_SHA=$(node -e 'const c=require("crypto").createHash("sha256");for(const f of ["race-data.json","calendar-watchlist.json","broadcast-rights.json"])c.update(require("fs").readFileSync("data/"+f));console.log(c.digest("hex"))')
[ "$NOW_SHA" = "$DATA_SHA" ] || { echo "ABORT: data changed after the self-check — re-run Phase 4 from 4a"; exit 1; }

# race-data.json only when a RACE changed: update-race.js rewrites the file's lastUpdated line on every call,
# so a run that changed no race would otherwise commit a one-line diff.
[ -n "$CHANGED_IDS" ]        && git add data/race-data.json
[ "$WATCHLIST_CHANGED" = 1 ] && git add data/calendar-watchlist.json
[ "$RIGHTS_CHANGED" = 1 ]    && git add data/broadcast-rights.json      # only when a verified carrier was recorded
[ "$REBUILD_INDEX" = 1 ]     && git add index.html
for id in $PAGE_IDS; do
  git add "race-details/$id.html"
  for f in race-details/$id-stage-*.html; do [ -e "$f" ] && git add "$f"; done   # no stage pages → the glob stays literal → skipped
done

# Guard 1 — path allowlist. Every staged path must be one of these; anything else (lib/, scripts/,
# .github/, package.json, rider files, results, an archive) means something went wrong. Abort.
BAD=$(git diff --cached --name-only | grep -vE '^(data/race-data\.json|data/calendar-watchlist\.json|data/broadcast-rights\.json|index\.html|race-details/[^/]+\.html)$' || true)
if [ -n "$BAD" ]; then echo "ABORT: staged path outside the upkeep allowlist:"; echo "$BAD"; git reset; exit 1; fi

# Guard 2 — every staged page belongs to a race this run changed.
for f in $(git diff --cached --name-only | grep '^race-details/' || true); do
  ok=0; for id in $PAGE_IDS; do case "$f" in "race-details/$id.html"|race-details/$id-stage-*.html) ok=1;; esac; done
  [ "$ok" = 1 ] || { echo "ABORT: $f is not a page of a changed race"; git reset; exit 1; }
done

# Guard 3 — churn. Eight races with their stage pages, the index and three data files stay well under 250.
# More means a wholesale add swept in day-granular build churn (`git add race-details` ≈ 550, `git add .` ≈ 1000+).
N=$(git diff --cached --name-only | wc -l | tr -d ' ')
echo "staged ($N):"; git diff --cached --name-only
if [ "$N" -gt 250 ]; then echo "ABORT: staging too broad ($N) — investigate"; git reset; exit 1; fi

# Guard 4 — the data diff itself. A stamp is 2 lines, a Grand Tour stage list about 1500.
L=$(git diff --cached --numstat -- data/race-data.json | awk '{print $1+$2}')
if [ "${L:-0}" -gt 4000 ]; then echo "ABORT: data/race-data.json diff is $L lines — not a targeted update"; git reset; exit 1; fi

# Guard 5 — did anything get staged? Work was due; nothing staged means every item failed or was skipped. Report it.
if [ "$N" -eq 0 ]; then echo "NOTHING_STAGED — report 0 updated in Slack and say why"; exit 0; fi

# Guard 6 — the commit message is built from the run, never from a template.
[ -s "$BODY" ] || { echo "ABORT: write $BODY first — one line per id: <id>: <kinds>"; git reset; exit 1; }
if grep -q '<' "$BODY"; then echo "ABORT: the commit body still holds a placeholder (<)"; git reset; exit 1; fi
for id in $MSG_IDS; do grep -q "^$id: ." "$BODY" || { echo "ABORT: the commit body has no line for $id"; git reset; exit 1; }; done
while IFS=: read -r id _; do
  [ -n "$id" ] || continue
  ok=0; for m in $MSG_IDS; do [ "$m" = "$id" ] && ok=1; done
  [ "$ok" = 1 ] || { echo "ABORT: the commit body has a line for \"$id\", which this commit does not change"; git reset; exit 1; }
done < "$BODY"
node /tmp/prerace/check.mjs text "$BODY" || { echo "ABORT: result language in the commit body"; git reset; exit 1; }
{ echo "upkeep: daily pre-race update ($MSG_IDS)"; echo; echo "Auto-generated by the daily pre-race upkeep routine."; cat "$BODY"; } > /tmp/prerace/commit-msg.txt

git commit -F /tmp/prerace/commit-msg.txt
git push origin main || echo "PUSH_FAILED — read the two cases below"
```

- A day on which every race was checked and nothing had changed still commits: `data/race-data.json` with the stamps, and nothing else. That is expected. It is what stops the same races being researched again tomorrow. A Monday on which only undated entries were checked commits `data/calendar-watchlist.json` alone, named by its entry ids.
- If `git push` fails for auth reasons, do **not** retry with other credentials. Report it and stop.
- Leftover unstaged build churn is fine; the cloud checkout is discarded after the run.

**If `git push` is rejected because `main` moved** (the other routines and the owner push to it too). A rebase cannot work here: every `update-race.js` call rewrites the `lastUpdated` line at the top of `data/race-data.json`, so any upstream change to that file is a guaranteed conflict. Instead, start again from the new `main` and put this run's checked changes back, **once**:

```bash
# Cloud checkout only (this discards the local commit and every uncommitted change). In a local run: stop and tell the owner.
git fetch origin main && git reset --hard origin/main && git clean -fd race-details
node /tmp/prerace/check.mjs replay       # exit 1 → revert (Phase 4) and stop
```

`replay` re-applies, through `scripts/update-race.js` and `scripts/add-race.js`, the saved after-state of each race this run changed, but **only where the new `main` still holds that race exactly as the Phase 0 snapshot did**. A race (or one of the two small data files) that `main` changed meanwhile is left as `main` has it and named in a `REPLAY_SKIPPED` line: list it in Slack under "Skipped" with the reason `main changed this race during the run`; it stays due. The command resets the snapshot to the new `main` and prints the `RACE_IDS` to use. Then run **Phase 4 again from 4a** (with that `RACE_IDS`), remove the commit-body lines of skipped ids, and run the Phase 5 block again. If that push is rejected too, stop: report "push rejected twice, nothing published" in Slack. Never force-push, and never replay a second time.

## Phase 6 — Slack cost report (always, and never a result)

Generate the cost breakdown from the ledger and post it to Slack channel **`C0BBV37T43H`** (`#no-spoiler-cycling`) with `slack_send_message`.

`scripts/cost-ledger.js report` takes `--ledger`, `--stages N`, `--stage-ids a,b,c`, `--label`, `--model`, `--date`, plus `--claude-in` / `--claude-out` / `--json`. Here `--stages` is the number of races **checked** this run (researched and stamped, changed or not) and `--stage-ids` their ids:

```bash
. /tmp/prerace/run.env
. /tmp/prerace/build.env 2>/dev/null
IDS="$(echo $MSG_IDS | xargs | tr ' ' ',')"           # every changed race plus every watchlist entry touched
node scripts/cost-ledger.js report \
  --stages <N checked> --stage-ids "$IDS" \
  --label "daily pre-race upkeep" \
  --model claude-sonnet-5 --ledger /tmp/nsc-cost.jsonl --date "$RUN_DATE" > /tmp/prerace/slack.txt
cat /tmp/prerace/slack.txt
```

`--label` keeps this header apart from "daily results" and "daily calendar-footage" in the same channel. `--model` must match the model in the trigger config. `--date` is the run date, never the wall clock. The Claude figure is the script's heuristic and errs high; a check that finds nothing new costs far less than the per-item figure it assumes.

**The script's second line is worded for the results routine.** Edit `/tmp/prerace/slack.txt` with exactly one change to what the script wrote: replace the words `Items published/refreshed` with `Races checked`. On a 0-item day that line already reads `_none — nothing due in the window_`; keep it. Then append these lines, leaving out any that are empty:

```
• *Updated:* <race-id> — <kinds> · <race-id> — <kinds>
• *No change:* <race-id>, <race-id>
• *Skipped:* <race-id> — <generic reason>
• *Not reached:* +<K> due, next run
• *Needs a human:* <race-id> — <what>
```

- `<kinds>` comes from this list and nothing else: `route`, `stages (N)`, `course summary`, `start list (favourites)`, `broadcasters (US, UK)`, `date change → <YYYY-MM-DD>`, `date confirmed`, `date now provisional`, `date announced, UCI calendar unchanged`, `date story updated`, `cancelled`, `added to the calendar (<YYYY-MM-DD>)`, `removed from the watchlist`.
- "No change" is every race that was checked and only stamped. "Skipped" is a race whose check could not be completed, with a generic reason: `research call failed` (the API was failing; not stamped), `official page unreachable` (one page could not be read; stamped), `sources disagreed`, `bar not met`, `main changed this race during the run`.
- "Needs a human" carries, **on every run**, each entry of the work-list's `problems[]` (this is where "the organiser has announced `<date>`, the calendar … still shows `<date>`" repeats until the two agree), and anything a recipe told you to report: `organiser announced <date>, UCI calendar still shows <date>` on the run that records it; `start list published — N programme riders are not on it: <Name>, <Name>`; a published route that differs from an existing stage list; a date change on a race with stages; rider programme pages that still show an old date; an API that was failing, with its status.

🚫 **Never a result.** No winner, podium, position, time, gap, jersey or narrative, of this season or any earlier one. **Rider names appear in one place only**: the start-list line under "Needs a human", as a plain list of names with no reason and no comment. Nowhere else, and nothing about who is on a start list. If you are unsure whether a word gives something away, leave it out.

Before posting, run the word list over the finished message, and reword until it passes:

```bash
node /tmp/prerace/check.mjs text /tmp/prerace/slack.txt
```

Always post, even on a 0-item day: a silent run is itself a failure signal. On failure post one line instead: `⚠️ daily pre-race upkeep failed: <one-line reason>`.

## Idempotency & cadence

- **The work-list is recomputed from the data on every run**, and the data carries the memory: `raceDetails.lastFetched` for an upcoming race, `statusDetail.lastChecked` for a date story, `lastChecked` in the watchlist for an undated race. A second run on the same day finds those races not due and moves on to whatever was dropped by `MAX_PER_RUN`.
- **One date per run.** `RUN_DATE` is fixed in Phase 0 and is the work-list's "today", every stamp and the report date. A run that crosses midnight UTC still stamps the day it started.
- **A run that fails before its commit leaves no trace**: no stamps, so the same queue comes back tomorrow. A run that fails after the commit but before Slack has still published; the next run's report will show those races as not due.
- **Cadence per upcoming race**: first check when it enters the 10-day window, then every third day, then once more on the eve of the start. Four checks at most. Never on or after a day the race may start.
- **Cadence per date story**: every third day while the race is within 120 days. Once the date is settled (`dateProvisional` is false) the recipe W helper records `settledOn` and counts the checks after it in `checksSinceSettled`; after **two** the work-list retires the race from the watch list (`counts.watchRetired`). The story stays on the page. A story that is put in doubt again (D2) starts over.
- **Per undated race**: Mondays, moved to the front of the queue once unchecked for 14 days.
- **A gap that closes drops out by itself**: stages added, all four regions listed, the `future` note dropped. A race with no gap left is not listed at all. A `broadcast-partial` race whose missing regions cannot be verified stays listed until it starts; each check spends one broadcast query on it.
- **Missed days heal**: nothing is keyed to "yesterday". After an outage the next run simply finds more races due and works through them in queue order, eight a day.
- **Capacity.** A simulation of every day from 1 January to 31 October of the 2027 calendar, stamping whatever was queued: at `--max 8` every one of the 342 races with a gap was checked on its eve and none was missed (317 got all four checks); work was dropped on 58 of 304 days, at most 12 on one day, all of it picked up by the cadence. At `--max 5` five races missed their eve check and one was never checked. Expect 0 to 3 races a day in the off-season and early January, about 5 a day on average from mid-January to October, and the full 8 in the busiest weeks. If "Not reached" grows week over week, raise `--max` in Phase 0 and `MAX_PER_RUN` together.
- The work-list also prints `problems[]`: a watchlist entry already on the calendar, a `dateProvisional` race with no story, a provisional date that has passed, a `raceDate` that is not a real date, a stamp that lies in the future (ignored, the race counts as never checked), an announced date that differs from the listed one. It does not fix them. They go to Slack under "Needs a human".

## Cost expectations per run

| | Calls | List price |
|---|---|---|
| Live key checks | 1 Perplexity + 1 Firecrawl | ~$0.006 |
| One race, nothing new | 1–2 Perplexity, 0–1 Firecrawl | ~$0.01 |
| One race, something to write | up to 3 Perplexity + 3 Firecrawl | ~$0.02 |
| API total, full 8-race day | at most 25 Perplexity + 25 Firecrawl | under $0.20 |
| Claude, 0-item day (script heuristic) | ~40k tokens in | ~$0.12 |
| Claude, 2-race day (script heuristic) | ~280k in / ~30k out | ~$1.29 |
| Claude, 5-race day (script heuristic) | ~640k in / ~75k out | ~$3.05 |
| Claude, full 8-race day (script heuristic) | ~1,000k in / ~120k out | ~$4.80 |

**What to expect: about $1 to $3 a run, roughly $40 to $90 a month.** API spend is negligible; Claude tokens are the cost. These figures are the dry run's, and they are a ceiling estimate rather than a measurement: no full run has been metered yet. The dry run processed two races for about $0.012 of API calls and a heuristic Claude figure of $1.29. The heuristic in `scripts/cost-ledger.js` (40k tokens in for the run, then 120k in and 15k out per race) was sized for writing results pages, and a pre-race check that ends after one query uses a fraction of that. The season simulation queues 5.1 races a day on average at `--max 8`, which the heuristic prices at about $3.10 a day, or about $95 a month, as the upper bound; the lower end of the range assumes most checks find nothing new. Every run also reads this runbook and the rules doc before it starts (about 142 KB, roughly 37,000 tokens, up from 21,000 before the dry-run fixes; 28 KB of it is the checker block, which can be skipped when reading), which the 40k base only just covers. The script has no rate entry for `claude-sonnet-5` and falls back to its `claude-sonnet-4-6` rates ($3 / $15 per million tokens). Authoritative spend is at console.anthropic.com/settings/usage: compare the first week's real figure with the Slack estimates and correct this section.

## What this routine must never do

- Write, imply or quote the outcome of any race of the live season or the previous season, in any field, a commit message or Slack.
- Research a race on a day it may start (the listed date or an announced date), or search for results, reports, standings or highlights at all, or open a results or standings tab.
- Hand-edit `data/race-data.json`, or write it by any path other than `scripts/update-race.js` and `scripts/add-race.js`.
- Replace or edit an existing `stages[]`, or touch a footage field (`platform`, `url`, stage `url` / `platform` / `review`, `spoilerSafe`).
- Edit `topRiders` on a road or cyclocross race.
- Change a race's `id`, `name`, `gender`, `discipline`, `raceFormat`, `category`, `rating` or `prestige`, or delete a race.
- Change `raceDate` on one source, because a race database shows a different date, or because the organiser has announced a date the UCI calendar does not show yet (that is `announcedDate` and a "Needs a human" line).
- Leave the old date, or wording that the date is open, anywhere on a page whose date it changed.
- Write a whole new `statusDetail` over an existing story, drop one of its sources or reactions, or give a new source a `title`.
- Add stages from anything but the organiser's official publication, or with a date outside the race window.
- List a broadcaster because its own event page exists, link a previous edition's event page, or record an unverified carrier in `data/broadcast-rights.json`.
- Name a rider who has not been announced for the race, or describe any rider by results.
- Drop a `future` note that is still true, or keep one that is not.
- Stamp a race as checked when the API was failing, or with any date but the run date.
- Touch results JSON, `lib/`, `scripts/`, the generators, `.github/`, `package.json`, rider files, `data/seasons/` or any `<year>/` archive.
- Run `npm run build:all` and commit its output, or `git add` a directory.
- Commit when any gate in Phase 4 failed, commit a message with a placeholder in it, force-push, replay twice, or retry a failed push with other credentials.
- Create, edit or run a cloud trigger, or change its own runbook or prompt.
- Stay silent: every run ends with a Slack post.
