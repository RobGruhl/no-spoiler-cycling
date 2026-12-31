#!/usr/bin/env node

/**
 * The daily pre-race upkeep routine's single entry point (runbook:
 * docs/daily-prerace-routine.md). One subcommand per phase:
 *
 *   preflight [--today YYYY-MM-DD] [--max N] [--window N]
 *       Fixes the run date, checks keys / clean tree / no local commits / push
 *       access, snapshots the data files, builds the work-list, re-checks every
 *       cited UCI calendar entry (free), and — only when something will be
 *       written or researched — checks that main passes its gates and that both
 *       API keys work. Prints the queue with the exact next commands.
 *   search <id> <topic> [--domain d] [--recency day|week|month|year] [--extra "words"]
 *       One Perplexity query built from a fixed template (topic: route | start-list |
 *       broadcast | course | date | undated). Bounded output.
 *   scrape <id> <url> [--grep "a|b"] [--from N] [--lines N]
 *       Reads one page through Firecrawl, SAVES it in the run folder (facts are
 *       checked against saved pages), prints a bounded excerpt. Re-reading a saved
 *       page costs nothing.
 *   uci --find "<text>" [--discipline ROA|CRO|GRA]
 *       Lists entries of the free UCI calendar feed by name. (The date comparison
 *       itself is mechanical: preflight does it for every race whose date story
 *       cites its entry. An entry the agent picks is never compared by the script.)
 *   apply
 *       Transactional. Validates every facts file in <run>/facts/, derives the
 *       complete after-state with lib/prerace-core.js, writes data/race-data.json
 *       through scripts/update-race.js only, verifies data-after === expected,
 *       rebuilds exactly the changed pages, runs the gates, and on any failure
 *       reverts everything and exits non-zero. It never overwrites a change in the
 *       checkout that is not its own.
 *   publish
 *       Stages only the paths apply recorded (an allowlist, each file hashed),
 *       builds the commit message itself, commits as "no-spoiler-cycling upkeep",
 *       pushes; when the push is rejected because main moved it resets to
 *       origin/main and applies the same facts again, once.
 *   report [--fail <code>]
 *       Prints the complete Slack message (cost block + fixed-format lines). The
 *       agent posts it verbatim and types nothing itself.
 *   flags [--all] [--urls]
 *   flags --close <flag-id>… --as done|wrong   |   flags --close --race <race-id> --as done|wrong
 *       The hand-off queue in data/prerace-flags.json. Closing is for the owner's
 *       manual session, never for the routine. "done": dealt with. "wrong": the
 *       report was wrong; the same finding from the same source is not raised again.
 *
 * The agent submits ATOMS only (dates, numbers, enum values, registry ids,
 * addresses of pages this script saved). No atom is free text. Every published,
 * committed or posted string is composed here from the fixed templates in
 * lib/prerace-core.js.
 *
 * Environment: PRERACE_DIR (run folder, default /tmp/prerace; it also holds the
 * run's cost ledger, cost.jsonl), RUN_DATE (default: UTC today). Tests and
 * offline rehearsals only: PRERACE_OFFLINE=1 with PRERACE_FIXTURES (a folder
 * holding pages.json, search.json and uci-<DISC>.json) replaces every network
 * call, and PRERACE_CLOCK (YYYY-MM-DD) stands in for the real UTC day; such a
 * run is published only to a local origin and only with the variable still set.
 *
 * Exit codes: 0 done — also for a research outcome that is not a failure
 * (SCRAPE_PAGE_UNREACHABLE, RESEARCH_HALTED, UCI_FEED_UNAVAILABLE: read the NEXT
 * line) · 1 the run failed (`FAIL <code>`; the code is recorded and `report`
 * prints the failure line) · 2 usage, a refused request, or invalid facts
 * (nothing written; correct and retry).
 */

import fs from 'fs';
import path from 'path';
import crypto from 'crypto';
import { spawnSync } from 'child_process';
import { fileURLToPath } from 'url';
import 'dotenv/config';

import * as core from '../lib/prerace-core.js';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const RUN = path.resolve(process.env.PRERACE_DIR || '/tmp/prerace');
// The ledger lives in the run folder: this run's calls only, and nothing another routine or rehearsal
// writes can be mistaken for them (a scrape's API status is read back from it).
const LEDGER = path.join(RUN, 'cost.jsonl');
const OFFLINE = process.env.PRERACE_OFFLINE === '1';
const FIXTURES = process.env.PRERACE_FIXTURES || '';
process.env.NSC_COST_LEDGER = LEDGER;            // read by lib/cost-ledger.js when the wrappers are called

const WRITTEN_FILES = ['race-data.json', 'calendar-watchlist.json', 'prerace-flags.json'];   // what apply may change
const READ_FILES = ['broadcast-rights.json'];                                                // snapshotted, never written
const GATES = [['npm', ['test']], ['npm', ['run', 'test:smoke']], ['npm', ['run', 'test:site-links']]];
const AUTHOR = ['-c', 'user.name=no-spoiler-cycling upkeep', '-c', 'user.email=noreply@anthropic.com'];
const SEARCH_BUDGET = 3, SCRAPE_BUDGET = 5;       // per race, per run
const EMPTY_FLAGS = { $comment: '', flags: [] };
const CANARY = 'https://example.com/';            // a page that always answers: tells "one page" from "the service"
// Everything this script ever puts into a run folder. preflight deletes a folder only when it holds nothing else.
const RUN_ENTRY = /^(run\.json|before|facts|pages|payloads|calls\.jsonl|cost\.jsonl|worklist\.json|uci\.json|uci-[A-Z]{3}\.json|applied\.json|applying\.json|published\.json|failure\.json|halted\.json|slack\.txt|commit-msg\.txt|offline-attempts\.json)$/;
const RUN_MARKERS = ['run.json', 'applied.json', 'applying.json', 'published.json', 'failure.json', 'halted.json', 'slack.txt'];

