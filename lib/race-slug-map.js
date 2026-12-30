// ProCyclingStats race slug → site race id. THE one mapping module.
//
// Used by
//   lib/rider-utils.js            scrapeRiderProgram (PCS rows → stored rows) and
//                                 populateRaceRiders (programme rows → race start lists)
//   populate-race-riders.js       the populate entry point (through rider-utils)
//   scripts/populate-riders-women.js   women-only populate (through rider-utils)
//   scripts/normalize-riders.js   rewrites stored raceSlugs to site slugs
//   generate-rider-details.js     links a programme row to its race page
//
// There used to be three copies of the table (populate-race-riders.js,
// lib/rider-utils.js, scripts/populate-riders-women.js), each with its own
// findRaceId and a "race id CONTAINS the slug" fallback. That fallback is gone:
// it linked men's programmes to women's races (great-ocean-road-race,
// tre-valli-varesine, world-championship → a women's or cyclocross id). A slug
// that resolves nowhere is now reported, and gets an explicit entry here.
//
// What a rider file stores in raceProgram.races[].raceSlug
//   - the SITE slug: the race id minus its trailing "-<year>" ("paris-roubaix"),
//   - or the FULL race id where the year sits mid-id
//     ("cx-world-cup-zonhoven-2027-men", "uci-gravel-world-championships-2027-men"),
//   - or, for a race the site calendar does not carry, the PCS slug unchanged
//     ("belgian-national-championships") — such a row renders without a link.
//   resolveRace() accepts all three, plus a raw PCS slug, so a freshly scraped
//   row and a stored row go through the same code.
//
// Gender: the tables are per PELOTON, and a candidate race is accepted only if
// its `gender` matches the rider's (or is "mixed"). PCS reuses one base slug for
// both pelotons of some races ("cyclocross-zonhoven-we", "nokere-koerse",
// "world-championship-cx"), so the rider's gender — never the slug — decides.
//
// PCS URLs: /race/<base>-<year>[-<event>]/startlist. `raceSlug` from the parser
// is <base>; <event> (when PCS prints one) names the category inside the race
// family ("nokere-koerse-2027-nokere-koerse-we"). Both are tried as table keys.
//
// Table values: a site slug ("-<year>" is appended), or a full-id template
// containing "{year}" for ids that carry the year mid-id.
//
// Every pair was checked against the 2027 calendar on 2026-12-30: the site race
// starts on the date PCS prints. Re-audit after a rollover — PCS renames slugs.

import season from './season.js';

