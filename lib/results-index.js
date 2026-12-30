// Data-derived index of the results subsystem for the active season.
//
// Generators used to ask "does results/rider/<slug>.html exist on disk?" to
// decide whether to link a rider's season log. That made the output depend on
// build ORDER (and on HTML left over from an earlier build), which breaks as
// soon as a season is built from an empty tree — exactly what an archive
// rebuild does. These helpers answer the same question from the season's data,
// using the same rule generate-rider-season.js applies when it runs --all:
// a rider gets a season page when at least one race or stage result names them
// in riderPerformances and they are a tracked rider (men, women or outsider).
//
// Spoiler note: this exposes only "a page exists", never result content.

import fs from 'fs';
import path from 'path';
import season from './season.js';

function readRiders(file) {
  try {
    return JSON.parse(fs.readFileSync(season.dataPath(file), 'utf8')).riders || [];
  } catch {
    return [];
  }
}

function resultFiles(kind) {
  const dir = season.dataPath('results', kind);
  if (!fs.existsSync(dir)) return [];
  return fs.readdirSync(dir).filter(f => f.endsWith('.json')).map(f => path.join(dir, f));
}

/** Ids of published results, by kind ('races' | 'stages' | 'riders'), sorted. */
export function resultIds(kind) {
  return resultFiles(kind).map(f => path.basename(f, '.json')).sort();
}

let _slugs = null;

/** Slugs of every rider who has (or will have, after generate-rider-season --all) a season page. */
export function riderSeasonSlugs() {
  if (_slugs) return _slugs;
  const tracked = [...readRiders('riders.json'), ...readRiders('outsiders.json'), ...readRiders('riders-women.json')];
  const ids = new Set();
  for (const kind of ['races', 'stages']) {
    for (const file of resultFiles(kind)) {
      let result;
      try { result = JSON.parse(fs.readFileSync(file, 'utf8')); } catch { continue; }
      for (const perf of (result.riderPerformances || [])) if (perf.riderId) ids.add(perf.riderId);
    }
  }
  _slugs = new Set();
  for (const id of ids) {
    const rider = tracked.find(r => r.id === id || r.slug === id);
    if (rider) _slugs.add(rider.slug || rider.id);
  }
  return _slugs;
}

export function hasRiderSeasonPage(slug) {
  return riderSeasonSlugs().has(slug);
}
