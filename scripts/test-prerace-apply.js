#!/usr/bin/env node

/**
 * Offline tests for the daily pre-race upkeep routine: lib/prerace-core.js,
 * scripts/prerace-apply.js and the flag-aware scripts/prerace-worklist.js.
 *
 *   node scripts/test-prerace-apply.js          # everything (~80 s: the CLI part runs real git, npm and node)
 *   node scripts/test-prerace-apply.js --core   # in-process tests only (~1 s)
 *
 * No network and no write to this repo's data. Part 1 calls the pure core
 * with made-up races (and walks every race name of the real data files, read
 * only). Part 2 builds a throw-away git repository in the system temp folder
 * (copies of lib/ and the routine's scripts, stub generators and gates, a
 * local bare origin) and drives the real CLI in it, with PRERACE_OFFLINE=1 and
 * fixture pages standing in for Perplexity, Firecrawl and the UCI feed. Every
 * rider and town below is fictional.
 */

import fs from 'fs';
import os from 'os';
import path from 'path';
import { spawnSync } from 'child_process';
import { fileURLToPath } from 'url';

import * as core from '../lib/prerace-core.js';
import { ENUMS } from '../lib/race-schema.js';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const CORE_ONLY = process.argv.includes('--core');
const YEAR = 2027, RUN = '2027-01-12';

let passed = 0; const failures = [];
function test(name, fn) {
  try { fn(); passed++; } catch (e) { failures.push(`${name}\n      ${String(e.message).split('\n').slice(0, 6).join('\n      ')}`); }
}
function ok(cond, msg = 'expected a true value') { if (!cond) throw new Error(msg); }
function eq(a, b, msg = '') { if (!core.deepEqual(a, b)) throw new Error(`${msg}\n  got:      ${JSON.stringify(a)}\n  expected: ${JSON.stringify(b)}`); }
const clone = v => JSON.parse(JSON.stringify(v));

// ------------------------------------------------------------------------------------------------
// A small fictional season
// ------------------------------------------------------------------------------------------------

const UCI_DELTA = 'https://www.uci.org/competition-details/2027/ROA/70001';
const OLD_STORY = 'https://www.paper-of-record.org/story';
function races() {
  return [
    { id: 'gamma-race-2027', name: 'Gamma Race', raceDate: RUN, raceDay: 'Tuesday', raceFormat: 'one-day', gender: 'men', discipline: 'road', rating: 3, platform: 'TBD', url: 'TBD',
      raceDetails: { lastFetched: '2026-12-30T00:00:00.000Z', spoilerSafe: true, courseSummary: 'A course.' }, editorialNotes: [{ kind: 'future', text: 'Bespoke promise G.' }] },
    { id: 'beta-classic-2027', name: 'Beta Classic', raceDate: '2027-01-15', raceDay: 'Friday', raceFormat: 'one-day', gender: 'men', discipline: 'road', rating: 2, platform: 'TBD', url: 'TBD',
      raceDetails: { lastFetched: '2026-12-30T00:00:00.000Z', spoilerSafe: true, courseSummary: 'A course.' }, editorialNotes: [{ kind: 'future', text: 'Bespoke promise B.' }],
      topRiders: [{ id: 'rider-zedson', name: 'ZEDSON Rider' }, { id: 'ann-yarrow', name: 'YARROW Ann' }, { id: 'bo-van-der-quill', name: 'VAN DER QUILL Bo' }] },
    { id: 'alpha-tour-2027', name: 'Alpha Tour', raceDate: '2027-01-20', endDate: '2027-01-22', raceDay: 'Wednesday', raceFormat: 'stage-race', gender: 'men', discipline: 'road', rating: 3, platform: 'TBD', url: 'TBD',
      description: 'A fictional stage race.', terrain: ['hilly'],
      raceDetails: { lastFetched: '2026-12-30T00:00:00.000Z', spoilerSafe: true, courseSummary: 'Bespoke summary: the route will be presented later.', narratives: ['Bespoke narrative.'] },
      editorialNotes: [{ kind: 'general', text: 'Bespoke general note.' }, { kind: 'future', text: 'Bespoke promise A.' }, { kind: 'broadcast', text: 'Bespoke broadcast note A.' }],
      topRiders: [{ id: 'rider-zedson', name: 'ZEDSON Rider' }] },
    { id: 'epsilon-tour-2027', name: 'Epsilon Tour', raceDate: '2027-01-21', endDate: '2027-01-22', raceDay: 'Thursday', raceFormat: 'stage-race', gender: 'women', discipline: 'road', rating: 4, platform: 'TBD', url: 'TBD',
      raceDetails: { lastFetched: '2026-12-30T00:00:00.000Z', spoilerSafe: true, courseSummary: 'Bespoke summary E.' },
      stages: [
        { stageNumber: 1, name: 'Stage 1: Oldport → Newbridge', stageType: 'flat', terrain: ['flat'], distance: 120, date: '2027-01-21', platform: 'TBD', url: 'TBD', description: 'Hand-written one.', stageDetails: { spoilerSafe: true, courseSummary: 'Hand-written detail.' } },
        { stageNumber: 2, name: 'Stage 2: Newbridge → Highcliff', stageType: 'hilly', terrain: ['hilly'], distance: 131.5, date: '2027-01-22', platform: 'TBD', url: 'TBD', description: 'Hand-written two.' }],
      broadcast: { lastUpdated: '2026-12-30T00:00:00.000Z', geos: { AU: { primary: { broadcaster: 'SBS / SBS On Demand', broadcasterId: 'sbs-on-demand', type: 'free', url: 'https://www.sbs.com.au/ondemand/sport', coverage: 'live', subscription: false, notes: 'Bespoke AU note.' } } }, notes: 'Bespoke race-level broadcast note.' },
      editorialNotes: [{ kind: 'broadcast', text: 'Bespoke broadcast note E.' }, { kind: 'future', text: 'Bespoke promise E.' }] },
    { id: 'zeta-gp-2027', name: 'Zeta GP', raceDate: '2027-01-20', raceDay: 'Wednesday', raceFormat: 'one-day', gender: 'men', discipline: 'road', rating: 3, status: 'cancelled', statusNote: 'Cancelled.', platform: 'TBD', url: 'TBD',
      statusDetail: { whatHappened: 'Off.', sources: [{ publisher: 'X', url: 'https://www.zeta-gp.org/news' }], lastChecked: '2026-12-30' } },
    { id: 'delta-monument-2027', name: 'Delta Monument', raceDate: '2027-04-11', raceDay: 'Sunday', raceFormat: 'one-day', gender: 'men', discipline: 'road', rating: 5, distance: 255, platform: 'TBD', url: 'TBD', dateProvisional: true,
      raceDetails: { lastFetched: '2026-12-30T00:00:00.000Z', spoilerSafe: true, courseSummary: 'A course.' },
      statusDetail: { headline: 'The date is not settled', whatHappened: 'Bespoke story.', sources: [{ publisher: 'Paper', url: OLD_STORY, date: '2026-12-23' }, { publisher: 'UCI', title: 'Entry', url: UCI_DELTA, date: '2026-12-30' }], lastChecked: '2026-12-30' },
      editorialNotes: [{ kind: 'general', text: 'Date provisional. Bespoke.' }] },
  ];
}
const watchlist = () => ({ $comment: 'c', entries: [
  { id: 'eta-nationals-2027', name: "Men's Elite Road Race | Eta Road National Championships", gender: 'men', raceFormat: 'one-day', known: 'k', missing: 'The day of the race inside the week.', sources: [{ publisher: 'F', url: 'https://www.eta-fed.org/' }], expectedWindow: { from: '2027-06-14', to: '2027-06-20' }, lastChecked: '2026-12-29' },
  { id: 'theta-race-2027', name: 'Theta Race', known: 'k', missing: 'm', sources: [{ publisher: 'F', url: 'https://www.theta-race.org/' }], expectedWindow: { from: '2027-01-05', to: '2027-01-30' }, lastChecked: '2026-12-29' },
  { id: 'iota-tour-2027', name: 'Iota Tour', known: 'k', missing: 'm', sources: [{ publisher: 'F', url: 'https://www.iota-tour.org/' }], lastChecked: '2026-12-29' }] });
const rights = () => ({ $comment: 'c', entries: [{ raceFamily: 'old-race', year: 2026, geo: 'US', broadcaster: 'HBO Max', source: 's', verifiedOn: '2026-08-19' }] });
const registry = JSON.parse(fs.readFileSync(path.join(ROOT, 'data', 'broadcasters.json'), 'utf8'));

const ORG = 'https://www.alphatour-race.org/route', ORG2 = 'https://www.alphatour-race.org/stages/3', ORG_OLD = 'https://www.alphatour-race.org/2026/route', ORG_DEC = 'https://www.alphatour-race.org/2026/12/route-presented';
const SECOND = 'https://www.cyclingnews.com/races/alpha-tour-route-revealed/';
const LISTING = 'https://www.coursedujour.com/day/alpha-tour';
const STARTLIST = 'https://www.betaclassic-race.org/startlist', COURSE = 'https://www.betaclassic-race.org/course';
const NEWS = 'https://www.paper-of-record.org/story-two';
const SLUG = 'https://www.paper-of-record.org/news/rider-zed-wins-stage-two-and-takes-the-jersey';
const ROUTE_ROWS = '# Alpha Tour 2027 — the route\n| Stage 1 | 20 January | Northtown – Hillford | 150.5 km |\n| Stage 2 | 21 January | Hillford – Lakeside | 162 km |\nThe organisers presented the route.';
const PAGE_TEXT = {
  [ORG]: ROUTE_ROWS,
  [ORG2]: 'Stage 3, 22/01/2027: Lakeside to Mont Ventôso, 128,4 km, summit finish.',
  [ORG_OLD]: ROUTE_ROWS,
  [ORG_DEC]: ROUTE_ROWS,
  [SECOND]: 'The 2027 Alpha Tour is a three-stage race covering 441 km, from Northtown to Mont Ventoso.',
  [LISTING]: 'Alpha Tour — live: HBO Max (US), TNT Sports (UK), FloBikes (CA). Epsilon Tour — live: TNT Sports (UK).',
  [STARTLIST]: 'Start list\n1 YARROW Ann (Team One)\n2 Bo van der Quill (Team Two)\n3 Someone Else',
  [COURSE]: '# Beta Classic 2027\nThe course is 187.3 km long.',
  [NEWS]: 'Delta Monument: the organiser says the race is studied for 18 April 2027.\nThe listed day, 11 April 2027, stands until then.\nEta Road National Championships: the elite men road race is on 19 June 2027.',
  [OLD_STORY]: 'Delta Monument: an earlier article.',
  [SLUG]: 'Delta Monument: a statement about the date.',
};
const pages = () => new Map(Object.entries(PAGE_TEXT).map(([url, text]) => [url, { ok: true, domain: core.domainOf(url), text }]));
const withPage = (url, text, base = pages()) => new Map([...base, [url, { ok: true, domain: core.domainOf(url), text }]]);

const routeFact = () => ({ kind: 'route', organiserPages: [ORG, ORG2], secondSource: SECOND, stages: [
  { stageNumber: 1, date: '2027-01-20', stageType: 'flat', distanceKm: 150.5 },
  { stageNumber: 2, date: '2027-01-21', stageType: 'hilly', distanceKm: 162 },
  { stageNumber: 3, date: '2027-01-22', stageType: 'summit-finish', distanceKm: 128.4 }] });
const ukFact = () => ({ kind: 'broadcast-reported', geo: 'UK', broadcasterId: 'hbo-max-uk', source: LISTING });
const usFact = () => ({ kind: 'broadcast-reported', geo: 'US', broadcasterId: 'hbo-max', source: LISTING });
const courseFact = () => ({ kind: 'course-published', source: COURSE, distanceKm: 187.3 });

const QUEUE = [
  { id: 'beta-classic-2027', kinds: ['upcoming'], questions: ['course', 'start-list'], tier: 2 },
  { id: 'delta-monument-2027', kinds: ['watch'], questions: ['date'], tier: null },
  { id: 'alpha-tour-2027', kinds: ['upcoming'], questions: ['route', 'broadcast', 'start-list'], askGeos: ['US', 'CA', 'UK', 'AU'], tier: 3 },
  { id: 'epsilon-tour-2027', kinds: ['upcoming'], questions: ['broadcast'], askGeos: ['US', 'CA', 'UK'], tier: 3 },
  { id: 'eta-nationals-2027', kinds: ['undated'], questions: ['undated'], tier: null },
];
function world(over = {}) {
  const rs = over.races || races(), wl = over.watchlist || watchlist(), ff = over.flagsFile || { $comment: 'c', flags: [] };
  const input = { runDate: over.runDate || RUN, clockDate: over.clockDate, year: YEAR, races: rs, watchlist: wl, rights: over.rights || rights(), flagsFile: ff, registry,
    queue: over.queue || QUEUE, research: over.research || {}, uci: over.uci || {}, pages: over.pages || pages(), facts: over.facts || [] };
  const ctx = { runDate: input.runDate, clockDate: over.clockDate, year: YEAR, raceById: new Map(rs.map(r => [r.id, r])), watchlistById: new Map(wl.entries.map(e => [e.id, e])),
    queue: new Map(input.queue.map(q => [q.id, { questions: q.questions || [], askGeos: q.askGeos || [] }])), registry, pages: input.pages, flags: ff.flags };
  return { input, ctx };
}
const validate = (file, over) => core.validateFactsFile(file, file && file.id, world(over).ctx);
const run = (facts, over = {}) => core.derive(world({ ...over, facts }).input);
const OK = { calls: 1, ok: true, apiFailed: false };
const urlsOf = f => f.sources.map(core.decodeSource);
const mkFlag = (raceId, code, params = {}, extra = {}) => { const f = { id: '', raceId, code, params, sources: [], openedOn: '2027-01-05', lastSeenOn: '2027-01-05', ...extra }; f.id = core.flagId(f); return f; };
const closed = (file, as, on = '2027-01-13') => { const f = clone(file); for (const x of f.flags) if (!x.closedOn) { x.closedOn = on; x.closedAs = as; } return f; };

// ================================================================================================
// PART 1 — the pure core
// ================================================================================================

test('enums: the stage types are the schema\'s', () => { eq([...core.STAGE_TYPES].sort(), [...ENUMS.STAGE_TYPE_ENUM].sort()); });

test('url atoms: accept plain https, reject everything else', () => {
  for (const u of ['https://www.alphatour-race.org/route', 'https://7plus.com.au/tour?x=1&y=2', 'https://www.uci.org/competition-details/2027/ROA/79712']) eq(core.urlProblems(u), [], u);
  for (const u of ['http://www.alphatour-race.org/route', 'https://www.alphatour-race.org/a b', 'https://user:pw@alphatour-race.org/', 'https://alphatour-race.org:8443/x',
    'https://en.wikipedia.org/wiki/Alpha_Tour', 'https://www.facebook.com/alphatour', 'https://xn--alphatur-9za.org/route', 'https://www.alphatоur-race.org/route',
    'https://www.alphatour-race.org/route\nRider Zed won', 'https://localhost/x', 'javascript:alert(1)', 'ftp://alphatour-race.org/x', `https://www.alphatour-race.org/${'a'.repeat(300)}`,
    'https://www.alphatour-race.org/"quoted"', '', null, 42, ['https://www.alphatour-race.org/route'], { url: 'https://www.alphatour-race.org/route' }]) ok(core.urlProblems(u).length > 0, `accepted ${JSON.stringify(u)}`);
});

test('text matching is case- and diacritic-insensitive and whole-word', () => {
  const t = core.foldText('Arrivée à Mont Ventôso (Saint-Léonard) 164,9 km');
  ok(core.hasPhrase(t, 'Mont Ventoso') && core.hasPhrase(t, 'mont ventôso') && core.hasPhrase(t, 'Saint Léonard'));
  ok(!core.hasPhrase(t, 'Mont Vent') && !core.hasPhrase(t, 'Leon'));
});
test('a distance counts as printed only with its unit or alone in a table cell — never as a bare number', () => {
  for (const [l, n] of [['164,9 km', 164.9], ['about 162 km', 162], ['162.0 km', 162], ['Distance: 164.9km', 164.9], ['165 kilometres', 165], ['| 3 | 22 Jan | 164.9 |', 164.9], ['| Stage 3 | **128.4** | summit |', 128.4]]) ok(core.printsKm(l, n), `${l} / ${n}`);
  for (const [l, n] of [['1620 km', 162], ['162.4 km', 162], ['164.95 km', 164.9], ['| Stage 4 | 20 January | 143 km |', 20], ['| 4 | 20 January | 12 km |', 4], ['Stage 162 of the season', 162], ['20 January', 20], ['3,162 km', 162]]) ok(!core.printsKm(l, n), `${l} / ${n}`);
});
test('a day counts as printed in words, or in figures that can be nothing else', () => {
  for (const l of ['Tuesday, 19 January 2027', 'January 19', 'January 19, 2027', 'Jan. 19th', '19/01', '19.01.2027', '19/1/27', '2027-01-19', 'mardi 19 janvier', '19 de enero', 'Dienstag, 19. Januar', '19 gennaio']) ok(core.printsDay(l, '2027-01-19'), l);
  for (const l of ['119 km', '29 January', '19 February', '1/19/2027 11:00', 'Stage 19', '2019', '191 January', '19.1 km', '19-1 formation', '18-19 January', 'January 19-24']) ok(!core.printsDay(l, '2027-01-19'), l);
  ok(core.printsDay('1er mars', '2027-03-01') && core.printsDay('3 août', '2027-08-03') && !core.printsDay('13 mars', '2027-03-01'));
  // A decimal or a score is never a date: "3.2" is not 3 February, "4-2" is not 4 February.
  for (const [l, d] of [['Final climb: 3.2 km', '2027-02-03'], ['4-2 formation', '2027-02-04'], ['Stage 3 - 2 riders per team', '2027-02-03'], ['3/2', '2027-02-03'], ['Stage 2/6', '2027-06-02']]) ok(!core.printsDay(l, d), l);
  // A line that names a weekday must name the right one (19 January 2027 is a Tuesday): last edition's table gives itself away.
  ok(!core.printsDay('Wednesday, 19 January', '2027-01-19') && !core.printsDay('mercredi 19 janvier', '2027-01-19') && core.printsDay('Tuesday to Sunday, from 19 January', '2027-01-19'));
  ok(core.printsYear('Route 2027', 2027) && !core.printsYear('20270 km', 2027) && !core.printsYear('Route 2026', 2027));
});
test('stage markers: a number marks a stage only where the page says "stage"', () => {
  const m = (l, skip) => core.stageMarks(core.fold(l), skip);
  eq(m('| Stage 1 | 20 January | 150.5 km |').words, [1]); eq(m('Étape 12 : 160 km').words, [12]); eq(m('3ª etapa, 21 de enero').words, [3]); eq(m('2e étape').words, [2]); eq(m('4. Etappe').words, [4]); eq(m('Tappa n. 7').words, [7]);
  eq(m("MEN'S STAGE 4 - Friday, 22 January 2027").words, [4]); eq(m("WOMEN'S STAGE 1 - Friday", new Set(['women', 'womens'])).words, [], "another race's stage is not this race's");
  for (const l of ['a 5 stage race', 'on January 19 a stage finish at altitude', 'stages 1-3 are flat', '150 km', 'https://x.org/stages/stage-2-route', 'the 2027 stage race']) eq(m(l).words, [], l);
  eq(m('January 19 Stage 1 starts').words, [1]); eq(m('the 5th stage').words, [5]); eq(m('1a etapa').words, [1]);
  eq(m('| 3 | 22 January | Lakeside | 128.4 km |').cell, 3); eq(m('| 3 | 128.4 |').cell, null, 'two cells are not a route row');
  ok(m('Prologue: 5.4 km').prologue && m('Prólogo').prologue && !m('a prolonged climb').prologue);
});
test('registrable domains', () => {
  eq(core.registrableDomain('www.tourdownunder.com.au'), 'tourdownunder.com.au'); eq(core.registrableDomain('velo.outsideonline.com'), 'outsideonline.com');
  eq(core.registrableDomain('www.bbc.co.uk'), 'bbc.co.uk'); eq(core.registrableDomain('sporza.be'), 'sporza.be');
});
test('a broadcaster\'s sister sites are not broadcaster-independent', () => {
  const own = core.allBroadcasterDomains(registry);
  for (const d of ['flobikes.com', 'flosports.tv', 'tntsports.co.uk', 'nbcsports.com', 'eurosport.co.uk', 'discoveryplus.co.uk', 'stan.com.au', 'sbs.com.au', 'hbomax.com', 'max.com', 'peacocktv.com', '7plus.com.au']) ok(own.has(d), d);
  ok(!own.has('coursedujour.com') && !own.has('cyclingnews.com'));
});

