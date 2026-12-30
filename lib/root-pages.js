// The hand-maintained root pages (about / privacy / site-info) are season-neutral
// and shared by every season: live pages and archive pages all link to them.
// The one thing in them that changes with the seasons is the "Past seasons" link
// in the footer. It sits between two HTML comment markers so the rollover script
// can refresh it without anyone hand-editing three files a year:
//
//   <!-- past-seasons:start --> · <span class="past-seasons">Past seasons: …</span><!-- past-seasons:end -->
//
// Pure helpers (no lib/season.js import) so scripts/rollover-season.js can use
// them while it is in the middle of moving a season.

import fs from 'fs';
import path from 'path';

export const ROOT_PAGES = ['about.html', 'privacy.html', 'site-info.html'];

const START = '<!-- past-seasons:start -->';
const END = '<!-- past-seasons:end -->';
const BLOCK_RE = new RegExp(`${START}[\\s\\S]*?${END}`);

/** Footer fragment for a root page: links are relative to the site root, newest first. */
export function pastSeasonsBlock(archives) {
  const years = [...archives].sort((a, b) => b - a);
  if (!years.length) return `${START}${END}`;
  const links = years.map(y => `<a href="${y}/index.html">${y}</a>`).join(' · ');
  return `${START} · <span class="past-seasons">Past seasons: ${links}</span>${END}`;
}

/**
 * Rewrite the marker block in each root page. Returns [{ file, changed, missingMarker }].
 * A page without the markers is reported, never guessed at.
 */
export function syncRootPages(root, archives, { dryRun = false } = {}) {
  const block = pastSeasonsBlock(archives);
  return ROOT_PAGES.map(file => {
    const abs = path.join(root, file);
    if (!fs.existsSync(abs)) return { file, changed: false, missing: true };
    const html = fs.readFileSync(abs, 'utf8');
    if (!BLOCK_RE.test(html)) return { file, changed: false, missingMarker: true };
    const next = html.replace(BLOCK_RE, block);
    if (next === html) return { file, changed: false };
    if (!dryRun) fs.writeFileSync(abs, next);
    return { file, changed: true };
  });
}

/** True when a root page's marker block already matches `archives`. */
export function rootPageInSync(root, file, archives) {
  const abs = path.join(root, file);
  if (!fs.existsSync(abs)) return false;
  return fs.readFileSync(abs, 'utf8').includes(pastSeasonsBlock(archives));
}
