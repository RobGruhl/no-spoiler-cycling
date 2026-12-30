#!/usr/bin/env node
/**
 * Site link check — every internal link in the generated site must point at a
 * file that exists.
 *
 *   node scripts/test-site-links.js              the whole site: live season,
 *                                                every archive tree, root pages
 *   NSC_SEASON=2026 node scripts/test-site-links.js   one season's tree + root pages
 *   node scripts/test-site-links.js --verbose    list every broken link (default: first 40)
 *
 * Scans every generated .html under the season roots (index.html, riders*.html,
 * riders/, riders-women/, race-details/, results/) plus 404.html and the
 * hand-maintained about / privacy / site-info pages, and extracts:
 *   - href="…" and src="…" attributes (pages, stylesheets, scripts)
 *   - data-href="…" (calendar rows and rider cards navigate via JS)
 *   - links the calendar builds in the browser from the JSON embedded in
 *     index.html: race-details/<slug>.html for every row, and
 *     results/race/<slug>.html for rows flagged hasResults
 * Inline <script> bodies are otherwise skipped (their href="${…}" strings are
 * templates, not links).
 *
 * Ignored: external URLs, protocol-relative URLs, mailto:, tel:, javascript:,
 * data:. Query strings are stripped.
 *
 * Fragments: "page.html#takedown" and "#stages" must name an id="…" (or
 * name="…") that exists in the target page — every page's footer deep-links
 * site-info.html#takedown, and a renamed anchor would otherwise go unnoticed.
 * A bare "#" is ignored.
 *
 * Season assets: every season tree must hold its stylesheet and its results
 * assets (shared.css, results/_assets/{results.css,inject-link.js,manifest.json}).
 * manifest.json and inject-link.js are fetched by script, not linked from a page,
 * so a link walk alone would not miss them.
 *
 * 404.html: the rider pages it promises to rescue (its YEARLESS table) must exist
 * in the archive it names.
 *
 * Also enforced, because the archive layout depends on it:
 *   - ARCHIVE ISOLATION: a page inside <year>/ may only leave its tree for the
 *     hand-maintained root pages and the live calendar (index.html).
 *   - The live site may link into an archive only at <year>/index.html.
 *
 * Path matching is CASE-SENSITIVE even on a case-insensitive disk, because
 * GitHub Pages is.
 *
 * Exit 0 when nothing is broken, 1 otherwise.
 */

import fs from 'fs';
import path from 'path';
import { REPO_ROOT, listArchives, readSeasonYear, requestedSeason } from '../lib/season-core.js';

const VERBOSE = process.argv.includes('--verbose');
const ROOT_PAGES = ['about.html', 'privacy.html', 'site-info.html'];
const SEASON_TOP_FILES = ['index.html', 'riders.html', 'riders-women.html'];
const SEASON_DIRS = ['riders', 'riders-women', 'race-details', 'results'];
// Where an archive page is allowed to link outside its own tree.
const ARCHIVE_EXITS = new Set(['index.html', ...ROOT_PAGES]);

const currentYear = readSeasonYear(path.join(REPO_ROOT, 'data', 'race-data.json'));
const archives = listArchives(REPO_ROOT);
const only = requestedSeason(); // null → the whole site
if (only !== null && only !== currentYear && !archives.includes(only)) {
  console.error(`✗ unknown season ${only} (current ${currentYear}; archives ${archives.join(', ') || 'none'})`);
  process.exit(1);
}

const toPosix = p => p.split(path.sep).join('/');
const relRoot = abs => toPosix(path.relative(REPO_ROOT, abs));

// ---- exact-case existence ------------------------------------------------------
const listings = new Map();
function listing(dir) {
  if (!listings.has(dir)) {
    let names = null;
    try { names = new Set(fs.readdirSync(dir)); } catch { /* not a directory */ }
    listings.set(dir, names);
  }
  return listings.get(dir);
}
/** Does site-relative path `rel` exist, with exactly this casing? Returns 'file' | 'dir' | null. */
function existsExact(rel) {
  const segs = rel.split('/').filter(Boolean);
  let dir = REPO_ROOT;
  for (let i = 0; i < segs.length; i++) {
    const names = listing(dir);
    if (!names || !names.has(segs[i])) return null;
    dir = path.join(dir, segs[i]);
  }
  return listing(dir) ? 'dir' : 'file';
}

// ---- collect the pages to scan ---------------------------------------------------
function walkHtml(dir, out) {
  if (!fs.existsSync(dir)) return;
  for (const e of fs.readdirSync(dir, { withFileTypes: true })) {
    const abs = path.join(dir, e.name);
    if (e.isDirectory()) walkHtml(abs, out);
    else if (e.name.endsWith('.html')) out.push(abs);
  }
}

function seasonPages(seasonRoot) {
  const out = [];
  for (const f of SEASON_TOP_FILES) {
    const abs = path.join(seasonRoot, f);
    if (fs.existsSync(abs)) out.push(abs);
  }
  for (const d of SEASON_DIRS) walkHtml(path.join(seasonRoot, d), out);
  return out;
}