export const PCS_TO_SITE = Object.freeze({
  men: Object.freeze({
    'ruta-de-la-ceramica-gran-premio-castellon': 'gran-premio-castellon',
    'gp-de-valence': 'clasica-comunitat-valenciana',
    'colombia-21': 'tour-colombia',
    'trofeo-ses-salines-felanitx': 'trofeo-ses-salines',
    'race-torquay': 'surf-coast-classic-men',
    'deia-trophy': 'trofeo-serra-tramuntana',
    'trofeo-pollenca-port-d-andratx': 'trofeo-pollenca-andratx',
    'great-ocean-road-race': 'cadel-evans-great-ocean-road-race',
    'mechelen2': 'muscat-classic', // PCS's slug for the Muscat Classic
    'vuelta-a-la-comunidad-valenciana': 'volta-comunitat-valenciana',
    'vuelta-ciclista-a-la-region-de-murcia': 'vuelta-a-murcia',
    'tour-cycliste-international-la-provence': 'tour-de-la-provence',
    'clasica-jaen-paraiso-interior': 'clasica-jaen',
    'vuelta-ciclista-andalucia-ruta-del-sol': 'vuelta-a-andalucia-ruta-del-sol',
    'omloop-het-nieuwsblad': 'omloop-nieuwsblad',
    'la-drome-classic': 'faun-drome-classic',
    'kuurne-brussel-kuurne': 'kuurne-brussels-kuurne',
    'classic-brugge-de-panne': 'ronde-van-brugge',
    'e3-harelbeke': 'e3-saxo-classic',
    'gran-camino': 'o-gran-camino',
    'gp-de-plumelec': 'gp-du-morbihan',
    'dauphine': 'tour-auvergne-rhone-alpes',
    'tour-of-belgium': 'baloise-belgium-tour',
    'san-sebastian': 'donostia-san-sebastian-klasikoa',
    'cyclassics-hamburg': 'adac-cyclassics',
    'bretagne-classic': 'bretagne-classic-ouest-france',
    'gp-quebec': 'gp-de-quebec',
    'gp-montreal': 'gp-de-montreal',
    'world-championship-itt': 'world-championships-men-s-tt',
    'world-championship': 'world-championships-men-s-road-race',
    'uec-road-european-championships-me': 'european-championships-men-s-road-race',
    'tre-valli-varesine': 'tre-valle-varesine', // the men's id is spelled "valle"
    // Other disciplines PCS prints in a road rider's programme (year mid-id).
    'cyclocross-zonhoven-we': 'cx-world-cup-zonhoven-{year}-men', // base slug, shared with the women
    'cyclocross-zonhoven': 'cx-world-cup-zonhoven-{year}-men',
    'cyclocross-benidorm': 'cx-world-cup-benidorm-{year}-men',
    'flandriencross-we': 'cx-world-cup-hamme-{year}-men', // base slug, shared with the women
    'flandriencross': 'cx-world-cup-hamme-{year}-men',
    'gp-adrie-van-der-poel': 'cx-world-cup-hoogerheide-{year}-men',
    'world-championship-cx': 'cx-world-championships-{year}-men',
    'uci-gravel-world-championships': 'uci-gravel-world-championships-{year}-men',
  }),
  women: Object.freeze({
    'santos-women-s-tour': 'women-tour-down-under',
    'trofeo-felanitx-femina': 'trofeo-marratxi-felanitx',
    'trofeo-palma-femina': 'trofeo-palma-feminina',
    'surf-coast-classic-we': 'surf-coast-classic-women',
    'cadel-evans-great-ocean-we': 'cadel-evans-great-ocean-road-race-women',
    'setmana-ciclista-valenciana': 'setmana-volta-femenina-comunitat-valenciana',
    'omloop-het-nieuwsblad-we': 'omloop-nieuwsblad-women',
    'strade-bianche-donne': 'strade-bianche-women',
    'nokere-koerse-we': 'nokere-koerse-women',
    'nokere-koerse': 'nokere-koerse-women', // PCS base slug; the women's event is "-we"
    'classic-brugge-de-panne-we': 'ronde-van-brugge-women',
    'gent-wevelgem-women-elite': 'gent-wevelgem-women', // PCS prints "In Flanders Fields - In Wevelgem"
    'dwars-door-vlaanderen-we': 'dwars-door-vlaanderen-women',
    'ronde-van-vlaanderen-we': 'ronde-van-vlaanderen-women',
    'paris-roubaix-we': 'paris-roubaix-women',
    'brabantse-pijl-we': 'brabantse-pijl-women',
    'brabantse-pijl': 'brabantse-pijl-women', // PCS base slug; the women's event is "-we"
    'amstel-gold-race-we': 'amstel-gold-race-women',
    'la-fleche-wallonne-feminine': 'la-fleche-wallonne-women',
    'liege-bastogne-liege-femmes': 'liege-bastogne-liege-women',
    'giro-d-italia-women': 'giro-ditalia-women',
    // Cyclocross (year mid-id). PCS's base slug is the same for both pelotons.
    'cyclocross-zonhoven-we': 'cx-world-cup-zonhoven-{year}-women',
    'cyclocross-benidorm-we': 'cx-world-cup-benidorm-{year}-women',
    'cyclocross-benidorm': 'cx-world-cup-benidorm-{year}-women',
    'flandriencross-we': 'cx-world-cup-hamme-{year}-women',
    'gp-adrie-van-der-poel-we': 'cx-world-cup-hoogerheide-{year}-women',
    'gp-adrie-van-der-poel': 'cx-world-cup-hoogerheide-{year}-women',
    'world-championship-we-cx': 'cx-world-championships-{year}-women',
    'world-championship-cx': 'cx-world-championships-{year}-women',
    'uci-gravel-world-championships': 'uci-gravel-world-championships-{year}-women',
  }),
});

/** Map<id, race> for resolveRace(). */
export function buildRaceIndex(races) {
  return new Map((races || []).map(r => [r.id, r]));
}

/** The slug a rider file stores for a site race: id minus a trailing "-<year>", else the whole id. */
export function siteSlugFor(raceId, year = season.year) {
  const tail = `-${year}`;
  return raceId.endsWith(tail) ? raceId.slice(0, -tail.length) : raceId;
}

