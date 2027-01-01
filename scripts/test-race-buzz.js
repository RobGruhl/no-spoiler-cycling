#!/usr/bin/env node
/** Offline tests for race.buzz and result.talk (lib/race-buzz.js), and for every box in the live season's data. */
import fs from 'fs';
import season from '../lib/season.js';
import { buzzProblems, buzzWriteProblems, isOldBox, renderTalk, sortItems, talkProblems, MAX_ITEMS } from '../lib/race-buzz.js';

let failed = 0, n = 0;
const check = (name, cond) => { n++; if (!cond) { failed++; console.error(`✗ ${name}`); } };
const item = (o = {}) => ({ kind: 'talk', date: '2027-01-02', publisher: 'Example', url: 'https://example.com/a-story', hook: 'The press has a favorite', text: 'A long enough sentence about what the press expects from the opening stage.', ...o });
const race = (items = [item()], o = {}) => ({ id: 'alpha-2027', raceDate: '2027-01-19', buzz: { lastUpdated: '2027-01-05', items }, ...o });
const NOW = new Date('2027-01-05T14:00:00Z');

check('a good box passes', buzzWriteProblems(race(), NOW).length === 0);
check('no box is fine', buzzProblems({ id: 'x' }).length === 0);
for (const [name, bad] of Object.entries({
  'unknown kind': { kind: 'gossip' }, 'inherited key as kind': { kind: 'constructor' }, 'impossible date': { date: '2027-02-30' },
  'source on the first race day': { date: '2027-01-19' }, 'source newer than the box': { date: '2027-01-06' },
  'short text': { text: 'Too short.' }, 'long text': { text: 'x'.repeat(421) }, 'relative time': { text: 'The organiser said it would announce the route next week in Adelaide.' },
  'no publisher': { publisher: ' ' }, 'http address': { url: 'http://example.com/a' }, 'bare homepage': { url: 'https://example.com/' }, 'extra key': { title: 'A headline' },
  'short hook': { hook: 'Row!' }, 'long hook': { hook: 'x'.repeat(71) }, 'relative time in the hook': { hook: 'He leaves next week, they say' },
})) check(`refused: ${name}`, buzzProblems(race([item(bad)])).length > 0);
check('refused: too many items', buzzProblems(race(Array(MAX_ITEMS + 1).fill(item()))).length > 0);
check('relative time is fine inside a quote', buzzProblems(race([item({ text: 'The manager told the paper: "Last season we were too nice about it." The rider disagrees.' })])).length === 0);
const { hook: _h, ...noHook } = item();
check('an older item without a hook still renders', buzzProblems(race([noHook])).length === 0 && isOldBox(race([noHook])) && !isOldBox(race()));
check('refused at writing time: no hook', buzzWriteProblems(race([noHook]), NOW).length > 0);
check('controversy first, then newest', sortItems([item({ kind: 'form' }), item({ date: '2027-01-01' }), item(), item({ kind: 'controversy' })]).map(x => x.kind + x.date).join() === 'controversy2027-01-02,talk2027-01-02,talk2027-01-01,form2027-01-02');

const talk = (o = {}, t = {}) => ({ talk: { checkedOn: '2027-01-21', items: [item({ date: '2027-01-20', ...o })], ...t } });
check('talk: a good section passes', talkProblems(talk(), '2027-01-19').length === 0);
check('talk: none is fine', talkProblems({}, '2027-01-19').length === 0 && renderTalk({}) === '');
check('talk: looked and found nothing', talkProblems(talk({}, { items: [] }), '2027-01-19').length === 0 && renderTalk(talk({}, { items: [] })) === '');
for (const [name, bad] of Object.entries({ 'source before the race': { date: '2027-01-18' }, 'source after the check': { date: '2027-01-22' }, 'kind form': { kind: 'form' }, 'no hook': { hook: undefined } }))
  check(`talk refused: ${name}`, talkProblems(talk(bad), '2027-01-19').length > 0);
check('talk: text is escaped', renderTalk(talk({ hook: 'A <b>bold</b> claim' })).includes('A &lt;b&gt;bold&lt;/b&gt; claim'));

check('refused: empty box', buzzWriteProblems(race([]), NOW).length > 0);
check('open two days before the start', buzzWriteProblems(race(), new Date('2027-01-17T09:00:00Z')).length === 0);
check('closed once it is race day in the easternmost zone', buzzWriteProblems(race(), new Date('2027-01-18T10:30:00Z')).length > 0);

const races = JSON.parse(fs.readFileSync(season.dataPath('race-data.json'), 'utf8')).races, boxed = races.filter(r => r.buzz);
for (const r of boxed) { const p = buzzProblems(r); check(`${r.id}: ${p.join('; ')}`, p.length === 0); }
console.log(`Race buzz (${season.year}): ${n} checks, ${failed} failed · ${boxed.length} race(s) with a box`);
process.exit(failed ? 1 : 0);
