#!/usr/bin/env node
/** Offline tests for race.buzz (lib/race-buzz.js) and for every box in the live season's data. */
import fs from 'fs';
import season from '../lib/season.js';
import { buzzProblems, buzzWriteProblems, MAX_ITEMS } from '../lib/race-buzz.js';

let failed = 0, n = 0;
const check = (name, cond) => { n++; if (!cond) { failed++; console.error(`✗ ${name}`); } };
const item = (o = {}) => ({ kind: 'talk', date: '2027-01-02', publisher: 'Example', url: 'https://example.com/a-story', text: 'A long enough sentence about what the press expects from the opening stage.', ...o });
const race = (items = [item()], o = {}) => ({ id: 'alpha-2027', raceDate: '2027-01-19', buzz: { lastUpdated: '2027-01-05', items }, ...o });
const NOW = new Date('2027-01-05T14:00:00Z');

check('a good box passes', buzzWriteProblems(race(), NOW).length === 0);
check('no box is fine', buzzProblems({ id: 'x' }).length === 0);
for (const [name, bad] of Object.entries({
  'unknown kind': { kind: 'gossip' }, 'inherited key as kind': { kind: 'constructor' }, 'impossible date': { date: '2027-02-30' },
  'source on the first race day': { date: '2027-01-19' }, 'source newer than the box': { date: '2027-01-06' },
  'short text': { text: 'Too short.' }, 'long text': { text: 'x'.repeat(421) }, 'relative time': { text: 'The organiser said it would announce the route next week in Adelaide.' },
  'no publisher': { publisher: ' ' }, 'http address': { url: 'http://example.com/a' }, 'bare homepage': { url: 'https://example.com/' }, 'extra key': { title: 'A headline' },
})) check(`refused: ${name}`, buzzProblems(race([item(bad)])).length > 0);
check('refused: too many items', buzzProblems(race(Array(MAX_ITEMS + 1).fill(item()))).length > 0);
check('refused: empty box', buzzWriteProblems(race([]), NOW).length > 0);
check('open two days before the start', buzzWriteProblems(race(), new Date('2027-01-17T09:00:00Z')).length === 0);
check('closed once it is race day in the easternmost zone', buzzWriteProblems(race(), new Date('2027-01-18T10:30:00Z')).length > 0);

const races = JSON.parse(fs.readFileSync(season.dataPath('race-data.json'), 'utf8')).races, boxed = races.filter(r => r.buzz);
for (const r of boxed) { const p = buzzProblems(r); check(`${r.id}: ${p.join('; ')}`, p.length === 0); }
console.log(`Race buzz (${season.year}): ${n} checks, ${failed} failed · ${boxed.length} race(s) with a box`);
process.exit(failed ? 1 : 0);