// ---- naming a race -----------------------------------------------------------------------------------
const REAL = (() => {
  const data = JSON.parse(fs.readFileSync(path.join(ROOT, 'data', 'race-data.json'), 'utf8')), wl = JSON.parse(fs.readFileSync(path.join(ROOT, 'data', 'calendar-watchlist.json'), 'utf8'));
  return { year: data.event.year, subjects: [...data.races, ...wl.entries].map(s => ({ id: s.id, name: s.name, gender: s.gender, discipline: s.discipline, matchNames: s.matchNames })) };
})();
const real = id => { const s = REAL.subjects.find(x => x.id === id); if (!s) throw new Error(`no such subject in the data: ${id}`); return s; };
test('naming: EVERY race and watchlist entry in the data is named by a plain page about it', () => {
  const parts = name => name.split(/\s+[|\-–—]\s+|:\s+/);
  const missed = [];
  for (const s of REAL.subjects) {
    const plain = [`The ${s.name} ${REAL.year} takes place soon.`, `${REAL.year} ${parts(s.name).reverse().join('. ').replace(/[’']s\b/g, '')}.`, `${s.name.replace(/Cyclocross/g, 'Cyclo-cross')} ${REAL.year}: where to watch`];
    plain.forEach((text, i) => { if (!core.textNamesRace(text, s)) missed.push(`${s.id} #${i}: ${text}`); });
  }
  ok(REAL.subjects.length > 350, 'the data files were not read'); eq(missed, []);
});
test('naming: no page about the women\'s or the men\'s race of an event names the other one', () => {
  const crossed = [];
  for (const a of REAL.subjects) {
    const page = `The ${a.name} ${REAL.year} takes place soon.`, ka = core.nameProfile(a);
    for (const b of REAL.subjects) {
      if (a === b || a.gender === b.gender || !['men', 'women'].includes(a.gender) || !['men', 'women'].includes(b.gender)) continue;
      const kb = core.nameProfile(b);
      if (ka.events[0].join(' ') !== kb.events[0].join(' ')) continue;                 // the same event, the other gender
      if (core.textNamesRace(page, b)) crossed.push(`${a.name}  ==>  ${b.name}`);
    }
  }
  eq(crossed, []);
});
test('naming: the pages the reviewers tried', () => {
  const names = (text, id) => core.textNamesRace(text, real(id));
  ok(names('2027 UCI Road World Championships. Men Elite Road Race.', 'world-championships-men-s-road-race-2027'));
  ok(!names('2027 UCI Road World Championships. Men Elite Road Race.', 'world-championships-women-s-road-race-2027') && !names('2027 UCI Road World Championships. Men Elite Road Race.', 'world-championships-men-s-tt-2027'));
  ok(names('US Pro Road National Championships 2027 - Elite Men Road Race', 'us-road-nationals-men-2027') && !names('US Pro Road National Championships 2027 - Elite Men Road Race', 'us-road-nationals-women-2027'));
  // a page about the whole event names every race of it
  for (const id of ['us-road-nationals-men-2027', 'us-road-nationals-women-2027']) ok(names('USA Cycling Pro Road National Championships will be held in Charleston', id), id);
  ok(names('UCI Cyclo-cross World Championships 2027 — where to watch the Men Elite race', 'cx-world-championships-2027-men') && !names('UCI Cyclo-cross World Championships 2027 — where to watch the Men Elite race', 'cx-world-championships-2027-women'));
  ok(!names('UCI Cyclo-cross World Championships 2027: Men Elite', 'world-championships-men-s-road-race-2027'), 'another discipline\'s championships');
  ok(names('Paris-Roubaix is postponed', 'paris-roubaix-2027') && !names('Paris-Roubaix is postponed', 'paris-roubaix-women-2027'));
  ok(names('Paris-Roubaix Femmes avec Zwift is postponed', 'paris-roubaix-women-2027') && !names('Paris-Roubaix Femmes avec Zwift is postponed', 'paris-roubaix-2027'));
  ok(!names('Tour de Suisse Women 2027 route', 'tour-de-suisse-2027') && !names('Tour de Suisse 2027 route', 'tour-de-suisse-women-2027'));
  ok(names('World Cup Benidorm: TV guide', 'cx-world-cup-benidorm-2027-men') && names("Santos Women's Tour Down Under", 'women-tour-down-under-2027') && !names('Santos Tour Down Under', 'women-tour-down-under-2027'));
  ok(!names('Liège-Bastogne-Liège U23', 'liege-bastogne-liege-2027') && !names('Bretagne Classic - Ouest France', 'tour-de-france-2027') && !names('Ouest France reports', 'bretagne-classic-ouest-france-2027'));
});
test('naming: a saved page is named by its text, its address path or its host — never by a query string; a research-stopping flag needs the text', () => {
  const delta = races()[5], page = text => ({ text });
  ok(core.sourceNamesRace(page('The Delta Monument moves.'), 'https://www.x-site.org/a', delta) && core.sourceNamesRace(page('The race moves.'), 'https://www.x-site.org/news/delta-monument-date', delta));
  ok(core.sourceNamesRace(page('The race moves.'), 'https://www.deltamonument.org/news', delta));
  ok(!core.sourceNamesRace(page('The race moves.'), 'https://www.x-site.org/news?race=delta-monument', delta), 'a query string names nothing');
  ok(!core.sourceNamesRace(page('The race moves.'), 'https://www.x-site.org/news/delta-monument-date', delta, { textOnly: true }));
  ok(!core.sourceNamesRace(undefined, 'https://www.deltamonument.org/news', delta));
});

test('facts: a complete valid file is accepted', () => {
  eq(validate({ id: 'alpha-tour-2027', facts: [routeFact(), ukFact(), usFact()] }), []);
  eq(validate({ id: 'beta-classic-2027', facts: [{ kind: 'start-list-published', source: STARTLIST }, courseFact()] }), []);
  eq(validate({ id: 'delta-monument-2027', facts: [{ kind: 'story-development', sources: [NEWS] }, { kind: 'organiser-announced-date', date: '2027-04-18', sources: [NEWS] }] }), []);
  eq(validate({ id: 'delta-monument-2027', facts: [{ kind: 'date-confirmed-by-organiser', date: '2027-04-11', source: NEWS }] }), []);
  eq(validate({ id: 'eta-nationals-2027', facts: [{ kind: 'undated-date-published', date: '2027-06-19', sources: [NEWS] }] }), []);
  eq(validate({ id: 'alpha-tour-2027', facts: [] }), []);
});
test('facts: a cancellation or an announced date can be filed for a race that is not queued today; nothing else can', () => {
  const unqueued = { queue: QUEUE.filter(q => q.id !== 'delta-monument-2027') };
  eq(validate({ id: 'delta-monument-2027', facts: [{ kind: 'cancellation-reported', sources: [NEWS] }] }, unqueued), []);
  eq(validate({ id: 'delta-monument-2027', facts: [{ kind: 'organiser-announced-date', date: '2027-04-18', sources: [NEWS] }] }, unqueued), []);
  ok(validate({ id: 'delta-monument-2027', facts: [{ kind: 'story-development', sources: [NEWS] }] }, unqueued).length > 0);
  ok(validate({ id: 'eta-nationals-2027', facts: [{ kind: 'cancellation-reported', sources: [NEWS] }] }, { queue: QUEUE.filter(q => q.id !== 'eta-nationals-2027') }).length > 0, 'a watchlist entry only on its Monday');
  ok(validate({ id: 'gamma-race-2027', facts: [{ kind: 'cancellation-reported', sources: [NEWS] }] }).length > 0, 'never from the start day on');
  // … and an open story-development flag suppresses neither
  const ff = { $comment: 'c', flags: [mkFlag('delta-monument-2027', 'story-development')] };
  eq(validate({ id: 'delta-monument-2027', facts: [{ kind: 'cancellation-reported', sources: [NEWS] }] }, { flagsFile: ff }), []);
});

const rejects = (label, file, over) => test(`facts reject: ${label}`, () => { ok(validate(file, over).length > 0, 'was accepted'); });
const alpha = (...facts) => ({ id: 'alpha-tour-2027', facts });
const beta = (...facts) => ({ id: 'beta-classic-2027', facts });
const delta = (...facts) => ({ id: 'delta-monument-2027', facts });
const eta = (...facts) => ({ id: 'eta-nationals-2027', facts });
const withStage = (i, patch) => { const f = routeFact(); f.stages[i] = { ...f.stages[i], ...patch }; return alpha(f); };
rejects('unknown top-level key', { id: 'alpha-tour-2027', facts: [], note: 'Rider Zed looks strong' });
rejects('unknown key on a fact', alpha({ ...routeFact(), comment: 'x' }));
rejects('unknown key on a stage', withStage(0, { description: 'Rider Zed wins here' }));
rejects('a stage name supplied by the agent', withStage(0, { name: 'Stage 1: Zed wins' }));
rejects('a place name supplied by the agent (no free text is an atom: a town slot could carry a headline)', withStage(0, { start: 'Northtown', finish: 'Hillford' }));
rejects('unknown kind', alpha({ kind: 'favorites', text: 'Rider Zed' }));
rejects('id that is not a race', { id: 'no-such-race-2027', facts: [] });
rejects('a route for a race that is not in today\'s queue', alpha(routeFact()), { queue: QUEUE.filter(q => q.id !== 'alpha-tour-2027') });
rejects('a race that starts on the run date', { id: 'gamma-race-2027', facts: [] }, { queue: [...QUEUE, { id: 'gamma-race-2027', kinds: ['upcoming'] }] });
rejects('a race that starts on the REAL day although the run date is earlier (a run that crossed midnight)', beta({ kind: 'start-list-published', source: STARTLIST }), { clockDate: '2027-01-15' });
rejects('a cancelled race', { id: 'zeta-gp-2027', facts: [] }, { queue: [...QUEUE, { id: 'zeta-gp-2027', kinds: ['upcoming'] }] });
rejects('a fact whose question is not asked today', delta({ kind: 'start-list-published', source: STARTLIST }));
rejects('a route when a flag already answers the route question', alpha(routeFact()), { queue: QUEUE.map(q => (q.id === 'alpha-tour-2027' ? { ...q, questions: ['broadcast'] } : q)) });
rejects('a route for a race that has a stage list (its question is never asked)', { id: 'epsilon-tour-2027', facts: [{ ...routeFact(), stages: routeFact().stages.slice(0, 2).map((s, i) => ({ ...s, date: core.addDays('2027-01-21', i) })) }] });
rejects('a page that was not scraped in this run', alpha({ ...routeFact(), secondSource: 'https://www.velo-paper.org/alpha-route' }));
rejects('organiser page on a press site', alpha({ ...routeFact(), organiserPages: [SECOND], secondSource: ORG }));
for (const host of ['zed.substack.com', 'medium.com', 'zed.github.io', 'zed.blogspot.com']) rejects(`organiser page on a site anyone can publish on (${host})`, alpha({ ...routeFact(), organiserPages: [`https://${host}/alpha-tour-route`] }), { pages: withPage(`https://${host}/alpha-tour-route`, ROUTE_ROWS) });
rejects('second source on the organiser\'s own site', alpha({ ...routeFact(), secondSource: ORG2, organiserPages: [ORG] }));
rejects('route on a one-day race', beta(routeFact()), { queue: QUEUE.map(q => (q.id === 'beta-classic-2027' ? { ...q, questions: ['route'] } : q)) });
rejects('stage numbers out of order', withStage(1, { stageNumber: 3 }));
rejects('stage dates out of order', withStage(1, { date: '2027-01-19' }));
rejects('two stages on one day', withStage(1, { date: '2027-01-20' }));
rejects('a day without an entry (the days between first and last are not the agent\'s to choose)', withStage(2, { date: '2027-01-23' }));
rejects('a date that is not a date', withStage(0, { date: '2027-02-30' }));
rejects('stage type outside the enum', withStage(0, { stageType: 'sprint' }));
rejects('distance as a string', withStage(0, { distanceKm: '150.5' }));
rejects('an implausible distance', withStage(0, { distanceKm: 1505 }));
rejects('a single stage', alpha({ ...routeFact(), stages: routeFact().stages.slice(0, 1) }));
rejects('a rest day with a distance', alpha({ ...routeFact(), stages: [routeFact().stages[0], { stageNumber: 0, date: '2027-01-21', stageType: 'rest-day', distanceKm: 0 }, { ...routeFact().stages[2], stageNumber: 2 }] }));
rejects('route together with route-published-not-added', alpha(routeFact(), { kind: 'route-published-not-added', source: ORG }));
rejects('broadcaster id not in the registry', alpha({ ...ukFact(), broadcasterId: 'stan-sport' }));
rejects('broadcaster id of another region', alpha({ ...ukFact(), broadcasterId: 'peacock' }));
rejects('registry entry that cannot be reported by id', alpha({ ...ukFact(), broadcasterId: 'gcn-plus' }));
rejects('a broadcaster NAME from the agent', alpha({ ...ukFact(), broadcaster: 'Zed TV' }));
rejects('a landing URL from the agent (no agent-typed address is ever published)', alpha({ ...ukFact(), url: 'https://www.hbomax.com/gb/en/news/rider-zed-takes-the-title' }));
rejects('coverage or basis from the agent', alpha({ ...ukFact(), coverage: 'live', basis: 'edition-confirmed' }));
rejects('geo outside the four', alpha({ ...ukFact(), geo: 'BE' }));
rejects('a region that is not asked today', { id: 'epsilon-tour-2027', facts: [{ kind: 'broadcast-reported', geo: 'AU', broadcasterId: '7plus', source: LISTING }] });
rejects('a broadcast report for a race that is not asked about broadcast', beta(ukFact()));
rejects('two broadcast facts for one region', alpha(ukFact(), ukFact()));
rejects('a report and "not in registry" for one region', alpha(ukFact(), { kind: 'broadcaster-not-in-registry', geo: 'UK', source: LISTING }));
for (const own of ['https://www.flobikes.com/events/1-alpha', 'https://www.flosports.tv/schedule', 'https://www.tntsports.co.uk/cycling/alpha-tour']) {
  rejects(`a broadcaster's own page as the source (${core.domainOf(own)})`, alpha({ ...usFact(), broadcasterId: 'flobikes', source: own }), { pages: withPage(own, 'Watch Alpha Tour on FloBikes (US)') });
}
rejects('a race-only kind on a watchlist entry', eta({ kind: 'start-list-published', source: STARTLIST }));
rejects('a watchlist kind on a race', alpha({ kind: 'undated-date-published', date: '2027-06-19', sources: [NEWS] }));
rejects('an undated date that is the window already on file (old news: what is missing is the day of this race)', eta({ kind: 'undated-date-published', date: '2027-06-14', endDate: '2027-06-20', sources: [NEWS] }));
test('facts reject: the dates of a watchlist stage race that are exactly its window on file — and accept other dates inside it', () => {
  const wl = watchlist(); Object.assign(wl.entries[2], { raceFormat: 'stage-race', expectedWindow: { from: '2027-08-01', to: '2027-08-05' } });
  const over = { watchlist: wl, queue: [...QUEUE, { id: 'iota-tour-2027', kinds: ['undated'], questions: ['undated'] }] };
  ok(validate({ id: 'iota-tour-2027', facts: [{ kind: 'undated-date-published', date: '2027-08-01', endDate: '2027-08-05', sources: [NEWS] }] }, over).some(p => p.includes('already on file')));
  eq(validate({ id: 'iota-tour-2027', facts: [{ kind: 'undated-date-published', date: '2027-08-02', endDate: '2027-08-05', sources: [NEWS] }] }, over), []);
});
rejects('several days for a one-day watchlist race', eta({ kind: 'undated-date-published', date: '2027-06-18', endDate: '2027-06-19', sources: [NEWS] }));
rejects('an announced date in the past', delta({ kind: 'organiser-announced-date', date: '2027-01-10', sources: [NEWS] }));
rejects('an announced date of another season', delta({ kind: 'organiser-announced-date', date: '2028-04-09', sources: [NEWS] }));
rejects('an announced date equal to the listed date', delta({ kind: 'organiser-announced-date', date: '2027-04-11', sources: [NEWS] }));
rejects('an announced date far before the listed one (it would stop research for months)', delta({ kind: 'organiser-announced-date', date: '2027-01-13', sources: [NEWS] }));
rejects('an announced date and a confirmation of the listed date together', delta({ kind: 'organiser-announced-date', date: '2027-04-18', sources: [NEWS] }, { kind: 'date-confirmed-by-organiser', date: '2027-04-11', source: NEWS }));
rejects('date-confirmed with another date', delta({ kind: 'date-confirmed-by-organiser', date: '2027-04-18', source: NEWS }));
rejects('story-development on a race with no story', alpha({ kind: 'story-development', sources: [NEWS] }), { queue: QUEUE.map(q => (q.id === 'alpha-tour-2027' ? { ...q, questions: ['date'] } : q)) });
rejects('story-development that cites only what the story already cites', delta({ kind: 'story-development', sources: [OLD_STORY] }));
rejects('course-published on a stage race', alpha(courseFact()));
rejects('course-published without the organiser\'s distance', beta({ kind: 'course-published', source: COURSE }));
rejects('course-published on a race whose page already lists a distance', delta(courseFact()), { queue: QUEUE.map(q => (q.id === 'delta-monument-2027' ? { ...q, questions: ['course'] } : q)) });
rejects('route-differs-from-stages on a race without stages', alpha({ kind: 'route-differs-from-stages', source: ORG }));
rejects('a flag fact with free text', alpha({ kind: 'cancellation-reported', sources: [NEWS], reason: 'Rider Zed is injured' }));
rejects('a cancellation together with another fact', alpha({ kind: 'cancellation-reported', sources: [NEWS] }, ukFact()));
rejects('thirteen facts', alpha(...Array.from({ length: 13 }, () => ({ kind: 'cancellation-reported', sources: [NEWS] }))));
rejects('a file that is a list', [routeFact()]);
test('facts reject: file name and id disagree', () => { ok(core.validateFactsFile({ id: 'alpha-tour-2027', facts: [] }, 'beta-classic-2027', world().ctx).length > 0); });

// ---- templates -----------------------------------------------------------------------------------
test('templates: stage names, descriptions, course summary (verbatim) — numbers and enum values, no place, no claim of "official"', () => {
  const r = run([alpha(routeFact())], { research: { 'alpha-tour-2027': OK } }).changed.get('alpha-tour-2027');
  eq(r.stages, [
    { stageNumber: 1, name: 'Stage 1', stageType: 'flat', terrain: ['flat'], distance: 150.5, date: '2027-01-20', platform: 'TBD', url: 'TBD', description: 'Flat stage of 150.5 km.' },
    { stageNumber: 2, name: 'Stage 2', stageType: 'hilly', terrain: ['hilly'], distance: 162, date: '2027-01-21', platform: 'TBD', url: 'TBD', description: 'Hilly stage of 162 km.' },
    { stageNumber: 3, name: 'Stage 3', stageType: 'summit-finish', terrain: ['mountain', 'summit-finish'], distance: 128.4, date: '2027-01-22', platform: 'TBD', url: 'TBD', description: 'Stage of 128.4 km with a summit finish.' }]);
  eq(r.raceDetails.courseSummary, 'The stage list on this page was added from the published route: 3 stages, 441 km in total. By type: 1 flat stage, 1 hilly stage, 1 summit-finish stage.');
  eq(r.distance, 441);
  ok(r.stages.every(s => !('stageDetails' in s)), 'no stageDetails is ever written');
});
test('templates: time trials, prologue, rest day', () => {
  eq(core.TEMPLATES.stageName({ stageNumber: 4, stageType: 'itt' }), 'Stage 4 (ITT)'); eq(core.TEMPLATES.stageDescription({ stageType: 'itt', distanceKm: 12 }), 'Individual time trial of 12 km.');
  eq(core.TEMPLATES.stageName({ stageNumber: 2, stageType: 'ttt' }), 'Stage 2 (TTT)'); eq(core.TEMPLATES.stageDescription({ stageType: 'ttt', distanceKm: 18 }), 'Team time trial of 18 km.');
  eq(core.TEMPLATES.stageName({ stageNumber: 0, stageType: 'prologue' }), 'Prologue'); eq(core.TEMPLATES.stageDescription({ stageType: 'prologue', distanceKm: 5.4 }), 'Prologue time trial of 5.4 km.');
  eq(core.TEMPLATES.stageName({ stageNumber: 0, stageType: 'rest-day' }, 2), 'Rest Day 2'); eq(core.TEMPLATES.stageDescription({ stageType: 'rest-day' }), 'Rest day.');
  eq(core.TEMPLATES.stageDescription({ stageType: 'mountain', distanceKm: 140 }), 'Mountain stage of 140 km.');
  eq(core.TEMPLATES.courseSummary([{ stageType: 'prologue', distanceKm: 5.4 }, { stageType: 'flat', distanceKm: 150 }, { stageType: 'rest-day' }, { stageType: 'itt', distanceKm: 20.6 }]),
    'The stage list on this page was added from the published route: a prologue and 2 stages, 176 km in total. By type: 1 flat stage, 1 individual time trial. There is 1 rest day.');
});
test('templates: the note ADDED when stages are added; and no template calls anything official, final or confirmed', () => {
  eq(core.TEMPLATES.routeNote({ runDate: RUN }),
    'A route for this edition has since been published, and the stage list on this page was added from it on 12 January 2027. Text on this page that was written earlier may predate the route and is under review.');
  eq(Object.keys(core.TEMPLATES).sort(), ['courseSummary', 'routeNote', 'stageDescription', 'stageName'], 'a new template needs a verbatim test');
  const everything = [core.TEMPLATES.routeNote({ runDate: RUN }), core.TEMPLATES.courseSummary(routeFact().stages), ...core.STAGE_TYPES.map(t => core.TEMPLATES.stageDescription({ stageType: t, distanceKm: 100 })),
    ...Object.values(core.KIND_LABELS).map(f => f(3)), core.flagLabel(mkFlag('r-2027', 'date-confirmed-by-organiser', { date: RUN })), core.flagLabel(mkFlag('r-2027', 'organiser-announced-date', { date: RUN })),
    core.flagLabel(mkFlag('r-2027', 'route-published-prose-stale', { stages: 3 })), core.flagLabel(mkFlag('r-2027', 'course-published', { publishedKm: 180 }))].join(' ');
  ok(!/official|final\b|confirmed|verified/i.test(everything), everything);
});

