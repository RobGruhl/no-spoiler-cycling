// Nationality → ISO 3166-1 alpha-2 code → flag. ONE table for every generator
// and every script that writes a rider file.
//
// Why this exists: `nationalityCode` used to be the first two letters of the
// ProCyclingStats nation slug ("denmark" → "DE", "austria" → "AU", "poland" →
// "PO"), and each generator carried its own flag table that read those letters
// as if they were ISO codes — Danish riders rendered under the German flag,
// Austrians under the Australian one. The code is now DERIVED from the
// nationality NAME through the explicit table below, and an unknown name fails
// loudly instead of guessing.
//
// Rules
//   - Rider files store the ISO alpha-2 code in `nationalityCode`
//     (scripts/normalize-riders.js checks and repairs it; lib/rider-utils.js
//     scrapeRiderProfile derives it at scrape time).
//   - A new nation is added HERE, by name, with its ISO code. Never slice a slug.
//   - Generators call flagFor(rider): the NAME decides when it is known, so a
//     file that still carries an old non-ISO code (the frozen 2026 archive) would
//     render the right flag if it were ever rebuilt. The code alone is used only
//     when there is no usable name.
//
// Dependency-free on purpose.

/** Nationality name (as PCS / the UCI print it) → ISO 3166-1 alpha-2. */
export const NATIONALITY_ISO = Object.freeze({
  Algeria: 'DZ',
  Argentina: 'AR',
  Australia: 'AU',
  Austria: 'AT',
  Belarus: 'BY',
  Belgium: 'BE',
  Brazil: 'BR',
  Bulgaria: 'BG',
  Canada: 'CA',
  Chile: 'CL',
  China: 'CN',
  Colombia: 'CO',
  'Costa Rica': 'CR',
  Croatia: 'HR',
  Cuba: 'CU',
  'Czech Republic': 'CZ',
  Czechia: 'CZ',
  Denmark: 'DK',
  Ecuador: 'EC',
  Eritrea: 'ER',
  Estonia: 'EE',
  Ethiopia: 'ET',
  Finland: 'FI',
  France: 'FR',
  Germany: 'DE',
  'Great Britain': 'GB',
  Greece: 'GR',
  Hungary: 'HU',
  Iceland: 'IS',
  Ireland: 'IE',
  Israel: 'IL',
  Italy: 'IT',
  Japan: 'JP',
  Kazakhstan: 'KZ',
  Latvia: 'LV',
  Lithuania: 'LT',
  Luxembourg: 'LU',
  Mauritius: 'MU',
  Mexico: 'MX',
  Mongolia: 'MN',
  Namibia: 'NA',
  Netherlands: 'NL',
  'New Zealand': 'NZ',
  Norway: 'NO',
  Panama: 'PA',
  Paraguay: 'PY',
  Peru: 'PE',
  Poland: 'PL',
  Portugal: 'PT',
  Romania: 'RO',
  Russia: 'RU',
  Rwanda: 'RW',
  Serbia: 'RS',
  Slovakia: 'SK',
  Slovenia: 'SI',
  'South Africa': 'ZA',
  'South Korea': 'KR',
  Spain: 'ES',
  Sweden: 'SE',
  Switzerland: 'CH',
  Thailand: 'TH',
  Turkey: 'TR',
  Türkiye: 'TR',
  Ukraine: 'UA',
  'United Arab Emirates': 'AE',
  'United Kingdom': 'GB',
  'United States': 'US',
  'United States of America': 'US',
  USA: 'US',
  Uruguay: 'UY',
  Uzbekistan: 'UZ',
  Venezuela: 'VE',
});

const NAME_INDEX = new Map(Object.entries(NATIONALITY_ISO).map(([name, code]) => [name.toLowerCase(), code]));

/** Placeholder for a rider with no known nationality. */
export const UNKNOWN_FLAG = '🏳️';

const flagEmoji = code => String.fromCodePoint(...[...code].map(c => 0x1F1E6 + c.charCodeAt(0) - 65));

/** ISO alpha-2 code → flag emoji, for every code the table can produce (plus XX). */
export const NATIONALITY_FLAGS = Object.freeze({
  ...Object.fromEntries([...new Set(Object.values(NATIONALITY_ISO))].sort().map(code => [code, flagEmoji(code)])),
  XX: UNKNOWN_FLAG,
});

/** ISO code for a nationality name, or null when the name is not in the table. */
export function lookupNationalityCode(name) {
  return NAME_INDEX.get(String(name ?? '').trim().toLowerCase()) ?? null;
}

/**
 * ISO code for a nationality name. THROWS on a name the table does not hold:
 * a wrong flag is worse than a stopped script, so add the nation to
 * NATIONALITY_ISO rather than working around this.
 */
export function isoForNationality(name) {
  const code = lookupNationalityCode(name);
  if (!code) {
    throw new Error(`[nationality] unknown nationality ${JSON.stringify(name ?? null)} — add it to NATIONALITY_ISO in lib/nationality.js with its ISO 3166-1 alpha-2 code`);
  }
  return code;
}

/**
 * Flag for a rider-like object ({ nationality, nationalityCode }). The name
 * decides when the table knows it; otherwise the stored code is read as ISO.
 */
export function flagFor(rider) {
  const byName = lookupNationalityCode(rider?.nationality);
  if (byName) return NATIONALITY_FLAGS[byName];
  return NATIONALITY_FLAGS[String(rider?.nationalityCode ?? '').toUpperCase()] || UNKNOWN_FLAG;
}

export default { NATIONALITY_ISO, NATIONALITY_FLAGS, UNKNOWN_FLAG, lookupNationalityCode, isoForNationality, flagFor };