const trees = []; // { label, root (site-relative, '' for live), pages[] }
if (only === null || only === currentYear) {
  trees.push({ label: `live ${currentYear}`, root: '', pages: seasonPages(REPO_ROOT) });
}
for (const y of archives) {
  if (only !== null && only !== y) continue;
  trees.push({ label: `archive ${y}`, root: String(y), pages: seasonPages(path.join(REPO_ROOT, String(y))) });
}
const rootPages = [...ROOT_PAGES, '404.html'].map(f => path.join(REPO_ROOT, f)).filter(f => fs.existsSync(f));
trees.push({ label: 'root pages', root: '', pages: rootPages, isRootPages: true });

// ---- link extraction -------------------------------------------------------------
const ATTR_RE = /\b(href|src|data-href)\s*=\s*(?:"([^"]*)"|'([^']*)')/g;
const SCRIPT_RE = /<script\b[^>]*>[\s\S]*?<\/script>/gi;
const RACES_RE = /window\.RACES\s*=\s*(\[.*\]);/;

function extractLinks(html, isCalendarIndex) {
  const links = [];
  // Attributes on <script src="…"> tags still count; only the BODIES are dropped.
  const scriptTags = html.match(/<script\b[^>]*>/gi) || [];
  const staticHtml = html.replace(SCRIPT_RE, '') + '\n' + scriptTags.join('\n');
  for (const m of staticHtml.matchAll(ATTR_RE)) links.push({ attr: m[1], url: m[2] ?? m[3] });

  if (isCalendarIndex) {
    const m = html.match(RACES_RE);
    if (m) {
      let rows = [];
      try { rows = JSON.parse(m[1]); } catch { links.push({ attr: 'json', url: '', error: 'window.RACES is not valid JSON' }); }
      for (const r of rows) {
        if (!r.slug) continue;
        links.push({ attr: 'row', url: `race-details/${r.slug}.html` });
        if (r.hasResults) links.push({ attr: 'row-results', url: `results/race/${r.slug}.html` });
      }
    }
  }
  return links;
}

const SKIP_RE = /^(?:[a-z][a-z0-9+.-]*:|\/\/)/i; // scheme: (http:, mailto:, tel:, javascript:, data:, …) or //host

function classify(url) {
  const u = url.trim();
  if (!u || u === '#') return { skip: 'fragment' };
  if (SKIP_RE.test(u)) return { skip: 'external' };
  if (u.includes('${')) return { skip: 'template' };
  const hash = u.indexOf('#');
  const fragment = hash === -1 ? '' : u.slice(hash + 1);
  // path '' = a same-page "#fragment" link
  return { path: (hash === -1 ? u : u.slice(0, hash)).split('?')[0], fragment };
}