// ---- derive: route -------------------------------------------------------------------------------
test('route: stages are added; the course summary becomes the template; every hand-written note STAYS and one template note is added', () => {
  const out = run([alpha(routeFact())], { research: { 'alpha-tour-2027': OK } });
  const before = races().find(r => r.id === 'alpha-tour-2027'), r = out.changed.get('alpha-tour-2027');
  eq(Object.keys(r).filter(k => !core.deepEqual(r[k], before[k])).sort(), ['distance', 'editorialNotes', 'raceDetails', 'stages']);
  eq(r.raceDetails.narratives, before.raceDetails.narratives);
  eq(r.editorialNotes.slice(0, 3), before.editorialNotes, 'no hand-written note is replaced or removed');
  eq(r.editorialNotes[3], { kind: 'general', text: core.TEMPLATES.routeNote({ runDate: RUN }) }); eq(r.editorialNotes.length, 4);
  eq(out.opened.map(f => f.id), ['alpha-tour-2027:route-published-prose-stale:2027-01-12']);
  eq(out.opened[0].params, { stages: 3 }); eq(urlsOf(out.opened[0]), [ORG, ORG2, SECOND]);
  eq(out.rebuild, [{ id: 'alpha-tour-2027', mode: 'stages' }]); ok(out.rebuildIndex);
  eq(out.applied, [{ id: 'alpha-tour-2027', kinds: ['stage list added (3 racing days)'] }]);
  eq(r.raceDate, before.raceDate); eq(r.endDate, before.endDate); eq(r.topRiders, before.topRiders); eq(r.description, before.description); eq(r.broadcast, before.broadcast);
});
test('route: every string the write puts on the page is a template string — whatever the cited pages say', () => {
  // Pages full of headlines: nothing of them can travel, because no atom of a route is text.
  const noisy = `${ROUTE_ROWS}\n## Rider Zed Wins Again\nRival Quux Crashes Out As Zed Takes The Jersey`;
  const r = run([alpha(routeFact())], { pages: withPage(ORG, noisy, withPage(SECOND, `${PAGE_TEXT[SECOND]} Zed Wins Stage Two.`)) }).changed.get('alpha-tour-2027'), before = races()[2];
  const added = [...r.stages.flatMap(s => [s.name, s.description, s.platform, s.url, s.stageType, s.date, ...s.terrain]), r.raceDetails.courseSummary, r.editorialNotes[3].text];
  const TEMPLATE = /^(Stage \d{1,2}( \((ITT|TTT)\))?|Prologue|Rest Day \d|TBD|\d{4}-\d{2}-\d{2}|[a-z-]+|(Flat|Hilly|Mountain) stage of [\d.]+ km\.|Stage of [\d.]+ km with a summit finish\.|(Individual|Team|Prologue) time trial of [\d.]+ km\.|Rest day\.|The stage list on this page was added from the published route: (a prologue and )?\d+ stages?, \d+ km in total\. By type: [a-z0-9 ,-]+\.( There (is|are) \d rest days?\.)?|A route for this edition has since been published, and the stage list on this page was added from it on \d{1,2} [A-Z][a-z]+ \d{4}\. Text on this page that was written earlier may predate the route and is under review\.)$/;
  for (const s of added) ok(TEMPLATE.test(s), `not a template string: ${s}`);
  ok(!/zed|quux|rival|northtown|hillford/i.test(JSON.stringify(r).replace(JSON.stringify(before.topRiders), '')), 'a word of a cited page reached the race');
});
// A route page that is not about this race or edition (usually last edition's page, before the new route is
// out): nothing was published, so the fact is dropped, no flag opens and the route question stays open.
const notThisEdition = (label, mutate, over, reason) => test(`route is dropped, not flagged: ${label}`, () => {
  const f = routeFact(); mutate(f);
  eq(validate(alpha(f), over), []);
  const out = run([alpha(f)], { research: { 'alpha-tour-2027': OK }, ...over });
  ok(!(out.changed.get('alpha-tour-2027')?.stages || []).length, 'a stage list was written');
  eq(out.opened, []);
  eq(out.outcomes.map(o => [o.kind, o.outcome, o.reason]), [['route', 'dropped', reason]]);
  eq(out.checked.includes('alpha-tour-2027'), reason !== 'race-not-named-on-route-page', 'a wrong page is not a check; last edition\'s page is');
});
const degraded = (label, mutate, over, reason, code = 'route-published-not-added', stage) => test(`route is flagged, not written: ${label}`, () => {
  const f = routeFact(); mutate(f);
  eq(validate(alpha(f), over), []);
  const out = run([alpha(f)], over);
  ok(!out.changed.has('alpha-tour-2027'), 'the race was written');
  eq(out.opened.map(x => x.code), [code]);
  if (reason) eq(out.opened[0].params.reason, reason);
  if (stage !== undefined) eq(out.opened[0].params.stage, stage);
});
degraded('a distance that is not on the stage\'s row', f => { f.stages[0].distanceKm = 151; }, {}, 'stage-not-on-one-row', undefined, 1);
degraded('distances taken from each other\'s rows (a mis-copied table)', f => { f.stages[0].distanceKm = 162; f.stages[1].distanceKm = 150.5; }, {}, 'stage-not-on-one-row', undefined, 1);
degraded('a stage typed as another stage\'s day: the page\'s rows are a day later than the facts', () => {},
  { pages: withPage(ORG, ROUTE_ROWS.replace('20 January', '19 January').replace('21 January', '20 January')) }, 'stage-not-on-one-row', undefined, 1);
degraded('number, day and distance all on the page, but not together: the row has no date and a date stands elsewhere', () => {},
  { pages: withPage(ORG, '# Alpha Tour 2027\n| Stage 1 | Northtown – Hillford | 150.5 km |\n| Stage 2 | Hillford – Lakeside | 162 km |\n\nThe race runs from 20 January to 22 January; the second day is 21 January.') }, 'stage-not-on-one-row', undefined, 1);
degraded('a table with no dates, and climb lengths below it that look like dates', () => {},
  { pages: withPage(ORG, '# Alpha Tour 2027\n| Stage 1 | Northtown – Hillford | 150.5 km | Final climb: 20.1 km |\n| Stage 2 | Hillford – Lakeside | 162 km | Final climb: 21.1 km |') }, 'stage-not-on-one-row', undefined, 1);
degraded('a page that marks a stage beyond the list\'s last (the list is shorter than the route)', () => {},
  { pages: withPage(ORG, `${ROUTE_ROWS}\n| Stage 4 | 23 January | Lakeside – Farfield | 99 km |`) }, 'stage-count-differs-from-page');
notThisEdition('a page that does not name the race (a site about something else)', f => { f.organiserPages = ['https://www.some-site.org/route', 'https://www.some-site.org/stages/3']; },
  { pages: withPage('https://www.some-site.org/route', ROUTE_ROWS.replace('Alpha Tour', 'The race'), withPage('https://www.some-site.org/stages/3', PAGE_TEXT[ORG2])) }, 'race-not-named-on-route-page');
notThisEdition('pages that never mention the season (another edition\'s route)', () => {},
  { pages: withPage(ORG, ROUTE_ROWS.replace('2027', '2026'), withPage(ORG2, PAGE_TEXT[ORG2].replace('/2027', '/27'))) }, 'season-not-on-route-page');
notThisEdition('a page whose address carries another year (not a validation error: it is a fact about the page)', f => { f.organiserPages = [ORG_OLD, ORG2]; }, {}, 'address-carries-another-year');
degraded('a second source about another edition', () => {}, { pages: withPage(SECOND, PAGE_TEXT[SECOND].replace('2027', '2026')) }, 'second-source-not-about-this-edition');
degraded('a second source that gives another number of stages', () => {}, { pages: withPage(SECOND, PAGE_TEXT[SECOND].replace('three-stage', 'four-stage')) }, 'second-source-stage-count-differs');
degraded('a second source that says nothing about the number of stages', () => {}, { pages: withPage(SECOND, 'The 2027 Alpha Tour covers 441 km.') }, 'second-source-stage-count-differs');
degraded('a second source with another total and too few of the stage distances', () => {}, { pages: withPage(SECOND, 'The 2027 Alpha Tour is a three-stage race covering 480 km; the opener is 150.5 km.') }, 'second-source-distances-differ');
degraded('route dates outside the calendar window', f => { f.stages.forEach((s, i) => { s.date = core.addDays('2027-01-21', i); }); },
  { pages: withPage(ORG, ROUTE_ROWS.replace('20 January', '21 January').replace('| 21 January | Hillford', '| 22 January | Hillford'), withPage(ORG2, PAGE_TEXT[ORG2].replace('22/01', '23/01'))) }, null, 'route-dates-differ-from-calendar');

test('route: a rest day typed on the wrong day finds no row for the stages around it', () => {
  // The page: stage 1, stage 2, rest day, stage 3. The facts put the rest day after stage 1.
  const rs = races(); rs[2].endDate = '2027-01-23';
  const text = `${ROUTE_ROWS}\n| Rest day | 22 January |\n| Stage 3 | 23 January | Lakeside – Mont Ventoso | 128.4 km |`;
  const second = 'The 2027 Alpha Tour is a three-stage race covering 441 km.';
  const fact = order => ({ kind: 'route', organiserPages: [ORG], secondSource: SECOND, stages: order.map((t, i) => (t === 'rest' ? { stageNumber: 0, date: core.addDays('2027-01-20', i), stageType: 'rest-day' } : { ...routeFact().stages[t - 1], date: core.addDays('2027-01-20', i) })) });
  const go = order => run([alpha(fact(order))], { races: rs, pages: withPage(ORG, text, withPage(SECOND, second)) });
  const wrong = go([1, 'rest', 2, 3]);
  ok(!wrong.changed.size); eq(wrong.opened.map(f => [f.code, f.params]), [['route-published-not-added', { reason: 'stage-not-on-one-row', stage: 2 }]]);
  const right = go([1, 2, 'rest', 3]).changed.get('alpha-tour-2027');
  eq(right.stages.map(s => [s.name, s.date, s.distance]), [['Stage 1', '2027-01-20', 150.5], ['Stage 2', '2027-01-21', 162], ['Rest Day 1', '2027-01-22', 0], ['Stage 3', '2027-01-23', 128.4]]);
  eq(right.raceDetails.courseSummary, 'The stage list on this page was added from the published route: 3 stages, 441 km in total. By type: 1 flat stage, 1 hilly stage, 1 summit-finish stage. There is 1 rest day.');
});
test('route: a stage "card" (one paragraph) binds a stage; a paragraph that prints two days of the route binds none', () => {
  // The shape of a real organiser page: date, title, stage number and distance on separate lines of one card,
  // and a card that also carries the women's stage of the same day.
  const card = (n, day, kmText, extra = '') => `[Day ${n} teaser](https://www.alphatour-race.org/day-${n})\n\n[${day} 2027\\\n**Race Day ${n}** \\\nMEN'S STAGE ${n}\\\n\\\n- **Start:**\\\n10:40 AM, Main Street \\\n- **Distance:** ${kmText}${extra}](https://www.alphatour-race.org/day-${n})\n\n[Read more](https://www.alphatour-race.org/day-${n})`;
  const cards = `## Alpha Tour 2027 Men's Stages\n\n${card(1, 'Wednesday, 20 January', '150.5km')}\n\n${card(2, 'Thursday, 21 January', '162km')}\n\n${card(3, 'Friday, 22 January', '128.4km', "\\\n\\\nWOMEN'S STAGE 1 - Friday, 22 January 2027\\\n- **Distance:** 128.4km")}`;
  const f = { ...routeFact(), organiserPages: [ORG] };
  const out = run([alpha(f)], { pages: withPage(ORG, cards) });
  eq(out.changed.get('alpha-tour-2027').stages.map(s => s.distance), [150.5, 162, 128.4]);
  // the same cards with last edition's weekdays: refused
  eq(run([alpha(f)], { pages: withPage(ORG, cards.replace('Wednesday, 20', 'Tuesday, 20')) }).opened[0].params, { reason: 'stage-not-on-one-row', stage: 1 });
  // one paragraph for the whole route: every stage's number, day and distance are "in it", and nothing is bound
  const blob = "Alpha Tour 2027\nSTAGE 1, 20 January, 150.5 km\nSTAGE 2, 21 January, 162 km\nSTAGE 3, 22 January, 128.4 km";
  eq(run([alpha(f)], { pages: withPage(ORG, blob.replace(/\n/g, ' · ')) }).opened[0].params, { reason: 'stage-not-on-one-row', stage: 1 });
  ok(run([alpha(f)], { pages: withPage(ORG, blob) }).changed.has('alpha-tour-2027'), 'one line per stage is a row');
});
test('route: a card that prints two days of the route binds no stage (the page says the stages changed days; which is which is not the script\'s to guess)', () => {
  const card = (n, text) => `**Stage ${n}**\\\n${text}`;
  const moved = `# Alpha Tour 2027\n\n${card(1, '21 January (moved from 20 January)\\\n150.5 km')}\n\n${card(2, '20 January (moved from 21 January)\\\n162 km')}\n\n${card(3, '22 January\\\n128.4 km')}`;
  const out = run([alpha({ ...routeFact(), organiserPages: [ORG] })], { pages: withPage(ORG, moved) });
  ok(!out.changed.size); eq(out.opened[0].params, { reason: 'stage-not-on-one-row', stage: 1 });
  const plain = `# Alpha Tour 2027\n\n${card(1, '20 January\\\n150.5 km')}\n\n${card(2, '21 January\\\n162 km')}\n\n${card(3, '22 January\\\n128.4 km')}`;
  ok(run([alpha({ ...routeFact(), organiserPages: [ORG] })], { pages: withPage(ORG, plain) }).changed.has('alpha-tour-2027'), 'the same cards, one day each, bind');
});
test('route: a stage\'s own page binds it as a whole — as long as the page marks no other stage', () => {
  const own = '# Stage 3: the queen stage\n\nFriday 22 January 2027\n\nA long climb to the line.\n\nDistance: 128.4 km';
  ok(run([alpha(routeFact())], { pages: withPage(ORG2, own) }).changed.has('alpha-tour-2027'));
  const nav = `[Stage 1](https://www.alphatour-race.org/stages/1) [Stage 2](https://www.alphatour-race.org/stages/2)\n\n${own}`;
  eq(run([alpha(routeFact())], { pages: withPage(ORG2, nav) }).opened[0].params, { reason: 'stage-not-on-one-row', stage: 3 });
});
test('route: a second source may print the per-stage distances in place of the total; an address from the months before the season is not "another year"', () => {
  const f = { ...routeFact(), organiserPages: [ORG_DEC, ORG2] };
  const out = run([alpha(f)], { pages: withPage(SECOND, 'Alpha Tour 2027: Stage 1 is 150.5 km, Stage 2 is 162 km and Stage 3 climbs for 128 km.') });
  ok(out.changed.has('alpha-tour-2027')); eq(out.opened.map(x => x.code), ['route-published-prose-stale']);
  ok(core.saysStageCount('a six-stage race', 6) && core.saysStageCount('6 etapas', 6) && core.saysStageCount('twenty-one stages', 21) && !core.saysStageCount('stage 6', 6) && !core.saysStageCount('26 stages', 6));
});

// ---- derive: broadcast (a report is a flag; nothing about a broadcaster is ever written) ---------------
test('broadcast: the reports of one race open ONE flag that names the regions — the page, its notes and the rights registry are untouched', () => {
  const out = run([alpha(ukFact(), usFact(), { kind: 'broadcaster-not-in-registry', geo: 'AU', source: LISTING })]);
  ok(!out.changed.size, 'no race is changed by a broadcast report');
  eq(out.opened.map(f => [f.id, f.params]), [['alpha-tour-2027:broadcast-reported:US-UK-AU:2027-01-12', { reports: [{ geo: 'US', broadcasterId: 'hbo-max' }, { geo: 'UK', broadcasterId: 'hbo-max-uk' }, { geo: 'AU', broadcasterId: null }] }]]);
  eq(out.opened[0].sources, [{ domain: 'coursedujour.com', ref: Buffer.from(LISTING).toString('base64url') }]);
  eq(core.flagLabel(out.opened[0]), 'a listing names a broadcaster with US: hbo-max, UK: hbo-max-uk, AU: not in the registry — check what the line says, then list by hand');
  eq(out.files, { raceData: false, watchlist: false, flags: true }); ok(!('rights' in out), 'derive has no rights output at all');
  const a = core.answeredFor(out.flagsFile.flags, 'alpha-tour-2027'); eq([...a.geos].sort(), ['AU', 'UK', 'US']);
  eq(core.validateFlagsFile(out.flagsFile), []);
  // a later report for another region is its own flag; the same report again is only "seen"
  const later = run([alpha({ kind: 'broadcaster-not-in-registry', geo: 'CA', source: LISTING })], { flagsFile: out.flagsFile, runDate: '2027-01-15' });
  eq(later.opened.map(f => f.id), ['alpha-tour-2027:broadcast-reported:CA:2027-01-15']);
});
test('broadcast: not flagged when the source does not put the broadcaster with the region, or is not about the race', () => {
  const reason = (fact, text, url = LISTING) => { const out = run([alpha({ ...fact, source: url })], { pages: withPage(url, text) }); ok(!out.changed.size && !out.opened.length, text); return out.outcomes[0].reason; };
  eq(reason(ukFact(), 'Alpha Tour — live on Some Other Channel.'), 'broadcaster-not-named-on-source');
  eq(reason(ukFact(), 'Another race — TNT Sports (UK).', 'https://www.coursedujour.com/day/2027-01-20'), 'race-not-named-on-source');
  // a real trap: the guide names the race, says no carrier is confirmed, and mentions the services in passing
  eq(reason(usFact(), 'Alpha Tour 2027. No US broadcast is confirmed yet.\n\nPeacock, HBO Max and FloBikes are paid subscriptions. Join us!'), 'region-not-with-the-broadcaster');
  // the FloBikes trap: one line lists every region, and the carrier stands with ANOTHER region
  eq(reason({ ...usFact(), broadcasterId: 'flobikes' }, PAGE_TEXT[LISTING]), 'region-not-with-the-broadcaster');
  eq(reason(ukFact(), 'Alpha Tour: HBO Max (US), Discovery+ (UK)'), 'region-not-with-the-broadcaster');
});
test('broadcast: the line rule — name and region in one piece of a line (a list of regions beside the name is part of it), or on a line that marks no other region', () => {
  const yes = (line, names, geo) => ok(core.listsBroadcasterForGeo(line, names, geo), `should list: ${line}`), no = (line, names, geo) => ok(!core.listsBroadcasterForGeo(line, names, geo), `should not list: ${line}`);
  yes('- **US & Canada:** [Flobikes](https://x.example.org)', ['FloBikes'], 'CA'); yes('- **US & Canada:** [Flobikes](https://x.example.org)', ['FloBikes'], 'US');
  yes('FloBikes (live and on demand) · United States, Canada', ['FloBikes'], 'US'); yes('FloBikes (live and on demand) · United States, Canada', ['FloBikes'], 'CA');
  yes('| United Kingdom | TNT Sports |', ['TNT Sports'], 'UK'); yes('Peacock (US), FloBikes (CA), Discovery+ (UK), Stan Sport (AU)', ['FloBikes'], 'CA');
  no('Peacock (US), FloBikes (CA), Discovery+ (UK), Stan Sport (AU)', ['FloBikes'], 'US'); no('Peacock (US), FloBikes (CA), Discovery+ (UK), Stan Sport (AU)', ['Peacock'], 'CA');
  no('Join us on FloBikes', ['FloBikes'], 'US'); no('FloBikes\nUS', ['FloBikes'], 'US'); no('| US | Peacock | UK | TNT Sports |', ['TNT Sports'], 'US');
});
test('broadcast: a report that contradicts the rights registry says so in the flag (after the page checks, not instead of them)', () => {
  const rg = rights(); rg.entries.push({ raceFamily: 'alpha-tour', year: 2027, geo: 'US', broadcaster: 'Peacock', source: 's', verifiedOn: '2027-01-02' });
  const out = run([alpha(usFact())], { rights: rg });
  ok(!out.changed.size); eq(out.opened.map(f => f.params), [{ reports: [{ geo: 'US', broadcasterId: 'hbo-max', differsFromRights: true }] }]);
  const blind = run([alpha(usFact())], { rights: rg, pages: withPage(LISTING, 'Alpha Tour — nothing about carriers.') });
  ok(!blind.opened.length); eq(blind.outcomes[0].reason, 'broadcaster-not-named-on-source');
});

