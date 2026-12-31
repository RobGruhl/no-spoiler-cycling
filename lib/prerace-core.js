// Pure logic of the daily pre-race upkeep routine (docs/daily-prerace-routine.md).
//
// No file access, no network, no clock: everything here is a function of its
// arguments, so scripts/test-prerace-apply.js can exercise it offline and
// scripts/prerace-apply.js can prove that what it wrote is exactly
// derive(data-before, validated facts).
//
// THE DESIGN PRINCIPLE. The cloud agent never authors a string that is
// published, committed or posted. It submits ATOMS (dates, numbers, enum
// values, ids that exist in a repo registry, addresses of pages the script
// saved) in a facts file per race. This module validates every atom, composes
// every string from the fixed TEMPLATES below, and turns whatever cannot be
// expressed as atoms into a typed FLAG for a human. No atom is free text: there
// is no place name, no title, no note. So there is no result-word list
// anywhere, because there is no agent text to scan.

import { ENUMS } from './race-schema.js';

// ------------------------------------------------------------------------------------------------
// Constants
// ------------------------------------------------------------------------------------------------

export const GEOS = ['US', 'CA', 'UK', 'AU'];
export const STAGE_TYPES = [...ENUMS.STAGE_TYPE_ENUM];
export const BROADCAST_MIN_RATING = 3;   // the routine researches broadcasters only for races rated this or higher
export const START_LIST_DAYS = 3;        // the start-list question is asked from this many days before the start
export const MAX_STAGES = 23;
export const STAMP_TIME = 'T00:00:00.000Z'; // stamps carry the run date only, so apply stays a pure function
// A stage "card" on an organiser's page is one paragraph (lines with no blank line between them).
// The longest met in rehearsal is 16 lines; a paragraph longer than this is running text, not a card.
export const ROUTE_UNIT_LINES = 24;
// The second source must print the route's total, or this share of its per-stage distances (never
// fewer than 2). Why not all: an independent report rounds some distances and leaves a time trial's
// out. Why two thirds: another edition's route shares a distance or two with this one at most.
export const SECOND_SOURCE_SHARE = 2 / 3;

const ID_RE = /^[a-z0-9]+(-[a-z0-9]+)*$/;
const WEEKDAYS = ['Sunday', 'Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday', 'Saturday'];
const MONTHS = ['January', 'February', 'March', 'April', 'May', 'June', 'July', 'August', 'September', 'October', 'November', 'December'];

// Hosts that are never a source for anything (registrable domains).
export const DENY_DOMAINS = new Set([
  'wikipedia.org', 'wikimedia.org', 'wikidata.org', 'fandom.com',
  'facebook.com', 'instagram.com', 'x.com', 'twitter.com', 't.co', 'tiktok.com', 'reddit.com', 'threads.net',
  'youtube.com', 'youtu.be', 'pinterest.com', 'linkedin.com', 'telegram.org', 'whatsapp.com',
  'google.com', 'bing.com', 'duckduckgo.com', 'archive.org', 'bit.ly', 'tinyurl.com', 'example.com',
]);
// Press, race databases and sites anyone can publish on: fine as the SECOND source of a route, never
// as the page the stage list is taken from.
export const NOT_ORGANISER_DOMAINS = new Set([
  'cyclingnews.com', 'escapecollective.com', 'domestiquecycling.com', 'cyclinguptodate.com', 'outsideonline.com',
  'velonews.com', 'cyclingweekly.com', 'road.cc', 'rouleur.cc', 'bicycling.com', 'cyclist.co.uk', 'lequipe.fr',
  'sporza.be', 'wielerflits.nl', 'wielerflits.be', 'directvelo.com', 'cyclismactu.net', 'tuttobiciweb.it',
  'marca.com', 'as.com', 'gazzetta.it', 'hln.be', 'nieuwsblad.be', 'rtbf.be', 'nos.nl', 'bbc.com', 'bbc.co.uk',
  'theguardian.com', 'eurosport.com', 'globalcyclingnetwork.com', 'gcn.com', 'cyclingstage.com',
  'procyclingstats.com', 'firstcycling.com', 'la-flamme-rouge.eu', 'cqranking.com', 'cyclingflash.com',
  'coursedujour.com', 'uci.org', 'cxmagazine.com', 'ciclo21.com', 'biciciclismo.com',
  'substack.com', 'medium.com', 'blogspot.com', 'wordpress.com', 'github.io', 'wixsite.com', 'weebly.com', 'tumblr.com', 'notion.site',
]);
// Sites that belong to a broadcaster or its parent company, beyond the domains in data/broadcasters.json.
// None of them is a source "independent of the broadcaster": a broadcaster's own schedule, press room or
// sister brand is where the FloBikes Canada-only trap starts.
const BROADCASTER_DOMAINS = [
  'flobikes.com', 'flosports.tv', 'flocycling.com', 'max.com', 'hbomax.com', 'discoveryplus.com', 'discoveryplus.co.uk',
  'tntsports.co.uk', 'tntsports.com', 'eurosport.com', 'eurosport.co.uk', 'eurosport.fr', 'eurosport.es', 'eurosport.it',
  'eurosport.de', 'eurosport.nl', 'peacocktv.com', 'nbc.com', 'nbcsports.com', 'nbcuniversal.com', 'wbd.com',
  'warnerbrosdiscovery.com', 'gcn.com', 'globalcyclingnetwork.com', 'sbs.com.au', 'stan.com.au', 'nine.com.au', '9now.com.au',
  'seven.com.au', '7plus.com.au', '7news.com.au', 'sporza.be', 'vrt.be', 'nos.nl', 'itv.com', 'itvx.com', 'cbc.ca',
  'sportsnet.ca', 'tsn.ca', 'dazn.com',
];

// Race-name words too generic to prove that a page is about THIS race.
const GENERIC_RACE_WORDS = new Set(['tour', 'race', 'classic', 'classique', 'grand', 'prix', 'trofeo', 'elite', 'women', 'womens',
  'woman', 'mens', 'world', 'championships', 'championship', 'road', 'national', 'nationals', 'cycling', 'uci', 'giro', 'vuelta',
  'volta', 'ronde', 'gran', 'premio', 'clasica', 'classica', 'grote', 'prijs', 'femmes', 'feminas', 'femenina', 'donne', 'ladies',
  'criterium', 'trophy', 'international', 'internacional', 'series', 'stage', 'cyclocross', 'gravel', 'round', 'time', 'trial']);

// ------------------------------------------------------------------------------------------------
// Small helpers
// ------------------------------------------------------------------------------------------------

export const isDay = s => typeof s === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(s) && !isNaN(Date.parse(`${s}T00:00:00Z`)) &&
  new Date(`${s}T00:00:00Z`).toISOString().slice(0, 10) === s;
export const isId = s => typeof s === 'string' && s.length <= 80 && ID_RE.test(s);
export const addDays = (iso, n) => { const t = new Date(`${iso}T00:00:00Z`); t.setUTCDate(t.getUTCDate() + n); return t.toISOString().slice(0, 10); };
export const daysBetween = (a, b) => Math.round((Date.parse(`${b}T00:00:00Z`) - Date.parse(`${a}T00:00:00Z`)) / 86400000);
export const weekdayOf = iso => WEEKDAYS[new Date(`${iso}T00:00:00Z`).getUTCDay()];
export const longDate = iso => { const [y, m, d] = iso.split('-').map(Number); return `${d} ${MONTHS[m - 1]} ${y}`; };
/** True when an id belongs to the season: race ids carry their season year as a word of their own. */
export const isLiveId = (id, year) => new RegExp(`(^|-)${Number(year)}(-|$)`).test(String(id || ''));
const isObj = v => v !== null && typeof v === 'object' && !Array.isArray(v);
const clone = v => (v === undefined ? undefined : JSON.parse(JSON.stringify(v)));
const plural = (n, one, many = `${one}s`) => `${n} ${n === 1 ? one : many}`;

/** Order-insensitive deep equality of JSON values. */
export function deepEqual(a, b) {
  if (a === b) return true;
  if (typeof a !== typeof b || a === null || b === null || typeof a !== 'object') return false;
  if (Array.isArray(a) !== Array.isArray(b)) return false;
  if (Array.isArray(a)) return a.length === b.length && a.every((x, i) => deepEqual(x, b[i]));
  const ka = Object.keys(a).filter(k => a[k] !== undefined), kb = Object.keys(b).filter(k => b[k] !== undefined);
  return ka.length === kb.length && ka.every(k => Object.prototype.hasOwnProperty.call(b, k) && deepEqual(a[k], b[k]));
}

// Case- and diacritic-insensitive text matching.
/** Diacritics and special letters reduced to plain ones; case is kept. */
export const deaccent = s => String(s).normalize('NFD').replace(/\p{M}+/gu, '')
  .replace(/ß/g, 'ss').replace(/ø/g, 'o').replace(/Ø/g, 'O').replace(/æ/g, 'ae').replace(/Æ/g, 'Ae').replace(/œ/g, 'oe').replace(/Œ/g, 'Oe')
  .replace(/ł/g, 'l').replace(/Ł/g, 'L').replace(/đ/g, 'd').replace(/Đ/g, 'D');
export const fold = s => deaccent(s).toLowerCase();
/** A text reduced to lower-case words separated by single spaces, with a space at both ends. */
export const foldText = s => ` ${fold(s).replace(/[^a-z0-9]+/g, ' ').trim()} `;
/** True when `phrase` occurs in an already folded text as whole words. */
export const hasPhrase = (folded, phrase) => { const p = foldText(phrase); return p.trim().length > 0 && folded.includes(p); };

/** eTLD+1, by a small heuristic: three labels under a two-letter TLD with a generic second level (co.uk, com.au). */
export function registrableDomain(host) {
  const labels = String(host || '').toLowerCase().replace(/\.$/, '').split('.').filter(Boolean);
  if (labels.length <= 2) return labels.join('.');
  const [sld, tld] = labels.slice(-2);
  const three = tld.length === 2 && ['co', 'com', 'org', 'net', 'gov', 'ac', 'edu', 'gob', 'or', 'ne'].includes(sld);
  return labels.slice(three ? -3 : -2).join('.');
}
export const hostOf = u => { try { return new URL(u).hostname.toLowerCase(); } catch { return ''; } };
export const domainOf = u => registrableDomain(hostOf(u));

// ------------------------------------------------------------------------------------------------
// Atom validators. Each returns [] or a list of plain problems.
// ------------------------------------------------------------------------------------------------