// ids (and legacy name= anchors) a page defines, for fragment checks.
const anchorCache = new Map();
function anchorsOf(siteRel) {
  if (!anchorCache.has(siteRel)) {
    const set = new Set();
    try {
      const html = fs.readFileSync(path.join(REPO_ROOT, siteRel), 'utf8').replace(SCRIPT_RE, '');
      for (const m of html.matchAll(/\b(?:id|name)\s*=\s*(?:"([^"]*)"|'([^']*)')/g)) set.add(m[1] ?? m[2]);
    } catch { /* unreadable → no anchors */ }
    anchorCache.set(siteRel, set);
  }
  return anchorCache.get(siteRel);
}

// ---- check -------------------------------------------------------------------------
const stats = { pages: 0, links: 0, external: 0, fragments: 0, anchors: 0, ok: 0 };
const broken = [];     // { page, url, reason }
const perTree = [];

for (const tree of trees) {
  let treeLinks = 0, treeBroken = 0;
  for (const page of tree.pages) {
    stats.pages++;
    const pageRel = relRoot(page);
    const pageDir = path.posix.dirname(pageRel);
    const html = fs.readFileSync(page, 'utf8');
    const isCalendarIndex = path.basename(page) === 'index.html' && !tree.isRootPages;

    for (const link of extractLinks(html, isCalendarIndex)) {
      if (link.error) { broken.push({ page: pageRel, url: '(embedded JSON)', reason: link.error }); treeBroken++; continue; }
      const c = classify(link.url);
      if (c.skip === 'external') { stats.external++; continue; }
      if (c.skip) { stats.fragments++; continue; }
      stats.links++; treeLinks++;

      const fail = reason => { broken.push({ page: pageRel, url: link.url, reason }); treeBroken++; };

      // A same-page "#fragment": the anchor must exist on this page.
      if (c.path === '') {
        stats.anchors++;
        if (anchorsOf(pageRel).has(decodeURIComponent(c.fragment))) stats.ok++;
        else fail(`no id="${c.fragment}" on this page`);
        continue;
      }

      // Absolute paths are site-root relative; everything else is page-relative.
      const target = c.path.startsWith('/')
        ? path.posix.normalize(c.path.slice(1))
        : path.posix.normalize(path.posix.join(pageDir === '.' ? '' : pageDir, c.path));

      if (target.startsWith('..')) { fail('escapes the site root'); continue; }
      let kind = existsExact(target);
      if (kind === 'dir') kind = existsExact(`${target}/index.html`) ? 'file' : null;
      if (!kind) { fail(`missing: ${target || '(site root)'}`); continue; }

      // Layout rules.
      const targetArchive = archives.find(y => target === String(y) || target.startsWith(`${y}/`));
      if (tree.root) {
        // Archive page: stay inside the tree, except for the sanctioned exits.
        const inside = target.startsWith(`${tree.root}/`);
        if (!inside && !ARCHIVE_EXITS.has(target)) { fail(`archive page links outside its tree: ${target}`); continue; }
      } else if (targetArchive !== undefined && target !== `${targetArchive}/index.html`) {
        // Live / root page: an archive is entered through its calendar only.
        fail(`links into the ${targetArchive} archive somewhere other than ${targetArchive}/index.html`);
        continue;
      }
      if (c.fragment && target.endsWith('.html')) {
        stats.anchors++;
        if (!anchorsOf(target).has(decodeURIComponent(c.fragment))) { fail(`no id="${c.fragment}" in ${target}`); continue; }
      }
      stats.ok++;
    }
  }
  perTree.push({ label: tree.label, pages: tree.pages.length, links: treeLinks, broken: treeBroken });
}

// ---- season assets -------------------------------------------------------------------
// Fetched by script or by convention, not linked from a page — check them by name.
const SEASON_ASSETS = ['shared.css', 'results/_assets/results.css', 'results/_assets/inject-link.js', 'results/_assets/manifest.json'];
let assetsChecked = 0;
for (const tree of trees) {
  if (tree.isRootPages) continue;
  for (const asset of SEASON_ASSETS) {
    assetsChecked++;
    const rel = tree.root ? `${tree.root}/${asset}` : asset;
    if (existsExact(rel) !== 'file') {
      broken.push({ page: `${tree.label} (season assets)`, url: rel, reason: `missing season asset — run ${tree.root ? `NSC_SEASON=${tree.root} npm run build:archive` : 'npm run build:all && npm run build:results'}` });
      const row = perTree.find(t => t.label === tree.label);
      if (row) row.broken++;
    }
  }
}

// ---- 404.html rider-page rescue table --------------------------------------------------
let rescueChecked = 0;
const notFoundPage = path.join(REPO_ROOT, '404.html');
if (fs.existsSync(notFoundPage)) {
  const m = fs.readFileSync(notFoundPage, 'utf8').match(/var YEARLESS = (\{.*\});/);
  let table = null;
  if (m) { try { table = JSON.parse(m[1]); } catch { broken.push({ page: '404.html', url: '(YEARLESS table)', reason: 'not valid JSON' }); } }
  for (const [y, sections] of Object.entries(table || {})) {
    if (!archives.includes(Number(y))) { broken.push({ page: '404.html', url: `/${y}/`, reason: 'rescue table names a season that is not an archive' }); continue; }
    for (const [section, slugs] of Object.entries(sections)) {
      for (const slug of slugs) {
        rescueChecked++;
        const rel = `${y}/${section}/${slug}.html`;
        if (existsExact(rel) !== 'file') broken.push({ page: '404.html', url: `/${rel}`, reason: 'rescue target missing — rebuild 404.html (npm run build:404)' });
      }
    }
  }
}

// ---- report ------------------------------------------------------------------------
console.log(`Site links — ${only === null ? 'whole site' : `season ${only}`} (live ${currentYear}; archives ${archives.join(', ') || 'none'})`);
for (const t of perTree) {
  console.log(`  ${t.broken ? '✗' : '✓'} ${t.label.padEnd(14)} ${String(t.pages).padStart(5)} pages  ${String(t.links).padStart(7)} internal links  ${t.broken} broken`);
}
console.log(`  ${stats.pages} pages · ${stats.links} internal links checked (${stats.anchors} #fragment targets) · ${assetsChecked} season assets · ${rescueChecked} 404 rescue targets · ${stats.external} external skipped · ${stats.fragments} bare-#/template skipped`);

if (stats.pages === rootPages.length) {
  console.error('✗ no generated pages found — run `npm run build:all` (and `npm run build:results`) first');
  process.exit(1);
}

if (broken.length) {
  console.error(`\n✗ ${broken.length} broken link(s):`);
  const shown = VERBOSE ? broken : broken.slice(0, 40);
  for (const b of shown) console.error(`   ${b.page}  →  ${b.url}   [${b.reason}]`);
  if (!VERBOSE && broken.length > shown.length) console.error(`   … +${broken.length - shown.length} more (--verbose to list all)`);
  process.exit(1);
}
console.log(`✓ 0 broken links`);