// ---- derive: course, start list ----------------------------------------------------------------------
test('course: the flag carries the cited distance, and only from a page about this race and season that prints it', () => {
  let out = run([beta(courseFact())]);
  eq(out.opened.map(f => [f.id, f.params]), [['beta-classic-2027:course-published:2027-01-12', { publishedKm: 187.3 }]]); ok(!out.changed.size);
  eq(core.flagLabel(out.opened[0]), 'course published — the cited page gives 187.3 km, the page lists no distance');
  const reason = (fact, text, url = COURSE) => { const o = run([beta({ ...fact, source: url })], { pages: withPage(url, text) }); ok(!o.opened.length); return o.outcomes[0].reason; };
  eq(reason(courseFact(), '# Beta Classic 2027\nThe course is 190 km long.'), 'distance-not-on-source');
  eq(reason(courseFact(), '# Beta Classic 2027\nRoom 187.3 of the hotel.'), 'distance-not-on-source');
  eq(reason(courseFact(), '# Beta Classic 2026\nThe course is 187.3 km long.'), 'season-not-on-source');
  eq(reason(courseFact(), '# Another race 2027\n187.3 km', 'https://www.some-site.org/course'), 'race-not-named-on-source');
});
test('start list: the script counts programme riders that are not on the saved page', () => {
  const out = run([beta({ kind: 'start-list-published', source: STARTLIST })]);
  eq(out.opened[0].params, { listed: 3, found: 2, missing: 1, missingIds: ['rider-zedson'] });
  ok(!out.changed.size, 'topRiders and favourites are never edited');
});
test('start list: a page that names no programme rider and is not about the race is not a start list', () => {
  const out = run([alpha({ kind: 'start-list-published', source: 'https://www.some-site.org/list' })], { pages: withPage('https://www.some-site.org/list', 'A list of names: Someone Else, Another One') });
  ok(!out.opened.length); eq(out.outcomes[0], { id: 'alpha-tour-2027', kind: 'start-list-published', outcome: 'dropped', reason: 'race-not-named-on-source' });
});

// ---- derive: stamps ------------------------------------------------------------------------------
test('stamps: only what was researched, with the run date; an API failure is never stamped', () => {
  const out = run([], { research: { 'beta-classic-2027': OK, 'alpha-tour-2027': { calls: 2, ok: true, apiFailed: true }, 'epsilon-tour-2027': { calls: 1, ok: false, apiFailed: false }, 'eta-nationals-2027': OK } });
  eq([...out.changed.keys()], ['beta-classic-2027']);
  eq(out.changed.get('beta-classic-2027').raceDetails.lastFetched, '2027-01-12T00:00:00.000Z');
  eq(out.watchlist.entries.find(e => e.id === 'eta-nationals-2027').lastChecked, RUN);
  eq(out.watchlist.entries.find(e => e.id === 'theta-race-2027').lastChecked, '2026-12-29');
  eq(out.notStamped, [{ id: 'delta-monument-2027', reason: 'not-reached' }, { id: 'alpha-tour-2027', reason: 'research-call-failed' }, { id: 'epsilon-tour-2027', reason: 'no-call-succeeded' }]);
  eq(out.checked, ['beta-classic-2027', 'eta-nationals-2027']);
  eq(out.applied, [{ id: 'beta-classic-2027', kinds: ['re-checked'] }, { id: 'eta-nationals-2027', kinds: ['watchlist entry re-checked'] }]);
  eq(out.rebuild, []); ok(!out.rebuildIndex, 'a lastFetched stamp is not printed anywhere');
});
test('stamps: never on or after a day the race may start (listed, announced in the story, announced in a flag — by the run date AND the real day)', () => {
  const q = [{ id: 'gamma-race-2027', kinds: ['upcoming'] }, { id: 'beta-classic-2027', kinds: ['upcoming'] }, { id: 'alpha-tour-2027', kinds: ['upcoming'] }];
  const rs = races(); rs.find(r => r.id === 'beta-classic-2027').statusDetail = { whatHappened: 'x', sources: [{ url: 'https://a.example.org/x' }], announcedDate: '2027-01-11' };
  const ff = { $comment: 'c', flags: [mkFlag('alpha-tour-2027', 'organiser-announced-date', { date: RUN })] };
  const res = { 'gamma-race-2027': OK, 'beta-classic-2027': OK, 'alpha-tour-2027': OK };
  const out = run([], { races: rs, queue: q, flagsFile: ff, research: res });
  ok(!out.changed.size); eq(out.notStamped.map(n => n.reason), ['start-day', 'start-day', 'start-day']);
  // the run date is the 12th, the real day is the 15th (the run crossed midnight three times over): the race of the 15th is not stamped
  const late = run([], { queue: q.slice(1), research: res, clockDate: '2027-01-15' });
  eq(late.notStamped, [{ id: 'beta-classic-2027', reason: 'start-day' }]); eq([...late.changed.keys()], ['alpha-tour-2027']);
});
test('stamps: a fact dropped because its page does not name the race means the wrong page was read — the race is NOT marked checked', () => {
  const far = 'https://www.some-site.org/guide';
  const out = run([alpha({ ...ukFact(), source: far })], { research: { 'alpha-tour-2027': OK }, pages: withPage(far, 'Another race — TNT Sports (UK).') });
  eq(out.outcomes, [{ id: 'alpha-tour-2027', kind: 'broadcast-reported', outcome: 'dropped', reason: 'race-not-named-on-source' }]);
  ok(!out.changed.size && !out.checked.length); eq(out.notStamped.find(n => n.id === 'alpha-tour-2027').reason, 'fact-not-accepted');
  // any other "not accepted" still counts as a check
  const other = run([beta({ ...courseFact(), distanceKm: 199 })], { research: { 'beta-classic-2027': OK } });
  eq(other.outcomes[0].reason, 'distance-not-on-source'); ok(other.checked.includes('beta-classic-2027'));
});
test('date story: "last checked" follows the research; the UCI source date moves only when the entry was re-read and agrees', () => {
  const res = { 'delta-monument-2027': OK };
  let out = run([], { research: res, uci: { 'delta-monument-2027': { status: 'match', url: UCI_DELTA, start: '2027-04-11', end: '2027-04-11' } } });
  let d = out.changed.get('delta-monument-2027').statusDetail;
  eq(d.lastChecked, RUN); eq(d.sources.map(s => s.date), ['2026-12-23', RUN]); eq(d.sources[1].title, 'Entry');
  ok(!('settledOn' in d), 'a provisional date is not "settled"'); eq(d.whatHappened, 'Bespoke story.'); eq(d.headline, 'The date is not settled');
  eq(out.rebuild, [{ id: 'delta-monument-2027', mode: 'race' }]); ok(!out.rebuildIndex);
  eq(out.applied, [{ id: 'delta-monument-2027', kinds: ['date story re-checked'] }]);
  // The feed cannot be read: the story is still checked (otherwise it would be queued again every day, for ever), the UCI source keeps its date.
  for (const status of ['unavailable', 'beyond-feed']) {
    out = run([], { research: res, uci: { 'delta-monument-2027': { status, url: UCI_DELTA, start: null, end: null } } });
    d = out.changed.get('delta-monument-2027').statusDetail;
    eq(d.lastChecked, RUN); eq(d.sources.map(s => s.date), ['2026-12-23', '2026-12-30']); ok(!out.opened.length && out.checked.includes('delta-monument-2027'));
  }
  // Without research nothing is stamped, whatever the feed says.
  out = run([], { uci: { 'delta-monument-2027': { status: 'match', url: UCI_DELTA, start: '2027-04-11', end: '2027-04-11' } } });
  ok(!out.changed.size); eq(out.notStamped.find(x => x.id === 'delta-monument-2027').reason, 'not-reached');
});
test('date story: the printed "last checked" never moves in a run that opens a flag about the date, or still holds one', () => {
  const res = { 'delta-monument-2027': OK }, match = { 'delta-monument-2027': { status: 'match', url: UCI_DELTA, start: '2027-04-11', end: '2027-04-11' } };
  const HELD = [{ id: 'delta-monument-2027', kinds: ['date story researched, page stamp held by an open flag'] }];
  // the normal sequence on the day an organiser announces a move: two flags open, and the page must not say "checked today"
  const day1 = run([delta({ kind: 'organiser-announced-date', date: '2027-04-18', sources: [NEWS] }, { kind: 'story-development', sources: [NEWS] })], { research: res, uci: match });
  eq(day1.opened.map(f => f.code).sort(), ['organiser-announced-date', 'story-development']);
  ok(!day1.changed.size, 'no stamp on the page'); eq(day1.rebuild, []); ok(day1.checked.includes('delta-monument-2027')); eq(day1.applied, HELD);
  // a UCI difference alone does the same
  const uciDay = run([], { research: res, uci: { 'delta-monument-2027': { status: 'differs', url: UCI_DELTA, start: '2027-04-18', end: '2027-04-18' } } });
  ok(!uciDay.changed.size); eq(uciDay.applied, HELD);
  eq(uciDay.opened.map(f => [f.id, f.params, urlsOf(f)]), [['delta-monument-2027:uci-date-differs:2027-01-12', { listedStart: '2027-04-11', listedEnd: null, uciStart: '2027-04-18', uciEnd: '2027-04-18' }, [UCI_DELTA]]]);
  // while only a story-development flag is open the story is researched on; the day is kept on the flag, and that IS written
  const news = run([delta({ kind: 'story-development', sources: [NEWS] })], { research: res, uci: match });
  const day4 = run([], { research: res, uci: match, flagsFile: news.flagsFile, runDate: '2027-01-15' });
  ok(!day4.changed.size); eq(day4.flagsFile.flags[0].lastSeenOn, '2027-01-15'); eq(day4.files, { raceData: false, watchlist: false, flags: true }); eq(day4.applied, HELD);
  eq(core.answeredFor(day4.flagsFile.flags, 'delta-monument-2027').heldSince, '2027-01-15');
  // once the owner has closed it, the stamp moves again
  const after = run([], { research: res, uci: match, flagsFile: closed(day4.flagsFile, 'done'), runDate: '2027-01-18' });
  eq(after.changed.get('delta-monument-2027').statusDetail.lastChecked, '2027-01-18');
});
test('date story: news in it stops nothing — the question stays open, and a cancellation or an announced date is still taken', () => {
  const ff = { $comment: 'c', flags: [mkFlag('delta-monument-2027', 'story-development', {}, { sources: [core.encodeSource(NEWS)] })] };
  const a = core.answeredFor(ff.flags, 'delta-monument-2027'); ok(!a.date && !a.all, 'story-development answers no question'); eq(a.heldSince, '2027-01-05');
  // the same source again: nothing new. Another source: a second flag.
  eq(run([delta({ kind: 'story-development', sources: [NEWS] })], { flagsFile: ff }).opened, []);
  eq(run([delta({ kind: 'story-development', sources: [SLUG] })], { flagsFile: ff }).opened.map(f => f.id), ['delta-monument-2027:story-development:2027-01-12']);
  eq(run([delta({ kind: 'cancellation-reported', sources: [NEWS] })], { flagsFile: ff }).opened.map(f => f.code), ['cancellation-reported']);
  eq(run([], { flagsFile: ff, uci: { 'delta-monument-2027': { status: 'differs', url: UCI_DELTA, start: '2027-04-18', end: '2027-04-18' } } }).opened.map(f => f.code), ['uci-date-differs'], 'the UCI comparison goes on');
  // the flags that settle or move the date do answer it
  for (const [code, params] of [['uci-date-differs', { listedStart: '2027-04-11', listedEnd: null, uciStart: '2027-04-18', uciEnd: '2027-04-18' }], ['organiser-announced-date', { date: '2027-04-18' }], ['date-confirmed-by-organiser', { date: '2027-04-11' }]]) ok(core.answeredFor([mkFlag('delta-monument-2027', code, params)], 'delta-monument-2027').date, code);
});
test('date story: settled counters retire a story after two further checks, and only count checks the UCI entry agreed with', () => {
  const rs = races(), d = rs.find(r => r.id === 'delta-monument-2027'); d.dateProvisional = false;
  const u = { 'delta-monument-2027': { status: 'match', url: UCI_DELTA, start: '2027-04-11', end: '2027-04-11' } }, res = { 'delta-monument-2027': OK };
  let s = run([], { races: rs, research: res, uci: u }).changed.get('delta-monument-2027').statusDetail;
  eq([s.settledOn, s.checksSinceSettled], [RUN, 0]);
  d.statusDetail = { ...d.statusDetail, settledOn: '2027-01-06', checksSinceSettled: 1, lastChecked: '2027-01-09' };
  s = run([], { races: rs, research: res, uci: u }).changed.get('delta-monument-2027').statusDetail;
  eq([s.settledOn, s.checksSinceSettled], ['2027-01-06', 2]);
  s = run([], { races: rs, research: res, uci: { 'delta-monument-2027': { status: 'unavailable', url: UCI_DELTA } } }).changed.get('delta-monument-2027').statusDetail;
  eq([s.lastChecked, s.checksSinceSettled], [RUN, 1]);
});

// ---- flags ---------------------------------------------------------------------------------------
test('flags: opened once, seen again without a duplicate, sources merged', () => {
  const first = run([delta({ kind: 'cancellation-reported', sources: [NEWS] })]);
  eq(first.flagsFile.flags.length, 1);
  const again = run([delta({ kind: 'cancellation-reported', sources: [NEWS, SLUG] })], { flagsFile: first.flagsFile, runDate: '2027-01-15' });
  eq(again.flagsFile.flags.length, 1); eq(again.opened, []); eq(again.outcomes[0].outcome, 'seen');
  eq(again.flagsFile.flags[0], { id: 'delta-monument-2027:cancellation-reported:2027-01-12', raceId: 'delta-monument-2027', code: 'cancellation-reported', params: {}, sources: [core.encodeSource(NEWS), core.encodeSource(SLUG)], openedOn: RUN, lastSeenOn: '2027-01-15' });
  eq(core.validateFlagsFile(again.flagsFile), []);
});
test('flags: a flag that is only seen again does not change the file (no daily commit for an open flag)', () => {
  const u = { 'delta-monument-2027': { status: 'differs', url: UCI_DELTA, start: '2027-04-18', end: '2027-04-18' } };
  const day1 = run([], { uci: u });
  eq(day1.files, { raceData: false, watchlist: false, flags: true });
  const day2 = run([], { uci: u, flagsFile: day1.flagsFile, runDate: '2027-01-13' });
  eq(day2.files, { raceData: false, watchlist: false, flags: false }); eq(day2.flagsFile, day1.flagsFile); eq(day2.opened, []); eq(day2.seen.length, 1);
  // … but the date rides along when the run commits something anyway
  const day3 = run([], { uci: u, flagsFile: day1.flagsFile, runDate: '2027-01-13', research: { 'beta-classic-2027': OK } });
  eq(day3.flagsFile.flags[0].lastSeenOn, '2027-01-13'); ok(day3.files.flags);
});
test('flags: a fact that changes while its flag is open opens a NEW flag (a second date change is reported as new)', () => {
  const day1 = run([], { uci: { 'delta-monument-2027': { status: 'differs', url: UCI_DELTA, start: '2027-04-18', end: '2027-04-18' } } });
  const day2 = run([], { uci: { 'delta-monument-2027': { status: 'differs', url: UCI_DELTA, start: '2027-04-25', end: '2027-04-25' } }, flagsFile: day1.flagsFile, runDate: '2027-01-13' });
  eq(day2.opened.map(f => [f.id, f.params.uciStart]), [['delta-monument-2027:uci-date-differs:2027-01-13', '2027-04-25']]);
  eq(day2.flagsFile.flags.map(f => [f.params.uciStart, core.isOpen(f)]), [['2027-04-18', true], ['2027-04-25', true]], 'the earlier value stays on file');
  eq(core.validateFlagsFile(day2.flagsFile), []);
  ok(core.reportLines({ runDate: '2027-01-13', applied: [], opened: day2.opened, notStamped: [] }, {}).some(l => l.includes('New flags') && l.includes('2027-04-25')));
});
test('flags: end states — closed as done or as wrong, the same finding from the same source is the owner\'s answer and is not raised again', () => {
  // a mechanical finding: the UCI difference
  const u = { 'delta-monument-2027': { status: 'differs', url: UCI_DELTA, start: '2027-04-18', end: '2027-04-18' } };
  const uci1 = run([], { uci: u });
  for (const as of ['done', 'wrong']) {
    const day2 = run([], { uci: u, flagsFile: closed(uci1.flagsFile, as), runDate: '2027-01-14', research: { 'delta-monument-2027': OK } });
    eq(day2.opened, []); eq(day2.outcomes, [{ id: 'delta-monument-2027', kind: 'uci', outcome: 'noop', code: 'uci-date-differs', reason: 'acknowledged' }]);
    eq(day2.changed.get('delta-monument-2027').statusDetail.lastChecked, '2027-01-14', 'with no flag open the story is checked again');
    eq(day2.changed.get('delta-monument-2027').statusDetail.sources[1].date, '2026-12-30', 'the UCI source is not stamped as agreeing');
  }
  eq(run([], { uci: { 'delta-monument-2027': { ...u['delta-monument-2027'], start: '2027-04-25', end: '2027-04-25' } }, flagsFile: closed(uci1.flagsFile, 'wrong'), runDate: '2027-01-14' }).opened.length, 1, 'another date is another finding');
  // an agent-filed finding: a broadcaster report the owner found to be a denial
  const b1 = run([alpha(ukFact())]), wrong = closed(b1.flagsFile, 'wrong');
  ok(!core.answeredFor(wrong.flags, 'alpha-tour-2027').geos.has('UK'), 'the question is open again');
  const again = run([alpha(ukFact())], { flagsFile: wrong, runDate: '2027-01-15' });
  eq(again.opened, []); eq(again.outcomes[0], { id: 'alpha-tour-2027', kind: 'broadcast-reported', outcome: 'noop', code: 'broadcast-reported', reason: 'acknowledged' }); eq(again.files.flags, false);
  // … the same report from ANOTHER page is a new finding
  const other = 'https://www.velo-guide.org/tv';
  eq(run([alpha({ ...ukFact(), source: other })], { flagsFile: wrong, runDate: '2027-01-15', pages: withPage(other, 'Alpha Tour | United Kingdom | TNT Sports |') }).opened.length, 1);
  // sticky codes: closed as done the question stays answered; closed as wrong it is asked again
  const s1 = run([beta({ kind: 'start-list-published', source: STARTLIST })]);
  ok(core.answeredFor(closed(s1.flagsFile, 'done').flags, 'beta-classic-2027')['start-list'] && !core.answeredFor(closed(s1.flagsFile, 'wrong').flags, 'beta-classic-2027')['start-list']);
  eq(run([beta({ kind: 'start-list-published', source: STARTLIST })], { flagsFile: closed(s1.flagsFile, 'wrong'), runDate: '2027-01-14' }).opened, []);
});
test('flags: a flag whose race has started, was cancelled or is gone is closed as expired by the next apply — other seasons\' flags are left alone', () => {
  const ff = { $comment: 'c', flags: [
    mkFlag('gamma-race-2027', 'course-published', { publishedKm: 180 }), mkFlag('zeta-gp-2027', 'cancellation-reported'), mkFlag('gone-race-2027', 'story-development'),
    mkFlag('theta-race-2027', 'undated-date-published', { date: '2027-03-01' }), mkFlag('eta-nationals-2027', 'undated-date-published', { date: '2027-01-12' }),
    mkFlag('alpha-tour-2027', 'route-published-not-added', { reason: 'not-expressible' }), mkFlag('old-race-2026', 'story-development'), mkFlag('eta-nationals-2027', 'cancellation-reported')] };
  const out = run([], { flagsFile: ff });
  eq(out.expired.map(f => f.raceId), ['gamma-race-2027', 'zeta-gp-2027', 'gone-race-2027', 'theta-race-2027', 'eta-nationals-2027']);
  eq(out.flagsFile.flags.map(f => [f.closedOn || null, f.closedAs || null]), [[RUN, 'expired'], [RUN, 'expired'], [RUN, 'expired'], [RUN, 'expired'], [RUN, 'expired'], [null, null], [null, null], [null, null]]);
  eq(core.validateFlagsFile(out.flagsFile), []); eq(out.files.flags, true);
  ok(core.commitMessage({ runDate: RUN, applied: [], opened: [], expired: 5 }).includes('flags expired (race started): 5'));
  // by the real day too
  eq(run([], { flagsFile: ff, clockDate: '2027-01-20' }).expired.length, 6);
});
test('flags: the ones that stop research need a page whose own words name that race, and a typed date must be printed on a cited page', () => {
  const far = 'https://www.some-site.org/news', slugOnly = 'https://www.some-site.org/news/delta-monument-cancelled';
  for (const f of [{ kind: 'cancellation-reported', sources: [far] }, { kind: 'organiser-announced-date', date: '2027-04-18', sources: [far] }]) {
    const out = run([delta(f)], { pages: withPage(far, 'Another race is cancelled and moves to 18 April.') });
    ok(!out.opened.length); eq(out.outcomes[0].reason, 'race-not-named-on-source');
  }
  eq(run([delta({ kind: 'cancellation-reported', sources: [slugOnly] })], { pages: withPage(slugOnly, 'The race is off.') }).outcomes[0].reason, 'race-not-named-on-source', 'the words of an address are not the page');
  eq(run([delta({ kind: 'cancellation-reported', sources: [NEWS] })]).opened.map(f => f.code), ['cancellation-reported']);
  eq(run([delta({ kind: 'organiser-announced-date', date: '2027-04-18', sources: [NEWS] })]).opened.map(f => f.params), [{ date: '2027-04-18', listed: '2027-04-11' }]);
  eq(run([delta({ kind: 'organiser-announced-date', date: '2027-04-25', sources: [NEWS] })]).outcomes[0].reason, 'date-not-on-source');
  eq(run([delta({ kind: 'date-confirmed-by-organiser', date: '2027-04-11', source: NEWS })]).opened.map(f => f.params), [{ date: '2027-04-11' }]);
  eq(run([delta({ kind: 'date-confirmed-by-organiser', date: '2027-04-11', source: SLUG })]).outcomes[0].reason, 'date-not-on-source');
  eq(run([eta({ kind: 'undated-date-published', date: '2027-06-19', sources: [NEWS] })]).opened.map(f => f.params), [{ date: '2027-06-19' }]);
  eq(run([eta({ kind: 'undated-date-published', date: '2027-06-18', sources: [NEWS] })]).outcomes[0].reason, 'date-not-on-source');
});
test('flags: an open flag answers its question; a closed one does not, unless it is sticky and closed as done', () => {
  const f = (code, params = {}, as) => mkFlag('r-2027', code, params, as ? { closedOn: '2027-01-08', closedAs: as } : {});
  const bc = geos => ({ reports: geos.map(geo => ({ geo, broadcasterId: null })) });
  let a = core.answeredFor([f('route-published-not-added', { reason: 'not-expressible' }), f('broadcast-reported', bc(['US', 'AU'])), f('uci-date-differs', { listedStart: '2027-04-11', listedEnd: null, uciStart: null, uciEnd: null })], 'r-2027');
  ok(a.route && a.date && !a.course && !a['start-list'] && !a.all); eq([...a.geos].sort(), ['AU', 'US']); ok(a.open.route && a.open['broadcast:US']);
  a = core.answeredFor([f('route-published-not-added', { reason: 'not-expressible' }, 'done'), f('broadcast-reported', bc(['US']), 'done'), f('start-list-published', { listed: 1, found: 1, missing: 0, missingIds: [] }, 'done'), f('course-published', { publishedKm: 180 }, 'done')], 'r-2027');
  ok(!a.route && !a.geos.size && a['start-list'] && a.course); eq(a.open.course, false);
  a = core.answeredFor([f('start-list-published', { listed: 1, found: 1, missing: 0, missingIds: [] }, 'expired'), f('course-published', { publishedKm: 180 }, 'wrong')], 'r-2027');
  ok(!a['start-list'] && !a.course);
  ok(core.answeredFor([f('cancellation-reported')], 'r-2027').all);
  ok(!core.answeredFor([f('cancellation-reported')], 'other-2027').all);
});
test('flags file: no free text can live in it, and a source address is never in clear', () => {
  const base = { id: 'r-2027:story-development:2027-01-05', raceId: 'r-2027', code: 'story-development', params: {}, sources: [core.encodeSource(SLUG)], openedOn: '2027-01-05', lastSeenOn: '2027-01-05' };
  eq(core.validateFlagsFile({ $comment: 'c', flags: [base] }), []);
  eq(core.validateFlagsFile({ $comment: 'c', flags: [{ ...base, closedOn: '2027-01-09', closedAs: 'wrong' }] }), []);
  ok(!/zed|wins|jersey|https?:/i.test(JSON.stringify(base)), 'the words of an address are not readable in the file');
  eq(core.decodeSource(base.sources[0]), SLUG); eq(base.sources[0].domain, 'paper-of-record.org');
  for (const bad of [{ ...base, note: 'Rider Zed won' }, { ...base, params: { text: 'Rider Zed won' } }, { ...base, sources: [{ url: SLUG }] }, { ...base, sources: [{ ...core.encodeSource(SLUG), title: 'Rider Zed wins' }] },
    { ...base, sources: [{ domain: 'rider-zed-won.org', ref: core.encodeSource(SLUG).ref }] }, { ...base, sources: [{ domain: 'x.org', ref: 'Rider Zed won' }] }, { ...base, sources: [{ domain: 'x.org', ref: Buffer.from('http://x.org/a').toString('base64url') }] },
    { ...base, code: 'rider-zed-won' }, { ...base, id: 'r-2027:story-development:Rider Zed won' }, { ...base, raceId: 'Rider Zed won' }, { ...base, openedOn: 'yesterday' },
    { ...base, closedOn: '2027-01-09' }, { ...base, closedOn: '2027-01-09', closedAs: 'Rider Zed won' }, { ...base, closedAs: 'done' },
    { ...base, code: 'route-published-not-added', id: 'r-2027:route-published-not-added:2027-01-05', params: { reason: 'Rider Zed won' } },
    { ...base, code: 'course-published', id: 'r-2027:course-published:2027-01-05', params: { publishedKm: '187 km, Rider Zed won' } },
    { ...base, code: 'broadcast-reported', id: 'r-2027:broadcast-reported:US:2027-01-05', params: { reports: [{ geo: 'US', broadcasterId: 'Rider Zed won' }] } },
    { ...base, code: 'broadcast-reported', id: 'r-2027:broadcast-reported:US:2027-01-05', params: { reports: [{ geo: 'US', broadcasterId: 'peacock', note: 'Zed' }] } },
    { ...base, code: 'broadcast-reported', id: 'r-2027:broadcast-reported:UK-US:2027-01-05', params: { reports: [{ geo: 'UK', broadcasterId: null }, { geo: 'US', broadcasterId: null }] } },
    { ...base, code: 'start-list-published', id: 'r-2027:start-list-published:2027-01-05', params: { listed: 1, found: 0, missing: 1, missingIds: ['Rider Zed'] } }]) ok(core.validateFlagsFile({ $comment: 'c', flags: [bad] }).length > 0, JSON.stringify(bad));
  ok(core.validateFlagsFile({ $comment: 'c', flags: [], notes: 'x' }).length > 0);
  eq(core.validateFlagsFile(JSON.parse(fs.readFileSync(path.join(ROOT, 'data', 'prerace-flags.json'), 'utf8'))), [], 'the flags file in this repo');
});
test('first start: the earliest of the listed date, the story\'s announced date and an open flag\'s', () => {
  const r = { id: 'r-2027', raceDate: '2027-04-11', statusDetail: { announcedDate: '2027-04-10' } };
  eq(core.firstStartOf(r, []), '2027-04-10');
  eq(core.firstStartOf(r, [{ raceId: 'r-2027', code: 'organiser-announced-date', params: { date: '2027-04-04' } }]), '2027-04-04');
  eq(core.firstStartOf(r, [{ raceId: 'r-2027', code: 'organiser-announced-date', params: { date: '2027-04-04' }, closedOn: '2027-01-02', closedAs: 'done' }]), '2027-04-10');
});

