#!/usr/bin/env node
/**
 * Season assets — the non-HTML files a season's output tree needs.
 *
 *   node scripts/build-season-assets.js              live season
 *   NSC_SEASON=2026 node scripts/build-season-assets.js   an archive
 *
 * Every season:
 *   results/_assets/manifest.json — index of published results (race / stage /
 *   rider ids), read by results/_assets/inject-link.js relative to the page.
 *   Same shape and ordering as the daily results routine writes. Idempotent:
 *   when the id lists are unchanged the file (and its lastUpdated) is left
 *   alone, so a routine build does not produce a spurious diff.
 *   Nothing on the site loads inject-link.js today (no generator emits the
 *   <script> tag), so the manifest is currently read by tests only; both files
 *   are kept per season so the injection works unchanged if it is wired in.
 *
 * Archives only — the SNAPSHOT that makes an archive self-contained:
 *   <year>/shared.css
 *   <year>/results/_assets/results.css
 *   <year>/results/_assets/inject-link.js
 *   copied from the live copies at build time, i.e. the same moment the
 *   archive's HTML is generated, so the two always match. After that the live
 *   design can change without touching (or breaking) the archive.
 *
 * Runs as the last step of `npm run build:all` and `npm run build:results`.
 */

import fs from 'fs';
import path from 'path';
import season from '../lib/season.js';
import { resultIds } from '../lib/results-index.js';

const log = msg => console.log(msg);

// ---- manifest ----------------------------------------------------------------
// When the index last changed. Live season: now. An archive is frozen, so a
// manifest that has to be re-created there (it normally arrives with the
// rollover and is never rewritten) is stamped from the DATA — the newest
// researchedAt / lastUpdated among the season's results — not from the clock.
function manifestStamp() {
  if (!season.isArchive) return new Date().toISOString();
  let newest = NaN;
  for (const kind of ['races', 'stages', 'riders']) {
    const dir = season.dataPath('results', kind);
    if (!fs.existsSync(dir)) continue;
    for (const f of fs.readdirSync(dir).filter(n => n.endsWith('.json'))) {
      let j;
      try { j = JSON.parse(fs.readFileSync(path.join(dir, f), 'utf8')); } catch { continue; }
      for (const v of [j.researchedAt, j.lastUpdated]) {
        const t = Date.parse(v);
        if (Number.isFinite(t) && !(t <= newest)) newest = t;
      }
    }
  }
  return (Number.isFinite(newest) ? new Date(newest) : season.now()).toISOString();
}

function buildManifest() {
  const out = season.outPath('results', '_assets', 'manifest.json');
  const lists = { races: resultIds('races'), stages: resultIds('stages'), riders: resultIds('riders') };

  let prev = null;
  try { prev = JSON.parse(fs.readFileSync(out, 'utf8')); } catch { /* first build */ }
  const same = prev
    && ['races', 'stages', 'riders'].every(k => JSON.stringify(prev[k] || []) === JSON.stringify(lists[k]));
  if (same) {
    log(`✓ ${season.rel(out)} up to date — ${lists.races.length} races · ${lists.stages.length} stages · ${lists.riders.length} riders`);
    return;
  }

  fs.mkdirSync(path.dirname(out), { recursive: true });
  const manifest = { lastUpdated: manifestStamp(), ...lists };
  fs.writeFileSync(out, JSON.stringify(manifest, null, 2) + '\n');
  log(`✓ wrote ${season.rel(out)} — ${lists.races.length} races · ${lists.stages.length} stages · ${lists.riders.length} riders`);
}

// ---- archive snapshot --------------------------------------------------------
const SNAPSHOT_FILES = [
  ['shared.css'],
  ['results', '_assets', 'results.css'],
  ['results', '_assets', 'inject-link.js'],
];

function snapshotAssets() {
  if (!season.isArchive) return;
  for (const segs of SNAPSHOT_FILES) {
    const src = path.join(season.repoRoot, ...segs);
    const dest = season.outPath(...segs);
    if (!fs.existsSync(src)) throw new Error(`snapshot source missing: ${season.rel(src)}`);
    fs.mkdirSync(path.dirname(dest), { recursive: true });
    const next = fs.readFileSync(src);
    const prev = fs.existsSync(dest) ? fs.readFileSync(dest) : null;
    if (prev && prev.equals(next)) { log(`✓ ${season.rel(dest)} up to date`); continue; }
    fs.writeFileSync(dest, next);
    log(`✓ snapshot ${season.rel(src)} → ${season.rel(dest)}`);
  }
}

snapshotAssets();
buildManifest();
