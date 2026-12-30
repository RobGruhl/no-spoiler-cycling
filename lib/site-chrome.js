// Shared page chrome injected into every generated page by the build scripts.
// Added 2026-07 in the legal risk-reduction pass:
//   - rider photo placeholders (PCS rider photos were removed pending licensing)
//   - a standard legal footer (unofficial-project notice + privacy/contact/etc. links)
//   - season chrome: the archive banner and the "past seasons" links (lib/season.js)
// Keep this free of npm dependencies so every generator can import it directly.

import season from './season.js';

const CONTACT_URL = 'https://github.com/RobGruhl/no-spoiler-cycling/issues';
const UNOFFICIAL_NOTICE =
  'Unofficial fan project — not affiliated with the UCI, race organizers, teams, or broadcasters.';

function esc(s) {
  return String(s == null ? '' : s)
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#39;');
}

// Two-letter initials from a rider name. Handles "SURNAME First" and "First Surname".
function riderInitials(name) {
  const parts = String(name || '')
    .replace(/[^\p{L}\p{M}\s'-]/gu, ' ')
    .trim()
    .split(/\s+/)
    .filter(Boolean);
  if (!parts.length) return '?';
  if (parts.length === 1) return parts[0].slice(0, 2).toUpperCase();
  return (parts[0][0] + parts[parts.length - 1][0]).toUpperCase();
}

// Deterministic, muted background color derived from the name (dark enough for white text).
function riderColor(name) {
  const s = String(name || '');
  let h = 0;
  for (let i = 0; i < s.length; i++) h = (h * 31 + s.charCodeAt(i)) >>> 0;
  const hue = h % 360;
  return `hsl(${hue}, 42%, 38%)`;
}

// Inline SVG avatar: a deterministic colored circle with the rider's initials.
// Fills its square container (matches the old photo frames), keeping page layout intact.
function riderPlaceholder(name) {
  const initials = riderInitials(name);
  const bg = riderColor(name);
  return `<svg class="rider-ph" viewBox="0 0 100 100" width="100%" height="100%" role="img" aria-label="${esc(name)}" preserveAspectRatio="xMidYMid meet">` +
    `<circle cx="50" cy="50" r="46" fill="${bg}"/>` +
    `<text x="50" y="50" dy="0.35em" text-anchor="middle" font-family="var(--font-sans, sans-serif)" font-size="34" font-weight="700" letter-spacing="1" fill="#fff">${esc(initials)}</text>` +
    `</svg>`;
}

// ---------------------------------------------------------------------------
// Season chrome. `depth` everywhere = how many directories the page sits below
// its SEASON root (0 for index.html, 1 for race-details/x.html, 2 for
// results/race/x.html). lib/season.js turns that into the right relative prefix,
// which is one "../" longer inside an archive tree.
// ---------------------------------------------------------------------------

// Archive pages only: a slim banner saying the season is over, with the way back
// to the live calendar. Returns '' on the live season, and ends with a newline
// when present so templates can write `${archiveBanner(1)}  <div ...>`.
// Deliberately names no "current" year — an archive is built once and frozen.
function archiveBanner(depth = 0, indent = '  ') {
  if (!season.isArchive) return '';
  return `${indent}<aside class="season-archive" role="note" aria-label="Season archive"><div class="frame"><span class="sa-label"><b>${season.year} season archive</b> · this season is complete</span><a class="sa-live" href="${season.liveHref(depth)}">Go to the current season →</a></div></aside>\n`;
}

// Live pages only: "Past seasons: <a>2026</a>" built from the archives on disk
// (newest first). Returns '' when there are none, and always '' inside an
// archive — the only links leaving an archive go to the live site.
function pastSeasonsLinks(depth = 0) {
  if (season.isArchive || !season.archives.length) return '';
  const links = [...season.archives].reverse()
    .map(y => `<a href="${season.archiveHref(y, depth)}">${y}</a>`)
    .join(' · ');
  return `Past seasons: ${links}`;
}

// The same links as a navstrip item (calendar page).
function pastSeasonsNav(depth = 0) {
  const links = pastSeasonsLinks(depth);
  return links ? `<span class="past-seasons mono">${links}</span>` : '';
}

// Standard legal footer block. Root pages (privacy, site-info) live at the SITE
// root, so their prefix comes from season.rootHref(depth).
function siteLegalFooter(depth = 0) {
  const prefix = season.rootHref(depth);
  const past = pastSeasonsLinks(depth);
  return `<div class="site-legal">
        <nav class="site-legal-links mono">
          <a href="${prefix}privacy.html">Privacy</a> · <a href="${CONTACT_URL}">Contact</a> · <a href="${prefix}site-info.html#accessibility">Accessibility</a> · <a href="${prefix}site-info.html#takedown">Takedown</a>${past ? ` · <span class="past-seasons">${past}</span>` : ''}
        </nav>
        <p class="site-legal-note mono">${UNOFFICIAL_NOTICE}</p>
      </div>`;
}

export {
  CONTACT_URL,
  UNOFFICIAL_NOTICE,
  riderInitials,
  riderColor,
  riderPlaceholder,
  archiveBanner,
  pastSeasonsLinks,
  pastSeasonsNav,
  siteLegalFooter,
};