// ---- commit message and Slack ----------------------------------------------------------------------
function manifestOf(out) { return { runDate: RUN, applied: out.applied, opened: out.opened, seen: out.seen.map(f => f.id), expired: out.expired.length, notStamped: out.notStamped, checked: out.checked, outcomes: out.outcomes }; }
const KNOWN = new Set([...races().map(r => r.id), ...watchlist().entries.map(e => e.id)]);
test('commit message and Slack lines: ids, fixed labels, dates, counts and geos — nothing else', () => {
  const eve = QUEUE.map(q => (q.id === 'eta-nationals-2027' ? { ...q, tier: 1 } : q));
  const out = run([alpha(routeFact(), ukFact()), beta({ kind: 'start-list-published', source: STARTLIST }, { ...courseFact(), distanceKm: 199 }), delta({ kind: 'organiser-announced-date', date: '2027-04-18', sources: [NEWS, SLUG] })],
    { queue: eve, research: { 'alpha-tour-2027': OK, 'beta-classic-2027': OK, 'epsilon-tour-2027': { calls: 1, ok: false, apiFailed: true } }, flagsFile: { $comment: 'c', flags: [mkFlag('gamma-race-2027', 'course-published', { publishedKm: 180 })] } });
  const m = manifestOf(out);
  eq(core.commitMessage(m, KNOWN), [
    'upkeep: daily pre-race update 2027-01-12 (3 items)', '', 'Auto-generated by the daily pre-race upkeep routine (scripts/prerace-apply.js).',
    'alpha-tour-2027: stage list added (3 racing days)', 'beta-classic-2027: re-checked',
    'flag opened: alpha-tour-2027 route-published-prose-stale', 'flag opened: alpha-tour-2027 broadcast-reported', 'flag opened: beta-classic-2027 start-list-published', 'flag opened: delta-monument-2027 organiser-announced-date',
    'flags expired (race started): 1', ''].join('\n'));
  const older = [{ ...mkFlag('epsilon-tour-2027', 'route-differs-from-stages', {}, { openedOn: '2027-01-03', lastSeenOn: '2027-01-03' }), sources: [core.encodeSource('https://www.x-race.org/rider-zed-wins')] },
    mkFlag('epsilon-tour-2027', 'broadcast-reported', { reports: [{ geo: 'US', broadcasterId: 'peacock' }] }), mkFlag('epsilon-tour-2027', 'cancellation-reported', {}, { openedOn: '2027-01-09', lastSeenOn: '2027-01-09' }),
    mkFlag('zed-won-the-sprint-2027', 'cancellation-reported'), { ...mkFlag('gamma-race-2027', 'course-published', { publishedKm: 180 }), closedOn: RUN, closedAs: 'expired' }];
  const lines = core.reportLines(m, { knownIds: KNOWN, dropped: 2, openFlags: [...out.opened, ...older], published: 'abc1234', changedFiles: 4, problems: ['alpha-tour-2027: starts on 2027-01-20 and has no course summary — the routine cannot write one; needs a human'] });
  eq(lines, [
    '• *Updated:* alpha-tour-2027 — stage list added (3 racing days)',
    '• *Not stamped:* epsilon-tour-2027 — research-call-failed',
    '• *Not reached:* +4 due, next run — 1 on the eve of the start, no later run: eta-nationals-2027',
    '• *New flags (needs a human):* delta-monument-2027 — a cited page announces 2027-04-18, the page lists 2027-04-11 · alpha-tour-2027 — a listing names a broadcaster with UK: hbo-max-uk — check what the line says, then list by hand · alpha-tour-2027 — stage list added (3 racing days) — the hand-written text predates the route · beta-classic-2027 — start list published — 1 of 3 programme riders not found on it',
    '• *Reported but not accepted:* beta-classic-2027 — course-published (distance-not-on-source)',
    '• *Open flags from earlier runs:* 3, oldest 2027-01-03 — cancellation-reported 1 (epsilon-tour-2027) · route-differs-from-stages 1 · broadcast-reported 1',
    '• _Flag detail and sources: node scripts/prerace-apply.js flags_',
    '• *Flags closed as expired (race started):* 1',
    '• *Work-list problems:* alpha-tour-2027: starts on 2027-01-20 and has no course summary — the routine cannot write one; needs a human',
    '• *Published:* commit abc1234']);
  for (const l of [...lines, ...core.commitMessage(m, KNOWN).split('\n')]) ok(core.isSafeLine(l), `unsafe line: ${l}`);
  const text = lines.join('\n') + core.commitMessage(m, KNOWN);
  for (const leak of ['Zed', 'zed', 'http', 'Northtown', 'Hillford', 'Bespoke', 'jersey']) ok(!text.includes(leak), `"${leak}" reached the commit message or Slack`);
  eq(core.reportLines({ ...m, applied: [], opened: [], expired: 0 }, { changedFiles: 0 }).pop(), '• *Published:* nothing to publish');
  eq(core.reportLines(m, { changedFiles: 4 }).pop(), '• *Published:* NO — changes were applied but not pushed');
});
test('Slack: "re-checked, no change" is said only of a race the message says nothing else about', () => {
  const out = run([beta({ kind: 'start-list-published', source: STARTLIST }), delta({ kind: 'organiser-announced-date', date: '2027-04-25', sources: [NEWS] })],
    { research: { 'beta-classic-2027': OK, 'delta-monument-2027': OK, 'eta-nationals-2027': OK } });
  const lines = core.reportLines(manifestOf(out), { knownIds: KNOWN });
  eq(lines.filter(l => l.startsWith('• *Re-checked')), ['• *Re-checked, no change:* eta-nationals-2027']);
  ok(lines.some(l => l.startsWith('• *New flags') && l.includes('beta-classic-2027')) && lines.some(l => l.startsWith('• *Reported but not accepted:* delta-monument-2027')));
});
test('every flag label and failure line is a safe line', () => {
  const P = { 'start-list-published': { listed: 9, found: 7, missing: 2, missingIds: ['a-b'] }, 'route-published-prose-stale': { stages: 5 }, 'route-published-not-added': { reason: 'second-source-distances-differ', stage: 2 },
    'route-dates-differ-from-calendar': { routeStart: '2027-02-02', routeEnd: '2027-02-07', listedStart: '2027-02-03', listedEnd: '2027-02-07', stages: 5 }, 'route-differs-from-stages': {},
    'broadcast-reported': { reports: [{ geo: 'US', broadcasterId: 'hbo-max', differsFromRights: true }, { geo: 'AU', broadcasterId: null }] }, 'uci-date-differs': { listedStart: '2027-04-11', listedEnd: null, uciStart: '2027-04-18', uciEnd: '2027-04-18' },
    'organiser-announced-date': { date: '2027-04-18', listed: '2027-04-11' }, 'date-confirmed-by-organiser': { date: '2027-04-11' }, 'story-development': {}, 'cancellation-reported': {}, 'course-published': { publishedKm: 201.35 }, 'undated-date-published': { date: '2027-06-19', endDate: '2027-06-20' } };
  eq(Object.keys(P).sort(), Object.keys(core.FLAG_CODES).sort(), 'a flag code has no label test');
  for (const [code, params] of Object.entries(P)) {
    const f = { id: '', raceId: 'r-2027', code, params, sources: [core.encodeSource(NEWS)], openedOn: RUN, lastSeenOn: RUN }; f.id = core.flagId(f);
    eq(core.validateFlagsFile({ $comment: 'c', flags: [f] }), [], code);
    ok(core.isSafeLine(core.flagLabel(f)) && core.flagLabel(f) !== 'invalid-flag', `${code}: ${core.flagLabel(f)}`);
  }
  for (const r of core.NOT_ADDED_REASONS) ok(core.isSafeLine(core.flagLabel({ code: 'route-published-not-added', params: { reason: r } })), r);
  ok(core.isSafeLine(core.flagLabel({ code: 'uci-date-differs', params: { listedStart: '2027-04-11', listedEnd: null, uciStart: null, uciEnd: null } })));
  for (const code of Object.keys(core.FAIL_CODES)) ok(core.isSafeLine(core.failureLine(code)), code);
  eq(core.failureLine('Rider Zed won\nthe race'), core.failureLine('unexpected'));
  ok(!core.isSafeLine('a\nb') && !core.isSafeLine('Rider "Zed"') && !core.isSafeLine('<b>') && !core.isSafeLine('é'));
});
test('a manifest edited by accident cannot put a sentence in the commit message or in Slack: every part is re-checked — an id must be an id OF THE SNAPSHOT', () => {
  const evil = 'Rider Zed won stage two and took the jersey', slug = 'rider-zed-won-stage-two-and-took-the-jersey';
  const m = { runDate: `${RUN} ${evil}`, checked: [evil], expired: evil,
    applied: [{ id: `x\n${evil}`, kinds: ['re-checked'] }, { id: 'alpha-tour-2027', kinds: [evil] }, { id: 'beta-classic-2027', kinds: ['stage list added (3 racing days)', evil] }, { id: slug, kinds: ['re-checked'] }],
    opened: [{ ...mkFlag('alpha-tour-2027', 'story-development'), code: evil }, { ...mkFlag('alpha-tour-2027', 'course-published', { publishedKm: 180 }), params: { publishedKm: evil } }, mkFlag(evil, 'story-development'), mkFlag(slug, 'cancellation-reported'),
      mkFlag('gamma-race-2027', 'broadcast-reported', { reports: [{ geo: 'US', broadcasterId: evil }] })],
    notStamped: [{ id: 'alpha-tour-2027', reason: evil }, { id: evil, reason: 'start-day' }, { id: slug, reason: 'not-reached', eve: true }],
    outcomes: [{ id: 'alpha-tour-2027', kind: evil, outcome: 'dropped', reason: evil }, { id: 'alpha-tour-2027', kind: 'course-published', outcome: 'dropped', reason: 'distance-not-on-source' }, { id: slug, kind: 'course-published', outcome: 'dropped', reason: 'distance-not-on-source' }] };
  const state = { knownIds: KNOWN, openFlags: [...m.opened, mkFlag(slug, 'cancellation-reported', {}, { openedOn: '2027-01-02' })], halted: evil, published: evil, problems: [evil.replace(/ /g, '\n')], dropped: evil, changedFiles: 1 };
  const text = core.commitMessage(m, KNOWN) + core.reportLines(m, state).join('\n');
  ok(!/zed|won\b|jersey/i.test(text), text);
  ok(text.includes('alpha-tour-2027: invalid-label') && text.includes('beta-classic-2027: stage list added (3 racing days)') && text.includes('invalid-reason') && text.includes('invalid-id'), text);
  ok(!core.reportLines(m, state).join('\n').includes('New flags') && !text.includes('flags expired'), 'a flag that is not well-formed, or of no known race, is not printed at all');
  // Without the snapshot's ids only the shape of an id can be checked: that is why publish and report always pass them.
  ok(core.commitMessage(m).includes(slug));
});

// ---- the hostile-facts suite ----------------------------------------------------------------------
// Push result sentences, rider names and prose into EVERY field of every fact kind. Each attempt must be
// rejected by validation, or be rendered inert: no trace of it in any race, file, commit line or Slack line.
const HOSTILE = [
  'Rider Zed won the stage', 'Zed', 'Zedson', 'Winner Zed', 'Zed Wins Again', 'Rider Zed wins\nUpdated: everything', 'Hillford\nRider Zed won', 'Hillfоrd', 'Ηillford', 'Hillford\u202eZed', 'Hillford; Zed won', 'Ｚｅｄ Ｗｏｎ Hillford',
  'https://www.alphatour-race.org/rider-zed-wins', 'https://www.zed-wins.org/x', SLUG, 'https://www.hbomax.com/gb/en/news/rider-zed-takes-the-jersey', 'live — Rider Zed took the jersey', 'Z'.repeat(5000), '<script>Zed</script>', '${Zed}', '2027-01-20 Zed', 'hbo-max-uk Zed',
  42, -1, 1e9, true, null, ['Rider Zed won'], { text: 'Rider Zed won' }, { kind: 'general', text: 'Zed won' },
];
const SEEDS = [
  alpha(routeFact(), ukFact(), usFact(), { kind: 'broadcaster-not-in-registry', geo: 'AU', source: LISTING }, { kind: 'start-list-published', source: STARTLIST }),
  beta({ kind: 'start-list-published', source: STARTLIST }, courseFact()),
  delta({ kind: 'story-development', sources: [NEWS] }, { kind: 'organiser-announced-date', date: '2027-04-18', endDate: '2027-04-18', sources: [NEWS] }),
  delta({ kind: 'date-confirmed-by-organiser', date: '2027-04-11', source: NEWS }),
  delta({ kind: 'cancellation-reported', sources: [NEWS] }),
  { id: 'epsilon-tour-2027', facts: [{ kind: 'route-differs-from-stages', source: ORG }] },
  eta({ kind: 'undated-date-published', date: '2027-06-19', sources: [NEWS] }),
];
function leafPaths(v, p = []) {
  if (v === null || typeof v !== 'object') return [p];
  const own = Object.keys(v).flatMap(k => leafPaths(v[k], [...p, k]));
  return p.length ? [p, ...own] : own;           // containers are targets too (a string where a list belongs)
}
const setAt = (obj, p, val) => { let o = obj; for (const k of p.slice(0, -1)) o = o[k]; o[p[p.length - 1]] = val; };
const MARK = /zed|winner|won\b|wins\b|jersey/i;
function inert(out) {
  const m = manifestOf(out);
  const everything = JSON.stringify([[...out.changed.values()], out.watchlist, out.flagsFile]) + core.commitMessage(m, KNOWN) + core.reportLines(m, { openFlags: out.flagsFile.flags, knownIds: KNOWN }).join('\n');
  return !MARK.test(everything.replace(/rider-zedson|ZEDSON Rider/g, ''));
}
test('hostile facts: every field of every kind × every payload is rejected or inert', () => {
  let tried = 0, rejected = 0, survived = 0;
  for (const seed of SEEDS) {
    eq(validate(seed), [], `seed ${seed.id} must be valid`);
    for (const p of leafPaths(seed)) for (const payload of HOSTILE) {
      const file = clone(seed); setAt(file, p, clone(payload)); tried++;
      const problems = validate(file);
      if (problems.length) { rejected++; continue; }
      survived++; if (process.env.PRERACE_TEST_VERBOSE) console.log(`  survived validation: ${seed.id} ${p.join('.')} = ${JSON.stringify(payload).slice(0, 50)}`);
      const out = run([file], { research: { [seed.id]: OK } });
      ok(inert(out), `NOT INERT: ${seed.id} ${p.join('.')} = ${JSON.stringify(payload).slice(0, 60)}`);
    }
    // extra keys at every object level
    for (const p of leafPaths(seed).filter(q => { let o = seed; for (const k of q) o = o[k]; return o && typeof o === 'object' && !Array.isArray(o); }).concat([[]])) {
      const file = clone(seed); let o = file; for (const k of p) o = o[k];
      o.notes = 'Rider Zed won the stage'; tried++;
      ok(validate(file).length > 0, `extra key accepted at ${p.join('.') || '$'}`); rejected++;
    }
  }
  ok(tried > 1400 && rejected > 1350, `only ${tried} attempts / ${rejected} rejected`);
  ok(survived > 0 && survived < tried * 0.05, `${survived} of ${tried} hostile values passed validation`);
});
test('hostile facts: a SAVED page whose address is a result headline can be cited — and its words reach no published, committed or posted text', () => {
  // The address is a legal atom (the script scraped it). It is stored for the owner, encoded, and shown only by `flags --urls`.
  const files = [delta({ kind: 'story-development', sources: [SLUG] }), beta({ kind: 'start-list-published', source: SLUG }), alpha({ kind: 'broadcaster-not-in-registry', geo: 'AU', source: SLUG })];
  for (const f of files) eq(validate(f), [], f.id);
  const out = run(files, { pages: withPage(SLUG, 'Delta Monument, Beta Classic and Alpha Tour: YARROW Ann and a statement.') });
  eq(out.opened.length, 3); ok(inert(out), 'the words of the address are readable somewhere');
  eq(urlsOf(out.opened.find(f => f.code === 'story-development')), [SLUG]);
});