const TOPICS = {
  route: (n, y) => `${n} ${y} official route stages announced`,
  'start-list': (n, y) => `${n} ${y} official start list teams riders confirmed`,
  broadcast: (n, y) => `${n} ${y} TV broadcast live stream United States Canada UK Australia`,
  course: (n, y) => `${n} ${y} official course route map distance`,
  date: (n, y) => `${n} ${y} date change organiser statement`,
  undated: (n, y) => `${n} ${y} dates announced UCI calendar`,
};
// What to open after a search, by question. The last sentence is the same for every question.
const OPEN_NEXT = {
  route: "Open the organiser's route or stages page, and one page of another site that reports the same route.",
  'start-list': "Open the organiser's start-list page (or its page on a timing site).",
  broadcast: "Open the organiser's where-to-watch page, a day listing or a publication's TV guide — with --grep \"<region>|<broadcaster>\": a guide page carries more than the listing.",
  course: "Open the organiser's course page.",
  date: 'Open a statement by the organiser, the UCI or a federation, or a news page about the date.',
  undated: 'Open the federation, organiser or UCI calendar page that gives the day.',
};
// Never searched for, never opened: how a race finished. These lists only catch the obvious; the rule
// in the runbook is wider. Nothing read this way can be published (the agent types no text).
const QUERY_REFUSED = /\b(results?|winners?|won|wins?|victory|victories|champions?|defending|defended|title|reports?|standings|rankings?|highlights?|podium|recap|classification|gc|jersey|previous|last (?:year|edition)|top (?:ten|three|five|10|3|5)|resultats?|vainqueurs?|remporte|classement|resultados?|ganador(?:es)?|gano|clasificacion|risultati|vincitor[ei]|vinse|classifica|uitslag(?:en)?|winnaars?|verslag|ergebnisse?|sieger|siegte)\b/i;
const RESULTS_URL = /(\/|[?&=#-])(results?|resultats?|resultados?|risultati|uitslag(en)?|ergebnisse|standings|rankings?|classifications?|classements?|clasificacion(es)?|classifiche|palmares|winners?|vainqueurs?|ganadores|podium|livestats|highlights?|recaps?|race-reports?|roll-of-honou?r|history)(\/|[?&=#.-]|$)|(\/|[?&=#])(live|live-?(blog|report|ticker|text|updates?|coverage|results?))(\/|[?&=#.]|$)/i;
// Race databases show the previous edition's outcome beside everything else; only their start-list pages are opened.
const DATABASE_DOMAINS = new Set(['procyclingstats.com', 'firstcycling.com', 'cqranking.com', 'cyclingflash.com', 'the-sports.org', 'worldcyclingstats.com']);

// ------------------------------------------------------------------------------------------------
// Small I/O helpers
// ------------------------------------------------------------------------------------------------

const dataPath = f => path.join(ROOT, 'data', f);
const runPath = (...segs) => path.join(RUN, ...segs);
const readJson = p => JSON.parse(fs.readFileSync(p, 'utf8'));
const readJsonOr = (p, fallback) => { try { return readJson(p); } catch { return fallback; } };
const writeJson = (p, v) => fs.writeFileSync(p, JSON.stringify(v, null, 2) + '\n');
const sha256 = p => (fs.existsSync(p) ? crypto.createHash('sha256').update(fs.readFileSync(p)).digest('hex') : null);
const shaText = t => crypto.createHash('sha256').update(t).digest('hex');
const urlHash = u => shaText(u).slice(0, 16);
const say = (...a) => console.log(...a);
const childEnv = () => { const e = { ...process.env }; delete e.NSC_SEASON; delete e.NSC_ARCHIVE_WRITE; return e; };
const sh = (cmd, args, opts = {}) => {
  const r = spawnSync(cmd, args, { cwd: ROOT, encoding: 'utf8', env: childEnv(), maxBuffer: 64 * 1024 * 1024, ...opts });
  return { status: r.status === null ? 1 : r.status, stdout: r.stdout || '', stderr: r.stderr || '' };
};
const git = (...args) => sh('git', args);
const tail = (text, n = 25) => text.trim().split('\n').slice(-n).join('\n');

class Fail extends Error { constructor(code, message) { super(message); this.code = code; } }
class Refuse extends Error {}

function argsOf(argv, valueFlags = [], boolFlags = []) {
  const out = { _: [] };
  for (let i = 0; i < argv.length; i++) {
    const a = argv[i];
    if (valueFlags.includes(a)) { const v = argv[++i]; if (v === undefined) throw new Refuse(`${a} needs a value`); out[a.slice(2)] = v; }
    else if (boolFlags.includes(a)) out[a.slice(2)] = true;
    else if (a.startsWith('--')) throw new Refuse(`unknown option ${a}`);
    else out._.push(a);
  }
  return out;
}

const STOP = 'NEXT: node scripts/prerace-apply.js report   (then STOP)';
function loadRun() {
  const run = readJsonOr(runPath('run.json'), null);
  if (!run || !core.isDay(run.runDate)) throw new Fail('no-run', `no run in ${RUN} — start with: node scripts/prerace-apply.js preflight`);
  // A failed run is over: no command may carry on past a recorded failure.
  const failure = readJsonOr(runPath('failure.json'), null);
  if (failure) throw new Refuse(`this run has failed (${String(failure.code).slice(0, 40)}) — nothing more may be researched, applied or published. ${STOP}`);
  if (run.preflight !== 'ok') throw new Refuse(`preflight did not pass for this run — nothing may be researched or applied. ${STOP}`);
  return run;
}
/**
 * The day that decides whether a race may have started: the run date, or the real UTC day when the run
 * has outlived it (a run that crosses midnight must not research a race on its start day). Offline, the
 * real day is PRERACE_CLOCK when given and the run date otherwise: fixtures have no "now".
 */
function clockOf(run) {
  const real = OFFLINE ? (core.isDay(process.env.PRERACE_CLOCK || '') ? process.env.PRERACE_CLOCK : run.runDate) : new Date().toISOString().slice(0, 10);
  return real > run.runDate ? real : run.runDate;
}
const loadWorklist = () => readJson(runPath('worklist.json'));
const appendCall = row => fs.appendFileSync(runPath('calls.jsonl'), JSON.stringify(row) + '\n');
const readCalls = () => { try { return fs.readFileSync(runPath('calls.jsonl'), 'utf8').split('\n').filter(Boolean).map(l => JSON.parse(l)); } catch { return []; } };
const ledgerRows = provider => { try { return fs.readFileSync(LEDGER, 'utf8').split('\n').filter(Boolean).map(l => { try { return JSON.parse(l); } catch { return {}; } }).filter(r => r.provider === provider); } catch { return []; } };
const fixture = name => readJsonOr(path.join(FIXTURES, name), null);

/** Run an async function with the wrappers' console chatter switched off. */
async function quiet(fn) {
  const { log, error, warn } = console;
  console.log = console.error = console.warn = () => {};
  try { return await fn(); } finally { Object.assign(console, { log, error, warn }); }
}

function loadData(dir) {
  return {
    raceData: readJson(path.join(dir, 'race-data.json')),
    watchlist: readJsonOr(path.join(dir, 'calendar-watchlist.json'), { entries: [] }),
    rights: readJsonOr(path.join(dir, 'broadcast-rights.json'), { entries: [] }),
    flagsFile: fs.existsSync(path.join(dir, 'prerace-flags.json')) ? readJson(path.join(dir, 'prerace-flags.json')) : EMPTY_FLAGS,
  };
}
/** Every race and watchlist id of a data set: the only ids a commit message or a report may print. */
const idsOf = data => new Set([...data.raceData.races.map(r => r.id), ...data.watchlist.entries.map(e => e && e.id)].filter(core.isId));

// ------------------------------------------------------------------------------------------------
// preflight
// ------------------------------------------------------------------------------------------------

function treeProblems() {
  const tracked = git('status', '--porcelain', '--untracked-files=no').stdout.trim();
  const ours = git('status', '--porcelain', '--untracked-files=all', '--', 'data', 'index.html', 'race-details').stdout.trim();
  return [tracked, ours].filter(Boolean).join('\n');
}

function snapshot() {
  fs.mkdirSync(runPath('before'), { recursive: true });
  for (const f of [...WRITTEN_FILES, ...READ_FILES]) {
    if (fs.existsSync(dataPath(f))) fs.copyFileSync(dataPath(f), runPath('before', f));
    else fs.rmSync(runPath('before', f), { force: true });
  }
}

/** Why the feed did not answer: a status number and codes only, for the run log (never the Slack report). */
const feedMisses = new Map();
const codeOnly = s => (/^[\w-]{1,40}$/.test(String(s || '')) ? String(s) : '');

/** The same feed through Firecrawl, for a checkout whose network does not reach www.uci.org (one scrape, in the ledger). */
async function feedByScrape(url) {
  try {
    const { scrapeContent } = await import('../lib/firecrawl-utils.js');
    const r = await quiet(() => scrapeContent(url, { formats: ['rawHtml'] }));
    const raw = String((r && r.rawHtml) || '');
    return JSON.parse(raw.slice(raw.indexOf('{'), raw.lastIndexOf('}') + 1));
  } catch { return null; }
}

async function fetchFeed(discipline) {
  const cached = runPath(`uci-${discipline}.json`);
  if (fs.existsSync(cached)) return readJsonOr(cached, null);
  let feed = null;
  if (OFFLINE) feed = fixture(`uci-${discipline}.json`);
  else {
    const url = `https://www.uci.org/api/calendar/upcoming?discipline=${discipline}`;
    try {
      const res = await fetch(url, { headers: { 'User-Agent': 'Mozilla/5.0', Accept: 'application/json' }, signal: AbortSignal.timeout(25000) });
      if (res.ok) feed = await res.json();
      else feedMisses.set(discipline, ['HTTP', res.status, codeOnly(res.headers.get('x-deny-reason')), codeOnly(res.headers.get('server'))].filter(Boolean).join(' '));
    } catch (e) { feed = null; feedMisses.set(discipline, ['no answer', codeOnly(e.name), codeOnly(e.cause && e.cause.code)].filter(Boolean).join(' ')); }
    if (!feed || !Array.isArray(feed.items)) {
      feed = await feedByScrape(url);
      feedMisses.set(discipline, `${feedMisses.get(discipline) || 'no list'}, ${feed && Array.isArray(feed.items) ? 'read through Firecrawl instead' : 'and not through Firecrawl either'}`);
    }
  }
  if (!feed || !Array.isArray(feed.items)) return null;
  fs.writeFileSync(cached, JSON.stringify(feed));
  return feed;
}

/** Compare one race with the UCI entry its date story cites. → { status, url, start, end } */
async function uciCheck(race, url) {
  const discipline = url.split('/')[5];
  const feed = await fetchFeed(discipline);
  if (!feed) return { status: 'unavailable', url, start: null, end: null };
  const entries = core.uciEntries(feed), entry = entries.find(e => e.url === url);
  if (!entry) {
    // The feed lists what is still to come. An entry that is not there, although later races are, has gone.
    const horizon = entries.map(e => e.start).filter(Boolean).sort().pop() || '';
    return { status: race.raceDate > horizon ? 'beyond-feed' : 'missing', url, start: null, end: null };
  }
  return { status: core.compareUci(race, entry), url, start: entry.start, end: entry.end };
}

/** The comparison for every race whose date story cites its entry: no flag stops it, only the start day does. */
async function uciSweep(run, races, flags) {
  const out = {}, today = clockOf(run);
  for (const race of races) {
    if (race.status === 'cancelled') continue;
    const url = core.uciUrlOf(race), first = core.firstStartOf(race, flags);
    if (!url || !first || first <= today) continue;
    out[race.id] = await uciCheck(race, url);
  }
  writeJson(runPath('uci.json'), out);
  return out;
}

function runGates() {
  for (const [cmd, args] of GATES) {
    const r = sh(cmd, args);
    if (r.status !== 0) return { gate: [cmd, ...args].join(' '), output: tail(r.stdout + '\n' + r.stderr) };
  }
  return null;
}

/** One Firecrawl scrape. → { api (HTTP status of the API call, null: no answer), statusCode (the page's), markdown, finalUrl } */
async function fetchPage(url) {
  if (OFFLINE) {
    const pages = fixture('pages.json') || {};
    const f = pages[url] || (url === CANARY ? { markdown: 'Example Domain' } : { statusCode: 404 });
    return { api: 'api' in f ? f.api : 200, statusCode: f.statusCode ?? (f.markdown ? 200 : null), markdown: String(f.markdown || ''), finalUrl: f.finalUrl || null };
  }
  const before = ledgerRows('firecrawl').length;
  const { scrapeContent } = await import('../lib/firecrawl-utils.js');
  const r = await quiet(() => scrapeContent(url, { formats: ['markdown'] }));
  const rows = ledgerRows('firecrawl'), meta = (r && r.metadata) || {};
  return { api: rows.length > before ? rows[rows.length - 1].status ?? null : null, statusCode: meta.statusCode ?? null, markdown: r ? String(r.markdown || r.content || '') : '', finalUrl: typeof meta.url === 'string' ? meta.url : null };
}
const classify = p => core.classifyScrape({ api: p.api, statusCode: p.statusCode, hasText: !!p.markdown.trim() });

/** One search. Offline: fixtures, where an entry may carry `failFirst: N` (its first N calls answer with an error). */
async function runSearch(id, topic, query, opts) {
  if (!OFFLINE) { const { perplexitySearch } = await import('../lib/perplexity-utils.js'); return quiet(() => perplexitySearch(query, opts)); }
  const f = fixture('search.json') || { results: [] }, hit = (f.byQuery && f.byQuery[`${id}:${topic}`]) || f;
  const file = runPath('offline-attempts.json'), tries = readJsonOr(file, {}), n = (tries[`${id}:${topic}`] || 0) + 1;
  tries[`${id}:${topic}`] = n; writeJson(file, tries);
  return hit.failFirst >= n ? { error: 'fixture error', results: [] } : hit;
}

async function liveKeyChecks() {
  if (OFFLINE) return;
  const { perplexitySearch } = await import('../lib/perplexity-utils.js');
  const probe = () => quiet(() => perplexitySearch('professional cycling race calendar', { maxResults: 1 }));
  let p = await probe();
  if (p.error || !(p.results || []).length) p = await probe();     // one error is not yet a failing service
  if (p.error || !(p.results || []).length) throw new Fail('perplexity-key', 'the Perplexity test query failed twice');
  const page = await fetchPage(CANARY);
  if (classify(page) !== 'ok') throw new Fail('firecrawl-key', `the Firecrawl test scrape failed (API status ${page.api ?? 'none'})`);
}

const clip = (s, n) => { const t = String(s || '').replace(/\s+/g, ' ').trim(); return t.length > n ? `${t.slice(0, n)}…` : t; };

function printQueue(wl, uci, registry, before) {
  const c = wl.counts, detail = new Map([...wl.upcoming, ...wl.watch, ...wl.undated].map(x => [`${x.kind}:${x.id}`, x]));
  const raceById = new Map(before.raceData.races.map(r => [r.id, r])), entryById = new Map(before.watchlist.entries.map(e => [e.id, e]));
  say(`\nWORK-LIST ${wl.today} ${wl.weekday} · queue ${c.queued}${c.dropped ? ` (+${c.dropped} due, not reached today)` : ''} · open flags ${c.openFlags} · problems ${c.problems}`);
  for (const q of wl.queue) {
    const up = detail.get(`upcoming:${q.id}`), u = uci[q.id];
    const geos = up && q.questions.includes('broadcast') ? ` [${up.askGeos.join(' ')}]` : '';
    say(`#${q.rank} ${q.id} — ${q.kinds.join('+')}${q.date ? ` · starts ${q.date}` : ''} · ask: ${q.questions.map(x => (x === 'broadcast' ? `broadcast${geos}` : x)).join(', ')}${u ? ` · UCI entry: ${u.status}` : ''}`);
    for (const t of q.questions) say(`     node scripts/prerace-apply.js search ${q.id} ${t}`);
    if (q.questions.includes('date')) {
      // What "new" means for a date story: published after the last check, on a page the story does not cite yet.
      const story = raceById.get(q.id)?.statusDetail || {};
      const cited = [...new Set((story.sources || []).map(s => core.domainOf(s && s.url)).filter(Boolean))].slice(0, 12);
      say(`     date story last checked ${core.isDay(story.lastChecked) ? story.lastChecked : 'never'} · it already cites ${(story.sources || []).length} page(s) (${cited.join(', ') || 'none'}): only something PUBLISHED SINCE THAT DAY, on a page it does not cite, is new`);
    }
    if (q.questions.includes('undated')) {
      // What the entry already holds is not news. These two lines are the owner's own notes, read from the data.
      const e = entryById.get(q.id) || {}, w = e.expectedWindow;
      say(`     on file: ${w && core.isDay(w.from) && core.isDay(w.to) ? `the event's window ${w.from} to ${w.to} (already recorded: not news)` : 'no window'} · still missing: ${clip(e.missing, 220) || 'not stated'}`);
    }
  }
  // Open flags of the live season, by code: the agent needs to know they exist, not what they say.
  const byCode = Object.keys(core.FLAG_CODES).map(code => [code, wl.flags.filter(f => f.code === code).length]).filter(([, n]) => n);
  if (byCode.length) say(`FLAGS open, with the owner (their questions are not asked again): ${byCode.map(([code, n]) => `${code} ${n}`).join(' · ')}`);
  for (const p of wl.problems) say(`PROBLEM ${p}`);
  const ids = core.GEOS.map(g => `${g}: ${core.listableEntries(registry, g).map(e => e.id).join(' ') || '(none)'}`).join(' · ');
  say(`\nBroadcaster ids (data/broadcasters.json) — ${ids}`);
  say(`Facts files: ${runPath('facts')}/<id>.json (schema and examples: docs/daily-prerace-routine.md, "Facts files").`);
  say('A race with nothing new needs NO facts file: one research call that returns something is what marks it checked.');
}

async function preflight(argv) {
  // Whatever happens next, the previous run in this folder is over: a refused preflight must not leave
  // yesterday's report standing as today's.
  const hadRun = fs.existsSync(RUN) && fs.statSync(RUN).isDirectory() && fs.existsSync(runPath('run.json'));
  if (hadRun) {
    for (const f of RUN_MARKERS) if (f !== 'run.json') fs.rmSync(runPath(f), { force: true });
    writeJson(runPath('run.json'), { superseded: true });
  }
  const a = argsOf(argv, ['--today', '--max', '--window']);
  const runDate = a.today || process.env.RUN_DATE || new Date().toISOString().slice(0, 10);
  if (!core.isDay(runDate)) throw new Refuse(`the run date must be a real YYYY-MM-DD date, got "${runDate}"`);
  const max = a.max || '8', window = a.window || '10';
  if (!/^[1-9]\d?$/.test(max) || !/^\d{1,2}$/.test(window)) throw new Refuse('--max and --window must be small whole numbers');
  if (process.env.NSC_SEASON && Number(process.env.NSC_SEASON) !== readJson(dataPath('race-data.json')).event.year) throw new Refuse('NSC_SEASON points at an archive — the pre-race routine works on the live season only');

  // The run folder is wiped at the start of every run, so it must be ours: empty, or what an earlier run
  // of this script left (it held a run.json, and nothing but what this script writes).
  if (fs.existsSync(RUN)) {
    const entries = fs.statSync(RUN).isDirectory() ? fs.readdirSync(RUN) : ['(not a folder)'];
    const foreign = entries.filter(n => !RUN_ENTRY.test(n));
    if (foreign.length || (entries.length && !hadRun)) throw new Refuse(`${RUN} holds something that is not a run of this script (${(foreign.length ? foreign : entries).slice(0, 3).join(', ')}) — it is not deleted. Point PRERACE_DIR at an empty or new folder.`);
    fs.rmSync(RUN, { recursive: true, force: true });
  }
  fs.mkdirSync(RUN, { recursive: true });
  const raceData = readJson(dataPath('race-data.json'));
  const run = { runDate, season: raceData.event.year, head: git('rev-parse', 'HEAD').stdout.trim(), offline: OFFLINE, max: Number(max) };
  writeJson(runPath('run.json'), run);
  for (const d of ['before', 'facts', 'pages', 'payloads']) fs.mkdirSync(runPath(d), { recursive: true });
  fs.writeFileSync(LEDGER, '');
  say(`run date ${runDate} · season ${run.season} · run folder ${RUN}${OFFLINE ? ' · OFFLINE (fixtures)' : ''}`);

  if (!OFFLINE && !(process.env.PERPLEXITY_API_KEY && process.env.FIRECRAWL_API_KEY)) throw new Fail('missing-keys', 'PERPLEXITY_API_KEY / FIRECRAWL_API_KEY missing');
  const dirty = treeProblems();
  if (dirty) throw new Fail('dirty-tree', `the tree has uncommitted changes — this routine reverts with git, so it only runs in a clean checkout:\n${tail(dirty, 10)}`);
  // publish pushes HEAD and, when main has moved, resets to origin/main: both are only safe when HEAD holds nothing of its own.
  if (git('fetch', '-q', 'origin', 'main').status !== 0) throw new Fail('push-auth', 'git fetch origin main failed');
  const ahead = git('rev-list', '--count', 'origin/main..HEAD').stdout.trim();
  if (ahead !== '0') throw new Fail('local-commits', `this checkout holds ${ahead || 'unknown'} commit(s) that are not on origin/main — publish would push them, and a rejected push would drop them. Run the routine in a fresh checkout.`);
  const push = git('push', '--dry-run', 'origin', 'HEAD:main');
  if (push.status !== 0) throw new Fail('push-auth', `git push --dry-run failed — do not retry with other credentials:\n${tail(push.stderr, 5)}`);
  snapshot();

  const before = loadData(runPath('before'));
  const flagProblems = core.validateFlagsFile(before.flagsFile);
  if (flagProblems.length) throw new Fail('flags-invalid', `data/prerace-flags.json: ${flagProblems.slice(0, 5).join('; ')}`);

  const wl = sh('node', ['scripts/prerace-worklist.js', '--today', runDate, '--window', window, '--max', max, '--json']);
  if (wl.status !== 0) throw new Fail('worklist-failed', tail(wl.stderr, 5));
  fs.writeFileSync(runPath('worklist.json'), wl.stdout);
  const worklist = JSON.parse(wl.stdout);

  const uci = await uciSweep(run, before.raceData.races, before.flagsFile.flags);
  const swept = Object.entries(uci);
  say(`UCI calendar check: ${swept.length} race(s) with a cited entry${swept.length ? ` — ${swept.map(([id, u]) => `${id} ${u.status}`).join(' · ')}` : ''}`);
  if (feedMisses.size) say(`UCI calendar feed, direct read failed: ${[...feedMisses].map(([d, why]) => `${d} ${why}`).join(' · ')}`);

  // The gates run whenever this run will write something: a queued race, or a date difference the sweep will flag.
  const willFlag = swept.some(([, u]) => ['differs', 'missing'].includes(u.status));
  if (worklist.counts.queued > 0 || willFlag) {
    const gate = runGates();
    if (gate) throw new Fail('main-fails-gates', `main fails "${gate.gate}" before any change:\n${gate.output}`);
    say('main passes its gates');
  }
  if (worklist.counts.queued > 0) {
    await liveKeyChecks();
    say(OFFLINE ? 'key checks skipped (offline)' : 'both API keys work');
  }
  run.preflight = 'ok';
  writeJson(runPath('run.json'), run);
  printQueue(worklist, uci, readJson(dataPath('broadcasters.json')), before);
  say(worklist.counts.queued > 0
    ? '\nNEXT: research the queue in order (search / scrape), write facts files only where something is new, then: node scripts/prerace-apply.js apply'
    : '\nNEXT: nothing is due. Still run: node scripts/prerace-apply.js apply   (then publish, then report)');
}

// ------------------------------------------------------------------------------------------------
// research helpers
// ------------------------------------------------------------------------------------------------

/** The queue entry a research call is for; refuses anything the work-list did not queue today. */
function researchTarget(run, id) {
  if (!core.isId(id || '')) throw new Refuse('usage: <command> <race-id> …');
  const halted = readJsonOr(runPath('halted.json'), null);
  if (halted) throw new Refuse(`RESEARCH_HALTED (${halted.reason}) — an API is failing. Start no further race. NEXT: node scripts/prerace-apply.js apply`);
  const wl = loadWorklist(), q = wl.queue.find(x => x.id === id);
  if (!q) throw new Refuse(`${id} is not in today's queue — research only what the work-list queued`);
  const before = loadData(runPath('before'));
  const race = before.raceData.races.find(r => r.id === id), entry = before.watchlist.entries.find(e => e.id === id);
  if (race) {
    // The run date AND the real day: a run that has crossed midnight UTC stands on the race's start day.
    const first = core.firstStartOf(race, before.flagsFile.flags), today = clockOf(run);
    if (!first || first <= today) throw new Refuse(`${id} may start on ${first} and today is ${today} UTC — a race is never researched from its start day on. Go on with the next race.`);
  }
  return { q, race, entry, name: (race || entry).name, year: run.season };
}
function halt(reason) { writeJson(runPath('halted.json'), { reason }); say(`RESEARCH_HALTED (${reason}) — an API is failing. This race is NOT marked checked. Start no further race.\nNEXT: node scripts/prerace-apply.js apply`); }

async function search(argv) {
  const run = loadRun();
  const a = argsOf(argv, ['--domain', '--recency', '--extra']);
  const [id, topic] = a._;
  if (!TOPICS[topic]) throw new Refuse(`usage: search <race-id> <${Object.keys(TOPICS).join(' | ')}> [--domain d] [--recency day|week|month|year] [--extra "words"]`);
  const t = researchTarget(run, id);
  if (!t.q.questions.includes(topic)) throw new Refuse(`"${topic}" is not asked for ${id} today (ask: ${t.q.questions.join(', ')})`);
  if (a.recency && !['day', 'week', 'month', 'year'].includes(a.recency)) throw new Refuse('--recency is day | week | month | year');
  if (a.domain && !/^[a-z0-9]([a-z0-9-]*[a-z0-9])?(\.[a-z0-9]([a-z0-9-]*[a-z0-9])?)+$/.test(a.domain)) throw new Refuse('--domain is a plain domain name');
  if (a.domain && DATABASE_DOMAINS.has(core.registrableDomain(a.domain))) throw new Refuse('--domain is never a race database: its pages carry the previous edition\'s outcome');
  if (a.extra) {
    // The race's own words are never the problem ("Champions Classic" is a race); anything else on the list is.
    const own = new Set(core.nameFold(t.name).split(' ')), rest = core.nameFold(a.extra).split(' ').filter(w => !own.has(w)).join(' ');
    if (!/^[\p{L}\p{N} '-]{1,60}$/u.test(a.extra) || QUERY_REFUSED.test(rest)) throw new Refuse('--extra is at most 60 letters and digits (the race\'s local name, a town), and never asks for results, reports, standings, highlights or an earlier edition');
  }
  if (readCalls().filter(c => c.id === id && c.type === 'search').length >= SEARCH_BUDGET) throw new Refuse(`search budget for ${id} is used up (${SEARCH_BUDGET}) — write the facts you have, or move on`);

  const query = `${TOPICS[topic](t.name, t.year)}${a.extra ? ` ${a.extra}` : ''}`;
  const opts = { maxResults: 6, ...(a.recency || topic === 'date' ? { recency: a.recency || 'month' } : {}), ...(a.domain ? { allowDomains: [a.domain] } : {}) };
  let res = await runSearch(id, topic, query, opts);
  if (res.error) res = await runSearch(id, topic, query, opts);      // one error is retried once; two in a row is the service
  if (res.error) { appendCall({ id, type: 'search', topic, outcome: 'api-failure' }); halt('perplexity-error'); return; }
  const results = (res.results || []).slice(0, 6);
  // An answer with nothing in it is not a check: it does not mark the race checked.
  appendCall({ id, type: 'search', topic, outcome: results.length ? 'ok' : 'empty' });
  say(`SEARCH ${results.length ? 'ok' : 'empty'} · ${id} · ${topic} · ${results.length} result(s)`);
  const dated = x => { const d = String(x.date || x.published_date || x.last_updated || '').slice(0, 10); return core.isDay(d) ? d : 'no date given'; };
  results.forEach((x, i) => { say(`${i + 1}. ${clip(x.title, 90)}\n   ${x.url}\n   published: ${dated(x)}\n   ${clip(x.snippet, 220)}`); });
  if (!results.length) say('No result is not "nothing new", and it does not mark the race checked. Try once more with --recency year or --extra "<local name>", else move on.');
  else say(`${OPEN_NEXT[topic]} Never a race report, a results or standings page or tab.`);
}

function pageMeta(url) { return readJsonOr(runPath('pages', `${urlHash(url)}.json`), null); }
function showPage(meta, a) {
  const lines = fs.readFileSync(runPath('pages', `${meta.hash}.md`), 'utf8').split('\n');
  const cut = l => (l.length > 300 ? `${l.slice(0, 300)}…` : l);
  let picked;
  if (a.grep) {
    // Plain text, not a pattern; "a|b" means either.
    const needles = a.grep.split('|').map(s => core.fold(s).trim()).filter(Boolean), hit = new Set();
    lines.forEach((l, i) => { const low = core.fold(l); if (needles.some(n => low.includes(n))) for (const j of [i - 1, i, i + 1]) if (j >= 0 && j < lines.length) hit.add(j); });
    picked = [...hit].sort((x, y) => x - y).slice(0, 90).map(i => [i, lines[i]]);
    say(`PAGE ${meta.hash} · ${lines.length} lines · lines containing ${needles.map(n => `"${clip(n, 30)}"`).join(' or ')} (plain text, not a pattern): ${picked.length ? '' : 'none — that is about these words only, not about the page'}`);
  } else {
    const from = Math.max(1, Number(a.from) || 1), n = Math.min(80, Math.max(1, Number(a.lines) || 60));
    picked = lines.slice(from - 1, from - 1 + n).map((l, i) => [from - 1 + i, l]);
    say(`PAGE ${meta.hash} · ${lines.length} lines · showing ${from}-${from - 1 + picked.length}  (more: --from N, --grep "text|other text")`);
  }
  let budget = 4000;
  for (const [i, l] of picked) { const line = `${String(i + 1).padStart(4)}| ${cut(l)}`; budget -= line.length; if (budget < 0) { say('     … (cut: narrow with --grep or --from)'); break; } say(line); }
}

/** True when the service says it ended on another page than the one asked for: another site, or the site's front page. */
function wentElsewhere(url, finalUrl) {
  if (!finalUrl || core.urlProblems(finalUrl).length) return false;
  if (core.domainOf(finalUrl) !== core.domainOf(url)) return true;
  const path0 = new URL(url).pathname.replace(/\/+$/, ''), path1 = new URL(finalUrl).pathname.replace(/\/+$/, '');
  return path0 !== '' && path1 === '';
}

async function scrape(argv) {
  const run = loadRun();
  const a = argsOf(argv, ['--grep', '--from', '--lines']);
  const [id, url] = a._;
  const problems = core.urlProblems(url);
  if (problems.length) throw new Refuse(`that URL is not accepted: ${problems.join('; ')}`);
  if (RESULTS_URL.test(url)) throw new Refuse('that address is a results, standings, winners, history, live or report page or tab — never opened. Use the route, start-list, where-to-watch or calendar page');
  if (DATABASE_DOMAINS.has(core.domainOf(url)) && !/start-?list/i.test(url)) throw new Refuse('a race database is only a hint where to look: its pages carry the previous edition\'s outcome. Only its start-list page may be opened; for everything else go to the organiser');
  const saved = pageMeta(url);
  if (saved && saved.ok) { showPage(saved, a); return; }            // re-reading costs nothing
  researchTarget(run, id);
  const calls = readCalls();
  if (calls.filter(c => c.id === id && c.type === 'scrape').length >= SCRAPE_BUDGET) throw new Refuse(`scrape budget for ${id} is used up (${SCRAPE_BUDGET}) — write the facts you have, or move on`);

  const host = core.hostOf(url), hash = urlHash(url);
  const page = await fetchPage(url);
  let outcome = classify(page), canary = null;
  if (outcome === 'unclear') {
    // No answer, or an answer that can mean one refused page as well as a failing service: ask a page that always works.
    canary = await fetchPage(CANARY);
    outcome = classify(canary) === 'ok' ? 'page-unreachable' : 'api-failure';
  }
  // A page that answers from somewhere else is not the page that was asked for: nothing is saved under this address.
  const moved = outcome === 'ok' && wentElsewhere(url, page.finalUrl);
  if (moved) outcome = 'page-unreachable';
  const text = outcome === 'ok' ? page.markdown : '';
  appendCall({ id, type: 'scrape', outcome, host, hash, api: page.api, statusCode: page.statusCode, ...(moved ? { redirected: true } : {}), ...(canary ? { canaryApi: canary.api } : {}), ...(outcome === 'ok' ? { sha: shaText(text) } : {}) });
  if (outcome === 'api-failure') { halt(page.api === null || (canary && canary.api === null) ? 'firecrawl-no-answer' : `firecrawl-status-${[401, 402, 429].includes(page.api) ? page.api : canary.api}`); return; }
  if (outcome === 'page-unreachable') {
    say(`SCRAPE_PAGE_UNREACHABLE ${url}\n${moved ? 'This address answers with another page (it redirects); nothing was saved' : 'This page cannot be read'}; the service works${canary ? ' (checked)' : ''}. Try ONE other page that carries the same fact. If that fails too, write nothing about this fact and go on with the next question or race. (Never read this as "nothing found".)`);
    return;
  }
  const meta = { url, hash, id, host, domain: core.registrableDomain(host), ok: true, statusCode: page.statusCode, chars: text.length, sha: shaText(text) };
  fs.writeFileSync(runPath('pages', `${hash}.md`), text);
  writeJson(runPath('pages', `${hash}.json`), meta);
  say(`SAVED ${hash} · ${meta.domain} · ${text.length} chars`);
  showPage(meta, a);
}

async function uci(argv) {
  loadRun();
  const a = argsOf(argv, ['--find', '--discipline']);
  if (a.find === undefined || a._.length) throw new Refuse('usage: uci --find "<text>" [--discipline ROA|CRO|GRA]   (the date comparison itself is done by preflight, for the entry a date story cites)');
  const d = a.discipline || 'ROA';
  if (!['ROA', 'CRO', 'GRA'].includes(d)) throw new Refuse('--discipline is ROA | CRO | GRA');
  const feed = await fetchFeed(d);
  if (!feed) { say('UCI_FEED_UNAVAILABLE — the feed cannot be read on this run. Go on with the queue.'); return; }
  const needle = core.fold(a.find), hits = core.uciEntries(feed).filter(e => core.fold(e.name).includes(needle)).slice(0, 15);
  for (const e of hits) say(`${e.dates} | ${clip(e.name, 80)} | ${clip(e.venue, 40)}, ${e.country} | ${e.url}`);
  if (!hits.length) say('UCI_NO_MATCH — try a shorter part of the name; the UCI lists a race under its registered title');
  else say("Men's and women's races are SEPARATE entries with the same name; a cyclocross World Cup round is ONE entry for both. A date you read here is a lead, not a fact: to report it, scrape the entry's page and cite it in organiser-announced-date or story-development.");
}

// ------------------------------------------------------------------------------------------------
// apply
// ------------------------------------------------------------------------------------------------

/** Put the tree back exactly as preflight found it. Only called once foreignChanges() has found nothing but this run's own output. */
function revertTree() {
  for (const f of WRITTEN_FILES) {
    const src = runPath('before', f);
    if (fs.existsSync(src)) { if (sha256(src) !== sha256(dataPath(f))) fs.copyFileSync(src, dataPath(f)); }
    else fs.rmSync(dataPath(f), { force: true });
  }
  git('checkout', '--', 'index.html', 'race-details');
  git('clean', '-fdq', '--', 'race-details');
}

function researchSummary() {
  const out = {};
  for (const c of readCalls()) {
    if (!core.isId(c.id) || !['search', 'scrape'].includes(c.type)) continue;
    const r = out[c.id] || (out[c.id] = { calls: 0, ok: false, apiFailed: false });
    r.calls++;
    if (c.outcome === 'ok') r.ok = true;
    if (c.outcome === 'api-failure') r.apiFailed = true;
  }
  return out;
}
/** The pages `scrape` saved: each must match the call that saved it (same address hash, same text). */
function loadPages() {
  const pages = new Map(), saved = new Set(readCalls().filter(c => c.type === 'scrape' && c.outcome === 'ok').map(c => `${c.hash}:${c.sha}`));
  for (const f of fs.existsSync(runPath('pages')) ? fs.readdirSync(runPath('pages')).filter(x => x.endsWith('.json')).sort() : []) {
    const meta = readJsonOr(runPath('pages', f), null);
    if (!meta || !meta.ok || typeof meta.url !== 'string' || meta.hash !== urlHash(meta.url) || `${meta.hash}.json` !== f) continue;
    let text; try { text = fs.readFileSync(runPath('pages', `${meta.hash}.md`), 'utf8'); } catch { continue; }
    if (!saved.has(`${meta.hash}:${shaText(text)}`)) continue;
    pages.set(meta.url, { ok: true, domain: core.domainOf(meta.url), text });
  }
  return pages;
}
function allowedPaths(result) {
  const set = new Set();
  if (result.files.raceData) set.add('data/race-data.json');
  if (result.files.watchlist) set.add('data/calendar-watchlist.json');
  if (result.files.flags) set.add('data/prerace-flags.json');
  if (result.rebuildIndex) set.add('index.html');
  const patterns = [];
  for (const r of result.rebuild) {
    set.add(`race-details/${r.id}.html`);
    if (r.mode === 'stages') patterns.push(new RegExp(`^race-details/${r.id}-stage-\\d+\\.html$`));
  }
  return { set, patterns, test: p => set.has(p) || patterns.some(re => re.test(p)) };
}
const changedPaths = () => git('status', '--porcelain', '--untracked-files=all', '--', 'data', 'index.html', 'race-details').stdout.split('\n').filter(Boolean).map(l => l.slice(3).trim())
  .concat(git('status', '--porcelain', '--untracked-files=no').stdout.split('\n').filter(Boolean).map(l => l.slice(3).trim()))
  .filter((p, i, all) => all.indexOf(p) === i);
/** Changes in the checkout that this run's last apply did not make: someone's edit, never to be overwritten. */
function foreignChanges() {
  const mine = readJsonOr(runPath('applied.json'), null)?.hashes || {};
  return changedPaths().filter(p => mine[p] === undefined || mine[p] !== sha256(path.join(ROOT, p)));
}

/**
 * Everything apply does. Throws Fail (after reverting) or Refuse (facts invalid; nothing written).
 * replay: main moved under a finished apply — a race that was cancelled meanwhile loses its facts instead of failing the day.
 */
function applyRun({ replay = false } = {}) {
  const run = loadRun();
  if (run.offline && !OFFLINE) throw new Refuse('this run was started offline (fixtures) — it cannot be applied as a real run');
  const published = readJsonOr(runPath('published.json'), null);
  if (published) throw new Refuse(`this run is already published (${published.sha ? `commit ${published.sha}` : 'nothing to publish'}). NEXT: node scripts/prerace-apply.js report`);
  if (git('rev-parse', 'HEAD').stdout.trim() !== run.head) throw new Fail('unexpected', 'HEAD is not the commit preflight ran on');
  // apply starts from the snapshot, so it can be run again. What it restores must be the snapshot itself
  // or its own earlier output: an edit made in this checkout since preflight is somebody's work.
  if (fs.existsSync(runPath('applying.json'))) say('NOTE the previous apply of this run was interrupted — its partial changes are put back to the snapshot.');
  else {
    const foreign = foreignChanges();
    if (foreign.length) throw new Fail('dirty-tree', `changed in this checkout since preflight, and not by this run: ${foreign.slice(0, 8).join(', ')} — nothing was overwritten`);
  }
  writeJson(runPath('applying.json'), { since: new Date().toISOString() });
  try { return applyBody(run, replay); } finally { fs.rmSync(runPath('applying.json'), { force: true }); }
}

function applyBody(run, replay) {
  revertTree();
  fs.rmSync(runPath('applied.json'), { force: true });

  const before = loadData(runPath('before'));
  const worklist = loadWorklist(), registry = readJson(dataPath('broadcasters.json'));
  const pages = loadPages(), clockDate = clockOf(run);
  const detail = new Map((worklist.upcoming || []).map(u => [u.id, u]));
  const ctx = {
    runDate: run.runDate, clockDate, year: run.season,
    raceById: new Map(before.raceData.races.map(r => [r.id, r])), watchlistById: new Map(before.watchlist.entries.map(e => [e.id, e])),
    queue: new Map(worklist.queue.map(q => [q.id, { questions: q.questions || [], askGeos: (q.questions || []).includes('broadcast') ? detail.get(q.id)?.askGeos || [] : [] }])),
    registry, pages, flags: before.flagsFile.flags,
  };

  // 1. every facts file, every atom
  const facts = [], invalid = [], skipped = [];
  for (const f of fs.readdirSync(runPath('facts')).sort()) {
    if (!f.endsWith('.json')) { invalid.push(`${f}: a facts file is <id>.json`); continue; }
    let obj;
    try { obj = readJson(runPath('facts', f)); } catch { invalid.push(`${f}: not valid JSON`); continue; }
    const id = f.slice(0, -5), now = ctx.raceById.get(id);
    if (replay && now && now.status === 'cancelled') { for (const x of Array.isArray(obj?.facts) ? obj.facts : []) skipped.push({ id, kind: x?.kind, outcome: 'dropped', reason: 'race-cancelled-meanwhile' }); continue; }
    const problems = core.validateFactsFile(obj, id, ctx);
    if (problems.length) invalid.push(...problems.map(p => `${f} ${p}`)); else facts.push(obj);
  }
  if (invalid.length) {
    for (const p of invalid.slice(0, 40)) say(`INVALID ${p}`);
    throw new Refuse(`${invalid.length} problem(s) in the facts files — nothing was written. Correct the atom or delete the fact (a fact you cannot back is not a fact), then run apply again. If it cannot be corrected: node scripts/prerace-apply.js report --fail facts-invalid`);
  }

  // 2. the complete after-state
  const result = core.derive({
    runDate: run.runDate, clockDate, year: run.season, races: before.raceData.races, watchlist: before.watchlist, rights: before.rights, flagsFile: before.flagsFile,
    registry, queue: worklist.queue, research: researchSummary(), uci: readJsonOr(runPath('uci.json'), {}), pages, facts,
  });
  result.outcomes.push(...skipped);
  const flagProblems = core.validateFlagsFile(result.flagsFile);
  if (flagProblems.length) throw new Fail('unexpected', `derived flags are malformed: ${flagProblems[0]}`);
  for (const o of result.outcomes) say(`FACT ${o.id} ${o.kind}: ${o.outcome === 'dropped' ? 'NOT ACCEPTED' : o.outcome}${o.code ? ` → flag ${o.code}` : ''}${o.reason ? ` (${o.reason})` : ''}`);
  if (result.outcomes.some(o => o.outcome === 'dropped')) say('A fact that was not accepted is reported to the owner as it is. Do not resubmit it with another source.');
  for (const n of result.notStamped) say(`NOT STAMPED ${n.id}: ${n.reason}`);

  const allow = allowedPaths(result);
  const manifest = {
    runDate: run.runDate, season: run.season, applied: result.applied, opened: result.opened, seen: result.seen.map(f => f.id), expired: result.expired.length,
    notStamped: result.notStamped, checked: result.checked, outcomes: result.outcomes, rebuild: result.rebuild, rebuildIndex: result.rebuildIndex, paths: [], hashes: {},
  };
  const anything = Object.values(result.files).some(Boolean);
  try {
    if (anything) {
      // 3. write: race-data.json through scripts/update-race.js and nothing else
      for (const [id, after] of [...result.changed].sort()) {
        const payload = runPath('payloads', `${id}.json`);
        writeJson(payload, core.payloadFor(ctx.raceById.get(id), after));
        const r = sh('node', ['scripts/update-race.js', '--id', id, '--file', payload]);
        if (r.status !== 0) throw new Fail('apply-mismatch', `scripts/update-race.js failed for ${id}:\n${tail(r.stdout + r.stderr, 6)}`);
      }
      if (result.files.watchlist) writeJson(dataPath('calendar-watchlist.json'), result.watchlist);
      if (result.files.flags) writeJson(dataPath('prerace-flags.json'), result.flagsFile);

      // 4. the exact-diff gate: data-after must equal f(data-before, facts)
      const now = loadData(path.join(ROOT, 'data'));
      const wrong = [];
      if (now.raceData.races.length !== before.raceData.races.length) wrong.push('the number of races changed');
      now.raceData.races.forEach((r, i) => {
        const was = before.raceData.races[i];
        if (!was || was.id !== r.id) { wrong.push(`race order changed at ${r.id}`); return; }
        if (!core.deepEqual(r, result.changed.get(r.id) || was)) wrong.push(`${r.id} is not what the facts derive`);
      });
      if (!core.deepEqual({ ...now.raceData, races: null, lastUpdated: null }, { ...before.raceData, races: null, lastUpdated: null })) wrong.push('a top-level field of race-data.json changed');
      if (!core.deepEqual(now.watchlist, result.watchlist)) wrong.push('calendar-watchlist.json is not what the facts derive');
      if (!core.deepEqual(now.rights, before.rights)) wrong.push('broadcast-rights.json changed (this routine never writes it)');
      if (!core.deepEqual(now.flagsFile, result.flagsFile)) wrong.push('prerace-flags.json is not what the facts derive');
      if (wrong.length) throw new Fail('apply-mismatch', wrong.slice(0, 5).join('; '));

      // 5. rebuild exactly the changed races' pages
      for (const r of result.rebuild) {
        const b = sh('node', ['generate-race-details.js', r.mode === 'stages' ? '--stages' : '--race', r.id]);
        if (b.status !== 0) throw new Fail('gate-failed', `page build failed for ${r.id}:\n${tail(b.stdout + b.stderr, 6)}`);
      }
      if (result.rebuildIndex) { const b = sh('node', ['generate-page.js']); if (b.status !== 0) throw new Fail('gate-failed', `index build failed:\n${tail(b.stdout + b.stderr, 6)}`); }

      // 6. nothing outside the allowlist may have changed
      const stray = changedPaths().filter(p => !allow.test(p));
      if (stray.length) throw new Fail('staging-refused', `changed outside the allowlist: ${stray.slice(0, 8).join(', ')}`);

      // 7. the gates
      const gate = runGates();
      if (gate) throw new Fail('gate-failed', `"${gate.gate}" failed:\n${gate.output}`);
      manifest.paths = changedPaths().sort();
    }
  } catch (e) { revertTree(); throw e; }
  // Every file publish may stage is recorded with its hash: what is committed is what the gates saw.
  for (const p of manifest.paths) manifest.hashes[p] = sha256(path.join(ROOT, p));
  writeJson(runPath('applied.json'), manifest);
  return manifest;
}

function apply() {
  const m = applyRun();
  say(`\nAPPLIED ${m.runDate}: ${m.applied.length} item(s) written, ${m.opened.length} flag(s) opened${m.expired ? `, ${m.expired} flag(s) expired` : ''}, ${m.paths.length} file(s) changed${m.paths.length ? ', gates green' : ''}`);
  for (const a of m.applied) say(`  ${a.id}: ${a.kinds.join(', ')}`);
  for (const f of m.opened) say(`  flag opened: ${f.id} — ${core.flagLabel(f)}`);
  say('\nNEXT: node scripts/prerace-apply.js publish');
}

// ------------------------------------------------------------------------------------------------
// publish
// ------------------------------------------------------------------------------------------------

function stageAndCommit(manifest, knownIds) {
  const allowed = new Set(manifest.paths);
  const ALLOW = /^(data\/(race-data|calendar-watchlist|prerace-flags)\.json|index\.html|race-details\/[a-z0-9-]+\.html)$/;
  const now = changedPaths();
  const stray = now.filter(p => !allowed.has(p) || !ALLOW.test(p));
  if (stray.length) throw new Fail('staging-refused', `not in what apply recorded: ${stray.slice(0, 8).join(', ')}`);
  const edited = manifest.paths.filter(p => sha256(path.join(ROOT, p)) !== manifest.hashes[p]);
  if (edited.length) throw new Fail('staging-refused', `changed after apply: ${edited.slice(0, 8).join(', ')}`);
  for (const p of now) { const r = git('add', '--', p); if (r.status !== 0) throw new Fail('staging-refused', `git add failed for ${p}`); }
  const staged = git('diff', '--cached', '--name-only').stdout.split('\n').filter(Boolean);
  const bad = staged.filter(p => !allowed.has(p) || !ALLOW.test(p));
  if (bad.length || staged.length > 250) throw new Fail('staging-refused', `staged outside the allowlist: ${bad.slice(0, 8).join(', ') || `${staged.length} files`}`);
  if (!staged.length) return null;
  const msg = runPath('commit-msg.txt');
  fs.writeFileSync(msg, core.commitMessage(manifest, knownIds));
  const c = git(...AUTHOR, 'commit', '-q', '-F', msg);
  if (c.status !== 0) throw new Fail('unexpected', `git commit failed:\n${tail(c.stderr, 5)}`);
  return git('rev-parse', '--short', 'HEAD').stdout.trim();
}
/** The commit this run already made, when an earlier publish was cut off between its commit and its push. */
const ownCommit = run => (git('rev-parse', 'HEAD').stdout.trim() !== run.head && git('rev-list', '--count', `${run.head}..HEAD`).stdout.trim() === '1' ? git('rev-parse', '--short', 'HEAD').stdout.trim() : null);

// "main moved" is the one rejection worth a second try. A push the server refuses (a hook, branch protection) is not.
const mainMoved = stderr => /non-fast-forward|fetch first|\[rejected\]/i.test(stderr) && !/remote rejected|pre-receive|protected branch|GH0\d\d/i.test(stderr);
const localOrigin = () => { const o = git('remote', 'get-url', 'origin').stdout.trim(); return o.startsWith('/') || o.startsWith('file://') || /^[A-Za-z]:[\\/]/.test(o); };

async function publish() {
  const run = loadRun();
  if (run.offline && !OFFLINE) throw new Refuse('this run was started offline (fixtures) — it is never published as a real run');
  if (OFFLINE && !localOrigin()) throw new Refuse('an offline (fixture) run is published only to a local origin — this checkout\'s origin is a remote server');
  const done = readJsonOr(runPath('published.json'), null);
  if (done) { say(`${done.sha ? `ALREADY_PUBLISHED commit ${done.sha}` : 'NOTHING_TO_PUBLISH — already settled'} — publish runs once.\nNEXT: node scripts/prerace-apply.js report`); return; }
  let manifest = readJsonOr(runPath('applied.json'), null);
  if (!manifest) throw new Refuse('nothing has been applied — run: node scripts/prerace-apply.js apply');
  if (!manifest.paths.length) { writeJson(runPath('published.json'), { sha: null }); say('NOTHING_TO_PUBLISH — no file changed.\nNEXT: node scripts/prerace-apply.js report'); return; }

  let knownIds = idsOf(loadData(runPath('before')));
  try {
    let sha = stageAndCommit(manifest, knownIds) || ownCommit(run);
    let push = git('push', 'origin', 'HEAD:main');
    if (push.status !== 0 && mainMoved(push.stderr)) {
      // main moved. apply is a pure function of (main, facts): start from the new main and apply the same facts, once.
      say('push rejected (main moved) — resetting to origin/main and applying the same facts again, once');
      if (git('fetch', '-q', 'origin', 'main').status !== 0) throw new Fail('push-failed', 'git fetch failed');
      git('reset', '-q', '--hard', 'origin/main'); git('clean', '-fdq', '--', 'race-details');   // safe: preflight proved HEAD held nothing of its own
      run.head = git('rev-parse', 'HEAD').stdout.trim(); writeJson(runPath('run.json'), run);
      snapshot();
      // The new main may list other dates: the UCI comparison is made again against it (the feed is in the run folder).
      const fresh = loadData(runPath('before'));
      knownIds = idsOf(fresh);
      await uciSweep(run, fresh.raceData.races, fresh.flagsFile.flags);
      try { manifest = applyRun({ replay: true }); } catch (e) { if (e instanceof Refuse) throw new Fail('facts-invalid', `the facts no longer apply to the new main: ${e.message.split('\n')[0]}`); throw e; }
      if (!manifest.paths.length) { writeJson(runPath('published.json'), { sha: null }); say('NOTHING_TO_PUBLISH after the reset — main already holds it.\nNEXT: node scripts/prerace-apply.js report'); return; }
      sha = stageAndCommit(manifest, knownIds);
      push = git('push', 'origin', 'HEAD:main');
      if (push.status !== 0) throw new Fail(mainMoved(push.stderr) ? 'push-rejected-twice' : 'push-failed', tail(push.stderr, 5));
    } else if (push.status !== 0) throw new Fail('push-failed', `do not retry with other credentials:\n${tail(push.stderr, 5)}`);
    writeJson(runPath('published.json'), { sha });
    say(`PUBLISHED commit ${sha} (${manifest.paths.length} file(s))\n${core.commitMessage(manifest, knownIds)}\nNEXT: node scripts/prerace-apply.js report`);
  } catch (e) {
    // Nothing reached main. Leave no commit and nothing staged behind; the working tree is not touched
    // (it may hold the change that made publish refuse).
    const head = readJsonOr(runPath('run.json'), run).head;
    if (/^[0-9a-f]{40}$/.test(head || '') && git('rev-parse', 'HEAD').stdout.trim() !== head) git('reset', '-q', '--mixed', head); else git('reset', '-q');
    throw e;
  }
}

// ------------------------------------------------------------------------------------------------
// report
// ------------------------------------------------------------------------------------------------

function costBlock(runDate, checked, queued) {
  // The script's per-item heuristic was sized for writing results pages. A pre-race check reads a bounded
  // excerpt and types at most one small JSON file, so it is given smaller figures here (an estimate, not a meter).
  const env = { ...childEnv(), NSC_CLAUDE_BASE_IN: process.env.NSC_CLAUDE_BASE_IN || '60000', NSC_CLAUDE_IN_PER_STAGE: process.env.NSC_CLAUDE_IN_PER_STAGE || '45000', NSC_CLAUDE_OUT_PER_STAGE: process.env.NSC_CLAUDE_OUT_PER_STAGE || '3000' };
  const r = sh('node', ['scripts/cost-ledger.js', 'report', '--stages', String(checked.length), '--label', 'daily pre-race upkeep', '--model', 'claude-sonnet-5', '--ledger', LEDGER, '--date', runDate], { env });
  const lines = r.stdout.trim().split('\n').filter(Boolean);
  const mine = `• *Races checked:* ${checked.length ? `${checked.length} (${checked.join(', ')})` : queued ? `0 of ${queued} queued` : '0 — nothing was due'}`;
  return lines.map(l => (l.startsWith('• *Items published/refreshed:*') ? mine : l));
}

function report(argv) {
  const a = argsOf(argv, ['--fail']);
  const run = readJsonOr(runPath('run.json'), null);
  const runDate = run && core.isDay(run.runDate) ? run.runDate : new Date().toISOString().slice(0, 10);
  const recorded = readJsonOr(runPath('failure.json'), null);
  const wl = readJsonOr(runPath('worklist.json'), null);
  const queued = wl && Number.isInteger(wl.counts?.queued) ? wl.counts.queued : 0;
  const stored = readJsonOr(runPath('applied.json'), null);
  // A run that did not get as far as apply is a failure, never a quiet day.
  const failCode = a.fail || (recorded && recorded.code) || (!run ? 'no-run' : run.preflight !== 'ok' ? 'preflight-incomplete' : !stored ? 'not-applied' : null);
  let lines;
  if (failCode) {
    const before = run ? readJsonOr(runPath('before', 'race-data.json'), null) : null;
    const found = before ? core.uciFailureLine(readJsonOr(runPath('uci.json'), {}), new Map((before.races || []).map(r => [r.id, r]))) : null;
    lines = [core.failureLine(failCode), ...(run ? costBlock(runDate, [], queued).slice(2) : []), ...(found ? [found] : [])];
  } else {
    const published = readJsonOr(runPath('published.json'), null);
    // Only ids of the snapshot are printed, and only open flags of the live season are counted.
    const knownIds = idsOf(loadData(runPath('before')));
    const flags = readJsonOr(dataPath('prerace-flags.json'), EMPTY_FLAGS).flags.filter(f => core.isOpen(f) && core.isLiveId(f.raceId, run.season));
    const halted = readJsonOr(runPath('halted.json'), null);
    const uci = Object.values(readJsonOr(runPath('uci.json'), {}));
    // Work-list problems are read from the data again, not from the run folder: fixed sentences around ids and dates.
    const fresh = sh('node', ['scripts/prerace-worklist.js', '--today', runDate, '--json']);
    let problems = []; try { problems = fresh.status === 0 ? JSON.parse(fresh.stdout).problems : []; } catch { problems = []; }
    const safe = problems.filter(core.isSafeLine), hidden = problems.length - safe.length;
    lines = [
      ...costBlock(runDate, (Array.isArray(stored.checked) ? stored.checked : []).filter(id => knownIds.has(id)), queued),
      ...core.reportLines(stored, {
        dropped: wl && Number.isInteger(wl.counts?.dropped) ? wl.counts.dropped : 0, openFlags: flags, published: published ? published.sha : null, knownIds,
        changedFiles: Array.isArray(stored.paths) ? stored.paths.length : 0, halted: halted ? halted.reason : null,
        uciUnavailable: uci.some(u => ['unavailable', 'beyond-feed'].includes(u.status)), problems: [...safe, ...(hidden ? [`${hidden} more (node scripts/prerace-worklist.js)`] : [])],
      }),
    ];
  }
  const text = lines.join('\n') + '\n';
  try { if (run) fs.writeFileSync(runPath('slack.txt'), text); } catch { /* printing is what matters */ }
  process.stdout.write(text);
}

// ------------------------------------------------------------------------------------------------
// flags (the owner's manual session)
// ------------------------------------------------------------------------------------------------

function flags(argv) {
  const a = argsOf(argv, ['--today', '--as', '--race'], ['--all', '--urls', '--close']);
  const file = fs.existsSync(dataPath('prerace-flags.json')) ? readJson(dataPath('prerace-flags.json')) : EMPTY_FLAGS;
  const problems = core.validateFlagsFile(file);
  if (problems.length) throw new Refuse(`data/prerace-flags.json is malformed: ${problems.slice(0, 5).join('; ')}`);
  if (a.close) {
    const USE = 'usage: flags --close <flag-id> [<flag-id> …] --as done|wrong [--today YYYY-MM-DD]   |   flags --close --race <race-id> --as done|wrong\n  done: dealt with (a start-list or course flag then keeps its question answered)\n  wrong: the report was wrong (the same finding from the same source is not raised again; the question stays open)';
    const today = a.today || new Date().toISOString().slice(0, 10);
    if (!core.isDay(today) || !['done', 'wrong'].includes(a.as) || (a.race ? a._.length > 0 : !a._.length)) throw new Refuse(USE);
    const picked = a.race ? file.flags.filter(f => f.raceId === a.race && core.isOpen(f)) : a._.map(id => {
      const f = file.flags.find(x => x.id === id);
      if (!f) throw new Refuse(`no such flag: ${id}`);
      if (f.closedOn) throw new Refuse(`already closed on ${f.closedOn} (${f.closedAs}): ${id}`);
      return f;
    });
    if (!picked.length) throw new Refuse(`no open flag for ${a.race}`);
    for (const f of picked) { f.closedOn = today; f.closedAs = a.as; }
    writeJson(dataPath('prerace-flags.json'), file);
    say(`closed ${picked.length} flag(s) as ${a.as}:\n${picked.map(f => `  ${f.id}`).join('\n')}\nCommit data/prerace-flags.json yourself (this is a manual step, never the routine's).`);
    return;
  }
  if (a.as || a.race) throw new Refuse('--as and --race go with --close');
  const list = file.flags.filter(f => a.all || core.isOpen(f)).sort(core.byFlagPriority);
  say(`${list.length} ${a.all ? '' : 'open '}flag(s)`);
  for (const f of list) {
    say(`${f.id}${f.closedOn ? `  (closed ${f.closedOn} as ${f.closedAs})` : ''}\n    ${core.flagLabel(f)} · opened ${f.openedOn} · last seen ${f.lastSeenOn}`);
    if (f.code === 'start-list-published' && f.params.missingIds.length) say(`    not found on the list: ${f.params.missingIds.join(', ')}`);
    // An address can carry a headline: it is shown only on request.
    if (f.sources.length) say(`    sources: ${a.urls ? f.sources.map(core.decodeSource).join('  ') : [...new Set(f.sources.map(s => s.domain))].join(', ')}${a.urls ? '' : '   (--urls for the addresses)'}`);
  }
}

// ------------------------------------------------------------------------------------------------
// main
// ------------------------------------------------------------------------------------------------

const USAGE = 'usage: node scripts/prerace-apply.js <preflight | search | scrape | uci | apply | publish | report | flags> …   (see the header of this file)';
const [cmd, ...rest] = process.argv.slice(2);
const commands = { preflight, search, scrape, uci, apply, publish, report, flags };
/** What is true about the tree after a failure: said from what the tree holds, not from which command failed. */
function afterFail() {
  let dirty = false; try { dirty = changedPaths().length > 0; } catch { dirty = false; }
  if (cmd === 'publish') return `Nothing was pushed and no commit is left. ${dirty ? 'The applied changes are still in the working tree, uncommitted; a fresh checkout does not have them.' : 'The working tree is clean.'}`;
  return dirty ? 'The working tree holds changes this run did not make; they were left as found.' : 'Nothing of this run is left in the tree.';
}

try {
  if (!commands[cmd]) throw new Refuse(USAGE);
  await commands[cmd](rest);
} catch (e) {
  if (e instanceof Refuse) { console.error(`prerace-apply ${cmd || ''}: ${e.message}`); process.exit(2); }
  const code = e instanceof Fail ? e.code : 'unexpected';
  try { if (fs.existsSync(runPath('run.json'))) writeJson(runPath('failure.json'), { code, during: cmd }); } catch { /* the exit code still says it failed */ }
  console.error(`FAIL ${code} (${cmd}): ${e.message}`);
  console.error(`${afterFail()} ${STOP}`);
  process.exit(1);
}
