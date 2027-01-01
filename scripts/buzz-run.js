#!/usr/bin/env node
/**
 * The mechanical half of a "Dish, rumors and controversy" run (docs/buzz-routine.md).
 *
 *   node scripts/buzz-run.js preflight                  API keys, clean checkout, push access (cloud runs)
 *   node scripts/buzz-run.js due [--max 6]              which upcoming races need a box or a refresh
 *   node scripts/buzz-run.js publish --file boxes.json  write, rebuild, test, commit, push
 *
 * `publish` needs a clean checkout with no commits of its own (a cloud run has no branch, so none is asked for). It writes only race.buzz (through
 * scripts/set-race-buzz.js), proves nothing else in race-data.json changed,
 * rebuilds exactly those race pages, runs npm test and commits with a fixed
 * message that holds counts and race ids only. Any failure restores the tree.
 * Exit 0 done or nothing to do, 1 failed, 2 refused items (nothing written).
 */
import fs from 'fs';
import { spawnSync } from 'child_process';
import season from '../lib/season.js';
import { isOldBox } from '../lib/race-buzz.js';

const [cmd, ...args] = process.argv.slice(2);
const opt = (name, d = null) => (args.includes(name) ? args[args.indexOf(name) + 1] : d);
const DATA = season.rel(season.dataPath('race-data.json'));
const load = () => JSON.parse(fs.readFileSync(DATA, 'utf8'));
const run = (c, ...a) => spawnSync(c, a, { encoding: 'utf8', maxBuffer: 64e6 });
const git = (...a) => run('git', ...a);
const plusDays = (d, n) => new Date(d.getTime() + n * 864e5).toISOString().slice(0, 10);

const FIRST = 2, LAST = 42, REFRESH_AFTER = 5, MIN_RATING = 3;

const AUTHOR = ['-c', 'user.name=no-spoiler-cycling buzz', '-c', 'user.email=noreply@anthropic.com'];

/** Why this checkout cannot publish, or null. A push sends HEAD, so HEAD must hold nothing that is not on main. */
function checkoutProblem() {
  if (git('status', '--porcelain').stdout.trim()) return 'dirty-tree';
  if (git('fetch', '-q', 'origin', 'main').status !== 0) return 'fetch';
  if (git('rev-list', '--count', 'FETCH_HEAD..HEAD').stdout.trim() !== '0') return 'local-commits';
  if (git('push', '--dry-run', '-q', 'origin', 'FETCH_HEAD:refs/heads/main').status !== 0) return 'push-access';
  return null;
}

function due(now = new Date()) {
  const from = plusDays(now, FIRST), to = plusDays(now, LAST), stale = plusDays(now, -REFRESH_AFTER);
  return load().races
    .filter(r => r.status !== 'cancelled' && (r.rating || 0) >= MIN_RATING && r.raceDate >= from && r.raceDate <= to)
    .filter(r => !r.buzz || isOldBox(r) || r.buzz.lastUpdated <= stale)
    // No box yet first, then boxes in the older shape without hooks, then the nearest race.
    .sort((a, b) => Number(!!a.buzz) - Number(!!b.buzz) || Number(isOldBox(b)) - Number(isOldBox(a)) || a.raceDate.localeCompare(b.raceDate) || b.rating - a.rating);
}

if (cmd === 'preflight') {
  const missing = ['PERPLEXITY_API_KEY', 'FIRECRAWL_API_KEY'].filter(k => !process.env[k]);
  const bad = missing.length ? `missing-key ${missing.join(' ')}` : checkoutProblem();
  if (bad) { console.error(`FAIL ${bad}`); process.exit(1); }
  console.log('PREFLIGHT_OK');
} else if (cmd === 'due') {
  const all = due(), max = Number(opt('--max', 6)), list = all.slice(0, max);
  console.log(`DUE ${list.length} of ${all.length} (live season ${season.year}; results of ${season.year} races are never allowed)`);
  for (const r of list) console.log(`${r.id} | ${r.name} | ${r.gender} | ${r.raceDate} | ${r.buzz ? `box from ${r.buzz.lastUpdated}${isOldBox(r) ? ', older shape: rewrite it' : ''}` : 'no box yet'}`);
} else if (cmd === 'publish' && opt('--file')) {
  const file = opt('--file');
  const bad = checkoutProblem();
  if (bad) { console.error(`FAIL ${bad}`); process.exit(1); }
  const start = git('rev-parse', 'HEAD').stdout.trim(), before = load();
  // Only ever undoes this run: the tree was clean and HEAD was `start` when it began.
  const fail = code => { git('reset', '--hard', start); console.error(`FAIL ${code} (tree restored)`); process.exit(1); };

  const w = run('node', 'scripts/set-race-buzz.js', '--file', file);
  if (w.status !== 0) { process.stderr.write(w.stderr); process.exit(w.status === 2 ? 2 : 1); }
  const ids = Object.keys(JSON.parse(fs.readFileSync(file, 'utf8'))), after = load();
  const strip = d => JSON.stringify({ ...d, races: d.races.map(({ buzz, ...r }) => r) });
  if (strip(before) !== strip(after)) fail('changed-more-than-buzz');
  for (const id of ids) if (run('node', 'generate-race-details.js', '--race', id).status !== 0) fail('build');
  if (run('npm', 'test').status !== 0) fail('npm-test');

  git('add', '--', DATA, ...ids.map(id => `race-details/${id}.html`));
  if (git('diff', '--name-only').stdout.trim() || git('ls-files', '--others', '--exclude-standard').stdout.trim()) fail('unexpected-files');
  if (git('diff', '--cached', '--quiet').status === 0) { console.log('NOTHING_TO_PUBLISH'); process.exit(0); }
  const body = `${ids.join('\n')}\n\nMay mention ${season.year - 1} results; never ${season.year} ones.`;
  if (git(...AUTHOR, 'commit', '-q', '-m', `Dish, rumors and controversy: ${ids.length} race page(s)`, '-m', body).status !== 0) fail('commit');
  let pushed = git('push', '-q', 'origin', 'HEAD:main').status === 0;
  if (!pushed && git(...AUTHOR, 'pull', '-q', '--rebase', 'origin', 'main').status === 0) pushed = git('push', '-q', 'origin', 'HEAD:main').status === 0;
  if (!pushed) { git('rebase', '--abort'); fail('push'); }
  console.log(`PUBLISHED ${ids.length} race page(s) as ${git('rev-parse', '--short', 'HEAD').stdout.trim()}:\n${ids.join('\n')}`);
} else {
  console.error('Usage: node scripts/buzz-run.js preflight | due [--max 6] | publish --file boxes.json');
  process.exit(1);
}
