#!/usr/bin/env node
/**
 * Archived seasons — run the per-season checks against EVERY archive tree.
 *
 *   node scripts/test-archives.js        (npm run test:archives)
 *
 * The ordinary test scripts check one season, the live one unless NSC_SEASON says
 * otherwise, so without this an archive is only ever tested when someone
 * remembers to set NSC_SEASON by hand. For each year under data/seasons/ this
 * runs, with NSC_SEASON=<year>:
 *
 *   scripts/test-build-smoke.js            every page of the archive exists and
 *                                          renders (banner, asset snapshot, no NaN)
 *   scripts/test-results-completeness.js   results coverage + the SPOILER-GATE KEY
 *                                          scan: each season's results pages must
 *                                          use that season's localStorage keys
 *   scripts/test-footage-review.js         no unapproved footage link in the tree
 *
 * These read committed files only (data/seasons/<year>/ and <year>/); nothing is
 * built. No archives → nothing to do, exit 0. Any failure → exit 1.
 *
 * Imports lib/season-core.js (no season is resolved here: each child resolves
 * its own from NSC_SEASON).
 */

import path from 'path';
import { spawnSync } from 'child_process';
import { REPO_ROOT, listArchives } from '../lib/season-core.js';

const CHECKS = [
  'scripts/test-build-smoke.js',
  'scripts/test-results-completeness.js',
  'scripts/test-footage-review.js',
];

const archives = listArchives(REPO_ROOT);
if (!archives.length) {
  console.log('✓ no archived seasons (data/seasons/ is empty) — nothing to test');
  process.exit(0);
}

let failed = 0;
for (const year of archives) {
  for (const script of CHECKS) {
    const r = spawnSync(process.execPath, [path.join(REPO_ROOT, script)], {
      cwd: REPO_ROOT,
      env: { ...process.env, NSC_SEASON: String(year) },
      encoding: 'utf8',
    });
    const out = `${r.stdout || ''}${r.stderr || ''}`.trimEnd();
    if (r.status === 0) {
      // One line per passing check: its own last non-empty line says what it covered.
      const last = out.split('\n').map(l => l.trim()).filter(Boolean).pop() || '';
      console.log(`✓ ${year} · ${script} — ${last}`);
    } else {
      failed++;
      console.log(`✗ ${year} · ${script} (exit ${r.status})`);
      console.log(out.split('\n').map(l => `    ${l}`).join('\n'));
    }
  }
}

if (failed) {
  console.error(`\n✗ ${failed} archive check(s) failed`);
  process.exit(1);
}
console.log(`✓ archives ${archives.join(', ')}: ${archives.length * CHECKS.length} checks passed`);