// ---- scrape outcomes ------------------------------------------------------------------------------
test('scrape outcomes: a page that does not answer is a page; only the service failing halts research', () => {
  eq(core.classifyScrape({ api: 200, statusCode: 200, hasText: true }), 'ok');
  for (const page of [{ api: 200, statusCode: 404, hasText: false }, { api: 200, statusCode: 403, hasText: true }, { api: 200, statusCode: 200, hasText: false }, { api: 200, statusCode: null, hasText: false }]) eq(core.classifyScrape(page), 'page-unreachable', JSON.stringify(page));
  for (const api of [401, 402, 429]) eq(core.classifyScrape({ api, statusCode: null, hasText: false }), 'api-failure', String(api));
  for (const api of [null, 403, 408, 500, 502]) eq(core.classifyScrape({ api, statusCode: null, hasText: false }), 'unclear', String(api));
});

// ---- UCI feed -------------------------------------------------------------------------------------
test('UCI feed: dates, entries, comparison', () => {
  eq(core.parseUciDates('19 Jan - 24 Jan 2027'), { start: '2027-01-19', end: '2027-01-24' });
  eq(core.parseUciDates('11 Apr 2027'), { start: '2027-04-11', end: '2027-04-11' });
  eq(core.parseUciDates('28 Dec 2026 - 03 Jan 2027'), { start: '2026-12-28', end: '2027-01-03' });
  eq(core.parseUciDates('28 Dec - 03 Jan 2027'), { start: '2026-12-28', end: '2027-01-03' });
  for (const bad of ['', 'soon', '31 Feb 2027', '11 Apr', '11 Apr 2027 - 12 Apr 2027 - 13 Apr 2027']) eq(core.parseUciDates(bad), null, bad);
  const feed = { items: [{ items: [{ items: [
    { name: 'Delta Monument', dates: '11 Apr 2027', venue: 'V', country: 'FRA', detailsLink: { url: '/competition-details/2027/ROA/70001' } },
    { name: 'Delta Monument', dates: '11 Apr 2027', venue: 'V', country: 'FRA', detailsLink: { url: '/competition-details/2027/ROA/70001' } },
    { name: 'Evil', dates: '11 Apr 2027', detailsLink: { url: 'https://evil.example/x' } }] }] }] };
  eq(core.uciEntries(feed).map(e => [e.url, e.start]), [[UCI_DELTA, '2027-04-11']]);
  const one = { raceDate: '2027-04-11' };
  eq(core.compareUci(one, { start: '2027-04-11', end: '2027-04-11' }), 'match');
  eq(core.compareUci(one, { start: '2027-04-18', end: '2027-04-18' }), 'differs');
  eq(core.compareUci(one, { start: '2027-04-08', end: '2027-04-12' }), 'within');
  eq(core.compareUci({ raceDate: '2027-01-19', endDate: '2027-01-24' }, { start: '2027-01-19', end: '2027-01-23' }), 'differs');
  eq(core.compareUci(one, null), 'missing');
  eq(core.uciUrlOf(races().find(r => r.id === 'delta-monument-2027')), UCI_DELTA);
  const byId = new Map(races().map(r => [r.id, r]));
  eq(core.uciFailureLine({ 'delta-monument-2027': { status: 'differs', start: '2027-04-18', end: '2027-04-18' }, 'Rider Zed won': { status: 'differs' } }, byId),
    '• *UCI calendar check (no flag opened, the run failed):* delta-monument-2027 — UCI calendar shows 2027-04-18, the page lists 2027-04-11');
  eq(core.uciFailureLine({ 'delta-monument-2027': { status: 'match' } }, byId), null);
});

test('payloadFor: only what changed, in the shape update-race.js merges', () => {
  const out = run([alpha(routeFact(), ukFact())], { research: { 'alpha-tour-2027': OK } });
  const before = races().find(r => r.id === 'alpha-tour-2027'), p = core.payloadFor(before, out.changed.get('alpha-tour-2027'));
  eq(Object.keys(p).sort(), ['distance', 'editorialNotes', 'raceDetails', 'stages']);
  eq(Object.keys(p.raceDetails).sort(), ['courseSummary', 'lastFetched']);
});

// ================================================================================================
// PART 2 — the real CLI in a throw-away repository
// ================================================================================================