function expand(target, year) {
  return target.includes('{year}') ? target.replaceAll('{year}', String(year)) : `${target}-${year}`;
}

const genderFits = (race, gender) => !gender || !race.gender || race.gender === gender || race.gender === 'mixed';

/**
 * The site race a programme row points at, or null.
 *   row     { raceSlug, pcsEvent? } or a bare slug string
 *   gender  the RIDER's peloton ('men' | 'women') — required for a safe answer
 *   index   buildRaceIndex(raceData.races)
 * Order: the slug as a full id → "<slug>-<year>" → "<event>-<year>" → the
 * peloton's table (event slug first, then base slug). A candidate of the other
 * peloton is skipped.
 */
export function resolveRace(row, { gender, index, year = season.year } = {}) {
  const slug = typeof row === 'string' ? row : row?.raceSlug;
  const event = typeof row === 'string' ? null : row?.pcsEvent;
  if (!slug || !index) return null;
  const table = PCS_TO_SITE[gender] || {};
  const candidates = [slug, `${slug}-${year}`];
  if (event) candidates.push(`${event}-${year}`);
  for (const key of [event, slug]) {
    if (key && table[key]) candidates.push(expand(table[key], year));
  }
  for (const id of candidates) {
    const race = index.get(id);
    if (race && genderFits(race, gender)) return race;
  }
  return null;
}

/** resolveRace(), returning the id only. */
export function resolveRaceId(row, opts) {
  return resolveRace(row, opts)?.id ?? null;
}

// PCS prints its own class codes for cyclocross; the site's are CX.*
const PCS_CX_CLASS = { CDM: 'CX.WC', CM: 'CX.WCh', C1: 'CX.C1', C2: 'CX.C2' };

/**
 * The name a programme row shows for a race on the site calendar: the
 * calendar's own name, minus an elite-category suffix ("UCI Cyclocross World
 * Cup Zonhoven - Men Elite" → "UCI Cyclocross World Cup Zonhoven") — the
 * rider's page already says which peloton it is.
 */
export function programmeNameFor(race) {
  return String(race?.name || '').replace(/\s*[-–—]\s*(Men|Women) Elite$/, '').trim();
}

/**
 * A PCS race name without PCS's peloton tag: "Santos Tour Down Under ME" →
 * "Santos Tour Down Under", "Ronde van Vlaanderen WE" → "Ronde van Vlaanderen".
 * Only a trailing, space-separated, upper-case " ME" / " WE" is removed.
 */
export function stripPcsNameSuffix(name) {
  // PCS tags the peloton at the end ("… ME") or before a qualifier ("… ME - ITT").
  return typeof name === 'string' ? name.replace(/\s+(ME|WE)(?=$|\s+-\s)/, '') : name;
}

/**
 * A scraped or stored programme row in STORED form (idempotent):
 *   on the calendar   raceSlug → the site slug; raceClass → the calendar's
 *                     category (PCS's Program block prints no class); raceName
 *                     → the calendar's name (programmeNameFor), so a programme
 *                     names a race the way its own race page does and never
 *                     shows PCS's "... ME" / "... WE", nor a bare "UCI World
 *                     Championship" for the cyclocross Worlds.
 *   off the calendar  the PCS slug is kept; a trailing " ME" / " WE" is taken
 *                     off the name; PCS's cyclocross class codes become the
 *                     site's (CDM → CX.WC, C1 → CX.C1 ...).
 * The transient `pcsEvent` is dropped.
 * Returns { row, race } — race is null when the row did not resolve.
 */
export function toStoredRow(row, { gender, index, year = season.year } = {}) {
  const race = resolveRace(row, { gender, index, year });
  const { pcsEvent, ...rest } = row;
  const out = { ...rest };
  if (race) {
    out.raceSlug = siteSlugFor(race.id, year);
    if (race.category) out.raceClass = race.category;
    const name = programmeNameFor(race);
    if (name) out.raceName = name;
  } else {
    if (typeof out.raceName === 'string') out.raceName = stripPcsNameSuffix(out.raceName);
    if (PCS_CX_CLASS[out.raceClass]) out.raceClass = PCS_CX_CLASS[out.raceClass];
  }
  if (out.raceClass === undefined) out.raceClass = null;
  return { row: out, race };
}

export default { PCS_TO_SITE, buildRaceIndex, siteSlugFor, resolveRace, resolveRaceId, programmeNameFor, stripPcsNameSuffix, toStoredRow };