/** An https URL of plain ASCII: parseable, no credentials, no port, a real dotted host, not on the deny list. */
export function urlProblems(u) {
  if (typeof u !== 'string') return ['must be a string'];
  if (u.length > 300) return ['longer than 300 characters'];
  if (!/^https:\/\/[A-Za-z0-9\-._~:/?#[\]@!$&()*+,;=%]+$/.test(u)) return ['must be an https:// URL made of plain URL characters (no spaces, quotes or non-ASCII letters)'];
  let x; try { x = new URL(u); } catch { return ['is not a parseable URL']; }
  const out = [];
  if (x.username || x.password) out.push('must not carry credentials');
  if (x.port) out.push('must not carry a port');
  if (!/^[a-z0-9]([a-z0-9-]*[a-z0-9])?(\.[a-z0-9]([a-z0-9-]*[a-z0-9])?)+$/.test(x.hostname)) out.push('host must be a plain dotted domain name');
  if (/(^|\.)xn--/.test(x.hostname)) out.push('punycode hosts are not accepted');
  if (DENY_DOMAINS.has(registrableDomain(x.hostname))) out.push(`${registrableDomain(x.hostname)} is not accepted as a source`);
  return out;
}
const kmOk = v => typeof v === 'number' && Number.isFinite(v) && v > 0 && v <= 700 && Math.abs(Math.round(v * 100) - v * 100) < 1e-6;

// ------------------------------------------------------------------------------------------------
// What a line of a saved page PRINTS: a distance, a day, a stage number
// ------------------------------------------------------------------------------------------------

/**
 * The matcher for one distance. A line prints it when the number stands with its unit ("164.9km",
 * "164,9 km", "165 kilometres") or alone in a table cell that is not the row's first ("| 164.9 |").
 * A bare number elsewhere on the line is not a distance: it may be the day of a date or a stage number.
 */
export function kmPrinter(n) {
  const [i, f] = String(n).split('.');
  const num = f ? `${i}[.,]${f}0*` : `${i}(?:[.,]0+)?`;
  const unit = new RegExp(`(?<![\\d.,])${num}(?![.,]?\\d)\\s*(?:km|kilomet|k(?![a-z]))`, 'i');
  const cell = new RegExp(`^(?:\\*\\*)?${num}(?:\\*\\*)?$`);
  return line => unit.test(line) || (line.includes('|') && line.split('|').slice(2).some(c => cell.test(c.trim())));
}
export const printsKm = (line, n) => kmPrinter(n)(String(line));

// Month names a route page prints (English, French, Spanish, Italian, German, Dutch, Portuguese, Catalan), unaccented.
const MONTH_NAMES = [
  'january|jan|janvier|janv|enero|ene|gennaio|januar|januari|janeiro|gener',
  'february|feb|fevrier|fevr|fev|febrero|febbraio|februar|februari|fevereiro|febrer',
  'march|mar|mars|marzo|marz|maerz|maart|mrt|marco|marc',
  'april|apr|avril|avr|abril|abr|aprile',
  'may|mai|mayo|maggio|mei|maio|maig',
  'june|jun|juin|junio|giugno|giu|juni|junho|juny',
  'july|jul|juillet|juil|julio|luglio|lug|juli|julho|juliol',
  'august|aug|aout|agosto|augustus|agost',
  'september|sept|sep|septembre|septiembre|settembre|setembro|setembre',
  'october|oct|octobre|octubre|ottobre|ott|oktober|okt|outubro',
  'november|nov|novembre|noviembre|novembro',
  'december|dec|decembre|diciembre|dic|dicembre|dezember|dez|dezembro|desembre',
];
// Weekday names (Sunday first), unaccented. Only words that mean nothing else: no "sun", "sat", "mon",
// and no Portuguese ordinals ("quinta" is also "fifth").
const WEEKDAY_NAMES = [
  'sunday|dimanche|domingo|domenica|sonntag|zondag|diumenge',
  'monday|lundi|lunes|lunedi|montag|maandag|dilluns',
  'tuesday|tues|tue|mardi|martes|martedi|dienstag|dinsdag|dimarts',
  'wednesday|wed|mercredi|miercoles|mercoledi|mittwoch|woensdag|dimecres',
  'thursday|thurs|thur|thu|jeudi|jueves|giovedi|donnerstag|donderdag|dijous',
  'friday|fri|vendredi|viernes|venerdi|freitag|vrijdag|divendres',
  'saturday|samedi|sabado|sabato|samstag|sonnabend|zaterdag|dissabte',
].map(names => new RegExp(`(?<![a-z])(?:${names})(?![a-z])`));
/**
 * The matcher for one day; takes a line that is already fold()-ed. A line prints the day in words
 * ("19 January", "January 19, 2027", "19 de enero", "mardi 19 janvier") or in figures that cannot be
 * anything else: with the year ("19.01.2027", "19/1/27", "2027-01-19") or as a zero-padded pair with a
 * slash ("19/01"). A bare "3.2" or "4-2" is never a date. A line that names a weekday must name the
 * right one: last edition's table, re-read as this season's, gives itself away there.
 */
export function dayPrinter(iso) {
  const [y, m, d] = iso.split('-').map(Number), names = MONTH_NAMES[m - 1], dd = String(d).padStart(2, '0'), mm = String(m).padStart(2, '0');
  const figures = [
    new RegExp(`(?<![\\d.,/\\-])0?${d}\\s?[./-]\\s?0?${m}\\s?[./-]\\s?(?:${y}|${String(y).slice(2)})(?!\\d)`),
    new RegExp(`(?<![\\d.,/\\-])${dd}/${mm}(?![\\d/])`),
  ];
  const words = [
    new RegExp(`(?<![\\d.,/\\-–])0?${d}(?:st|nd|rd|th|er|e|\\.|º|°)?\\s+(?:de\\s+|of\\s+|d['’])?(?:${names})(?![a-z])`),
    new RegExp(`(?<![a-z])(?:${names})\\.?\\s+0?${d}(?:st|nd|rd|th)?(?![\\d/]|[.,]\\d|\\s?[-–]\\s?\\d)`),
  ];
  const weekday = new Date(`${iso}T00:00:00Z`).getUTCDay();
  return line => {
    if (line.includes(iso) || figures.some(re => re.test(line))) return true;
    if (!words.some(re => re.test(line))) return false;
    const named = WEEKDAY_NAMES.map(re => re.test(line));
    return !named.some(Boolean) || named[weekday];
  };
}
export const printsDay = (line, iso) => dayPrinter(iso)(fold(line));
/** True when the text carries the year as its own number. */
export const printsYear = (text, year) => new RegExp(`(?<!\\d)${year}(?!\\d)`).test(String(text));

// Words that say which race of an event a page (or a stage marker) is about.
const WOMEN_WORDS = new Set(['women', 'womens', 'woman', 'ladies', 'lady', 'femmes', 'femme', 'feminin', 'feminine', 'feminas', 'femina',
  'femenina', 'femenino', 'feminina', 'feminino', 'donne', 'dames', 'damen', 'vrouwen']);
const MEN_WORDS = new Set(['men', 'mens', 'man', 'hommes', 'uomini', 'heren', 'herren', 'masculino', 'masculina', 'maschile']);
const U23_WORDS = new Set(['u23', 'u19', 'espoirs', 'junior', 'juniors', 'juniores']);

const STAGE_WORD = '(?:stage|etape|etapa|tappa|etappe|rit)';
const STAGE_AFTER = new RegExp(`(?<![a-z])${STAGE_WORD}\\s*(?:n[o°º]?\\.?\\s*|nr\\.?\\s*|#\\s*)?(\\d{1,2})(?!\\d|[.,]\\d|\\s*(?:km|k\\b|%))`, 'g');
const STAGE_BEFORE = new RegExp(`(?<![\\d.,/:\\-])(\\d{1,2})(?:st|nd|rd|th|a|ª|e|re|ere|eme|er|de|ste)\\s+${STAGE_WORD}(?![a-z])|(?<![\\d.,/:\\-])(\\d{1,2})\\.\\s+etappe(?![a-z])`, 'g');
const PROLOGUE = /(?<![a-z])(?:prologue|prologo|proloog|prolog)(?![a-z])/;
const FIRST_CELL = /^\s*\|\s*(?:\*\*)?(\d{1,2})(?:\*\*)?\.?\s*\|.*\|.*\|/;
/**
 * The stage numbers a fold()-ed line marks. `skip` is the set of gender words whose stages are another
 * race's ("WOMEN'S STAGE 1" on the men's page of an event that prints both in one card).
 * → { words: [n], cell: n|null, prologue: boolean }
 */
export function stageMarks(low, skip = new Set()) {
  const words = [];
  const other = at => { const m = low.slice(0, at).match(/([a-z]+)(?:['’]s)?\s*$/); return !!m && (skip.has(m[1]) || skip.has(`${m[1]}s`)); };
  for (const m of low.matchAll(STAGE_AFTER)) if (!other(m.index)) words.push(Number(m[1]));
  for (const m of low.matchAll(STAGE_BEFORE)) words.push(Number(m[1] || m[2]));
  const c = low.match(FIRST_CELL);
  return { words: [...new Set(words)].filter(n => n >= 1), cell: c && Number(c[1]) >= 1 ? Number(c[1]) : null, prologue: PROLOGUE.test(low) };
}

/** Surname of a rider-table name ("VAN DER POEL Mathieu" → "VAN DER POEL"): its upper-case words. */
export function surnameOf(name) {
  const words = String(name || '').split(/\s+/).filter(Boolean);
  const upper = words.filter(w => w === w.toUpperCase() && /\p{L}/u.test(w));
  return (upper.length ? upper : words.slice(0, 1)).join(' ');
}

// ------------------------------------------------------------------------------------------------
// Does a page name this race? (calendar races and watchlist entries alike)
// ------------------------------------------------------------------------------------------------

// Further names a plain page uses for a calendar race, by race family (the id without its year).
// A watchlist entry carries its own list in `matchNames` (data/calendar-watchlist.json).
export const MATCH_NAMES = {
  'tour-of-turkiye': ['Tour of Turkey', 'Tour of Turkiye'],
  'cro-race': ['Tour of Croatia'],
  'cx-world-championships-men': ['Cyclocross Worlds', 'World Cyclocross Championships'],
  'cx-world-championships-women': ['Cyclocross Worlds', 'World Cyclocross Championships'],
  'uci-gravel-world-championships-men': ['Gravel Worlds', 'World Gravel Championships'],
  'uci-gravel-world-championships-women': ['Gravel Worlds', 'World Gravel Championships'],
  'uec-gravel-european-championships-men': ['Gravel European Championships'],
  'uec-gravel-european-championships-women': ['Gravel European Championships'],
  'world-championships-men-s-road-race': ['Road World Championships', 'Road Worlds'],
  'world-championships-women-s-road-race': ['Road World Championships', 'Road Worlds'],
  'world-championships-men-s-tt': ['Road World Championships', 'Road Worlds'],
  'world-championships-women-s-tt': ['Road World Championships', 'Road Worlds'],
  'world-championships-mixed-relay-tt': ['Road World Championships', 'Road Worlds'],
};
const familyOf = id => String(id || '').replace(/-\d{4}(?=-|$)/, '');

/** A text reduced to lower-case words for name matching: "Women's" → "womens", "Cyclo-cross" → "cyclocross". */
export const nameFold = s => fold(s).replace(/['’`´]s(?![a-z])/g, 's').replace(/cyclo[\s-]+cross/g, 'cyclocross').replace(/[^a-z0-9]+/g, ' ').trim();
const CATEGORY_WORDS = new Set([...WOMEN_WORDS, ...MEN_WORDS, ...U23_WORDS, 'elite', 'road', 'race', 'tt', 'itt', 'time', 'trial', 'individual', 'mixed', 'relay', 'team']);
const DISCIPLINE_WORDS = { road: ['road', 'route'], cyclocross: ['cyclocross', 'cx', 'veldrijden'], gravel: ['gravel'] };
const OTHER_DISCIPLINES = ['road', 'route', 'cyclocross', 'cx', 'veldrijden', 'gravel', 'track', 'piste', 'mtb', 'bmx', 'para', 'esports', 'mountain'];
const TT_WORDS = new Set(['tt', 'itt', 'chrono', 'contrarreloj', 'cronometro', 'tijdrit', 'zeitfahren']);
const NAME_STOPWORDS = new Set(['de', 'du', 'des', 'la', 'le', 'les', 'l', 'd', 'of', 'the', 'a', 'van', 'het', 'der', 'den', 'door', 'del', 'della', 'dell', 'di', 'da', 'do', 'dos',
  'en', 'y', 'e', 'i', 'and', 'et', 'ao', 'au', 'aux', 'in', 'am', 'um', 'pour', 'o', 's']);
const hasPair = (tokens, a, b) => tokens.some((t, i) => t === a && tokens[i + 1] === b);

/**
 * How a subject ({ id, name, gender, discipline, matchNames? }) is recognised on a page.
 * Its name is split at " | ", " - ", " — " and ":" into parts. A part made only of category words
 * ("Men Elite", "Women's Road Race") says WHICH race of an event it is; the rest is the event.
 */
export function nameProfile(subject) {
  const parts = String(subject.name || '').split(/\s+[|\-–—]\s+|:\s+/).map(p => nameFold(p).split(' ').filter(Boolean)).filter(p => p.length);
  const category = parts.filter(p => p.every(t => CATEGORY_WORDS.has(t))).flat();
  const eventParts = parts.filter(p => !p.every(t => CATEGORY_WORDS.has(t)));
  // Inside an event part, a gender word at either end may stand anywhere beside the name on a page
  // ("Tour de France Femmes", "Women's Tour Down Under"): it is lifted out and looked for next to it.
  const edge = [];
  const core = p => {
    let q = p.filter(t => !/^(19|20)\d\d$/.test(t));
    while (q.length > 1 && ['uci', 'uec'].includes(q[0])) q = q.slice(1);
    while (q.length > 1 && (WOMEN_WORDS.has(q[0]) || MEN_WORDS.has(q[0]))) { edge.push(q[0]); q = q.slice(1); }
    while (q.length > 1 && (WOMEN_WORDS.has(q[q.length - 1]) || MEN_WORDS.has(q[q.length - 1]))) { edge.push(q[q.length - 1]); q = q.slice(0, -1); }
    return q;
  };
  // The event is named by its first part ("Bretagne Classic" of "Bretagne Classic - Ouest France") or by
  // the whole name; a later part alone (a sponsor, a newspaper, a town) names nothing.
  const cores = eventParts.map(core);
  const events = cores.length > 1 ? [cores[0], cores.flat()] : cores;
  for (const extra of [...(Array.isArray(subject.matchNames) ? subject.matchNames : []), ...(MATCH_NAMES[familyOf(subject.id)] || [])]) {
    const t = nameFold(extra).split(' ').filter(Boolean);
    if (t.length) events.push(t);
  }
  const all = eventParts.flat(), main = eventParts[0] || [];
  const inline = [...edge, ...all];
  const distinct = [...new Set(main.filter(w => w.length >= 4 && !GENERIC_RACE_WORDS.has(w) && !/^\d+$/.test(w) && !WOMEN_WORDS.has(w) && !MEN_WORDS.has(w)))];
  // The name's other words ("tour" beside "france"): a single distinctive word names the race only in their company.
  const company = [...new Set(main.filter(w => !distinct.includes(w) && !NAME_STOPWORDS.has(w) && !/^\d+$/.test(w) && !WOMEN_WORDS.has(w) && !MEN_WORDS.has(w)))];
  // A round of a series ("Cyclocross World Cup" + "Benidorm - Men Elite"): the series named as a phrase
  // and the one distinctive word anywhere on the page name it too (a series guide lists its rounds in a
  // table). Only for names with a category part, where the page as a whole says which race it means.
  const first = cores[0] || [], rest = distinct.length === 1 ? first.filter(t => t !== distinct[0]) : [];
  const series = category.length > 0 && distinct.length === 1 && (first[0] === distinct[0] || first[first.length - 1] === distinct[0]) && rest.filter(t => !NAME_STOPWORDS.has(t)).length >= 2 ? { word: distinct[0], rest } : null;
  const gender = subject.gender === 'women' || subject.gender === 'men' ? subject.gender
    : category.some(t => WOMEN_WORDS.has(t)) ? 'women' : category.some(t => MEN_WORDS.has(t)) ? 'men' : null;
  return {
    events: events.filter(e => e.length), distinct, company, series, gender,
    eventLevel: category.length > 0,                               // a championship: an unmarked page is about the whole event
    womenWord: inline.some(t => WOMEN_WORDS.has(t)),               // the name itself says "women": a page must say it too
    u23: [...inline, ...category].some(t => U23_WORDS.has(t)),
    kind: category.includes('relay') ? 'relay' : category.some(t => TT_WORDS.has(t)) || hasPair(category, 'time', 'trial') ? 'tt' : hasPair(category, 'road', 'race') ? 'rr' : null,
    ownDiscipline: DISCIPLINE_WORDS[subject.discipline] || [],
  };
}

const anchorsIn = (tokens, profile) => {
  // → [{ ctx: [tokens beside or inside the name], before: token }] for every place the event is named
  const out = [];
  const beside = (from, to) => [...tokens.slice(Math.max(0, from - 2), from), ...tokens.slice(from, to), ...tokens.slice(to, to + 5).filter(t => !/^(19|20)\d\d$/.test(t)).slice(0, 3)];
  for (const phrase of profile.events) {
    for (let i = 0; i + phrase.length <= tokens.length; i++) {
      if (tokens[i] !== phrase[0] || !phrase.every((t, k) => tokens[i + k] === t)) continue;
      out.push({ ctx: beside(i, i + phrase.length), before: tokens[i - 1] || '' });
    }
  }
  if (profile.series && tokens.includes(profile.series.word)) {
    const r = profile.series.rest;
    for (let i = 0; i + r.length <= tokens.length; i++) if (tokens[i] === r[0] && r.every((t, k) => tokens[i + k] === t)) { out.push({ ctx: [], before: tokens[i - 1] || '' }); break; }
  }
  // Loosely: the name's distinctive words close together (both of two, at least half of more).
  const need = profile.distinct.length <= 2 ? profile.distinct.length : Math.ceil(profile.distinct.length / 2);
  if (need > 0) {
    const words = new Set(profile.distinct);
    for (let i = 0; i < tokens.length && out.length < 400; i++) {
      if (!words.has(tokens[i])) continue;
      const from = Math.max(0, i - 8), win = tokens.slice(from, i + 9);
      if (new Set(win.filter(t => words.has(t))).size < need) continue;
      if (profile.distinct.length === 1 && profile.company.length && profile.company.filter(w => win.includes(w)).length < Math.ceil(profile.company.length / 2)) continue;
      out.push({ ctx: win, before: '', loose: true });
    }
  }
  return out;
};

/**
 * True when a text names this race: the event is named, and where the page says which race of the
 * event it means (women's or men's, under-23, time trial or road race, another discipline's
 * championships) it means this one. `tokens` is nameFold(text).split(' ').
 */
export function tokensNameRace(tokens, subject) {
  const p = nameProfile(subject);
  const has = set => tokens.some(t => set.has(t));
  const pageWomen = has(WOMEN_WORDS), pageMen = has(MEN_WORDS);
  if (p.eventLevel) {
    if (p.gender === 'women' && pageMen && !pageWomen) return false;
    if (p.gender === 'men' && pageWomen && !pageMen) return false;
    const tt = has(TT_WORDS) || hasPair(tokens, 'time', 'trial'), rr = hasPair(tokens, 'road', 'race'), relay = tokens.includes('relay') || tokens.includes('relais');
    if (p.kind === 'tt' && rr && !tt) return false;
    if (p.kind === 'rr' && tt && !rr) return false;
    if (p.kind === 'relay' && !relay && (tt || rr)) return false;
    if (p.kind && p.kind !== 'relay' && relay && p.gender && !(p.gender === 'men' ? pageMen : pageWomen)) return false;
  }
  return anchorsIn(tokens, p).some(a => {
    const women = a.ctx.some(t => WOMEN_WORDS.has(t)), men = a.ctx.some(t => MEN_WORDS.has(t)), u23 = a.ctx.some(t => U23_WORDS.has(t));
    if (u23 !== p.u23) return false;
    if (p.eventLevel) return !(a.loose ? a.ctx : [a.before]).some(t => OTHER_DISCIPLINES.includes(t) && !p.ownDiscipline.includes(t));
    if (p.gender === 'women') return !p.womenWord || women;
    if (p.gender === 'men') return !women || men;
    return true;
  });
}
export const textNamesRace = (text, subject) => tokensNameRace(nameFold(text).split(' '), subject);

const squash = s => fold(s).replace(/[^a-z0-9]/g, '');
/**
 * The same for a saved page: its text, the words of its address path, or the event's name run together
 * in its host (tourdownunder.com.au). With `textOnly` the address does not count: a flag that stops
 * research for a race needs a page whose own words name it.
 */
export function sourceNamesRace(page, url, subject, { textOnly = false } = {}) {
  if (!page) return false;
  if (!page.nameTokens) page.nameTokens = nameFold(page.text || '').split(' ');
  if (tokensNameRace(page.nameTokens, subject)) return true;
  if (textOnly) return false;
  let pathname = ''; try { pathname = decodeURIComponent(new URL(url).pathname); } catch { pathname = ''; }
  if (tokensNameRace(nameFold(pathname).split(' '), subject)) return true;
  const p = nameProfile(subject), host = squash(hostOf(url));
  if (!p.events.some(e => e.join('').length >= 8 && host.includes(e.join('')))) return false;
  // A host cannot say which race of the event the page is about: the page's own words must not contradict it.
  return p.gender !== 'women' || !p.womenWord || page.nameTokens.some(t => WOMEN_WORDS.has(t));
}

// ------------------------------------------------------------------------------------------------
// Broadcaster registry (data/broadcasters.json → licensedBroadcasters)
// ------------------------------------------------------------------------------------------------

export function registryEntries(registry, geo) {
  const g = registry?.licensedBroadcasters?.[geo];
  if (!g) return [];
  return [g.primary, g.secondary, g.alternatives, g.fta].flat().filter(e => e && typeof e.id === 'string');
}
// Only an entry that carries `aliases` (the names a listing prints it under) can be reported by id:
// the registry also holds retired services and names too generic to recognise on a page.
export const listableEntries = (registry, geo) => registryEntries(registry, geo).filter(e => Array.isArray(e.aliases) && e.aliases.length);
export const registryEntry = (registry, geo, id) => listableEntries(registry, geo).find(e => e.id === id) || null;
/** Every domain known to be a broadcaster's own: none of them is a broadcaster-INDEPENDENT source. */
export function allBroadcasterDomains(registry) {
  const out = new Set(BROADCASTER_DOMAINS);
  for (const geo of Object.keys(registry?.licensedBroadcasters || {})) for (const e of registryEntries(registry, geo)) {
    for (const d of [e.searchDomain, hostOf(e.url || '')]) if (d) out.add(registrableDomain(String(d).replace(/^www\./, '')));
  }
  return out;
}
/** Names under which a listing may print the broadcaster. */
export const broadcasterNames = entry => [...new Set([entry.name, ...(entry.aliases || [])].filter(Boolean))];

// ------------------------------------------------------------------------------------------------
// Flags (data/prerace-flags.json): the hand-off queue to a human
// ------------------------------------------------------------------------------------------------

// answers: the work-list question an OPEN flag answers (so it is not re-researched daily).
// sticky:  a flag CLOSED AS DONE still answers it (the owner has dealt with it for this edition).
// hold:    while it is open, the date story's printed "last checked" is not moved: the page would
//          claim a check on a day the routine knew something the page does not say.
// by:      who may open it: 'agent' (a fact in a facts file), 'script' (derived), 'both'.
// first:   listed first in every report (a wrong date or a dead race outranks everything else).
export const FLAG_CODES = {
  'cancellation-reported':            { by: 'agent',  answers: 'all', hold: true, first: true },
  'uci-date-differs':                 { by: 'script', answers: 'date', hold: true, first: true },
  'organiser-announced-date':         { by: 'agent',  answers: 'date', hold: true, first: true },
  'undated-date-published':           { by: 'agent',  answers: 'undated', first: true },
  'date-confirmed-by-organiser':      { by: 'agent',  answers: 'date', hold: true },
  // News in a date story stops nothing: the story is researched on, the UCI comparison and the eve
  // check go on, and a cancellation or an announced date can still be filed.
  'story-development':                { by: 'agent',  answers: null, hold: true },
  'start-list-published':             { by: 'agent',  answers: 'start-list', sticky: true },
  'course-published':                 { by: 'agent',  answers: 'course', sticky: true },
  'route-published-prose-stale':      { by: 'script', answers: null },
  'route-published-not-added':        { by: 'both',   answers: 'route' },
  'route-dates-differ-from-calendar': { by: 'script', answers: 'route' },
  'route-differs-from-stages':        { by: 'agent',  answers: null },
  'broadcast-reported':               { by: 'agent',  answers: 'broadcast' },   // one flag per race; its params name the regions
};
export const CLOSED_AS = ['done', 'wrong', 'expired'];
export const NOT_ADDED_REASONS = ['not-expressible', 'stage-not-on-one-row', 'stage-count-differs-from-page', 'second-source-not-about-this-edition', 'second-source-stage-count-differs',
  'second-source-distances-differ'];
// Why a fact was not accepted although its atoms were well-formed (printed by apply, reported in Slack).
export const DROP_REASONS = ['page-names-no-programme-rider', 'race-not-named-on-source', 'season-not-on-source', 'distance-not-on-source',
  'date-not-on-source', 'broadcaster-not-named-on-source', 'region-not-with-the-broadcaster', 'race-cancelled-meanwhile',
  'race-not-named-on-route-page', 'season-not-on-route-page', 'address-carries-another-year'];
// Route pages that are not about this race or this edition (last edition's page is the usual case before a
// route is out): nothing was published, so the fact is dropped and the route question stays open.
export const ROUTE_PAGE_NOT_THIS_EDITION = ['race-not-named-on-route-page', 'season-not-on-route-page', 'address-carries-another-year'];
export const NOT_STAMPED_REASONS = ['not-reached', 'research-call-failed', 'no-call-succeeded', 'cancelled', 'start-day', 'fact-not-accepted'];

// A flag's source is a pointer for the owner, not text: the committed file (which the site serves like
// every file of the repo) keeps the site in clear and the address encoded, because the words of an
// address can be a headline. `flags --urls` decodes it.
export const encodeSource = url => ({ domain: domainOf(url), ref: Buffer.from(url, 'utf8').toString('base64url') });
export function decodeSource(s) {
  try { return typeof s?.ref === 'string' && /^[A-Za-z0-9_-]{8,400}$/.test(s.ref) ? Buffer.from(s.ref, 'base64url').toString('utf8') : null; } catch { return null; }
}

/** Typed-atom check of one flag's params against its code. Returns problems. */
function flagParamProblems(code, p) {
  const out = [];
  const need = (k, ok, what) => { if (!ok(p[k])) out.push(`params.${k} must be ${what}`); };
  const only = keys => { for (const k of Object.keys(p)) if (!keys.includes(k)) out.push(`params.${k} is not a parameter of ${code}`); };
  const day = v => isDay(v), dayOrNull = v => v === null || isDay(v), count = v => Number.isInteger(v) && v >= 0 && v <= 500;
  switch (code) {
    case 'start-list-published': only(['listed', 'found', 'missing', 'missingIds']); need('listed', count, 'a count'); need('found', count, 'a count'); need('missing', count, 'a count');
      need('missingIds', v => Array.isArray(v) && v.length <= 60 && v.every(isId), 'a list of rider ids'); break;
    case 'course-published': only(['publishedKm']); need('publishedKm', kmOk, 'a distance in km'); break;
    case 'route-published-prose-stale': only(['stages']); need('stages', count, 'a count'); break;
    case 'route-published-not-added': only(['reason', 'stage']); need('reason', v => NOT_ADDED_REASONS.includes(v), `one of ${NOT_ADDED_REASONS.join(' | ')}`);
      if ('stage' in p) need('stage', count, 'a stage number'); break;
    case 'route-dates-differ-from-calendar': only(['routeStart', 'routeEnd', 'listedStart', 'listedEnd', 'stages']);
      for (const k of ['routeStart', 'routeEnd', 'listedStart', 'listedEnd']) need(k, day, 'a date'); need('stages', count, 'a count'); break;
    case 'broadcast-reported': only(['reports']);
      need('reports', v => Array.isArray(v) && v.length >= 1 && v.length <= GEOS.length && v.every(r => isObj(r) && GEOS.includes(r.geo) && (r.broadcasterId === null || isId(r.broadcasterId))
        && Object.keys(r).every(k => ['geo', 'broadcasterId', 'differsFromRights'].includes(k)) && (!('differsFromRights' in r) || r.differsFromRights === true))
        && v.map(r => GEOS.indexOf(r.geo)).every((g, i, all) => i === 0 || g > all[i - 1]), 'a list of { geo, broadcasterId (a registry id, or null) }, one per region, in the order US CA UK AU'); break;
    case 'uci-date-differs': only(['listedStart', 'listedEnd', 'uciStart', 'uciEnd']); need('listedStart', day, 'a date'); need('listedEnd', dayOrNull, 'a date or null');
      need('uciStart', dayOrNull, 'a date or null'); need('uciEnd', dayOrNull, 'a date or null'); break;
    case 'organiser-announced-date': case 'undated-date-published': only(['date', 'endDate', 'listed']); need('date', day, 'a date');
      if ('endDate' in p) need('endDate', day, 'a date'); if ('listed' in p) need('listed', day, 'a date'); break;
    case 'date-confirmed-by-organiser': only(['date']); need('date', day, 'a date'); break;
    case 'story-development': case 'cancellation-reported': case 'route-differs-from-stages': only([]); break;
    default: out.push(`unknown flag code "${code}"`);
  }
  return out;
}
/** True when a value is a well-formed flag as far as a report needs it (id, code, typed params). */
export const isSoundFlag = f => isObj(f) && isId(f.raceId) && !!FLAG_CODES[f.code] && isObj(f.params) && !flagParamProblems(f.code, f.params).length && isDay(f.openedOn);

/** Shape check of the whole flags file. A file with a problem is never written or read as trusted. */
export function validateFlagsFile(file) {
  const out = [];
  if (!isObj(file) || !Array.isArray(file.flags)) return ['prerace-flags.json must be { "$comment", "flags": [...] }'];
  for (const k of Object.keys(file)) if (!['$comment', 'flags'].includes(k)) out.push(`unknown top-level key "${k}"`);
  const seen = new Set();
  file.flags.forEach((f, i) => {
    const at = `flags[${i}]`;
    if (!isObj(f)) { out.push(`${at} is not an object`); return; }
    for (const k of Object.keys(f)) if (!['id', 'raceId', 'code', 'params', 'sources', 'openedOn', 'lastSeenOn', 'closedOn', 'closedAs'].includes(k)) out.push(`${at}.${k} is not a flag field (a flag carries no free text)`);
    if (!isId(f.raceId)) out.push(`${at}.raceId must be a race or watchlist id`);
    if (!FLAG_CODES[f.code]) out.push(`${at}.code "${String(f.code).slice(0, 40)}" is not a flag code`);
    else if (!isObj(f.params)) out.push(`${at}.params must be an object`);
    else for (const p of flagParamProblems(f.code, f.params)) out.push(`${at}.${p}`);
    if (!Array.isArray(f.sources) || f.sources.length > 12) out.push(`${at}.sources must be a list of at most 12 { domain, ref }`);
    else f.sources.forEach((s, j) => {
      const url = isObj(s) && Object.keys(s).sort().join() === 'domain,ref' ? decodeSource(s) : null;
      if (url === null) { out.push(`${at}.sources[${j}] must be exactly { domain, ref } (the address, encoded)`); return; }
      for (const p of urlProblems(url)) out.push(`${at}.sources[${j}] address ${p}`);
      if (!deepEqual(s, encodeSource(url))) out.push(`${at}.sources[${j}] domain and ref do not agree`);
    });
    for (const k of ['openedOn', 'lastSeenOn']) if (!isDay(f[k])) out.push(`${at}.${k} must be YYYY-MM-DD`);
    if ('closedOn' in f !== 'closedAs' in f) out.push(`${at}: closedOn and closedAs go together`);
    if ('closedOn' in f && !isDay(f.closedOn)) out.push(`${at}.closedOn must be YYYY-MM-DD`);
    if ('closedAs' in f && !CLOSED_AS.includes(f.closedAs)) out.push(`${at}.closedAs must be one of ${CLOSED_AS.join(' | ')}`);
    const sound = isId(f.raceId) && FLAG_CODES[f.code] && isObj(f.params) && !flagParamProblems(f.code, f.params).length;
    if (typeof f.id !== 'string' || !sound || f.id !== flagId(f)) out.push(`${at}.id must be "${sound ? flagId(f) : '<raceId>:<code>[:<regions>]:<openedOn>'}"`);
    if (seen.has(f.id)) out.push(`${at}.id "${f.id}" is used twice`);
    seen.add(f.id);
  });
  return out;
}

const reportGeos = f => (f.code === 'broadcast-reported' && Array.isArray(f.params?.reports) ? f.params.reports.map(r => r.geo) : []);
export const flagId = f => `${f.raceId}:${f.code}${reportGeos(f).length ? `:${reportGeos(f).join('-')}` : ''}:${f.openedOn}`;
export const isOpen = f => !f.closedOn;
/** Report order: date and cancellation flags first, then oldest first. */
export const byFlagPriority = (a, b) => ((FLAG_CODES[b.code]?.first ? 1 : 0) - (FLAG_CODES[a.code]?.first ? 1 : 0)) || (a.openedOn < b.openedOn ? -1 : a.openedOn > b.openedOn ? 1 : a.id < b.id ? -1 : a.id > b.id ? 1 : 0);

/**
 * Which work-list questions are answered for a race by its flags.
 * → { all, route, course, 'start-list', date, undated, geos:Set, by:{question→flag id}, open:{question→bool},
 *     heldSince: the last day the date story was researched while a flag held its printed stamp }
 */
export function answeredFor(flags, raceId) {
  const a = { all: false, route: false, course: false, 'start-list': false, date: false, undated: false, geos: new Set(), by: {}, open: {}, heldSince: null };
  const note = (key, f) => { if (!a.open[key]) { a.by[key] = f.id; a.open[key] = isOpen(f); } };
  for (const f of flags || []) {
    if (f.raceId !== raceId) continue;
    const def = FLAG_CODES[f.code];
    if (!def) continue;
    if (isOpen(f) && def.hold && isDay(f.lastSeenOn) && (!a.heldSince || f.lastSeenOn > a.heldSince)) a.heldSince = f.lastSeenOn;
    if (!def.answers) continue;
    if (!isOpen(f) && !(def.sticky && f.closedAs === 'done')) continue;
    if (def.answers === 'broadcast') { for (const g of reportGeos(f)) { a.geos.add(g); note(`broadcast:${g}`, f); } continue; }
    a[def.answers] = true;
    note(def.answers, f);
  }
  return a;
}

/** The earliest day a race may start: its listed date, an announced one in its story, or one in an open flag. */
export function firstStartOf(race, flags = []) {
  const days = [race.raceDate];
  const a = race.statusDetail && typeof race.statusDetail === 'object' ? race.statusDetail.announcedDate : null;
  if (isDay(a)) days.push(a);
  for (const f of flags) if (f.raceId === race.id && isOpen(f) && f.code === 'organiser-announced-date' && isDay(f.params?.date)) days.push(f.params.date);
  return days.filter(isDay).sort()[0] || null;
}

// ------------------------------------------------------------------------------------------------
// TEMPLATES — every string the routine publishes is built here, from numbers and enum values only.
// No template says that a publication is official, final or confirmed: the script cannot know.
// ------------------------------------------------------------------------------------------------

const TYPE_NOUN = {
  flat: ['flat stage', 'flat stages'], hilly: ['hilly stage', 'hilly stages'], mountain: ['mountain stage', 'mountain stages'],
  'summit-finish': ['summit-finish stage', 'summit-finish stages'], itt: ['individual time trial', 'individual time trials'],
  ttt: ['team time trial', 'team time trials'], prologue: ['prologue', 'prologues'],
};
const TYPE_ORDER = ['flat', 'hilly', 'mountain', 'summit-finish', 'itt', 'ttt'];
const STAGE_TERRAIN = { flat: ['flat'], hilly: ['hilly'], mountain: ['mountain'], 'summit-finish': ['mountain', 'summit-finish'], itt: ['itt'], ttt: ['ttt'], prologue: ['itt'], 'rest-day': [] };
const km = n => String(Math.round(n * 100) / 100);

export const TEMPLATES = {
  stageName(s, restIndex) {
    if (s.stageType === 'rest-day') return `Rest Day ${restIndex}`;
    if (s.stageType === 'prologue') return 'Prologue';
    return `Stage ${s.stageNumber}${s.stageType === 'itt' ? ' (ITT)' : s.stageType === 'ttt' ? ' (TTT)' : ''}`;
  },
  stageDescription(s) {
    const d = km(s.distanceKm);
    switch (s.stageType) {
      case 'rest-day': return 'Rest day.';
      case 'flat': return `Flat stage of ${d} km.`;
      case 'hilly': return `Hilly stage of ${d} km.`;
      case 'mountain': return `Mountain stage of ${d} km.`;
      case 'summit-finish': return `Stage of ${d} km with a summit finish.`;
      case 'itt': return `Individual time trial of ${d} km.`;
      case 'ttt': return `Team time trial of ${d} km.`;
      default: return `Prologue time trial of ${d} km.`;
    }
  },
  courseSummary(stages) {
    const racing = stages.filter(s => s.stageType !== 'rest-day'), rest = stages.length - racing.length;
    const numbered = racing.filter(s => s.stageType !== 'prologue').length, prologue = racing.length - numbered;
    const total = Math.round(racing.reduce((sum, s) => sum + s.distanceKm, 0));
    const types = TYPE_ORDER.map(t => [t, racing.filter(s => s.stageType === t).length]).filter(([, n]) => n).map(([t, n]) => `${n} ${TYPE_NOUN[t][n === 1 ? 0 : 1]}`);
    return `The stage list on this page was added from the published route: ${prologue ? 'a prologue and ' : ''}${plural(numbered, 'stage')}, ${total} km in total. By type: ${types.join(', ')}.${rest ? ` There ${rest === 1 ? 'is' : 'are'} ${plural(rest, 'rest day')}.` : ''}`;
  },
  // ADDED beside the page's hand-written notes when stages are added; no note is ever replaced or removed.
  routeNote({ runDate }) {
    return `A route for this edition has since been published, and the stage list on this page was added from it on ${longDate(runDate)}. Text on this page that was written earlier may predate the route and is under review.`;
  },
};

// Fixed labels for commit messages and Slack. Nothing but ids, counts, dates and geos is interpolated.
export const KIND_LABELS = {
  stages: n => `stage list added (${n} racing days)`,
  stamp: () => 're-checked',
  story: () => 'date story re-checked',
  storyHeld: () => 'date story researched, page stamp held by an open flag',
  undated: () => 'watchlist entry re-checked',
};
const KIND_LABEL_RE = /^(stage list added \(\d{1,2} racing days\)|re-checked|date story re-checked|date story researched, page stamp held by an open flag|watchlist entry re-checked)$/;
const RECHECK_LABELS = ['re-checked', 'date story re-checked', 'date story researched, page stamp held by an open flag', 'watchlist entry re-checked'];
export function flagLabel(f) {
  const p = f.params || {};
  switch (f.code) {
    case 'start-list-published': return `start list published — ${p.missing} of ${p.listed} programme riders not found on it`;
    case 'course-published': return `course published — the cited page gives ${p.publishedKm} km, the page lists no distance`;
    case 'route-published-prose-stale': return `stage list added (${p.stages} racing days) — the hand-written text predates the route`;
    case 'route-published-not-added': return `route published but not added (${p.reason}${p.stage !== undefined ? `, stage ${p.stage}` : ''})`;
    case 'route-dates-differ-from-calendar': return `route published for ${p.routeStart} to ${p.routeEnd}, the calendar lists ${p.listedStart} to ${p.listedEnd}`;
    case 'route-differs-from-stages': return 'a published route is reported to differ from the stage list on the page';
    // The script cannot tell a line that affirms a carrier from one that denies or only expects it.
    case 'broadcast-reported': return `a listing names a broadcaster with ${(p.reports || []).map(r => `${r.geo}: ${r.broadcasterId || 'not in the registry'}${r.differsFromRights ? ' (differs from the rights registry)' : ''}`).join(', ')} — check what the line says, then list by hand`;
    case 'uci-date-differs': return p.uciStart ? `UCI calendar shows ${p.uciStart}${p.uciEnd && p.uciEnd !== p.uciStart ? ` to ${p.uciEnd}` : ''}, the page lists ${p.listedStart}${p.listedEnd ? ` to ${p.listedEnd}` : ''}` : `UCI calendar entry not found in the feed (the page lists ${p.listedStart})`;
    case 'organiser-announced-date': return `a cited page announces ${p.date}${p.endDate ? ` to ${p.endDate}` : ''}${p.listed ? `, the page lists ${p.listed}` : ''}`;
    case 'date-confirmed-by-organiser': return `a cited page gives the provisional date ${p.date} as settled`;
    case 'story-development': return `news in the date story (${plural((f.sources || []).length, 'source')})`;
    case 'cancellation-reported': return 'cancellation reported';
    case 'undated-date-published': return `a date is published: ${p.date}${p.endDate ? ` to ${p.endDate}` : ''}`;
    default: return 'invalid-flag';
  }
}

// Failure codes → the one sentence the Slack failure line may carry.
export const FAIL_CODES = {
  'missing-keys': 'PERPLEXITY_API_KEY or FIRECRAWL_API_KEY is missing in the cloud environment',
  'dirty-tree': 'the checkout held changes that this run did not make; nothing was overwritten',
  'local-commits': 'the checkout holds commits that are not on origin/main',
  'push-auth': 'the checkout cannot fetch from or push to main',
  'worklist-failed': 'the work-list script failed',
  'flags-invalid': 'data/prerace-flags.json is malformed',
  'main-fails-gates': 'main already fails a gate before any change',
  'perplexity-key': 'the Perplexity test query failed twice (key rejected, or the service did not answer)',
  'firecrawl-key': 'the Firecrawl test scrape failed (key rejected, out of credit, or the service did not answer)',
  'no-run': 'no run folder was found (preflight did not run)',
  'preflight-incomplete': 'preflight did not complete; nothing was researched or published',
  'not-applied': 'apply did not complete; nothing was published',
  'facts-invalid': 'a facts file was rejected and could not be corrected',
  'apply-mismatch': 'the data written did not match the validated facts; everything was reverted',
  'gate-failed': 'a gate failed after the update; everything was reverted',
  'staging-refused': 'the tree held a change outside what apply recorded; nothing was committed',
  'push-rejected-twice': 'the push was rejected twice because main moved; nothing was published',
  'push-failed': 'the push failed or was refused by the server; nothing was published',
  unexpected: 'an unexpected error stopped the run',
};

/**
 * How one Firecrawl scrape ended. api: HTTP status of the Firecrawl API call (null: no answer);
 * statusCode: the page's own status as Firecrawl reports it; hasText: the page came back with text.
 * 'unclear' (no answer, 403, 408, 5xx) can be one slow or refused page as well as a failing service:
 * the caller settles it by scraping a page that always works.
 */
export function classifyScrape({ api, statusCode, hasText }) {
  if ([401, 402, 429].includes(api)) return 'api-failure';
  if (api === 200) return hasText && !(Number(statusCode) >= 400) ? 'ok' : 'page-unreachable';
  return 'unclear';
}

// ------------------------------------------------------------------------------------------------
// Facts-file validation (shape and atoms). Any problem → apply writes nothing.
// ------------------------------------------------------------------------------------------------

export const FACT_KINDS = ['route', 'start-list-published', 'course-published', 'route-published-not-added', 'route-differs-from-stages', 'broadcast-reported',
  'broadcaster-not-in-registry', 'organiser-announced-date', 'date-confirmed-by-organiser', 'story-development', 'cancellation-reported', 'undated-date-published'];
const UNDATED_KINDS = ['undated-date-published', 'cancellation-reported'];
// What may be filed for a race the work-list did not queue today: the two things that cannot wait for its turn.
const ANYTIME_KINDS = ['cancellation-reported', 'organiser-announced-date'];
// The work-list question a fact answers. A fact is accepted only while its question is asked today.
const QUESTION_OF = { route: 'route', 'route-published-not-added': 'route', 'start-list-published': 'start-list', 'course-published': 'course',
  'broadcast-reported': 'broadcast', 'broadcaster-not-in-registry': 'broadcast', 'date-confirmed-by-organiser': 'date', 'story-development': 'date', 'undated-date-published': 'undated' };
// Kinds that contradict each other in one file.
const EXCLUSIVE = [['route', 'route-published-not-added'], ['organiser-announced-date', 'date-confirmed-by-organiser']];
export const ANNOUNCED_EARLIER_DAYS = 31;   // an announced date may lie at most this far BEFORE the listed one (it stops research from that day on)

/**
 * ctx: { runDate, clockDate?, year, raceById:Map, watchlistById:Map, queue:Map(id → { questions:[…], askGeos:[…] }), registry,
 *        pages:Map(url → { ok, domain }), flags:[] }
 * clockDate is the real UTC day when it is later than the run date (a run that crossed midnight).
 * → [ "path: problem" ]
 */
export function validateFactsFile(file, fileId, ctx) {
  const out = [];
  const today = ctx.clockDate && ctx.clockDate > ctx.runDate ? ctx.clockDate : ctx.runDate;
  const bad = (path, msg) => out.push(`${path}: ${msg}`);
  const exact = (obj, path, required, optional = []) => {
    if (!isObj(obj)) { bad(path, 'must be an object'); return false; }
    for (const k of Object.keys(obj)) if (!required.includes(k) && !optional.includes(k)) bad(`${path}.${k}`, 'unknown key — a facts file carries atoms only: no names, no text, no extra fields');
    for (const k of required) if (!(k in obj)) bad(`${path}.${k}`, 'missing');
    return true;
  };
  const savedUrl = (u, path) => {
    const p = urlProblems(u);
    if (p.length) { for (const x of p) bad(path, x); return false; }
    const page = ctx.pages.get(u);
    if (!page || !page.ok) { bad(path, 'this page was not scraped and saved in this run — only a page the script read itself can back a fact (node scripts/prerace-apply.js scrape <id> <url>)'); return false; }
    return true;
  };
  const urlList = (v, path, min, max) => {
    if (!Array.isArray(v) || v.length < min || v.length > max) { bad(path, `must be a list of ${min} to ${max} URLs`); return false; }
    if (new Set(v).size !== v.length) bad(path, 'lists a URL twice');
    return v.map((u, i) => savedUrl(u, `${path}[${i}]`)).every(Boolean);
  };

  if (!exact(file, '$', ['id', 'facts'])) return out;
  if (!isId(file.id)) { bad('$.id', 'must be a race id or a watchlist id'); return out; }
  if (file.id !== fileId) bad('$.id', `must equal the file name (${fileId}.json)`);
  const race = ctx.raceById.get(file.id), entry = ctx.watchlistById.get(file.id);
  if (!race && !entry) { bad('$.id', 'is neither a race in data/race-data.json nor an entry of data/calendar-watchlist.json'); return out; }
  const queued = ctx.queue.get(file.id) || null;
  if (!queued && !race) bad('$.id', "is not in today's queue — facts for a watchlist entry are accepted only on a day the work-list queued it");
  if (race) {
    if (race.status === 'cancelled') bad('$.id', 'the race is cancelled — nothing is written to it');
    const first = firstStartOf(race, ctx.flags);
    if (first && first <= today) bad('$.id', `the race may start on ${first} — a race is never researched or written from its start day on (today is ${today} UTC) — delete this file`);
  }
  if (!Array.isArray(file.facts) || file.facts.length > 12) { bad('$.facts', 'must be a list of at most 12 facts'); return out; }

  const kindsHere = file.facts.filter(f => isObj(f) && typeof f.kind === 'string').map(f => f.kind);
  if (kindsHere.includes('cancellation-reported') && kindsHere.length > 1) bad('$.facts', 'cancellation-reported stands alone — a race reported cancelled gets no other fact');
  for (const group of EXCLUSIVE) { const hit = group.filter(k => kindsHere.includes(k)); if (hit.length > 1) bad('$.facts', `${hit.join(' and ')} contradict each other — submit one`); }

  const seenKinds = new Set();
  file.facts.forEach((f, i) => {
    const at = `$.facts[${i}]`;
    if (!isObj(f) || typeof f.kind !== 'string' || !FACT_KINDS.includes(f.kind)) { bad(`${at}.kind`, `must be one of ${FACT_KINDS.join(' | ')}`); return; }
    const perGeo = f.kind === 'broadcast-reported' || f.kind === 'broadcaster-not-in-registry';
    const slot = perGeo ? `broadcast:${f.geo}` : f.kind;
    if (seenKinds.has(slot)) bad(at, perGeo ? `a second broadcast fact for ${String(f.geo).slice(0, 4)} — one per region` : `a second "${f.kind}" fact — one per race`);
    seenKinds.add(slot);
    if (!race && !UNDATED_KINDS.includes(f.kind)) { bad(`${at}.kind`, `a watchlist entry accepts only ${UNDATED_KINDS.join(' | ')}`); return; }
    if (race && f.kind === 'undated-date-published') { bad(`${at}.kind`, 'is for a watchlist entry, and this id is a race on the calendar'); return; }
    if (!queued && !ANYTIME_KINDS.includes(f.kind)) { bad(`${at}.kind`, `the race is not in today's queue — only ${ANYTIME_KINDS.join(' | ')} can be filed for it`); return; }
    const q = QUESTION_OF[f.kind];
    if (queued && q && !(queued.questions || []).includes(q)) { bad(`${at}.kind`, `"${q}" is not asked for this race today (asked: ${(queued.questions || []).join(', ') || 'nothing'}) — the page or a flag already answers it, or it is not due`); return; }
    const isStageRace = race && race.raceFormat === 'stage-race', hasStages = race && Array.isArray(race.stages) && race.stages.length > 0;

    switch (f.kind) {
      case 'route': {
        if (!exact(f, at, ['kind', 'organiserPages', 'secondSource', 'stages'])) break;
        if (!isStageRace) bad(at, 'the race is not a stage race — for a one-day race use course-published');
        const orgOk = urlList(f.organiserPages, `${at}.organiserPages`, 1, 4), secOk = savedUrl(f.secondSource, `${at}.secondSource`);
        if (orgOk) {
          const doms = new Set(f.organiserPages.map(domainOf));
          if (doms.size > 1) bad(`${at}.organiserPages`, 'must all be pages of one site (the organiser)');
          const d = [...doms][0];
          if (NOT_ORGANISER_DOMAINS.has(d) || allBroadcasterDomains(ctx.registry).has(d)) bad(`${at}.organiserPages`, `${d} is press, a race database, a publishing platform or a broadcaster, not the organiser`);
          if (secOk && doms.has(domainOf(f.secondSource))) bad(`${at}.secondSource`, 'must be on a different site than the organiser pages');
        }
        if (!Array.isArray(f.stages) || f.stages.length < 2 || f.stages.length > MAX_STAGES + 4) { bad(`${at}.stages`, `must be a list of 2 to ${MAX_STAGES + 4} stages`); break; }
        let firstDate = null, expected = 1, sawRacing = false;
        f.stages.forEach((s, j) => {
          const sp = `${at}.stages[${j}]`;
          if (!isObj(s) || !STAGE_TYPES.includes(s.stageType)) { bad(`${sp}.stageType`, `must be one of ${STAGE_TYPES.join(' | ')}`); return; }
          const rest = s.stageType === 'rest-day';
          if (!exact(s, sp, rest ? ['stageNumber', 'date', 'stageType'] : ['stageNumber', 'date', 'stageType', 'distanceKm'])) return;
          if (!isDay(s.date)) bad(`${sp}.date`, 'must be a real date, YYYY-MM-DD');
          else if (firstDate === null) firstDate = j === 0 ? s.date : '';
          // One entry per day, no gap: the days between the first and the last stage are then not the agent's to choose.
          else if (firstDate && s.date !== addDays(firstDate, j)) bad(`${sp}.date`, `expected ${addDays(firstDate, j)} — one entry per day in order (a day without a stage is a rest-day entry; two stages on one day cannot be expressed: use route-published-not-added)`);
          if (rest) { if (s.stageNumber !== 0) bad(`${sp}.stageNumber`, 'a rest day is stageNumber 0'); if (!sawRacing) bad(sp, 'a rest day cannot come before the first stage'); return; }
          if (s.stageType === 'prologue') { if (s.stageNumber !== 0 || sawRacing) bad(`${sp}.stageNumber`, 'a prologue is stageNumber 0 and comes first'); }
          else { if (s.stageNumber !== expected) bad(`${sp}.stageNumber`, `expected ${expected} — stages are numbered 1, 2, 3 … in order`); expected++; }
          sawRacing = true;
          const tt = ['itt', 'ttt', 'prologue'].includes(s.stageType);
          if (!kmOk(s.distanceKm)) bad(`${sp}.distanceKm`, 'must be a number of kilometres with at most 2 decimals');
          else if (s.distanceKm < (tt ? 1 : 20) || s.distanceKm > (tt ? 80 : 320)) bad(`${sp}.distanceKm`, `outside the plausible range for a ${s.stageType} stage`);
        });
        if (expected - 1 + f.stages.filter(s => isObj(s) && s.stageType === 'prologue').length < 2) bad(`${at}.stages`, 'a stage race has at least 2 racing stages');
        if (f.stages.filter(s => isObj(s) && s.stageType !== 'rest-day').length > MAX_STAGES) bad(`${at}.stages`, `more than ${MAX_STAGES} racing stages`);
        const last = f.stages[f.stages.length - 1];
        if (isObj(last) && last.stageType === 'rest-day') bad(`${at}.stages`, 'a route does not end on a rest day');
        break;
      }
      case 'broadcast-reported': case 'broadcaster-not-in-registry': {
        const reported = f.kind === 'broadcast-reported';
        if (!exact(f, at, reported ? ['kind', 'geo', 'broadcasterId', 'source'] : ['kind', 'geo', 'source'])) break;
        if (!GEOS.includes(f.geo)) { bad(`${at}.geo`, `must be one of ${GEOS.join(' | ')}`); break; }
        if (!(queued.askGeos || []).includes(f.geo)) bad(`${at}.geo`, `${f.geo} is not asked for this race today (asked: ${(queued.askGeos || []).join(' ') || 'no region'})`);
        if (reported && !(isId(f.broadcasterId) && registryEntry(ctx.registry, f.geo, f.broadcasterId))) bad(`${at}.broadcasterId`, `is not a ${f.geo} broadcaster id of data/broadcasters.json that can be reported (${listableEntries(ctx.registry, f.geo).map(x => x.id).join(', ') || 'none'}) — for any other carrier use broadcaster-not-in-registry`);
        // A broadcaster's own page is refused before anything else: scraping it would not make it a source.
        const own = typeof f.source === 'string' && !urlProblems(f.source).length && allBroadcasterDomains(ctx.registry).has(domainOf(f.source));
        if (own) bad(`${at}.source`, `${domainOf(f.source)} is a broadcaster's own site — the source must be independent of every broadcaster (a FloBikes event page is not evidence of rights)`);
        else savedUrl(f.source, `${at}.source`);
        break;
      }
      case 'course-published': {
        if (!exact(f, at, ['kind', 'source', 'distanceKm'])) break;
        savedUrl(f.source, `${at}.source`);
        if (isStageRace) bad(at, 'the race is a stage race — submit a route fact (or route-published-not-added)');
        if (!kmOk(f.distanceKm) || f.distanceKm < 5) bad(`${at}.distanceKm`, "must be the organiser's distance in kilometres (a number, at most 2 decimals)");
        if (typeof race.distance === 'number' && race.distance > 0) bad(at, 'the page already lists a distance — nothing to report');
        break;
      }
      case 'start-list-published': case 'route-differs-from-stages': case 'route-published-not-added': {
        if (!exact(f, at, ['kind', 'source'])) break;
        savedUrl(f.source, `${at}.source`);
        if (f.kind === 'route-published-not-added' && (!isStageRace || hasStages)) bad(at, 'applies only to a stage race that has no stage list');
        if (f.kind === 'route-differs-from-stages' && !hasStages) bad(at, 'the race has no stage list to differ from');
        break;
      }
      case 'organiser-announced-date': case 'undated-date-published': {
        if (!exact(f, at, ['kind', 'date', 'sources'], ['endDate'])) break;
        urlList(f.sources, `${at}.sources`, 1, 3);
        if (!isDay(f.date)) { bad(`${at}.date`, 'must be a real date, YYYY-MM-DD'); break; }
        if (Number(f.date.slice(0, 4)) !== ctx.year) bad(`${at}.date`, `must be a date of the ${ctx.year} season`);
        if (f.date <= today) bad(`${at}.date`, 'must lie after today');
        if ('endDate' in f && (!isDay(f.endDate) || f.endDate < f.date || daysBetween(f.date, f.endDate) > 30)) bad(`${at}.endDate`, 'must be a real date on or after date, at most 30 days later');
        if (race && f.date === race.raceDate && (f.endDate || null) === (race.endDate || null)) bad(`${at}.date`, 'equals the listed date — nothing to report (a provisional date confirmed unchanged is date-confirmed-by-organiser)');
        if (race && isDay(race.raceDate) && f.date < addDays(race.raceDate, -ANNOUNCED_EARLIER_DAYS)) bad(`${at}.date`, `lies more than ${ANNOUNCED_EARLIER_DAYS} days before the listed date — report that as story-development`);
        if (race && isObj(race.statusDetail) && race.statusDetail.announcedDate === f.date) bad(`${at}.date`, 'is already recorded in the date story (announcedDate) — nothing to report');
        if (entry) {
          // What is already on file is not news: the window of the whole event is recorded in the entry.
          const w = isObj(entry.expectedWindow) ? entry.expectedWindow : null;
          if (w && f.date === w.from && (f.endDate || f.date) === w.to) bad(`${at}.date`, `${w.from} to ${w.to} is the window already on file for this entry — what is missing is the day of THIS race; if that is not published, submit nothing`);
          if ('endDate' in f && entry.raceFormat !== 'stage-race') bad(`${at}.endDate`, 'this entry is a one-day race: submit its day, not the days of the event it belongs to');
        }
        break;
      }
      case 'date-confirmed-by-organiser': {
        if (!exact(f, at, ['kind', 'date', 'source'])) break;
        savedUrl(f.source, `${at}.source`);
        if (race.dateProvisional !== true) bad(at, 'the race is not marked dateProvisional');
        if (f.date !== race.raceDate) bad(`${at}.date`, `must equal the listed date ${race.raceDate} — another date is organiser-announced-date`);
        break;
      }
      case 'story-development': case 'cancellation-reported': {
        if (!exact(f, at, ['kind', 'sources'])) break;
        const ok = urlList(f.sources, `${at}.sources`, 1, 3);
        if (f.kind === 'story-development') {
          if (!isObj(race.statusDetail)) { bad(at, 'the race has no date story (statusDetail)'); break; }
          const cited = new Set((race.statusDetail.sources || []).map(x => x && x.url));
          if (ok && f.sources.every(u => cited.has(u))) bad(`${at}.sources`, 'every source is already cited in the story — that is not a new development');
        }
        break;
      }
      default: break;
    }
  });
  return out;
}

// ------------------------------------------------------------------------------------------------
// Provenance of a stage list: every number must stand where the page puts it
// ------------------------------------------------------------------------------------------------

const NUMBER_WORDS = ['zero', 'one', 'two', 'three', 'four', 'five', 'six', 'seven', 'eight', 'nine', 'ten', 'eleven', 'twelve', 'thirteen', 'fourteen',
  'fifteen', 'sixteen', 'seventeen', 'eighteen', 'nineteen', 'twenty', 'twenty[\\s-]one', 'twenty[\\s-]two', 'twenty[\\s-]three'];
/** True when a fold()-ed text says the race has n stages ("six-stage race", "6 etapas"). */
export const saysStageCount = (low, n) => new RegExp(`(?<![\\d.,a-z])(?:${n}|${NUMBER_WORDS[n] || n})[\\s-]+(?:stages?|etapes|etapas|tappe|etappen|etappes|ritten)(?![a-z])`).test(low);
const otherYearsIn = (url, year) => {
  // A year in an address that is not the season's. A date-shaped path from the second half of the year
  // before ("/2026/12/route-presented") is when next season's route is published: that one is not counted.
  const text = String(url).replace(new RegExp(`(?<!\\d)${year - 1}[/-](?:0[7-9]|1[0-2])(?!\\d)`, 'g'), '');
  const ys = (text.match(/(?<!\d)(?:19|20)\d\d(?!\d)/g) || []).map(Number);
  return ys.includes(year) ? [] : [...new Set(ys)];
};

/**
 * Where on the saved pages a stage list stands. → null when it is backed, else { reason, stage? } with
 * a reason from NOT_ADDED_REASONS. Prefers refusing: a missing stage list costs one human session, a
 * wrong stage day is a calendar error.
 *
 * Organiser pages. For EVERY racing stage, its number, its day and its distance stand in one unit of
 * one page: one line (a table row), one paragraph (a stage card: lines with no blank line between
 * them), or the whole of the stage's own page. A unit marks that one stage and no other, and prints
 * no other day of the route, so two stages can never share one, and a number, day or distance copied
 * from another row finds no unit. The pages mark no stage number beyond the list's last.
 *
 * Second source (another site, about this race and season). It gives the same number of stages, and
 * it prints the route's total distance or two thirds of its per-stage distances.
 */
export function routeProvenance({ race, year, organiser, second, stages }) {
  // organiser: [{ url, text }], second: { url, text }
  if (!organiser.some(p => sourceNamesRace(p, p.url, race))) return { reason: 'race-not-named-on-route-page' };
  if (!organiser.some(p => printsYear(`${p.text} ${p.url}`, year))) return { reason: 'season-not-on-route-page' };
  if ([...organiser, second].some(p => otherYearsIn(p.url, year).length)) return { reason: 'address-carries-another-year' };
  const racing = stages.filter(s => s.stageType !== 'rest-day'), numbered = racing.filter(s => s.stageType !== 'prologue').length;
  const skip = race.gender === 'men' ? WOMEN_WORDS : race.gender === 'women' ? MEN_WORDS : new Set();
  const days = stages.map(s => ({ date: s.date, prints: dayPrinter(s.date) }));
  const pages = organiser.map(p => {
    const lines = String(p.text || '').split('\n').map(raw => { const low = fold(raw); return { raw, low, blank: !raw.trim(), marks: stageMarks(low, skip) }; });
    const paragraphs = []; let from = null;
    lines.forEach((l, i) => { if (!l.blank && from === null) from = i; if ((l.blank || i === lines.length - 1) && from !== null) { paragraphs.push([from, l.blank ? i - 1 : i]); from = null; } });
    return { lines, paragraphs };
  });
  const wordMarks = pages.flatMap(p => p.lines.flatMap(l => l.marks.words));
  const cellMarks = pages.flatMap(p => p.lines.filter(l => l.marks.cell && /\d\s*(?:km|k\b)/i.test(l.raw)).map(l => l.marks.cell));
  const marked = wordMarks.length ? wordMarks : cellMarks;
  if (marked.length && Math.max(...marked) > numbered) return { reason: 'stage-count-differs-from-page' };

  const used = [];
  for (const s of racing) {
    const prologue = s.stageType === 'prologue', kmOn = kmPrinter(s.distanceKm), dayOn = days.find(d => d.date === s.date).prints;
    const others = days.filter(d => d.date !== s.date);
    const marksIt = l => (prologue ? l.marks.prologue : l.marks.words.includes(s.stageNumber) || l.marks.cell === s.stageNumber);
    // … and marks no other stage: a unit that belongs to two stages binds neither.
    const marksAnother = l => (prologue ? l.marks.words.length > 0 || l.marks.cell !== null : l.marks.prologue || l.marks.words.some(n => n !== s.stageNumber) || (l.marks.cell !== null && l.marks.cell !== s.stageNumber));
    const backs = (page, [a, b]) => {
      const unit = page.lines.slice(a, b + 1);
      return unit.some(marksIt) && !unit.some(marksAnother) && unit.some(l => dayOn(l.low)) && unit.some(l => kmOn(l.raw)) && !unit.some(l => others.some(d => d.prints(l.low)));
    };
    let found = null;
    pages.forEach((page, pi) => {
      if (found) return;
      const rows = page.lines.map((l, i) => [i, i]).filter(([i]) => marksIt(page.lines[i]));
      const cards = page.paragraphs.filter(([a, b]) => b > a && b - a < ROUTE_UNIT_LINES);
      const whole = page.lines.length ? [[0, page.lines.length - 1]] : [];      // the stage's own page: it marks no other stage anywhere
      const unit = [...rows, ...cards, ...whole].find(u => backs(page, u) && !used.some(x => x.pi === pi && x.a <= u[1] && u[0] <= x.b));
      if (unit) found = { pi, a: unit[0], b: unit[1] };
    });
    if (!found) return { reason: 'stage-not-on-one-row', stage: s.stageNumber };
    used.push(found);
  }

  if (!sourceNamesRace(second, second.url, race) || !printsYear(`${second.text} ${second.url}`, year)) return { reason: 'second-source-not-about-this-edition' };
  const low = fold(second.text || ''), lines = String(second.text || '').split('\n');
  const theirs = low.split('\n').flatMap(l => stageMarks(l, skip).words);
  if (!saysStageCount(low, numbered) && !(theirs.length && Math.max(...theirs) === numbered)) return { reason: 'second-source-stage-count-differs' };
  const prints = n => { const on = kmPrinter(n); return lines.some(on); };
  const sum = racing.reduce((t, s) => t + s.distanceKm, 0), totals = [...new Set([Math.round(sum), Math.floor(sum), Math.ceil(sum), Math.round(sum * 10) / 10])];
  const matched = racing.filter(s => prints(s.distanceKm) || prints(Math.round(s.distanceKm))).length;
  if (!totals.some(prints) && matched < Math.max(2, Math.ceil(racing.length * SECOND_SOURCE_SHARE))) return { reason: 'second-source-distances-differ' };
  return null;
}

// ------------------------------------------------------------------------------------------------
// A broadcaster named with a region on one line (a filter for flags, never a basis for a write)
// ------------------------------------------------------------------------------------------------

const namesMatch = (a, b) => { const x = squash(a), y = squash(b); return !!x && !!y && (x === y || x.includes(y) || y.includes(x)); };
// How a listing marks a region. Acronyms are matched case-sensitively ("US", never the word "us").
const GEO_MARKERS = {
  US: [/\b(?:US|USA)\b|U\.S\./, /united states|north america|\bamerica\b/i],
  CA: [/\b(?:CA|CAN)\b/, /\bcanada\b|north america/i],
  UK: [/\b(?:UK|GB|GBR)\b|U\.K\./, /united kingdom|great britain|\bbritain\b/i],
  AU: [/\b(?:AU|AUS)\b/, /\baustralia\b/i],
};
const marksGeo = (text, geo) => GEO_MARKERS[geo].some(re => re.test(text));
// A piece of a line that holds regions and nothing else ("United States", "US & Canada").
const regionsOnly = seg => !/[a-z]{2}/i.test(GEOS.reduce((t, g) => GEO_MARKERS[g].reduce((x, re) => x.replace(new RegExp(re.source, re.flags.includes('g') ? re.flags : `${re.flags}g`), ' '), t), seg).replace(/\b(?:and|the|in|et|y|e)\b/gi, ' '));
/**
 * True when one line (a paragraph, a list item, a table row) of the page puts the broadcaster's name
 * with the region: on a line that marks no other of the four regions ("| United Kingdom | TNT Sports |"),
 * or in the same piece of the line as the name, a list of regions beside it counting as part of that
 * piece ("Peacock (US), FloBikes (CA)" has two pieces; "FloBikes · United States, Canada" has one). A page
 * that merely mentions the broadcaster somewhere does not list it for a region. This only filters what
 * is worth a human's minute: it cannot tell a line that affirms from one that denies or expects.
 */
export function listsBroadcasterForGeo(rawText, names, geo) {
  const named = text => names.some(n => hasPhrase(foldText(text), n));
  return String(rawText || '').split('\n').some(line => {
    if (!marksGeo(line, geo) || !named(line)) return false;
    if (!GEOS.some(g => g !== geo && marksGeo(line, g))) return true;
    const segs = line.split(/[,;|•·:]|\s[–—-]\s/).filter(s => s.trim());
    return segs.some((seg, i) => {
      if (!named(seg)) return false;
      if (marksGeo(seg, geo)) return true;
      const run = step => { const out = []; for (let k = i + step; k >= 0 && k < segs.length && regionsOnly(segs[k]) && GEOS.some(g => marksGeo(segs[k], g)); k += step) out.push(segs[k]); return out; };
      const before = run(-1), inSeg = GEOS.some(g => marksGeo(seg, g));
      if (before.length || inSeg) return before.some(s => marksGeo(s, geo));
      return run(1).some(s => marksGeo(s, geo));
    });
  });
}

// ------------------------------------------------------------------------------------------------
// derive: (data before, validated facts, what the run observed) → the complete after-state
// ------------------------------------------------------------------------------------------------

/**
 * input: {
 *   runDate, clockDate?, year,
 *   races:[…]            data/race-data.json → races, as snapshotted by preflight
 *   watchlist:{entries}, rights:{entries} (read only), flagsFile:{flags}, registry,
 *   queue:[{ id, kinds:[…], tier }]                 today's work-list queue
 *   research:{ id → { calls, ok, apiFailed } }      from the run's call log
 *   uci:{ id → { status:'match'|'within'|'differs'|'missing'|'unavailable'|'beyond-feed', url, start, end } }
 *   pages:Map(url → { ok, domain, text })           pages the script scraped and saved this run
 *   facts:[{ id, facts:[…] }]                       already validated with validateFactsFile
 * }
 * → { changed:Map(id → race after), watchlist, flagsFile, applied:[{ id, kinds:[label] }],
 *     outcomes:[{ id, kind, outcome, code?, reason? }], opened:[flag], seen:[flag], expired:[flag],
 *     notStamped:[{ id, reason, eve? }], checked:[id], rebuild:[{ id, mode:'race'|'stages' }], rebuildIndex,
 *     files:{ raceData, watchlist, flags } }
 */
export function derive(input) {
  const { runDate, year, races, registry, queue, research = {}, uci = {}, pages, facts } = input;
  const today = input.clockDate && input.clockDate > runDate ? input.clockDate : runDate;
  const raceById = new Map(races.map(r => [r.id, r]));
  const watchlist = clone(input.watchlist);
  let flagsFile = clone(input.flagsFile);
  const flags = flagsFile.flags;
  const rights = input.rights?.entries || [];
  const work = new Map();                                   // id → mutable copy of a race being changed
  const edit = id => { if (!work.has(id)) work.set(id, clone(raceById.get(id))); return work.get(id); };
  const kinds = new Map();                                  // id → [label]
  const addKind = (id, label) => { if (!kinds.has(id)) kinds.set(id, []); if (!kinds.get(id).includes(label)) kinds.get(id).push(label); };
  const outcomes = [], opened = [], seen = [], expired = [], notStamped = [], checked = [];
  const rebuild = new Map(); let rebuildIndex = false, keepFlags = false;
  const pageOf = url => { const p = pages.get(url) || { text: '' }; p.url = url; return p; };
  const foldedPage = url => { const p = pages.get(url); if (p && p.folded === undefined) p.folded = foldText(p.text || ''); return p ? p.folded : ' '; };
  const named = (urls, subject, opts) => urls.some(u => sourceNamesRace(pages.get(u), u, subject, opts));
  const linesOf = url => String(pages.get(url)?.text || '').split('\n');

  // ---- 0. flags whose race has started (or is gone) are over: closed as "expired", never shown again ----
  for (const f of flags) {
    if (!isOpen(f) || !isLiveId(f.raceId, year)) continue;
    const race = raceById.get(f.raceId), entry = watchlist.entries.find(e => e.id === f.raceId);
    const over = race ? race.status === 'cancelled' || (isDay(race.raceDate) && race.raceDate <= today)
      : entry ? (isDay(entry.expectedWindow?.from) && entry.expectedWindow.from <= today) || (isDay(f.params?.date) && f.params.date <= today)
        : true;
    if (over) { f.closedOn = runDate; f.closedAs = 'expired'; expired.push(f); }
  }

  /**
   * One finding is { race, code, params, source }. → 'opened' | 'seen' (the same finding is open) |
   * 'acknowledged' (the owner closed the same finding: his answer stands) | 'closed-today'.
   */
  function raise(raceId, code, params, urls) {
    const sources = [...new Set(urls)].map(encodeSource);
    const inSlot = flags.filter(f => f.raceId === raceId && f.code === code);
    const shares = f => f.sources.some(s => sources.some(x => x.ref === s.ref));
    // News in a date story is told apart by its source; every other finding by its params.
    const same = inSlot.find(f => isOpen(f) && (code === 'story-development' ? shares(f) : deepEqual(f.params, params)));
    if (same) {
      same.lastSeenOn = runDate;
      for (const s of sources) if (!same.sources.some(x => x.ref === s.ref) && same.sources.length < 12) same.sources.push(s);
      seen.push(same); return 'seen';
    }
    const answered = f => !isOpen(f) && f.closedAs !== 'expired' && deepEqual(f.params, params) && (FLAG_CODES[code].by === 'script' || shares(f));
    if (inSlot.some(answered)) return 'acknowledged';
    // Other params than an open flag of this slot (the UCI calendar moved a second time): a NEW flag,
    // reported as new. The earlier one stays open with its own values until the owner closes it.
    const f = { id: '', raceId, code, params, sources, openedOn: runDate, lastSeenOn: runDate };
    f.id = flagId(f);
    if (flags.some(x => x.id === f.id)) return 'closed-today';        // a second finding in one slot on one day: tomorrow's run opens it
    flags.push(f); opened.push(f); return 'opened';
  }
  const flagged = (id, kind, how, code) => outcomes.push({ id, kind, outcome: how === 'opened' ? 'flagged' : how === 'seen' ? 'seen' : 'noop', code, ...(how === 'opened' || how === 'seen' ? {} : { reason: how }) });

  // ---- 1. the UCI calendar check (mechanical; no fact needed; no flag stops it) ----
  for (const id of Object.keys(uci).sort()) {
    const u = uci[id], race = raceById.get(id);
    if (!race || race.status === 'cancelled' || !u || !isDay(race.raceDate) || race.raceDate <= today) continue;
    if (u.status !== 'differs' && u.status !== 'missing') continue;
    const how = raise(id, 'uci-date-differs', { listedStart: race.raceDate, listedEnd: race.endDate || null, uciStart: u.status === 'differs' ? u.start : null, uciEnd: u.status === 'differs' ? (u.end || null) : null }, UCI_ENTRY_RE.test(u.url || '') ? [u.url] : []);
    flagged(id, 'uci', how, 'uci-date-differs');
  }

  // ---- 2. facts ----
  for (const file of facts) {
    const id = file.id, race = raceById.get(id), subject = race || watchlist.entries.find(e => e.id === id);
    const reports = [];                                     // broadcast reports of this race → one flag
    for (const f of file.facts) {
      const done = (outcome, extra = {}) => outcomes.push({ id, kind: f.kind, outcome, ...extra });
      const flag = (code, params, urls) => flagged(id, f.kind, raise(id, code, params, urls), code);
      switch (f.kind) {
        case 'start-list-published': {
          const text = foldedPage(f.source), riders = Array.isArray(race.topRiders) ? race.topRiders.filter(r => r && isId(r.id) && r.name) : [];
          const missing = riders.filter(r => !hasPhrase(text, surnameOf(r.name)));
          // A page that names none of the programme riders is a start list only if it is at least about this race.
          if (missing.length === riders.length && (riders.length >= 4 || !named([f.source], race))) { done('dropped', { reason: riders.length >= 4 ? 'page-names-no-programme-rider' : 'race-not-named-on-source' }); break; }
          flag(f.kind, { listed: riders.length, found: riders.length - missing.length, missing: missing.length, missingIds: missing.map(r => r.id).slice(0, 60) }, [f.source]); break;
        }
        case 'course-published': {
          const page = pages.get(f.source);
          if (!named([f.source], race)) { done('dropped', { reason: 'race-not-named-on-source' }); break; }
          if (!printsYear(`${page?.text || ''} ${f.source}`, year)) { done('dropped', { reason: 'season-not-on-source' }); break; }
          if (!linesOf(f.source).some(kmPrinter(f.distanceKm))) { done('dropped', { reason: 'distance-not-on-source' }); break; }
          flag(f.kind, { publishedKm: f.distanceKm }, [f.source]); break;
        }
        case 'route-differs-from-stages': flag(f.kind, {}, [f.source]); break;
        case 'route-published-not-added': flag(f.kind, { reason: 'not-expressible' }, [f.source]); break;
        case 'broadcaster-not-in-registry': case 'broadcast-reported': {
          // The page first: it must be about this race, and for a registry id it must put the name with the region.
          if (!named([f.source], race)) { done('dropped', { reason: 'race-not-named-on-source' }); break; }
          if (f.kind === 'broadcaster-not-in-registry') { reports.push({ fact: f, report: { geo: f.geo, broadcasterId: null } }); break; }
          const names = broadcasterNames(registryEntry(registry, f.geo, f.broadcasterId));
          if (!names.some(n => hasPhrase(foldedPage(f.source), n))) { done('dropped', { reason: 'broadcaster-not-named-on-source' }); break; }
          if (!listsBroadcasterForGeo(pages.get(f.source)?.text, names, f.geo)) { done('dropped', { reason: 'region-not-with-the-broadcaster' }); break; }
          const family = id.endsWith(`-${year}`) ? id.slice(0, -String(year).length - 1) : null;
          const right = family && rights.find(x => x.raceFamily === family && Number(x.year) === year && x.geo === f.geo);
          reports.push({ fact: f, report: { geo: f.geo, broadcasterId: f.broadcasterId, ...(right && !names.some(n => namesMatch(right.broadcaster, n)) ? { differsFromRights: true } : {}) } });
          break;
        }
        // A date typed by the agent must be printed on a cited page; and a flag that stops research for a
        // race must come from a page whose own words name that race.
        case 'organiser-announced-date': case 'undated-date-published': case 'cancellation-reported': case 'date-confirmed-by-organiser': {
          const urls = f.sources || [f.source];
          if (!named(urls, subject, { textOnly: true })) { done('dropped', { reason: 'race-not-named-on-source' }); break; }
          if (f.kind !== 'cancellation-reported') {
            const prints = [f.date, ...(f.endDate && f.endDate !== f.date ? [f.endDate] : [])].map(dayPrinter);
            if (!prints.every(on => urls.some(u => linesOf(u).some(l => on(fold(l)))))) { done('dropped', { reason: 'date-not-on-source' }); break; }
          }
          const params = f.kind === 'cancellation-reported' ? {} : f.kind === 'date-confirmed-by-organiser' ? { date: f.date }
            : { date: f.date, ...(f.endDate ? { endDate: f.endDate } : {}), ...(f.kind === 'organiser-announced-date' ? { listed: race.raceDate } : {}) };
          flag(f.kind, params, urls); break;
        }
        case 'story-development': flag(f.kind, {}, f.sources); break;

        case 'route': {
          const racing = f.stages.filter(s => s.stageType !== 'rest-day');
          const urls = [...f.organiserPages, f.secondSource];
          const miss = routeProvenance({ race, year, organiser: f.organiserPages.map(pageOf), second: pageOf(f.secondSource), stages: f.stages });
          if (miss && ROUTE_PAGE_NOT_THIS_EDITION.includes(miss.reason)) { done('dropped', { reason: miss.reason }); break; }
          if (miss) { flag('route-published-not-added', { reason: miss.reason, ...(miss.stage !== undefined ? { stage: miss.stage } : {}) }, urls); break; }
          // The calendar window: the route must start and end on the listed days.
          const listedEnd = race.endDate || race.raceDate, routeStart = f.stages[0].date, routeEnd = f.stages[f.stages.length - 1].date;
          if (routeStart !== race.raceDate || routeEnd !== listedEnd) { flag('route-dates-differ-from-calendar', { routeStart, routeEnd, listedStart: race.raceDate, listedEnd, stages: racing.length }, urls); break; }
          // Write. Numbers and enum values only; the page's hand-written notes all stay.
          const r = edit(id); let rest = 0;
          r.stages = f.stages.map(s => {
            const isRest = s.stageType === 'rest-day'; if (isRest) rest++;
            return { stageNumber: s.stageNumber, name: TEMPLATES.stageName(s, rest), stageType: s.stageType, terrain: STAGE_TERRAIN[s.stageType],
              distance: isRest ? 0 : s.distanceKm, date: s.date, platform: 'TBD', url: 'TBD', description: TEMPLATES.stageDescription(s) };
          });
          r.distance = Math.round(racing.reduce((sum, s) => sum + s.distanceKm, 0));
          r.raceDetails = { ...(r.raceDetails || {}), courseSummary: TEMPLATES.courseSummary(f.stages) };
          r.editorialNotes = [...(Array.isArray(r.editorialNotes) ? r.editorialNotes : []), { kind: 'general', text: TEMPLATES.routeNote({ runDate }) }];
          addKind(id, KIND_LABELS.stages(racing.length));
          rebuild.set(id, 'stages'); rebuildIndex = true;
          done('written');
          raise(id, 'route-published-prose-stale', { stages: racing.length }, urls);
          break;
        }
        default: break;
      }
    }
    if (reports.length) {
      const ordered = reports.sort((a, b) => GEOS.indexOf(a.report.geo) - GEOS.indexOf(b.report.geo));
      const how = raise(id, 'broadcast-reported', { reports: ordered.map(x => x.report) }, ordered.map(x => x.fact.source));
      for (const x of ordered) flagged(id, x.fact.kind, how, 'broadcast-reported');
    }
  }

  // ---- 3. stamps: every queued race the run actually checked ----
  // A fact dropped because its page does not name the race means the wrong page was read: not a check.
  const wrongPage = new Set(outcomes.filter(o => o.outcome === 'dropped' && ['race-not-named-on-source', 'race-not-named-on-route-page'].includes(o.reason)).map(o => o.id));
  const heldIds = new Set();
  for (const q of queue) {
    const res = research[q.id] || { calls: 0 };
    const race = raceById.get(q.id);
    const skip = reason => notStamped.push({ id: q.id, reason, ...(q.tier === 1 ? { eve: true } : {}) });
    if (!res.calls) { skip('not-reached'); continue; }
    if (res.apiFailed) { skip('research-call-failed'); continue; }
    if (!res.ok) { skip('no-call-succeeded'); continue; }
    if (race) {
      if (race.status === 'cancelled') { skip('cancelled'); continue; }
      const first = firstStartOf(race, flags);
      if (!first || first <= today) { skip('start-day'); continue; }   // never on or after a day the race may start
    }
    if (wrongPage.has(q.id)) { skip('fact-not-accepted'); continue; }
    checked.push(q.id);
    if (q.kinds.includes('undated')) {
      const e = watchlist.entries.find(x => x.id === q.id);
      if (e) { e.lastChecked = runDate; addKind(q.id, KIND_LABELS.undated()); }
    }
    if (!race) continue;
    if (q.kinds.includes('upcoming')) {
      const r = edit(q.id);
      r.raceDetails = { ...(r.raceDetails || {}), lastFetched: `${runDate}${STAMP_TIME}` };
      if (!kinds.has(q.id)) addKind(q.id, KIND_LABELS.stamp());
    }
    if (!(q.kinds.includes('watch') && isObj(race.statusDetail))) continue;
    // "Last checked" is printed on the page. While a flag about the date is open (opened today, or
    // waiting for the owner), the page does not say what the routine knows, so the stamp does not move:
    // the day of this research is kept on the flag instead, where the work-list reads it.
    const holding = flags.filter(f => f.raceId === q.id && isOpen(f) && FLAG_CODES[f.code].hold);
    if (holding.length) {
      for (const f of holding) if (f.lastSeenOn !== runDate) f.lastSeenOn = runDate;
      keepFlags = true; heldIds.add(q.id);
      addKind(q.id, KIND_LABELS.storyHeld());
      continue;
    }
    // The UCI source's own date and the retirement counters move only when the entry was re-read on
    // this run and shows the listed date (or the story cites none).
    const r = edit(q.id), d = r.statusDetail, was = race.statusDetail, u = uci[q.id];
    const agrees = !!u && ['match', 'within'].includes(u.status);
    if (agrees) d.sources = (d.sources || []).map(s => (s && s.url === u.url ? { ...s, date: runDate } : s));
    if (agrees || !u) {
      if (r.dateProvisional === true) { delete d.settledOn; delete d.checksSinceSettled; }
      else if (!isDay(was.settledOn)) { d.settledOn = runDate; d.checksSinceSettled = 0; }
      else if (was.lastChecked !== runDate) d.checksSinceSettled = (Number.isInteger(was.checksSinceSettled) ? was.checksSinceSettled : 0) + 1;
    }
    d.lastChecked = runDate;
    addKind(q.id, KIND_LABELS.story());
    if (!rebuild.has(q.id)) rebuild.set(q.id, 'race');     // "last checked" is printed on the race page
  }

  // ---- 4. result ----
  const changed = new Map();
  for (const [id, r] of work) if (!deepEqual(r, raceById.get(id))) changed.set(id, r);
  for (const id of [...rebuild.keys()]) if (!changed.has(id)) rebuild.delete(id);
  if (![...changed.keys()].some(id => rebuild.get(id) === 'stages')) rebuildIndex = false;
  const watchlistChanged = !deepEqual(watchlist, input.watchlist);
  // A flag that was only seen again (lastSeenOn) is not worth a commit of its own: the date rides along
  // with the next real change, so an open flag does not put a commit on main every day. (The day a held
  // date story was researched is a real change: without it the story would be queued again tomorrow.)
  const sansSeen = file => ({ ...file, flags: file.flags.map(f => ({ ...f, lastSeenOn: null })) });
  if (!changed.size && !watchlistChanged && !keepFlags && deepEqual(sansSeen(flagsFile), sansSeen(input.flagsFile))) flagsFile = clone(input.flagsFile);
  const flagsChanged = !deepEqual(flagsFile, input.flagsFile);
  const stampedEntry = id => { const now = watchlist.entries.find(e => e.id === id); return !!now && !deepEqual(now, input.watchlist.entries.find(e => e.id === id)); };
  const applied = [...kinds].filter(([id]) => changed.has(id) || stampedEntry(id) || (heldIds.has(id) && flagsChanged)).map(([id, k]) => ({ id, kinds: k }));
  return {
    changed, watchlist, flagsFile, applied, outcomes, opened, seen, expired, notStamped, checked,
    rebuild: [...rebuild].map(([id, mode]) => ({ id, mode })).sort((a, b) => (a.id < b.id ? -1 : 1)), rebuildIndex,
    files: { raceData: changed.size > 0, watchlist: watchlistChanged, flags: flagsChanged },
  };
}

/**
 * The scripts/update-race.js payload that turns `before` into `after`.
 * raceDetails is deep-merged by update-race.js, so only its changed keys are
 * sent; every other changed top-level field is sent whole. (update-race.js
 * cannot delete a key: derive never removes one from raceDetails.)
 */
export function payloadFor(before, after) {
  const p = {};
  for (const k of Object.keys(after)) {
    if (deepEqual(before[k], after[k])) continue;
    if (k === 'raceDetails' && isObj(before[k])) {
      p.raceDetails = {};
      for (const kk of Object.keys(after.raceDetails)) if (!deepEqual(before.raceDetails[kk], after.raceDetails[kk])) p.raceDetails[kk] = after.raceDetails[kk];
    } else p[k] = after[k];
  }
  return p;
}

// ------------------------------------------------------------------------------------------------
// Commit message and Slack report. Built from the manifest of what apply did. Nothing in a manifest is
// trusted as text: an id must be an id (and, when the caller passes the ids of the snapshot, one of
// them), a label one of the fixed labels, a reason one of the fixed reasons, a flag a well-formed flag
// whose label is composed here. Anything else prints as "invalid-…". This is tamper-evidence for an
// accident, not a boundary: whoever can edit the run folder can also run git.
// ------------------------------------------------------------------------------------------------

const idCheck = known => id => (isId(id) && (!known || known.has(id)) ? id : 'invalid-id');
const safeKinds = kinds => { const k = (Array.isArray(kinds) ? kinds : []).filter(x => typeof x === 'string' && KIND_LABEL_RE.test(x)); return k.length ? k : ['invalid-label']; };
const safeOf = (list, v) => (list.includes(v) ? v : 'invalid-reason');
const safeFlags = (list, known) => (Array.isArray(list) ? list : []).filter(f => isSoundFlag(f) && (!known || known.has(f.raceId)));
const HALT_RE = /^(perplexity-error|firecrawl-(no-answer|status-\d{3}))$/;
const SAFE_LINE = /^[A-Za-z0-9 .,:;()\-—+*_/•·|→~$#[\]⚠️📊]*$/u;
/** A line that leaves the run must be made of these characters only; anything else is a bug, not a wording issue. */
export const isSafeLine = s => typeof s === 'string' && !/[\r\n]/.test(s) && SAFE_LINE.test(s);

/** knownIds: the race and watchlist ids of the snapshot (a Set), when the caller has them. */
export function commitMessage(manifest, knownIds = null) {
  const safeId = idCheck(knownIds);
  const applied = Array.isArray(manifest.applied) ? manifest.applied : [], opened = safeFlags(manifest.opened, knownIds);
  const expired = Number.isInteger(manifest.expired) && manifest.expired > 0 ? manifest.expired : 0;
  const ids = [...new Set([...applied.map(a => safeId(a.id)), ...opened.map(f => f.raceId)])];
  const lines = [
    `upkeep: daily pre-race update ${isDay(manifest.runDate) ? manifest.runDate : 'invalid-date'} (${plural(ids.length, 'item')})`,
    '',
    'Auto-generated by the daily pre-race upkeep routine (scripts/prerace-apply.js).',
    ...applied.map(a => `${safeId(a.id)}: ${safeKinds(a.kinds).join(', ')}`),
    ...opened.map(f => `flag opened: ${f.raceId} ${f.code}`),
    ...(expired ? [`flags expired (race started): ${expired}`] : []),
  ];
  for (const l of lines) if (!isSafeLine(l)) throw new Error('commit message line failed the character check');
  return lines.join('\n') + '\n';
}

/**
 * The lines appended to the cost block. `state` adds what only the CLI knows:
 * { dropped, openFlags:[flag], problems:[string], published:'<sha>'|null, changedFiles, uciUnavailable, halted, knownIds:Set }
 */
export function reportLines(manifest, state = {}) {
  const lines = [], known = state.knownIds || null, safeId = idCheck(known);
  const cap = (items, n) => (items.length > n ? [...items.slice(0, n), `+${items.length - n} more`] : items);
  const applied = (Array.isArray(manifest.applied) ? manifest.applied : []).map(a => ({ id: safeId(a.id), kinds: safeKinds(a.kinds) }));
  const opened = safeFlags(manifest.opened, known).sort(byFlagPriority);
  const refused = (Array.isArray(manifest.outcomes) ? manifest.outcomes : []).filter(o => o && o.outcome === 'dropped');
  const updated = applied.filter(a => a.kinds.some(k => !RECHECK_LABELS.includes(k)));
  // "No change" is said only of a race this run has nothing else to say about.
  const spoken = new Set([...opened.map(f => f.raceId), ...refused.map(o => safeId(o.id))]);
  const rechecked = applied.filter(a => !updated.includes(a) && !spoken.has(a.id)).map(a => a.id);
  if (updated.length) lines.push(`• *Updated:* ${cap(updated.map(a => `${a.id} — ${a.kinds.join(', ')}`), 12).join(' · ')}`);
  if (rechecked.length) lines.push(`• *Re-checked, no change:* ${cap(rechecked, 16).join(', ')}`);
  const all = Array.isArray(manifest.notStamped) ? manifest.notStamped : [];
  const notStamped = all.filter(n => n.reason !== 'not-reached');
  if (notStamped.length) lines.push(`• *Not stamped:* ${cap(notStamped.map(n => `${safeId(n.id)} — ${safeOf(NOT_STAMPED_REASONS, n.reason)}`), 12).join(' · ')}`);
  const unreached = all.filter(n => n.reason === 'not-reached'), eve = unreached.filter(n => n.eve === true).map(n => safeId(n.id));
  const notReached = unreached.length + (Number.isInteger(state.dropped) && state.dropped > 0 ? state.dropped : 0);
  if (notReached) lines.push(`• *Not reached:* +${notReached} due${notReached > eve.length ? ', next run' : ''}${eve.length ? ` — ${eve.length} on the eve of the start, no later run: ${cap(eve, 8).join(', ')}` : ''}`);
  if (opened.length) lines.push(`• *New flags (needs a human):* ${cap(opened.map(f => `${f.raceId} — ${flagLabel(f)}`), 12).join(' · ')}`);
  // A fact the script would not take: the owner hears of it.
  if (refused.length) lines.push(`• *Reported but not accepted:* ${cap(refused.map(o => `${safeId(o.id)} — ${safeOf(FACT_KINDS, o.kind)} (${safeOf(DROP_REASONS, o.reason)})`), 8).join(' · ')}`);
  const older = safeFlags(state.openFlags, known).filter(f => isOpen(f) && !opened.some(o => o.id === f.id)).sort(byFlagPriority);
  if (older.length) {
    // By code, with counts; a date or cancellation flag is named.
    const groups = Object.keys(FLAG_CODES).map(code => [code, older.filter(f => f.code === code)]).filter(([, list]) => list.length)
      .sort((a, b) => (FLAG_CODES[b[0]].first ? 1 : 0) - (FLAG_CODES[a[0]].first ? 1 : 0));
    lines.push(`• *Open flags from earlier runs:* ${older.length}, oldest ${older.map(f => f.openedOn).sort()[0]} — ${groups.map(([code, list]) => `${code} ${list.length}${FLAG_CODES[code].first ? ` (${cap([...new Set(list.map(f => f.raceId))], 3).join(', ')})` : ''}`).join(' · ')}`);
  }
  if (opened.length || older.length) lines.push('• _Flag detail and sources: node scripts/prerace-apply.js flags_');
  if (Number.isInteger(manifest.expired) && manifest.expired > 0) lines.push(`• *Flags closed as expired (race started):* ${manifest.expired}`);
  if (state.uciUnavailable) lines.push('• *UCI calendar feed:* unavailable on this run — the date comparison was skipped');
  if (state.halted) lines.push(`• *Research stopped early:* ${HALT_RE.test(state.halted) ? state.halted : 'invalid-reason'}`);
  const problems = (Array.isArray(state.problems) ? state.problems : []).filter(isSafeLine);
  if (problems.length) lines.push(`• *Work-list problems:* ${cap(problems, 6).join(' · ')}`);
  const sha = typeof state.published === 'string' && /^[0-9a-f]{7,40}$/.test(state.published) ? state.published : null;
  lines.push(`• *Published:* ${sha ? `commit ${sha}` : state.changedFiles ? 'NO — changes were applied but not pushed' : 'nothing to publish'}`);
  for (const l of lines) if (!isSafeLine(l)) throw new Error('report line failed the character check');
  return lines;
}

export function failureLine(code) {
  const c = Object.prototype.hasOwnProperty.call(FAIL_CODES, code) ? code : 'unexpected';
  return `⚠️ daily pre-race upkeep failed: ${FAIL_CODES[c]} (${c})`;
}
/** What the free UCI comparison found, for a run that failed before it could open the flag. */
export function uciFailureLine(uci, raceById) {
  const found = Object.keys(uci || {}).filter(isId).sort().filter(id => ['differs', 'missing'].includes(uci[id]?.status) && raceById.get(id));
  if (!found.length) return null;
  const label = id => { const u = uci[id], r = raceById.get(id); return flagLabel({ code: 'uci-date-differs', params: { listedStart: r.raceDate, listedEnd: r.endDate || null, uciStart: u.status === 'differs' && isDay(u.start) ? u.start : null, uciEnd: u.status === 'differs' && isDay(u.end) ? u.end : null } }); };
  return `• *UCI calendar check (no flag opened, the run failed):* ${found.slice(0, 6).map(id => `${id} — ${label(id)}`).join(' · ')}`;
}

// ------------------------------------------------------------------------------------------------
// The UCI calendar feed (https://www.uci.org/api/calendar/upcoming?discipline=ROA|CRO|GRA)
// ------------------------------------------------------------------------------------------------

const MON = { jan: 1, feb: 2, mar: 3, apr: 4, may: 5, jun: 6, jul: 7, aug: 8, sep: 9, oct: 10, nov: 11, dec: 12 };
/** "19 Jan - 24 Jan 2027" | "11 Apr 2027" | "28 Dec 2026 - 03 Jan 2027" → { start, end } or null. */
export function parseUciDates(text) {
  const parts = String(text || '').split(/\s+-\s+/).map(s => s.trim().match(/^(\d{1,2})\s+([A-Za-z]{3})[a-z]*(?:\s+(\d{4}))?$/));
  if (!parts.length || parts.length > 2 || parts.some(m => !m || !MON[m[2].toLowerCase()])) return null;
  const last = parts[parts.length - 1];
  if (!last[3]) return null;
  const iso = (m, y) => `${y}-${String(MON[m[2].toLowerCase()]).padStart(2, '0')}-${String(m[1]).padStart(2, '0')}`;
  const end = iso(last, last[3]);
  let start = end;
  if (parts.length === 2) {
    const y = parts[0][3] || (MON[parts[0][2].toLowerCase()] > MON[last[2].toLowerCase()] ? String(Number(last[3]) - 1) : last[3]);
    start = iso(parts[0], y);
  }
  return isDay(start) && isDay(end) && start <= end ? { start, end } : null;
}

/** Every distinct entry of a feed: [{ url, name, dates, start, end, venue, country }]. */
export function uciEntries(feed) {
  const out = new Map();
  for (const m of feed?.items || []) for (const d of m?.items || []) for (const c of d?.items || []) {
    const path = c?.detailsLink?.url;
    if (typeof path !== 'string' || !/^\/competition-details\/\d{4}\/[A-Z]{3}\/\d+$/.test(path)) continue;
    const url = `https://www.uci.org${path}`;
    if (out.has(url)) continue;
    const span = parseUciDates(c.dates);
    out.set(url, { url, name: String(c.name || ''), dates: String(c.dates || ''), start: span?.start || null, end: span?.end || null, venue: String(c.venue || ''), country: String(c.country || '') });
  }
  return [...out.values()];
}

export const UCI_ENTRY_RE = /^https:\/\/www\.uci\.org\/competition-details\/\d{4}\/[A-Z]{3}\/\d+$/;
/** The race's own UCI entry, when its date story already cites it. */
export function uciUrlOf(race) {
  const s = (race.statusDetail?.sources || []).find(x => x && UCI_ENTRY_RE.test(x.url || ''));
  return s ? s.url : null;
}

/** Compare a race's listed dates with a feed entry. → 'match' | 'within' | 'differs' | 'missing' */
export function compareUci(race, entry) {
  if (!entry || !entry.start) return 'missing';
  const listedEnd = race.endDate || race.raceDate;
  if (entry.start === race.raceDate && entry.end === listedEnd) return 'match';
  // One UCI entry can hold several races of an event (a championship week): a one-day race inside it agrees.
  if (!race.endDate && entry.start !== entry.end && race.raceDate >= entry.start && race.raceDate <= entry.end) return 'within';
  return 'differs';
}
