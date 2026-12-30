#!/usr/bin/env node
/**
 * Rebuild ONE archived season, start to finish.
 *
 *   NSC_SEASON=2026 npm run build:archive
 *   npm run build:archive -- --season 2026
 *   NSC_SEASON=2026 npm run build:archive -- --clean    wipe the tree's generated files first
 *
 * Runs, for that season only: the calendar generators (`npm run build:all`),
 * the results generators (`npm run build:results`), and — as the last step of
 * each — the asset snapshot (scripts/build-season-assets.js: <year>/shared.css,
 * <year>/results/_assets/*). Output lands under <year>/. The one live file it
 * may touch is 404.html: that page carries the list of rider pages each archive
 * holds (old-URL rescue), so it is regenerated last — and only rewritten when
 * that list actually changed.
 *
 * Refuses to run for the live season: without NSC_SEASON / --season this would
 * silently rebuild the root, which is what `npm run build:all` is for.
 *
 * Archives are FROZEN — built once at rollover. Rebuild one on purpose only
 * (a broken link, a chrome fix); the rebuild re-snapshots today's CSS so the
 * tree stays self-consistent. The archive's build clock is pinned to its
 * season's last day (lib/season-core.js now()), so rebuilding unchanged data
 * with unchanged generators reproduces the tree byte for byte, in any year.
 */

import fs from 'fs';
import path from 'path';
import { spawnSync } from 'child_process';
import season from '../lib/season.js';

if (!season.isArchive) {
  console.error(`✗ build:archive rebuilds an ARCHIVED season, and no archive was selected (the live season is ${season.year}).`);
  console.error(`  Usage: NSC_SEASON=<year> npm run build:archive      archives on disk: ${season.archives.join(', ') || 'none'}`);
  console.error('  To build the live season: npm run build:all && npm run build:results');
  process.exit(1);
}

const CLEAN = process.argv.includes('--clean');
const env = { ...process.env, NSC_SEASON: String(season.year) };

if (CLEAN) {
  // Only generated artefacts: top-level pages, the page directories, and the
  // snapshot. Anything else someone put in <year>/ is left alone.
  // The results manifest survives the wipe: it is the archive's index as the
  // rollover moved it in (timestamp and all), and build-season-assets.js leaves
  // it alone while its id lists still match the data.
  const manifestPath = season.outPath('results', '_assets', 'manifest.json');
  const manifest = fs.existsSync(manifestPath) ? fs.readFileSync(manifestPath) : null;
  for (const f of ['index.html', 'riders.html', 'riders-women.html', 'shared.css']) fs.rmSync(season.outPath(f), { force: true });
  for (const d of ['riders', 'riders-women', 'race-details', 'results']) fs.rmSync(season.outPath(d), { recursive: true, force: true });
  if (manifest) {
    fs.mkdirSync(path.dirname(manifestPath), { recursive: true });
    fs.writeFileSync(manifestPath, manifest);
  }
  console.log(`✓ cleaned ${season.rel(season.outDir)}/`);
}
fs.mkdirSync(season.outDir, { recursive: true });

for (const script of ['build:all', 'build:results']) {
  console.log(`\n── ${season.year} archive · npm run ${script} ──`);
  const r = spawnSync('npm', ['run', '--silent', script], { cwd: season.repoRoot, env, stdio: 'inherit' });
  if (r.status !== 0) {
    console.error(`✗ npm run ${script} failed for season ${season.year} (exit ${r.status})`);
    process.exit(r.status || 1);
  }
}

// 404.html indexes the archive's rider pages; it belongs to the LIVE season, so
// it is built without NSC_SEASON / --season.
{
  console.log(`\n── live · 404.html (old-URL rescue table) ──`);
  const liveEnv = { ...process.env };
  delete liveEnv.NSC_SEASON;
  const r = spawnSync(process.execPath, [path.join(season.repoRoot, 'generate-404.js')], { cwd: season.repoRoot, env: liveEnv, stdio: 'inherit' });
  if (r.status !== 0) {
    console.error(`✗ generate-404.js failed (exit ${r.status})`);
    process.exit(r.status || 1);
  }
}

function count(dir) {
  if (!fs.existsSync(dir)) return 0;
  let n = 0;
  for (const e of fs.readdirSync(dir, { withFileTypes: true })) {
    if (e.isDirectory()) n += count(path.join(dir, e.name));
    else if (e.name.endsWith('.html')) n++;
  }
  return n;
}
console.log(`\n✓ ${season.year} archive rebuilt in ${season.rel(season.outDir)}/ — ${count(season.outDir)} pages`);
