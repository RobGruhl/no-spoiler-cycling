// Which rider pages a season's output tree may hold — shared by the generator
// that prunes (generate-rider-details.js --all, live season) and the smoke test
// that fails on a leftover (scripts/test-build-smoke.js).
//
// A page riders/<slug>.html or riders-women/<slug>.html is EXPECTED when <slug>
// is a rider of that peloton in the ranked table, the outsiders table (men) or
// the cyclocross table. Anything else is an ORPHAN: a rider who dropped out of
// the list, or the old slug of one who is still in it (thomas-pidcock →
// tom-pidcock). An orphan keeps rendering last season's numbers under this
// season's masthead, and nothing links to it, so nobody notices.
//
// generate-rider-details.js writes pages for the ranked and outsider tables
// only. A page whose slug is in the cyclocross table alone is therefore kept
// but never rewritten — findUnbuiltRiderPages() reports those.

import fs from 'fs';
import season from './season.js';

const TABLES = {
  men: { dir: 'riders', built: ['riders.json', 'outsiders.json'], kept: ['riders-cyclocross-men.json'] },
  women: { dir: 'riders-women', built: ['riders-women.json'], kept: ['riders-cyclocross-women.json'] },
};

function slugsOf(file) {
  const abs = season.dataPath(file);
  if (!fs.existsSync(abs)) return [];
  return (JSON.parse(fs.readFileSync(abs, 'utf8')).riders || []).map(r => r.slug || r.id).filter(Boolean);
}

/** Output directory (absolute) of a peloton's rider pages. */
export function riderPagesDir(gender = 'men') {
  return season.outPath(TABLES[gender].dir);
}

/** Slugs the generator writes a page for. */
export function builtRiderPageSlugs(gender = 'men') {
  return new Set(TABLES[gender].built.flatMap(slugsOf));
}

/** Every slug a page may exist for (built + cyclocross table). */
export function expectedRiderPageSlugs(gender = 'men') {
  return new Set([...TABLES[gender].built, ...TABLES[gender].kept].flatMap(slugsOf));
}

function pageNames(gender) {
  const dir = riderPagesDir(gender);
  if (!fs.existsSync(dir)) return [];
  return fs.readdirSync(dir, { withFileTypes: true })
    .filter(e => e.isFile() && e.name.endsWith('.html'))
    .map(e => e.name)
    .sort();
}

/**
 * Pages that match no rider (file names, sorted). A missing or empty ranked
 * table proves nothing, so it yields no orphans — never prune on it.
 */
export function findOrphanRiderPages(gender = 'men') {
  if (slugsOf(TABLES[gender].built[0]).length === 0) return [];
  const expected = expectedRiderPageSlugs(gender);
  return pageNames(gender).filter(name => !expected.has(name.slice(0, -5)));
}

/** Pages kept for a cyclocross-table rider that the generator does not rewrite. */
export function findUnbuiltRiderPages(gender = 'men') {
  const built = builtRiderPageSlugs(gender);
  const expected = expectedRiderPageSlugs(gender);
  return pageNames(gender).filter(name => expected.has(name.slice(0, -5)) && !built.has(name.slice(0, -5)));
}

export default { riderPagesDir, builtRiderPageSlugs, expectedRiderPageSlugs, findOrphanRiderPages, findUnbuiltRiderPages };