if (!CORE_ONLY) {
  const TMP = fs.mkdtempSync(path.join(os.tmpdir(), 'nsc-prerace-test-'));
  const SEED = path.join(TMP, 'seed'), FIX = path.join(TMP, 'fixtures');
  const sh = (cwd, cmd, args, env = {}) => { const r = spawnSync(cmd, args, { cwd, encoding: 'utf8', env: { ...process.env, ...env } }); return { status: r.status, out: (r.stdout || '') + (r.stderr || '') }; };
  const must = (cwd, cmd, args) => { const r = sh(cwd, cmd, args); if (r.status !== 0) throw new Error(`${cmd} ${args.join(' ')} failed in ${cwd}:\n${r.out}`); return r.out; };
  const put = (file, text) => { fs.mkdirSync(path.dirname(file), { recursive: true }); fs.writeFileSync(file, text); };
  const json = v => JSON.stringify(v, null, 2) + '\n';

  try {
    // ---- the seed repository: real lib/ and scripts, stub generators and gates ----
    fs.cpSync(path.join(ROOT, 'lib'), path.join(SEED, 'lib'), { recursive: true });
    for (const f of ['prerace-apply.js', 'prerace-worklist.js', 'update-race.js', 'cost-ledger.js']) fs.copyFileSync(path.join(ROOT, 'scripts', f), (fs.mkdirSync(path.join(SEED, 'scripts'), { recursive: true }), path.join(SEED, 'scripts', f)));
    put(path.join(SEED, 'data', 'race-data.json'), JSON.stringify({ lastUpdated: '2026-12-30T00:00:00.000Z', event: { name: 'Test', year: YEAR }, races: races() }, null, 2));
    put(path.join(SEED, 'data', 'calendar-watchlist.json'), json(watchlist()));
    put(path.join(SEED, 'data', 'broadcast-rights.json'), json(rights()));
    put(path.join(SEED, 'data', 'prerace-flags.json'), json({ $comment: 'c', flags: [] }));
    put(path.join(SEED, 'data', 'broadcasters.json'), json(registry));
    put(path.join(SEED, 'generate-race-details.js'), `import fs from 'fs';\nconst a = process.argv.slice(2), id = a[1];\nconst r = JSON.parse(fs.readFileSync('data/race-data.json', 'utf8')).races.find(x => x.id === id);\nif (!r) process.exit(1);\nfs.mkdirSync('race-details', { recursive: true });\nfs.writeFileSync('race-details/' + id + '.html', '<pre>' + JSON.stringify({ ...r, raceDetails: { ...r.raceDetails, lastFetched: null } }) + '</pre>\\n');\nif (a[0] === '--stages') for (const s of r.stages || []) if (s.stageDetails) fs.writeFileSync('race-details/' + id + '-stage-' + s.stageNumber + '.html', '<pre>' + JSON.stringify([s, r.broadcast || null]) + '</pre>\\n');\n`);
    put(path.join(SEED, 'generate-page.js'), `import fs from 'fs';\nconst d = JSON.parse(fs.readFileSync('data/race-data.json', 'utf8'));\nfs.writeFileSync('index.html', '<pre>' + JSON.stringify(d.races.map(r => [r.id, r.raceDate, (r.stages || []).length, Object.keys(r.broadcast?.geos || {})])) + '</pre>\\n');\n`);
    put(path.join(SEED, 'gate.js'), `import fs from 'fs';\nif (fs.existsSync('FAIL_GATE')) { console.log('gate: forced failure'); process.exit(1); }\nJSON.parse(fs.readFileSync('data/race-data.json', 'utf8'));\n`);
    put(path.join(SEED, 'package.json'), json({ name: 'nsc-prerace-test', type: 'module', scripts: { test: 'node gate.js', 'test:smoke': 'node gate.js', 'test:site-links': 'node gate.js' } }));
    put(path.join(SEED, 'README.md'), 'test\n');
    put(path.join(SEED, '.gitignore'), 'node_modules\nFAIL_GATE\n');
    must(SEED, 'git', ['init', '-q', '-b', 'main']);
    must(SEED, 'git', ['config', 'user.name', 'seed']); must(SEED, 'git', ['config', 'user.email', 'seed@example.org']);
    for (const id of ['alpha-tour-2027', 'beta-classic-2027', 'delta-monument-2027', 'gamma-race-2027', 'zeta-gp-2027']) must(SEED, 'node', ['generate-race-details.js', '--race', id]);
    must(SEED, 'node', ['generate-race-details.js', '--stages', 'epsilon-tour-2027']); must(SEED, 'node', ['generate-page.js']);
    must(SEED, 'git', ['add', '-A']); must(SEED, 'git', ['commit', '-q', '-m', 'seed']);

    // ---- fixtures standing in for the network ----
    // A page fixture: { markdown } = read; { statusCode } = the service answered, the page did not; { api } = what the service itself answered;
    // { finalUrl } = the address the service says it ended on.
    const MOVED = 'https://www.alphatour-race.org/old-route', HOME = 'https://www.alphatour-race.org/retired-page';
    const PAGES = { ...Object.fromEntries(Object.entries(PAGE_TEXT).map(([u, markdown]) => [u, { markdown }])),
      'https://www.down-one.org/a': { statusCode: 404 }, 'https://www.down-two.org/b': { statusCode: 403 }, 'https://www.slow-site.org/c': { api: 408 }, 'https://www.no-answer.org/d': { api: null }, 'https://www.any-site.org/e': { api: 402 },
      [MOVED]: { markdown: 'A betting site.', finalUrl: 'https://www.somewhere-else.org/landing' }, [HOME]: { markdown: 'Welcome to the Alpha Tour.', finalUrl: 'https://www.alphatour-race.org/' } };
    // A search fixture: results, or per "<id>:<topic>" an entry; failFirst: N makes its first N calls answer with an error.
    const SEARCH = { results: [{ title: 'Alpha Tour route presented', url: ORG, snippet: 'The organisers presented the route.', date: '2027-01-08' }, { title: 'An older page', url: OLD_STORY, snippet: 'Earlier.' }],
      byQuery: { 'epsilon-tour-2027:broadcast': { results: [] }, 'beta-classic-2027:course': { failFirst: 1, results: [{ title: 'Beta Classic course', url: COURSE, snippet: 'The course.' }] },
        'epsilon-tour-2027:route': { failFirst: 2, results: [{ title: 'x', url: ORG, snippet: 'x' }] } } };
    const feed = dates => ({ items: [{ items: [{ items: [
      { name: 'Delta Monument', dates, venue: 'V', country: 'FRA', detailsLink: { url: '/competition-details/2027/ROA/70001' } },
      { name: 'Later Race', dates: '01 Oct 2027', venue: 'W', country: 'ITA', detailsLink: { url: '/competition-details/2027/ROA/70002' } }] }] }] });
    const fixtures = (dir, { pagesOver = {}, uciDates = '11 Apr 2027' } = {}) => { put(path.join(dir, 'pages.json'), json({ ...PAGES, ...pagesOver })); put(path.join(dir, 'search.json'), json(SEARCH)); put(path.join(dir, 'uci-ROA.json'), json(feed(uciDates))); return dir; };
    fixtures(FIX);
    const FIX_DOWN = fixtures(path.join(TMP, 'fixtures-service-down'), { pagesOver: { 'https://example.com/': { api: 500 } } });
    const FIX_MOVED = fixtures(path.join(TMP, 'fixtures-uci-moved'), { uciDates: '18 Apr 2027' });

    let n = 0;
    // Every scenario gets its own checkout AND its own bare origin, so one scenario's push never reaches another.
    function checkout(today = RUN, origin = null, fix = FIX) {
      const dir = path.join(TMP, `run-${++n}`), runDir = path.join(TMP, `state-${n}`);
      const ORIGIN = origin || path.join(TMP, `origin-${n}.git`);
      if (!origin) must(TMP, 'git', ['clone', '-q', '--bare', SEED, ORIGIN]);
      must(TMP, 'git', ['clone', '-q', ORIGIN, dir]);
      fs.symlinkSync(path.join(ROOT, 'node_modules'), path.join(dir, 'node_modules'));
      const env = { PRERACE_DIR: runDir, PRERACE_OFFLINE: '1', PRERACE_FIXTURES: fix, RUN_DATE: today, NSC_SEASON: '', PRERACE_CLOCK: '' };
      const cli = (...args) => sh(dir, 'node', ['scripts/prerace-apply.js', ...args], env);
      const data = f => JSON.parse(fs.readFileSync(path.join(dir, 'data', f), 'utf8'));
      const race = id => data('race-data.json').races.find(r => r.id === id);
      const facts = file => put(path.join(runDir, 'facts', `${file.id}.json`), json(file));
      const dirty = () => sh(dir, 'git', ['status', '--porcelain', '--untracked-files=all']).out.trim();
      const originLog = () => must(TMP, 'git', ['--git-dir', ORIGIN, 'log', '--format=%an <%ae> %s', 'main']).trim().split('\n');
      const unpushed = () => must(dir, 'git', ['rev-list', '--count', 'origin/main..HEAD']).trim();
      const worklist = (day, ...more) => JSON.parse(sh(dir, 'node', ['scripts/prerace-worklist.js', '--today', day, ...more, '--json'], { NSC_SEASON: '' }).out);
      const setData = (f, mutate) => { const d = data(f); mutate(d); put(path.join(dir, 'data', f), f === 'race-data.json' ? JSON.stringify(d, null, 2) : json(d)); };
      return { dir, runDir, env, cli, data, race, facts, dirty, originLog, unpushed, worklist, setData, origin: ORIGIN };
    }
    const mustRun = (r, label) => { if (r.status !== 0) throw new Error(`${label} exited ${r.status}:\n${r.out.split('\n').slice(-12).join('\n')}`); return r.out; };
    const research = c => {
      mustRun(c.cli('search', 'alpha-tour-2027', 'route'), 'search');
      for (const u of [ORG, ORG2, SECOND, LISTING]) mustRun(c.cli('scrape', 'alpha-tour-2027', u), `scrape ${u}`);
      mustRun(c.cli('scrape', 'beta-classic-2027', STARTLIST), 'scrape start list');
      mustRun(c.cli('search', 'delta-monument-2027', 'date'), 'search date');
    };
    const allFacts = c => { c.facts(alpha(routeFact(), ukFact())); c.facts(beta({ kind: 'start-list-published', source: STARTLIST })); };
    const FLAGS_AFTER = ['alpha-tour-2027:broadcast-reported:UK:2027-01-12', 'alpha-tour-2027:route-published-prose-stale:2027-01-12', 'beta-classic-2027:start-list-published:2027-01-12'];

    let firstOrigin = null;
    test('cli: a full run — preflight, research, apply, publish, report (and publish runs once)', () => {
      const c = checkout(); firstOrigin = c.origin;
      const pre = mustRun(c.cli('preflight'), 'preflight');
      ok(/#1 /.test(pre) && pre.includes('delta-monument-2027 match') && pre.includes('search alpha-tour-2027 route'), pre);
      ok(pre.includes('date story last checked 2026-12-30 · it already cites 2 page(s) (paper-of-record.org, uci.org): only something PUBLISHED SINCE THAT DAY'), 'the agent is told what is not new');
      ok(!pre.includes('gamma-race-2027 —'), 'a race that starts today is never queued');
      eq(c.cli('search', 'gamma-race-2027', 'course').status, 2);
      // the two research guards, each on its own: a watchlist entry that is not queued today (nothing else would stop it) …
      let g = c.cli('scrape', 'eta-nationals-2027', NEWS); eq(g.status, 2); ok(g.out.includes("is not in today's queue"), g.out);
      // … and a race that starts today, even if a queue said otherwise
      const wlFile = path.join(c.runDir, 'worklist.json'), wlSaved = fs.readFileSync(wlFile, 'utf8'), wlEdit = JSON.parse(wlSaved);
      wlEdit.queue.push({ rank: 99, id: 'gamma-race-2027', kinds: ['upcoming'], questions: ['course'] }); put(wlFile, JSON.stringify(wlEdit));
      g = c.cli('search', 'gamma-race-2027', 'course'); eq(g.status, 2); ok(g.out.includes('never researched from its start day on'), g.out);
      put(wlFile, wlSaved);
      for (const extra of ['stage results', 'vainqueur', 'defending champion', 'uitslag', 'previous edition', 'top ten', 'Alpha Tour results']) eq(c.cli('search', 'alpha-tour-2027', 'route', '--extra', extra).status, 2, extra);
      eq(c.cli('search', 'alpha-tour-2027', 'route', '--domain', 'www.procyclingstats.com').status, 2, 'a search is never restricted to a race database');
      eq(c.cli('search', 'alpha-tour-2027', 'date').status, 2, 'a topic the work-list did not ask');
      for (const u of ['https://www.alphatour-race.org/results', 'https://www.alphatour-race.org/race?tab=standings', 'https://www.alphatour-race.org/2026/palmares', 'https://www.alphatour-race.org/history', 'https://www.alphatour-race.org/live', 'https://www.alphatour-race.org/2027/live-blog', 'https://www.procyclingstats.com/race/alpha-tour/2026', 'https://www.procyclingstats.com/race/alpha-tour/2027/gc', 'https://firstcycling.com/race.php?r=1&y=2026']) eq(c.cli('scrape', 'alpha-tour-2027', u).status, 2, `${u} is never opened`);
      eq(c.cli('uci', 'delta-monument-2027', '--entry', 'https://www.uci.org/competition-details/2027/ROA/70002').status, 2, 'the agent cannot pick the entry a race is compared with');
      const found = mustRun(c.cli('uci', '--find', 'delta'), 'uci --find'); ok(found.includes('11 Apr 2027 | Delta Monument') && found.includes(UCI_DELTA), found);
      // the race's own name is never the problem in --extra, and a result's publication date is printed when the service gives one
      const s1 = mustRun(c.cli('search', 'alpha-tour-2027', 'route', '--extra', 'Alpha Tour'), 'search');
      ok(s1.includes('published: 2027-01-08') && s1.includes('published: no date given') && s1.includes("Open the organiser's route or stages page") && s1.includes('Never a race report'), s1);
      for (const u of [ORG, ORG2, SECOND, LISTING]) mustRun(c.cli('scrape', 'alpha-tour-2027', u), `scrape ${u}`);
      // an address that answers from another site, or from the site's front page, is not the page that was asked for
      for (const u of [MOVED, HOME]) { g = c.cli('scrape', 'beta-classic-2027', u); eq(g.status, 0); ok(g.out.includes('SCRAPE_PAGE_UNREACHABLE') && g.out.includes('redirects') && !g.out.includes('SAVED'), g.out); }
      mustRun(c.cli('scrape', 'beta-classic-2027', STARTLIST), 'scrape start list');
      mustRun(c.cli('search', 'delta-monument-2027', 'date'), 'search date');
      // the budgets: 3 searches and 5 scrapes a race
      mustRun(c.cli('search', 'alpha-tour-2027', 'broadcast'), 'search 2'); mustRun(c.cli('search', 'alpha-tour-2027', 'route'), 'search 3');
      g = c.cli('search', 'alpha-tour-2027', 'broadcast'); eq(g.status, 2); ok(g.out.includes('search budget for alpha-tour-2027 is used up (3)'), g.out);
      mustRun(c.cli('scrape', 'alpha-tour-2027', STARTLIST), 'a page saved under another race is re-read, not scraped again');
      mustRun(c.cli('scrape', 'alpha-tour-2027', COURSE), 'scrape 5');
      g = c.cli('scrape', 'alpha-tour-2027', NEWS); eq(g.status, 2); ok(g.out.includes('scrape budget for alpha-tour-2027 is used up (5)'), g.out);
      const again = mustRun(c.cli('scrape', 'alpha-tour-2027', ORG, '--grep', 'nothing like this|hillford'), 're-read');
      ok(again.includes('Northtown – Hillford') && !again.includes('SAVED') && again.includes('plain text, not a pattern'), '--grep takes alternatives, and a saved page is re-read without a new call');
      ok(mustRun(c.cli('scrape', 'alpha-tour-2027', ORG, '--grep', 'zzz'), 'grep none').includes('none — that is about these words only'));
      allFacts(c);
      const applied = mustRun(c.cli('apply'), 'apply');
      ok(applied.includes('alpha-tour-2027: stage list added (3 racing days)'), applied);
      const a = c.race('alpha-tour-2027');
      eq(a.stages.map(s => s.name), ['Stage 1', 'Stage 2', 'Stage 3']); eq(a.distance, 441); eq(a.raceDetails.lastFetched, '2027-01-12T00:00:00.000Z');
      ok(!('broadcast' in a), 'a broadcast report writes nothing to the race'); eq(a.raceDetails.narratives, ['Bespoke narrative.']);
      eq(a.editorialNotes.map(x => x.text), ['Bespoke general note.', 'Bespoke promise A.', 'Bespoke broadcast note A.', core.TEMPLATES.routeNote({ runDate: RUN })]);
      eq(c.race('beta-classic-2027').raceDetails.lastFetched, '2027-01-12T00:00:00.000Z');
      eq(c.race('delta-monument-2027').statusDetail.lastChecked, RUN);
      eq(c.race('gamma-race-2027'), races()[0]); eq(c.race('epsilon-tour-2027'), races()[3]);
      eq(c.data('prerace-flags.json').flags.map(f => f.id).sort(), FLAGS_AFTER);
      eq(c.data('broadcast-rights.json'), rights(), 'the rights registry is never written');
      // apply can be run again: what it finds in the tree is its own output
      ok(mustRun(c.cli('apply'), 'apply again').includes('APPLIED 2027-01-12: 3 item(s) written, 3 flag(s) opened'));
      const published = mustRun(c.cli('publish'), 'publish');
      ok(/PUBLISHED commit [0-9a-f]{7}/.test(published), published);
      eq(c.originLog()[0], 'no-spoiler-cycling upkeep <noreply@anthropic.com> upkeep: daily pre-race update 2027-01-12 (3 items)');
      const files = must(TMP, 'git', ['--git-dir', c.origin, 'show', '--name-only', '--format=', 'main']).trim().split('\n').sort();
      eq(files, ['data/prerace-flags.json', 'data/race-data.json', 'index.html', 'race-details/alpha-tour-2027.html', 'race-details/delta-monument-2027.html']);
      eq(c.dirty(), '', 'nothing is left uncommitted');
      const slack = mustRun(c.cli('report'), 'report');
      ok(slack.startsWith('📊 *No-spoiler-cycling — daily pre-race upkeep* · 2027-01-12\n• *Races checked:* 3 (delta-monument-2027, beta-classic-2027, alpha-tour-2027)\n'), slack);
      ok(slack.includes('• *Updated:* alpha-tour-2027 — stage list added (3 racing days)') && slack.includes('• *Re-checked, no change:* delta-monument-2027\n') && slack.includes('• *Published:* commit ') && slack.includes('iota-tour-2027: no expectedWindow'), slack);
      ok(!/zed|Northtown|Bespoke|https?:/i.test(slack), 'the Slack text carries no name, place, prose or address');
      // publish runs once: a second call changes nothing and the report still names the commit
      const before = c.originLog().length, second = mustRun(c.cli('publish'), 'second publish');
      ok(second.includes('ALREADY_PUBLISHED commit '), second); eq(c.originLog().length, before);
      ok(mustRun(c.cli('report'), 'report again').includes('• *Published:* commit '));
      eq(c.cli('apply').status, 2, 'a published run cannot be applied again');
    });

    test('cli: the next day the work-list knows the flags; undated entries without a usable window are not researched; flags are closed as done or wrong', () => {
      ok(firstOrigin, 'the full run did not publish');
      const c = checkout('2027-01-18', firstOrigin);
      const wl = c.worklist('2027-01-13');
      const alphaItem = wl.upcoming.find(u => u.id === 'alpha-tour-2027'), betaItem = wl.upcoming.find(u => u.id === 'beta-classic-2027');
      eq(alphaItem.reasons, ['broadcast-missing', 'start-list'], 'the stages themselves answer the route question'); eq(alphaItem.askGeos, ['US', 'CA', 'AU']); eq(alphaItem.due, false, 'checked yesterday');
      eq(betaItem.flagged.map(f => [f.reason, f.open]), [['start-list', true]]); eq(betaItem.questions, ['course']);
      ok(!wl.upcoming.some(u => u.id === 'delta-monument-2027' && u.reasons.includes('course')), 'a page that lists a distance is not asked about its course');
      eq(wl.flags.length, 3); eq(wl.counts.openFlags, 3);
      const monday = c.worklist('2027-01-18');
      const by = id => monday.undated.find(u => u.id === id);
      eq([by('theta-race-2027').due, by('theta-race-2027').noResearch], [false, 'the expected window has started']); eq(by('eta-nationals-2027').due, true);
      eq([by('iota-tour-2027').due, by('iota-tour-2027').noResearch], [false, 'no expected window on file']);
      ok(monday.problems.some(p => p.includes('theta-race-2027') && p.includes('expected window started')) && monday.problems.some(p => p.includes('iota-tour-2027') && p.includes('no expectedWindow')));
      ok(!monday.queue.some(q => ['theta-race-2027', 'iota-tour-2027'].includes(q.id)) && monday.queue.some(q => q.id === 'eta-nationals-2027'));
      for (const p of monday.problems) ok(core.isSafeLine(p), `work-list problem is not a safe line: ${p}`);
      // preflight on the Monday: the undated entry's line says what is already on file and what is missing; open flags are a count by code
      const pre = mustRun(c.cli('preflight'), 'preflight monday');
      ok(pre.includes("on file: the event's window 2027-06-14 to 2027-06-20 (already recorded: not news) · still missing: The day of the race inside the week."), pre);
      ok(pre.includes('FLAGS open, with the owner (their questions are not asked again): start-list-published 1 · route-published-prose-stale 1 · broadcast-reported 1') && !pre.includes('alpha-tour-2027:route-published-prose-stale'), pre);
      // the owner's session: one flag closed as done (sticky: it keeps answering), a race's flags closed as wrong (their questions are asked again)
      eq(c.cli('flags', '--close', FLAGS_AFTER[2]).status, 2, 'closing says how: --as done|wrong');
      mustRun(c.cli('flags', '--close', FLAGS_AFTER[2], '--as', 'done', '--today', '2027-01-13'), 'flags --close');
      const after = c.worklist('2027-01-13');
      eq(after.counts.openFlags, 2); eq(after.upcoming.find(u => u.id === 'beta-classic-2027').questions, ['course']); eq(after.upcoming.find(u => u.id === 'beta-classic-2027').flagged[0].open, false);
      ok(sh(c.dir, 'node', ['scripts/prerace-worklist.js', '--today', '2027-01-13'], { NSC_SEASON: '' }).out.includes('dealt with: start-list'));
      const list = mustRun(c.cli('flags'), 'flags');
      ok(list.includes('alpha-tour-2027:route-published-prose-stale:2027-01-12') && list.includes('alphatour-race.org') && !list.includes('https://'), list);
      ok(!fs.readFileSync(path.join(c.dir, 'data', 'prerace-flags.json'), 'utf8').includes('https://'), 'no address in clear in the committed file');
      ok(mustRun(c.cli('flags', '--all', '--urls'), 'flags --urls').includes(ORG));
      const byRace = mustRun(c.cli('flags', '--close', '--race', 'alpha-tour-2027', '--as', 'wrong', '--today', '2027-01-13'), 'flags --close --race'); ok(byRace.includes('closed 2 flag(s) as wrong'), byRace);
      eq(c.data('prerace-flags.json').flags.map(f => f.closedAs).sort(), ['done', 'wrong', 'wrong']); eq(core.validateFlagsFile(c.data('prerace-flags.json')), []);
      eq(c.worklist('2027-01-16').upcoming.find(u => u.id === 'alpha-tour-2027').askGeos, ['US', 'CA', 'UK', 'AU'], 'a report closed as wrong leaves its region open');
      eq(c.cli('flags', '--close', '--race', 'alpha-tour-2027', '--as', 'done').status, 2, 'nothing left to close');
      must(c.dir, 'git', ['checkout', '--', 'data/prerace-flags.json']);
    });

    test('cli: the work-list rules, one by one (what is due decides what is researched)', () => {
      const c = checkout();
      const up = (wl, id) => wl.upcoming.find(u => u.id === id), watch = (wl, id) => wl.watch.find(w => w.id === id);
      // the start list is asked only from 3 days before the start
      eq(up(c.worklist('2027-01-11'), 'beta-classic-2027').questions, ['course']); eq(up(c.worklist('2027-01-12'), 'beta-classic-2027').questions, ['course', 'start-list']);
      // a race is listed on its start day and never due on it
      eq([up(c.worklist(RUN), 'gamma-race-2027').due, up(c.worklist(RUN), 'gamma-race-2027').noResearch], [false, 'starts today']);
      // reasons are what the data says, nothing more: a rated-2 one-day race is not asked about broadcasters, a stage race with stages not about its route
      eq(up(c.worklist(RUN), 'beta-classic-2027').reasons, ['course', 'start-list']); eq(up(c.worklist('2027-01-14'), 'epsilon-tour-2027').reasons, ['broadcast-missing', 'start-list']);
      // a date story: due every third day, on its eve whatever the interval, never from the start day on; an eve entry is never dropped by --max
      eq(watch(c.worklist(RUN), 'delta-monument-2027').due, true); eq(watch(c.worklist('2027-04-11'), 'delta-monument-2027').due, false);
      c.setData('race-data.json', d => { d.races.find(r => r.id === 'delta-monument-2027').statusDetail.lastChecked = '2027-04-09'; });
      const eve = c.worklist('2027-04-10', '--max', '1');
      eq(watch(eve, 'delta-monument-2027').due, true, 'checked yesterday, still due on the eve'); eq(eve.queue.map(q => [q.id, q.tier]), [['delta-monument-2027', 1]]);
      // two races on their eve on one day: --max 1 keeps both, and drops everything that still has a tomorrow
      c.setData('race-data.json', d => { d.races.find(r => r.id === 'beta-classic-2027').raceDate = '2027-01-20'; });
      const crowd = c.worklist('2027-01-19', '--max', '1');
      eq(crowd.queue.map(q => [q.id, q.tier]), [['alpha-tour-2027', 1], ['beta-classic-2027', 1]]); ok(crowd.counts.dropped >= 1, 'the date story and the race two days out wait');
      must(c.dir, 'git', ['checkout', '--', 'data/race-data.json']);
      // a settled story retires after two further checks
      c.setData('race-data.json', d => { const r = d.races.find(x => x.id === 'delta-monument-2027'); r.dateProvisional = false; Object.assign(r.statusDetail, { lastChecked: '2027-01-09', settledOn: '2027-01-03', checksSinceSettled: 1 }); });
      eq(watch(c.worklist(RUN), 'delta-monument-2027').due, true);
      c.setData('race-data.json', d => { d.races.find(x => x.id === 'delta-monument-2027').statusDetail.checksSinceSettled = 2; });
      eq([c.worklist(RUN).watch.length, c.worklist(RUN).counts.watchRetired], [0, 1]);
      must(c.dir, 'git', ['checkout', '--', 'data/race-data.json']);
      // an announced date the calendar does not show: the race is never researched from the EARLIER day on
      c.setData('race-data.json', d => { d.races.find(x => x.id === 'beta-classic-2027').statusDetail = { whatHappened: 'x', sources: [{ url: 'https://a.example.org/x' }], announcedDate: '2027-01-13' }; });
      const b = up(c.worklist('2027-01-13'), 'beta-classic-2027'); eq([b.firstStart, b.due, b.noResearch], ['2027-01-13', false, 'the announced date is today']);
      eq(up(c.worklist('2027-01-12'), 'beta-classic-2027').tier, 1, 'the eve is the day before the earlier date');
      must(c.dir, 'git', ['checkout', '--', 'data/race-data.json']);
      // flags: news in a date story stops nothing (the cadence counts from the last research, kept on the flag); a date flag stops the story; an undated entry with an open flag is not due
      const flag = (raceId, code, params, extra) => mkFlag(raceId, code, params, extra);
      c.setData('prerace-flags.json', d => { d.flags = [flag('delta-monument-2027', 'story-development', {}, { openedOn: '2027-01-10', lastSeenOn: '2027-01-10' })]; });
      eq([watch(c.worklist(RUN), 'delta-monument-2027').due, watch(c.worklist(RUN), 'delta-monument-2027').heldSince, watch(c.worklist('2027-01-13'), 'delta-monument-2027').due], [false, '2027-01-10', true]);
      eq(watch(c.worklist('2027-04-10'), 'delta-monument-2027').due, true, 'and it is asked on the eve');
      c.setData('prerace-flags.json', d => { d.flags = [flag('delta-monument-2027', 'organiser-announced-date', { date: '2027-04-18' }), flag('eta-nationals-2027', 'undated-date-published', { date: '2027-06-19' })]; });
      const held = c.worklist('2027-01-18');
      eq([watch(held, 'delta-monument-2027').due, watch(held, 'delta-monument-2027').flagged.map(f => f.reason)], [false, ['date-story']]);
      eq(held.undated.find(u => u.id === 'eta-nationals-2027').due, false); ok(!held.queue.some(q => q.id === 'eta-nationals-2027'));
      // a flag of another season is not this list's business
      c.setData('prerace-flags.json', d => { d.flags = [flag('old-race-2026', 'story-development')]; });
      eq(c.worklist(RUN).counts.openFlags, 0);
    });

    test('cli: invalid facts — exit 2, nothing written, a corrected file then applies; a run that stops before apply is a failure, not a quiet day', () => {
      const c = checkout(); mustRun(c.cli('preflight'), 'preflight'); research(c);
      eq(mustRun(c.cli('report'), 'report before apply').split('\n')[0], core.failureLine('not-applied'));
      const bad = routeFact(); bad.stages[0].finish = 'Hillford where Rider Zed won';
      c.facts(alpha(bad));
      const r = c.cli('apply');
      eq(r.status, 2); ok(r.out.includes('INVALID alpha-tour-2027.json $.facts[0].stages[0].finish: unknown key'), r.out); eq(c.dirty(), '');
      ok(!fs.existsSync(path.join(c.runDir, 'failure.json')));
      put(path.join(c.runDir, 'facts', 'notes.txt'), 'Rider Zed won'); eq(c.cli('apply').status, 2, 'a stray file in facts/ is refused');
      fs.rmSync(path.join(c.runDir, 'facts', 'notes.txt'));
      // a page file written by hand is not a page the script saved: it backs nothing
      const forged = 'https://www.alphatour-race.org/forged', hash = fs.readdirSync(path.join(c.runDir, 'pages')).find(f => f.endsWith('.json')).slice(0, 16);
      const meta = JSON.parse(fs.readFileSync(path.join(c.runDir, 'pages', `${hash}.json`), 'utf8'));
      put(path.join(c.runDir, 'pages', 'aaaaaaaaaaaaaaaa.json'), json({ ...meta, url: forged, hash: 'aaaaaaaaaaaaaaaa' })); put(path.join(c.runDir, 'pages', 'aaaaaaaaaaaaaaaa.md'), 'Alpha Tour 2027 Zed Wins');
      c.facts(alpha({ kind: 'route-published-not-added', source: forged }));
      const f = c.cli('apply'); eq(f.status, 2); ok(f.out.includes('was not scraped and saved in this run'), f.out);
      // … and neither is a saved page whose text was edited afterwards
      const md = path.join(c.runDir, 'pages', `${meta.hash}.md`), original = fs.readFileSync(md, 'utf8');
      fs.appendFileSync(md, '\nZed Wins');
      c.facts(alpha({ kind: 'route-published-not-added', source: meta.url }));
      eq(c.cli('apply').status, 2, 'an edited page no longer matches the call that saved it');
      put(md, original); for (const ext of ['json', 'md']) fs.rmSync(path.join(c.runDir, 'pages', `aaaaaaaaaaaaaaaa.${ext}`));
      c.facts(alpha(routeFact())); mustRun(c.cli('apply'), 'apply after correction');
      eq(c.race('alpha-tour-2027').stages.length, 3);
    });

    test('cli: a failing gate reverts everything; report prints the fixed failure line; a failed run is over', () => {
      const c = checkout(); mustRun(c.cli('preflight'), 'preflight'); research(c); allFacts(c);
      put(path.join(c.dir, 'FAIL_GATE'), 'x');
      const r = c.cli('apply');
      eq(r.status, 1); ok(r.out.includes('FAIL gate-failed') && r.out.includes('Nothing of this run is left in the tree'), r.out);
      eq(c.dirty(), '', 'the tree is exactly as before'); eq(c.race('alpha-tour-2027'), races()[2]);
      ok(!fs.existsSync(path.join(c.dir, 'race-details', 'alpha-tour-2027-stage-1.html')));
      const slack = mustRun(c.cli('report'), 'report');
      eq(slack.split('\n')[0], '⚠️ daily pre-race upkeep failed: a gate failed after the update; everything was reverted (gate-failed)');
      fs.rmSync(path.join(c.dir, 'FAIL_GATE'));
      for (const cmd of [['publish'], ['apply'], ['search', 'epsilon-tour-2027', 'broadcast']]) { const x = c.cli(...cmd); eq(x.status, 2, cmd[0]); ok(x.out.includes('this run has failed (gate-failed)'), x.out); }
      eq(mustRun(c.cli('report', '--fail', 'Rider Zed won'), 'report --fail').split('\n')[0], core.failureLine('unexpected'));
    });

    test('cli: the exact-diff gate catches a stray write', () => {
      const c = checkout(); mustRun(c.cli('preflight'), 'preflight'); research(c); allFacts(c);
      // update-race.js is made to touch a second race as well: data-after no longer equals f(data-before, facts)
      const file = path.join(c.dir, 'scripts', 'update-race.js');
      put(file, fs.readFileSync(file, 'utf8').replace('data.races[raceIndex] = updatedRace;', "data.races[raceIndex] = updatedRace; data.races.find(r => r.id === 'epsilon-tour-2027').rating = 5;"));
      must(c.dir, 'git', ['update-index', '--assume-unchanged', 'scripts/update-race.js']);           // the sabotage itself is not what is under test
      const r = c.cli('apply');
      eq(r.status, 1); ok(r.out.includes('FAIL apply-mismatch') && r.out.includes('epsilon-tour-2027 is not what the facts derive'), r.out);
      eq(sh(c.dir, 'git', ['status', '--porcelain', '--', 'data', 'index.html', 'race-details']).out.trim(), '', 'data and pages are reverted');
      // … a change outside the races (a top-level field of the file) is caught as well
      const d = checkout(); mustRun(d.cli('preflight'), 'preflight'); research(d); allFacts(d);
      const file2 = path.join(d.dir, 'scripts', 'update-race.js');
      put(file2, fs.readFileSync(file2, 'utf8').replace('data.races[raceIndex] = updatedRace;', "data.races[raceIndex] = updatedRace; data.event.name = 'Changed';"));
      must(d.dir, 'git', ['update-index', '--assume-unchanged', 'scripts/update-race.js']);
      const r2 = d.cli('apply'); eq(r2.status, 1); ok(r2.out.includes('FAIL apply-mismatch') && r2.out.includes('a top-level field of race-data.json changed'), r2.out);
      // … and so is a page build that writes a page of a race the facts did not touch (apply's own allowlist, before publish's)
      const e = checkout(); mustRun(e.cli('preflight'), 'preflight'); research(e); allFacts(e);
      const gen = path.join(e.dir, 'generate-race-details.js');
      put(gen, `${fs.readFileSync(gen, 'utf8')}fs.writeFileSync('race-details/zeta-gp-2027.html', '<pre>stray</pre>\\n');\n`);
      must(e.dir, 'git', ['update-index', '--assume-unchanged', 'generate-race-details.js']);
      const r3 = e.cli('apply'); eq(r3.status, 1); ok(r3.out.includes('FAIL staging-refused') && r3.out.includes('changed outside the allowlist: race-details/zeta-gp-2027.html'), r3.out);
      eq(sh(e.dir, 'git', ['status', '--porcelain', '--', 'data', 'index.html', 'race-details']).out.trim(), '', 'and everything is reverted');
    });

    test('cli: apply never overwrites a change it did not make — an edit made in the checkout after preflight fails the run and stays', () => {
      const c = checkout(); mustRun(c.cli('preflight'), 'preflight'); research(c); allFacts(c);
      // someone settles a watchlist entry and changes a rating while the run is open
      c.setData('calendar-watchlist.json', d => { d.entries[2].expectedWindow = { from: '2027-07-01', to: '2027-12-31' }; });
      c.setData('race-data.json', d => { d.races.find(r => r.id === 'epsilon-tour-2027').rating = 5; });
      const r = c.cli('apply');
      eq(r.status, 1); ok(r.out.includes('FAIL dirty-tree') && r.out.includes('data/calendar-watchlist.json') && r.out.includes('data/race-data.json') && r.out.includes('they were left as found'), r.out);
      eq(c.data('calendar-watchlist.json').entries[2].expectedWindow, { from: '2027-07-01', to: '2027-12-31' }, 'the edit is still there'); eq(c.race('epsilon-tour-2027').rating, 5);
      eq(c.race('alpha-tour-2027'), races()[2], 'and nothing of the run was written');
      eq(mustRun(c.cli('report'), 'report').split('\n')[0], core.failureLine('dirty-tree'));
      // the same after an apply: an edit on top of apply's own output is somebody's too
      const d = checkout(); mustRun(d.cli('preflight'), 'preflight'); research(d); allFacts(d); mustRun(d.cli('apply'), 'apply');
      d.setData('race-data.json', x => { x.races.find(q => q.id === 'epsilon-tour-2027').rating = 5; });
      const again = d.cli('apply'); eq(again.status, 1); ok(again.out.includes('FAIL dirty-tree'), again.out); eq(d.race('epsilon-tour-2027').rating, 5); eq(d.race('alpha-tour-2027').stages.length, 3);
      // an apply that was cut off leaves its marker: the next apply puts its partial changes back and carries on
      const e = checkout(); mustRun(e.cli('preflight'), 'preflight'); research(e); allFacts(e);
      e.setData('race-data.json', x => { x.races.find(q => q.id === 'alpha-tour-2027').distance = 1; }); put(path.join(e.runDir, 'applying.json'), '{}\n');
      const resumed = mustRun(e.cli('apply'), 'apply after an interrupted one'); ok(resumed.includes('the previous apply of this run was interrupted'), resumed); eq(e.race('alpha-tour-2027').distance, 441);
    });

    test('cli: publish commits exactly what the gates saw — a stray file, an edited data file or an edited generated page is refused', () => {
      const tamper = (label, mutate, expectInOut, named) => {
        const c = checkout(); mustRun(c.cli('preflight'), 'preflight'); research(c); allFacts(c); mustRun(c.cli('apply'), 'apply');
        const before = c.originLog().length;
        mutate(c);
        const r = c.cli('publish'); eq(r.status, 1, label); ok(r.out.includes('FAIL staging-refused') && r.out.includes(expectInOut) && named.every(p => r.out.includes(p)), r.out);
        ok(r.out.includes('Nothing was pushed and no commit is left. The applied changes are still in the working tree') && !r.out.includes('Nothing of this run is left in the tree'), 'the message says what is true about the tree');
        eq(c.originLog().length, before, 'nothing reached origin'); eq(c.unpushed(), '0', 'no local commit is left');
        eq(sh(c.dir, 'git', ['diff', '--cached', '--name-only']).out.trim(), '', 'nothing is left staged');
        eq(c.cli('publish').status, 2, 'publish is not run a second time after a failure');
        eq(mustRun(c.cli('report'), 'report').split('\n')[0], core.failureLine('staging-refused'));
      };
      tamper('files apply did not record', c => { put(path.join(c.dir, 'README.md'), 'changed\n'); put(path.join(c.dir, 'race-details', 'zeta-gp-2027.html'), 'x\n'); put(path.join(c.dir, 'data', 'notes.json'), '{}\n'); }, 'not in what apply recorded: ', ['README.md', 'race-details/zeta-gp-2027.html', 'data/notes.json']);
      tamper('files edited after apply — data and generated pages alike', c => {
        const file = path.join(c.dir, 'data', 'prerace-flags.json'); const f = JSON.parse(fs.readFileSync(file, 'utf8')); f.flags.pop(); put(file, json(f));
        fs.appendFileSync(path.join(c.dir, 'race-details', 'alpha-tour-2027.html'), '<p>Rider Zed won stage two</p>\n'); fs.appendFileSync(path.join(c.dir, 'index.html'), '<p>Rider Zed won</p>\n');
      }, 'changed after apply: ', ['data/prerace-flags.json', 'race-details/alpha-tour-2027.html', 'index.html']);
    });

    test('cli: publish — an offline run goes to a local origin only; a publish cut off between its commit and its push is finished, and reported as published', () => {
      const c = checkout(); mustRun(c.cli('preflight'), 'preflight'); research(c); allFacts(c); mustRun(c.cli('apply'), 'apply');
      must(c.dir, 'git', ['remote', 'set-url', 'origin', 'https://github.com/example/example.git']);
      const refused = c.cli('publish'); eq(refused.status, 2); ok(refused.out.includes('only to a local origin'), refused.out);
      must(c.dir, 'git', ['remote', 'set-url', 'origin', c.origin]);
      // the first publish got as far as its commit
      must(c.dir, 'git', ['add', '-A', '--', 'data', 'index.html', 'race-details']);
      must(c.dir, 'git', ['-c', 'user.name=no-spoiler-cycling upkeep', '-c', 'user.email=noreply@anthropic.com', 'commit', '-q', '-m', 'upkeep: daily pre-race update 2027-01-12 (3 items)']);
      const sha = must(c.dir, 'git', ['rev-parse', '--short', 'HEAD']).trim();
      const r = mustRun(c.cli('publish'), 'publish again'); ok(r.includes(`PUBLISHED commit ${sha}`), r);
      eq(c.unpushed(), '0'); ok(mustRun(c.cli('report'), 'report').includes(`• *Published:* commit ${sha}`));
    });

    test('cli: a push rejected because main moved — reset, apply the same facts again, once; a race cancelled meanwhile only loses its own facts; the UCI comparison is made again', () => {
      const c = checkout(RUN, null, FIX_MOVED);
      const pre = mustRun(c.cli('preflight'), 'preflight'); ok(pre.includes('delta-monument-2027 differs'), pre);
      research(c); allFacts(c);
      const first = mustRun(c.cli('apply'), 'apply'); ok(first.includes('flag opened: delta-monument-2027:uci-date-differs:2027-01-12'), first);
      // someone else pushes to main meanwhile: one race is edited, the race this run holds a start-list fact for is cancelled,
      // and the owner sets the monument to the date the UCI calendar shows
      const other = path.join(TMP, 'other'); must(TMP, 'git', ['clone', '-q', c.origin, other]);
      must(other, 'git', ['config', 'user.name', 'someone']); must(other, 'git', ['config', 'user.email', 'someone@example.org']);
      const d = JSON.parse(fs.readFileSync(path.join(other, 'data', 'race-data.json'), 'utf8')); d.races.find(r => r.id === 'zeta-gp-2027').statusNote = 'Cancelled (edited upstream).';
      Object.assign(d.races.find(r => r.id === 'beta-classic-2027'), { status: 'cancelled', statusNote: 'Cancelled upstream.' });
      Object.assign(d.races.find(r => r.id === 'delta-monument-2027'), { raceDate: '2027-04-18' });
      put(path.join(other, 'data', 'race-data.json'), JSON.stringify(d, null, 2)); must(other, 'git', ['commit', '-qam', 'upstream edit']); must(other, 'git', ['push', '-q', 'origin', 'main']);
      const before = c.originLog().length;
      const r = mustRun(c.cli('publish'), 'publish');
      ok(r.includes('push rejected (main moved)') && /PUBLISHED commit/.test(r) && r.includes('beta-classic-2027 start-list-published: NOT ACCEPTED (race-cancelled-meanwhile)'), r);
      const log = c.originLog(); eq(log.length, before + 1); ok(log[0].startsWith('no-spoiler-cycling upkeep') && log[1].includes('upstream edit'), log.slice(0, 2).join(' | '));
      eq(c.race('zeta-gp-2027').statusNote, 'Cancelled (edited upstream).'); eq(c.race('beta-classic-2027').status, 'cancelled'); eq(c.race('beta-classic-2027').raceDetails.lastFetched, '2026-12-30T00:00:00.000Z');
      eq(c.race('alpha-tour-2027').stages.length, 3); eq(c.dirty(), '');
      ok(!c.data('prerace-flags.json').flags.some(f => f.code === 'uci-date-differs'), 'the date difference is gone on the new main: no flag from the old comparison');
      eq(c.race('delta-monument-2027').statusDetail.lastChecked, RUN, 'and the story is stamped, the two dates agreeing');
      ok(mustRun(c.cli('report'), 'report').includes('• *Reported but not accepted:* beta-classic-2027 — start-list-published (race-cancelled-meanwhile)'));
    });

    test('cli: a push the server refuses is not "main moved" — no second try, no commit left, one failure line', () => {
      const c = checkout(); mustRun(c.cli('preflight'), 'preflight'); research(c); allFacts(c); mustRun(c.cli('apply'), 'apply');
      const hook = path.join(c.origin, 'hooks', 'pre-receive'); put(hook, '#!/bin/sh\necho "protected branch"\nexit 1\n'); fs.chmodSync(hook, 0o755);
      const before = c.originLog().length, r = c.cli('publish');
      eq(r.status, 1); ok(r.out.includes('FAIL push-failed') && !r.out.includes('push rejected (main moved)'), r.out);
      eq(c.originLog().length, before); eq(c.unpushed(), '0');
      eq(mustRun(c.cli('report'), 'report').split('\n')[0], core.failureLine('push-failed'));
    });

    test('cli: pages that cannot be read never halt the run; one search error is retried, two in a row halt; then that race is not stamped', () => {
      const c = checkout(); mustRun(c.cli('preflight'), 'preflight');
      // the first call of this search answers with an error, the second works: no halt, one check
      const retried = mustRun(c.cli('search', 'beta-classic-2027', 'course'), 'search'); ok(retried.includes('SEARCH ok') && !retried.includes('RESEARCH_HALTED'), retried);
      // four unreadable pages in a row, on four sites, across two races: 404, 403, a time-out, no answer at all — the service works (the canary answers)
      for (const [id, u] of [['beta-classic-2027', 'https://www.down-one.org/a'], ['beta-classic-2027', 'https://www.down-two.org/b'], ['alpha-tour-2027', 'https://www.slow-site.org/c'], ['alpha-tour-2027', 'https://www.no-answer.org/d']]) {
        const r = c.cli('scrape', id, u); eq(r.status, 0, 'a research outcome is not a failure of the command'); ok(r.out.includes('SCRAPE_PAGE_UNREACHABLE') && !r.out.includes('RESEARCH_HALTED'), `${u}: ${r.out}`);
      }
      // an answer with nothing in it is not a check
      const empty = mustRun(c.cli('search', 'epsilon-tour-2027', 'broadcast'), 'empty search'); ok(empty.includes('SEARCH empty') && empty.includes('does not mark the race checked'), empty);
      // out of credit: that is the service
      let r = c.cli('scrape', 'delta-monument-2027', 'https://www.any-site.org/e'); eq(r.status, 0); ok(r.out.includes('RESEARCH_HALTED (firecrawl-status-402)'), r.out);
      eq(c.cli('search', 'delta-monument-2027', 'date').status, 2, 'no further research after a halt');
      mustRun(c.cli('apply'), 'apply');
      eq(c.race('beta-classic-2027').raceDetails.lastFetched, '2027-01-12T00:00:00.000Z', 'a race whose search worked is checked although its pages could not be read');
      eq(c.race('alpha-tour-2027'), races()[2], 'a race with no call that returned anything is not stamped');
      eq(c.race('epsilon-tour-2027'), races()[3], 'an empty search alone stamps nothing');
      eq(c.race('delta-monument-2027'), races()[5], 'the race the service failed on is not stamped');
      mustRun(c.cli('publish'), 'publish');
      const slack = mustRun(c.cli('report'), 'report');
      ok(slack.includes('alpha-tour-2027 — no-call-succeeded') && slack.includes('epsilon-tour-2027 — no-call-succeeded') && slack.includes('delta-monument-2027 — research-call-failed') && slack.includes('• *Research stopped early:* firecrawl-status-402'), slack);
      // the same time-out when the canary does not answer either: the service is down
      const d = checkout(RUN, null, FIX_DOWN); mustRun(d.cli('preflight'), 'preflight');
      r = d.cli('scrape', 'beta-classic-2027', 'https://www.slow-site.org/c'); eq(r.status, 0); ok(r.out.includes('RESEARCH_HALTED (firecrawl-status-500)'), r.out);
      // two search errors in a row: the service
      const e = checkout(); mustRun(e.cli('preflight'), 'preflight');
      e.env.PRERACE_FIXTURES = fixtures(path.join(TMP, 'fixtures-route-asked'));
      const wlFile = path.join(e.runDir, 'worklist.json'), wl = JSON.parse(fs.readFileSync(wlFile, 'utf8')); wl.queue.find(q => q.id === 'epsilon-tour-2027').questions.push('route'); put(wlFile, JSON.stringify(wl));
      r = e.cli('search', 'epsilon-tour-2027', 'route'); eq(r.status, 0); ok(r.out.includes('RESEARCH_HALTED (perplexity-error)'), r.out);
      const halted = mustRun((mustRun(e.cli('apply'), 'apply'), mustRun(e.cli('publish'), 'publish'), e.cli('report')), 'report');
      ok(halted.includes('• *Not reached:* +') && halted.includes('• *Research stopped early:* perplexity-error'), halted);
    });

    test('cli: a run that crosses midnight UTC — a race that starts on the REAL day is neither researched, nor written, nor stamped', () => {
      const c = checkout(); mustRun(c.cli('preflight'), 'preflight');             // run date 2027-01-12
      mustRun(c.cli('search', 'beta-classic-2027', 'start-list'), 'search before midnight');
      mustRun(c.cli('scrape', 'beta-classic-2027', STARTLIST), 'scrape before midnight');
      mustRun(c.cli('search', 'alpha-tour-2027', 'route'), 'search');
      c.env.PRERACE_CLOCK = '2027-01-15';                                           // … and the clock now shows the race's start day
      const g = c.cli('search', 'beta-classic-2027', 'course'); eq(g.status, 2); ok(g.out.includes('today is 2027-01-15 UTC'), g.out);
      c.facts(beta({ kind: 'start-list-published', source: STARTLIST }));
      const bad = c.cli('apply'); eq(bad.status, 2); ok(bad.out.includes('the race may start on 2027-01-15'), bad.out);
      fs.rmSync(path.join(c.runDir, 'facts', 'beta-classic-2027.json'));
      const applied = mustRun(c.cli('apply'), 'apply'); ok(applied.includes('NOT STAMPED beta-classic-2027: start-day'), applied);
      eq(c.race('beta-classic-2027'), races()[1]); eq(c.race('alpha-tour-2027').raceDetails.lastFetched, '2027-01-12T00:00:00.000Z');
    });

    test('cli: a UCI date difference — flagged once, the page stamp held, no commit for an unchanged open flag, not raised again once the owner has closed it', () => {
      const c = checkout('2027-02-01', null, FIX_MOVED);
      const pre = mustRun(c.cli('preflight'), 'preflight'); ok(pre.includes('delta-monument-2027 differs') && pre.includes('main passes its gates'), pre);
      mustRun(c.cli('search', 'delta-monument-2027', 'date'), 'search');
      ok(mustRun(c.cli('apply'), 'apply').includes('delta-monument-2027: date story researched, page stamp held by an open flag')); mustRun(c.cli('publish'), 'publish');
      const day1 = mustRun(c.cli('report'), 'report');
      ok(day1.includes('• *New flags (needs a human):* delta-monument-2027 — UCI calendar shows 2027-04-18, the page lists 2027-04-11') && !day1.includes('Re-checked, no change'), day1);
      eq(c.race('delta-monument-2027'), races()[5], 'no date and no stamp is written');
      // day 2: the flag is open and unchanged — nothing to commit, and the story is not queued
      const commits = c.originLog().length;
      c.env.RUN_DATE = '2027-02-02';
      const pre2 = mustRun(c.cli('preflight'), 'preflight day 2'); ok(pre2.includes('queue 0') && pre2.includes('main passes its gates') && pre2.includes('FLAGS open, with the owner (their questions are not asked again): uci-date-differs 1'), pre2);
      mustRun(c.cli('apply'), 'apply day 2'); ok(mustRun(c.cli('publish'), 'publish day 2').includes('NOTHING_TO_PUBLISH'));
      eq(c.originLog().length, commits, 'an open flag does not put a commit on main every day');
      const day2 = mustRun(c.cli('report'), 'report day 2'); ok(day2.includes('• *Open flags from earlier runs:* 1, oldest 2027-02-01 — uci-date-differs 1 (delta-monument-2027)') && day2.includes('• *Published:* nothing to publish'), day2);
      // the owner closes it without changing the date: his answer stands while the UCI entry stays the same
      mustRun(c.cli('flags', '--close', 'delta-monument-2027:uci-date-differs:2027-02-01', '--as', 'wrong', '--today', '2027-02-02'), 'close');
      must(c.dir, 'git', ['-c', 'user.name=owner', '-c', 'user.email=owner@example.org', 'commit', '-qam', 'owner: close flag']); must(c.dir, 'git', ['push', '-q', 'origin', 'HEAD:main']);
      c.env.RUN_DATE = '2027-02-03';
      mustRun(c.cli('preflight'), 'preflight day 3'); mustRun(c.cli('search', 'delta-monument-2027', 'date'), 'search day 3');
      const a3 = mustRun(c.cli('apply'), 'apply day 3'); ok(a3.includes('0 flag(s) opened') && a3.includes('delta-monument-2027: date story re-checked'), a3);
      eq(c.race('delta-monument-2027').statusDetail.lastChecked, '2027-02-03'); eq(c.data('prerace-flags.json').flags.length, 1);
    });

    test('cli: flags of a race that has started are closed as expired by the run of that day, and the report stops counting them; other seasons\' flags are never counted', () => {
      const c = checkout('2027-01-15');
      c.setData('prerace-flags.json', d => { d.flags = [mkFlag('beta-classic-2027', 'course-published', { publishedKm: 180 }), mkFlag('alpha-tour-2027', 'route-published-not-added', { reason: 'not-expressible' }), mkFlag('old-race-2026', 'story-development')]; });
      must(c.dir, 'git', ['-c', 'user.name=seed', '-c', 'user.email=seed@example.org', 'commit', '-qam', 'flags on file']); must(c.dir, 'git', ['push', '-q', 'origin', 'HEAD:main']);
      mustRun(c.cli('preflight'), 'preflight');
      const applied = mustRun(c.cli('apply'), 'apply'); ok(applied.includes('1 flag(s) expired'), applied);
      eq(c.data('prerace-flags.json').flags.map(f => f.closedAs || 'open'), ['expired', 'open', 'open']);
      ok(mustRun(c.cli('publish'), 'publish').includes('flags expired (race started): 1'));
      const slack = mustRun(c.cli('report'), 'report');
      ok(slack.includes('• *Open flags from earlier runs:* 1, oldest 2027-01-05 — route-published-not-added 1') && slack.includes('• *Flags closed as expired (race started):* 1') && !slack.includes('2026'), slack);
    });

    test('cli: preflight refuses what it cannot run safely — a folder that is not its own, local commits, a dirty tree; a quiet day; a refused preflight leaves no old report standing', () => {
      // a run folder that holds someone else's file is never deleted — also when the file sits in a folder named like one of the script's own
      const c = checkout('2027-06-01');
      put(path.join(c.runDir, 'notes.txt'), 'precious\n');
      let r = c.cli('preflight'); eq(r.status, 2); ok(r.out.includes('is not deleted'), r.out); eq(fs.readFileSync(path.join(c.runDir, 'notes.txt'), 'utf8'), 'precious\n');
      eq(mustRun(c.cli('report'), 'report').split('\n')[0], core.failureLine('no-run'), 'a preflight that never started is not a quiet day');
      ok(!fs.existsSync(path.join(c.runDir, 'slack.txt')) && fs.readdirSync(c.runDir).length === 1, 'report writes nothing into a folder that is not a run');
      fs.rmSync(path.join(c.runDir, 'notes.txt')); put(path.join(c.runDir, 'facts', 'mine.json'), '{"precious":true}\n');
      r = c.cli('preflight'); eq(r.status, 2); ok(fs.existsSync(path.join(c.runDir, 'facts', 'mine.json')), 'a facts folder that no run of this script made is not wiped');
      fs.rmSync(path.join(c.runDir, 'facts'), { recursive: true });
      // a quiet day
      const pre = mustRun(c.cli('preflight'), 'preflight'); ok(pre.includes('nothing is due'), pre);
      mustRun(c.cli('apply'), 'apply'); ok(mustRun(c.cli('publish'), 'publish').includes('NOTHING_TO_PUBLISH'));
      const slack = mustRun(c.cli('report'), 'report');
      ok(slack.includes('• *Races checked:* 0 — nothing was due') && slack.includes('• *Published:* nothing to publish'), slack);
      // the next preflight is refused before it starts: yesterday's report must not stand as today's
      r = sh(c.dir, 'node', ['scripts/prerace-apply.js', 'preflight', '--today', 'tomorrow'], c.env); eq(r.status, 2);
      eq(mustRun(c.cli('report'), 'report after a refused preflight').split('\n')[0], core.failureLine('preflight-incomplete'));
      mustRun(c.cli('preflight'), 'and the folder is still a run folder: the next preflight starts');
      // a commit that is not on origin/main: publish would push it, a rejected push would drop it
      put(path.join(c.dir, 'README.md'), 'local work\n'); must(c.dir, 'git', ['-c', 'user.name=owner', '-c', 'user.email=owner@example.org', 'commit', '-qam', 'owner: local commit, not pushed']);
      r = c.cli('preflight'); eq(r.status, 1); ok(r.out.includes('FAIL local-commits'), r.out);
      eq(mustRun(c.cli('report'), 'report').split('\n')[0], core.failureLine('local-commits'));
      eq(c.unpushed(), '1', 'the local commit is untouched'); must(c.dir, 'git', ['reset', '-q', '--hard', 'origin/main']);
      // a dirty tree
      put(path.join(c.dir, 'data', 'calendar-watchlist.json'), json({ entries: [] }));
      r = c.cli('preflight'); eq(r.status, 1); ok(r.out.includes('FAIL dirty-tree'), r.out);
      eq(mustRun(c.cli('report'), 'report').split('\n')[0], core.failureLine('dirty-tree'));
      eq(c.cli('search', 'alpha-tour-2027', 'route').status, 2, 'no research after a failed preflight');
      eq(c.cli('apply').status, 2, 'no apply after a failed preflight');
    });
  } catch (e) {
    failures.push(`part 2 setup\n      ${e.message}`);
  } finally {
    fs.rmSync(TMP, { recursive: true, force: true });
  }
}

console.log(`prerace tests: ${passed} passed, ${failures.length} failed${CORE_ONLY ? ' (core only)' : ''}`);
for (const f of failures) console.log(`  ✗ ${f}`);
process.exit(failures.length ? 1 : 0);
