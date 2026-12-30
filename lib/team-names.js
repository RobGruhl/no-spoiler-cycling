// Canonical team names — ONE registry shared by every season.
//
// Seasons: a team's display name is the name it carried at the END of the season
// being built (lib/season.js seasonEnd). So a rename is recorded by putting the
// new name in `name` and the old one under `former` with the last date it was
// valid (`until`); the archive of the earlier season keeps showing the old name
// when it is rebuilt, and the new season shows the new one. Never edit a past
// name in place — that would re-title every archived season.
//
// Why: results JSON is written daily by a cloud agent from whatever spelling the
// source article used ("Lidl - Trek" / "Lidl-Trek", "Bahrain Victorious" /
// "Bahrain - Victorious", four spellings of Netcompany INEOS ...). The teams page
// grouped by a first-sponsor heuristic and rendered one team as several cards.
// This registry is the single source of truth: house spelling per team, the
// spelling variants that should be rewritten to it, and names that were
// legitimately different earlier (grouped, never rewritten before the rename
// date).
//
// House spelling = the form data/riders.json and the calendar already use most;
// a team keeps its house spelling for as long as its name is unchanged, even
// where the UCI or PCS punctuate it differently. A new name takes the team's own
// styling, spaced like its predecessor.
//
// Coverage: every team on the UCI's 2027 WorldTeam / ProTeam registration, men
// and women (release of 2026-12-11, cross-checked against team announcements;
// last synced 2026-12-29), each with the names it carried in 2026, plus the
// other teams seen in results. A UCI registration string is not always the
// racing name: where only the UCI string supports a new name, the entry keeps
// the name the team races under and lists the UCI string as an alias (see the
// comments on those entries).
//
// Entry fields:
//   name         current house spelling
//   aliases      spelling variants of the current name (rewritten to it)
//   former       [{ name, until, note, aliases }] — earlier names, oldest first.
//                `until` is the last day the name was valid; `aliases` are spelling
//                variants of THAT name. Do not repeat a former name's variants in
//                the entry's own `aliases`: an alias is never treated as "former".
//   gender       'women' on an entry that shares a name (current or former) with
//                another team: a lookup for that peloton gets this entry, every
//                other lookup gets the entry without `gender`. Leave it off a
//                team that shares nothing, and off an entry both pelotons use
//                (Lidl - Trek, Movistar Team, Uno-X Mobility ...).
//                A gendered entry still answers other lookups when no other entry
//                claims the string — except a bare name listed in PELOTON_ONLY
//                (below), which resolves in its own peloton and nowhere else.
//   archiveName  { 2026: 'X' } — the name the frozen archive of that season was
//                published under, for a rename that was recorded only after the
//                archive froze. Applies to the season-end build of that year and
//                nothing else; `former` still carries the true dates.
//
// API:
//   canonicalTeam(name, { gender, date, asOf }) → { name, key, canonical, former, note }
//     asOf      YYYY-MM-DD the display name is taken at (default: the active
//               season's last day)
//     name      house spelling if known, else the input unchanged
//     key       grouping key (same team → same key, whatever the spelling)
//     canonical true when the input was already the house spelling
//     former    true when the input is a pre-rename name still valid on `date`
//     note      human note for a former name ("raced as X until May 2026")
//   teamKey(name)  → grouping key only
//   TEAMS          → the registry (for listing)
//
// Print the list: node -e "import('./lib/team-names.js').then(m => m.printRegistry())"

import season from './season.js';

export const TEAMS = [
  // ---- Men's WorldTeams ----
  { name: 'Alpecin-Premier Tech', aliases: ['Alpecin - Premier Tech', 'Alpecin-Deceuninck', 'Alpecin - Deceuninck'] },
  { name: 'Bahrain - Victorious', aliases: ['Bahrain Victorious', 'Team Bahrain Victorious'] },
  // Also the women's ProTeam of the same name (new in 2027).
  { name: 'Decathlon CMA CGM Team', aliases: ['Decathlon CMA CGM', 'Decathlon - CMA CGM Team', 'Decathlon AG2R La Mondiale Team', 'Decathlon AG2R La Mondiale', 'Decathlon AG2R'] },
  { name: 'EF Education - EasyPost', aliases: ['EF Education-EasyPost'] },
  { name: 'Groupama - FDJ United', aliases: ['Groupama-FDJ United', 'Groupama-FDJ'] },
  {
    // Visma left the title after 2026 (team announcement 2026-12-16). Until then the men
    // and the women shared one name; the women are now Rabobank | Lease a Bike (below).
    name: "Lease a Bike Men's Pro Cycling Team",
    aliases: ['Lease a Bike', 'Team Lease a Bike', 'Lease a Bike Cycling Team', 'Lease a Bike Pro Cycling', 'Lease a Bike Men’s Pro Cycling Team'],
    former: [{
      name: 'Team Visma | Lease a Bike',
      aliases: ['Visma | Lease a Bike', 'Visma - Lease a Bike', 'Visma-Lease a Bike', 'Visma Lease a Bike'],
      until: '2026-12-31',
      note: 'raced as Team Visma | Lease a Bike until the end of 2026',
    }],
  },
  { name: 'Lidl - Trek', aliases: ['Lidl-Trek'] },
  { name: 'Lotto Intermarché', aliases: ['Lotto - Intermarché', 'Lotto-Intermarché', 'Lotto', 'Intermarché-Wanty'] },
  { name: 'Movistar Team', aliases: ['Movistar'] },
  {
    name: 'Netcompany INEOS Cycling Team',
    aliases: ['Netcompany INEOS', 'Netcompany Ineos Cycling Team', 'NetCompany INEOS Cycling Team', 'Netcompany-INEOS Cycling Team', 'Netcompany-INEOS Team', 'Netcompany - INEOS', 'Netcompany-INEOS'],
    // Renamed from the start of the 2026 Giro d'Italia (Netcompany co-title deal, announced 2026-04-28).
    former: [{ name: 'INEOS Grenadiers', until: '2026-05-07', note: 'raced as INEOS Grenadiers until May 2026' }],
  },
  { name: 'NSN Cycling Team', aliases: ['NSN Cycling', 'Israel - Premier Tech', 'Israel-Premier Tech'] },
  { name: 'Red Bull - BORA - hansgrohe', aliases: ['Red Bull - Bora - Hansgrohe', 'Red Bull-BORA-hansgrohe', 'Red Bull-Bora-Hansgrohe'] },
  {
    // Safety Jogger replaced Quick-Step as co-title sponsor from 2027 (announced 2026-07-13).
    name: 'Soudal Safety Jogger',
    aliases: ['Soudal - Safety Jogger', 'Soudal-Safety Jogger', 'Soudal–Safety Jogger'],
    former: [{
      name: 'Soudal Quick-Step',
      aliases: ['Soudal-Quick-Step', 'Soudal - Quick-Step'],
      until: '2026-12-31',
      note: 'raced as Soudal Quick-Step until the end of 2026',
    }],
  },
  {
    // AlUla left the title after 2026 (team announcement 2026-12-17). The women's team
    // carries the same name from 2027 and has its own entry (below).
    name: 'Team Jayco GreenEDGE',
    aliases: ['Jayco GreenEDGE', 'Team Jayco GreenEdge', 'Jayco GreenEdge', 'Jayco-GreenEdge'],
    former: [{
      name: 'Team Jayco AlUla',
      aliases: ['Jayco AlUla', 'Team Jayco-AlUla', 'Jayco-AlUla'],
      until: '2026-12-31',
      note: 'raced as Team Jayco AlUla until the end of 2026',
    }],
  },
  // Men and women. Name unchanged; WorldTeam in 2026, and its 2027 licence (either
  // peloton) was still unresolved on 2026-12-29 — re-check before stating a tier anywhere.
  { name: 'Team Picnic PostNL', aliases: ['Picnic PostNL', 'Team Picnic - PostNL', 'Team Picnic-PostNL', 'PostNL Cycling'] },
  { name: 'UAE Team Emirates - XRG', aliases: ['UAE Team Emirates XRG', 'UAE Team Emirates-XRG', 'UAE Team Emirates'] },
  { name: 'Uno-X Mobility', aliases: ['Uno-X'] },
  { name: 'XDS Astana Team', aliases: ['XDS Astana', 'XDS-Astana'] },
  // ---- Men's ProTeams ----
  { name: 'Bardiani CSF 7 Saber', aliases: ['Bardiani CSF', 'Bardiani-CSF 7 Saber', 'Bardiani CSF 7Saber', 'Bardiani-CSF 7Saber'] },
  { name: 'Burgos Burpellet BH', aliases: ['Burgos-Burpellet-BH', 'Burgos - Burpellet - BH'] },
  { name: 'Caja Rural - Seguros RGA', aliases: ['Caja Rural-Seguros RGA'] },
  { name: 'Cofidis', aliases: [] },
  { name: 'Euskaltel - Euskadi', aliases: ['Euskaltel-Euskadi'] },
  // The UCI registers the 2027 team as "MBH Bank ProTeam", but the team has not announced a
  // change and its own 2027 signing news still uses this name. Until a 2027 start list
  // settles it the UCI string is an alias, not a rename.
  { name: 'MBH Bank CSB Telecom Fort', aliases: ['MBH Bank CSB Telecom Fort Pro Team', 'MBH Bank CSB', 'MBH Bank', 'MBH Bank ProTeam', 'MBH Bank Proteam'] },
  {
    // Factor became co-title sponsor from 2027 (announced 2026-06-16). The short form
    // "Modern Adventure" needs no alias: it normalizes to the former name and so resolves here.
    name: 'Modern Adventure Factor Racing',
    aliases: [],
    former: [{ name: 'Modern Adventure Pro Cycling', until: '2026-12-31', note: 'raced as Modern Adventure Pro Cycling until the end of 2026' }],
  },
  { name: 'Pinarello-Q36.5 Pro Cycling Team', aliases: ['Pinarello - Q36.5 Pro Cycling Team', 'Pinarello Q36.5 Pro Cycling Team', 'Pinarello-Q36.5 Pro Cycling', 'Pinarello-Q36.5', 'Q36.5 Pro Cycling Team', 'INEOS Grenadiers / Pinarello-Q36.5'] },
  // "Toscana NIPPO Rali" (earlier "Toscana Factory Team") is this team's UCI-registered name,
  // in 2026 and in 2027 alike; it races as Solution Tech - NIPPO - Rali. PCS labels its 2027
  // page with the UCI name, so that spelling arrives with scraped rider data.
  { name: 'Solution Tech - NIPPO - Rali', aliases: ['Solution Tech NIPPO Rali', 'Solution Tech-NIPPO-Rali', 'Team Solution Tech-NIPPO-Rali', 'Toscana NIPPO Rali', 'Toscana - NIPPO - Rali', 'Toscana Factory Team'] },
  // 2026 was its last season (the team stopped after 2026). Kept for the archive.
  { name: 'Team Flanders - Baloise', aliases: ['Team Flanders-Baloise'] },
  {
    // Polti ended its title sponsorship after 2026; registered under the management company's name.
    name: 'Team Hayf Sports VisitMalta',
    aliases: ['Hayf Sports VisitMalta', 'Team HAYF Sports VisitMalta'],
    former: [{
      name: 'Team Polti VisitMalta',
      aliases: ['Polti VisitMalta'],
      until: '2026-12-31',
      note: 'raced as Team Polti VisitMalta until the end of 2026',
    }],
  },
  {
    // Follows the sponsor's own rebrand (Novo Nordisk → Novo, September 2026).
    name: 'Team Novo',
    aliases: [],
    former: [{ name: 'Team Novo Nordisk', until: '2026-12-31', note: 'raced as Team Novo Nordisk until the end of 2026' }],
  },
  { name: 'Tudor Pro Cycling Team', aliases: ['Tudor', 'Tudor Pro Cycling'] },
  { name: 'Unibet Rose Rockets', aliases: [] },
  {
    // Same team (Vendée Cyclisme); XEFI is title sponsor from 2027. "TotalEnergies" must stay a
    // dated former name, not an alias: from 2027 the brand is on the women's
    // TotalEnergies - FDJ United instead (see GENDER_OVERRIDES).
    name: 'XEFI',
    aliases: ['Xefi'],
    former: [{
      name: 'TotalEnergies',
      aliases: ['Team TotalEnergies'],
      until: '2026-12-31',
      note: 'raced as TotalEnergies until the end of 2026',
    }],
  },
  // ---- Men's Continental / gravel teams seen in results (not re-checked for 2027) ----
  { name: 'Van Rysel Roubaix', aliases: ['Van Rysel-Roubaix'] },
  // Also the women's ProTeam of the same name (2026 and 2027).
  { name: 'St Michel - Preference Home - Auber93', aliases: ['St Michel - Auber93', 'St Michel - Preference Home - Auber 93', 'St Michel–Préférence Home–Auber93'] },
  { name: 'Ribble Outliers Gravel Racing Team', aliases: ['Ribble Outliers'] },
  { name: 'Minimax Cycling Team', aliases: ['Minimax Cycling'] },
  // ---- Women's WorldTeams (Lidl - Trek, Movistar Team, Uno-X Mobility: see the men's entries) ----
  { name: 'AG Insurance - Soudal Team', aliases: ['AG Insurance - Soudal', 'AG Insurance-Soudal Team'] },
  {
    // Two steps: zondacrypto was dropped with immediate effect on 2026-05-29 (team release),
    // and Scalable Capital joined the title from 2027-01-01.
    name: 'CANYON//SRAM Scalable Capital',
    aliases: ['Canyon//SRAM Scalable Capital', 'Canyon-SRAM Scalable Capital', 'Canyon SRAM Scalable Capital'],
    former: [
      {
        name: 'CANYON//SRAM zondacrypto',
        aliases: ['Canyon//SRAM zondacrypto', 'Canyon-SRAM zondacrypto', 'Canyon//SRAM Racing zondacrypto'],
        until: '2026-05-29',
        note: 'raced as CANYON//SRAM zondacrypto until late May 2026',
      },
      {
        name: 'CANYON//SRAM',
        aliases: ['Canyon//SRAM', 'Canyon-SRAM'],
        until: '2026-12-31',
        note: 'raced as CANYON//SRAM until the end of 2026',
      },
    ],
    // The 2026 archive froze before the May 2026 change was recorded.
    archiveName: { 2026: 'CANYON//SRAM zondacrypto' },
  },
  {
    // Follows the UCI's 2027 registration (release of 2026-12-11: "EF EDUCATION", code EFO → EFW)
    // and PCS (/team/ef-education-2027): Oatly is out of the title from 2027-01-01. The team
    // itself had not announced the change by 2026-12-30 (its October signing news still said
    // "EF Education-Oatly"), so the old name stays resolvable here as a dated former name —
    // re-check against the first January 2027 start lists.
    // Women only: a bare "EF Education" in any OTHER lookup is not this team (see PELOTON_ONLY).
    name: 'EF Education',
    gender: 'women',
    aliases: [],
    former: [{
      name: 'EF Education-Oatly',
      aliases: ['EF Education - Oatly'],
      until: '2026-12-31',
      note: 'raced as EF Education-Oatly until the end of 2026',
    }],
  },
  { name: 'Fenix-Premier Tech', aliases: ['Fenix - Premier Tech'] },
  { name: 'Human Powered Health', aliases: [] },
  {
    // Rabobank replaced Visma on the women's team only (announced 2026-11-27).
    name: "Rabobank | Lease a Bike Women's Pro Cycling Team",
    gender: 'women',
    aliases: ['Rabobank | Lease a Bike', 'Rabobank-Lease a Bike', 'Rabobank | Lease a Bike Women’s Pro Cycling Team'],
    former: [{
      name: 'Team Visma | Lease a Bike',
      aliases: ['Visma | Lease a Bike', 'Visma - Lease a Bike', 'Visma-Lease a Bike', 'Visma Lease a Bike'],
      until: '2026-12-31',
      note: 'raced as Team Visma | Lease a Bike until the end of 2026',
    }],
  },
  {
    // Liv and AlUla both left the name after 2026; same name as the men's team from 2027.
    name: 'Team Jayco GreenEDGE',
    gender: 'women',
    aliases: ['Jayco GreenEDGE', 'Team Jayco GreenEdge', 'Jayco GreenEdge', 'Jayco-GreenEdge'],
    former: [{
      name: 'Liv AlUla Jayco',
      aliases: ["Liv AlUla Jayco Women's Continental Team"],
      until: '2026-12-31',
      note: 'raced as Liv AlUla Jayco until the end of 2026',
    }],
  },
  { name: 'Team SD Worx - Protime', aliases: ['Team SD Worx-Protime', 'SD Worx-Protime', 'SD Worx - Protime', 'SD Worx'] },
  {
    // TotalEnergies is title sponsor from 2027-01-01 (announced 2026-11-16); SUEZ left the
    // title. The UCI's December 2026 list still printed the old name, so expect both early on.
    name: 'TotalEnergies - FDJ United',
    aliases: ['TotalEnergies-FDJ United', 'TotalEnergies - FDJ UNITED', 'Team TotalEnergies-FDJ UNITED'],
    former: [{
      name: 'FDJ United - SUEZ',
      aliases: ['FDJ United-SUEZ', 'FDJ United Suez'],
      until: '2026-12-31',
      note: 'raced as FDJ United - SUEZ until the end of 2026',
    }],
  },
  {
    // Renamed mid-season, from 2026-08-01 (the Tour de France Femmes; announced 2026-07-27).
    name: "UAE Team L'IMAD",
    aliases: ['UAE Team L’IMAD'],
    former: [{ name: 'UAE Team ADQ', until: '2026-07-31', note: 'raced as UAE Team ADQ until the end of July 2026' }],
    // The 2026 archive froze before the August 2026 change was recorded.
    archiveName: { 2026: 'UAE Team ADQ' },
  },
  // ---- Women's ProTeams (Decathlon CMA CGM Team, St Michel - Preference Home - Auber93: see the men's entries) ----
  { name: 'Cofidis Women Team', aliases: [] },
  { name: 'Laboral Kutxa - Fundación Euskadi', aliases: ['Laboral Kutxa-Fundacion Euskadi', 'Laboral Kutxa'] },
  { name: 'Lotto Intermarché Ladies', aliases: ['Lotto Intermarche Ladies'] },
  { name: 'Ma Petite Entreprise', aliases: [] },
  { name: 'Mayenne Monbana My Pie', aliases: [] },
  { name: 'VolkerWessels Cycling Team', aliases: ['VolkerWessels Cycling'] },
  // ---- Women's Continental / cyclo-cross teams seen in results (not re-checked for 2027,
  //      except Skylux - Altez Industriebouw) ----
  {
    // Cyclo-cross team, men and women. Skylux replaced Pauwels Sauzen in the title from
    // 2027-01-01 (Sporza 2026-10-05, DH 2026-12-26; PCS's 2027 team page carries the new
    // name). Entry lists dated before 2027 still print the old name.
    name: 'Skylux - Altez Industriebouw',
    aliases: ['Skylux - Altez', 'Skylux-Altez Industriebouw', 'Skylux - Altez Industriebouw Cycling Team'],
    former: [{
      name: 'Pauwels Sauzen - Altez Industriebouw',
      aliases: ['Pauwels Sauzen - Altez', 'Pauwels Sauzen - Altez Industriebouw Cycling Team'],
      until: '2026-12-31',
      note: 'raced as Pauwels Sauzen - Altez Industriebouw until the end of 2026',
    }],
  },
  { name: 'Crelan - Corendon', aliases: ['Crelan-Corendon'] },
];

// A short form that means a different team in a different peloton: normalized
// input → the CURRENT name of the entry it stands for there (see resolve()).
const GENDER_OVERRIDES = {
  women: {
    cofidis: 'Cofidis Women Team',
    'lease a bike': "Rabobank | Lease a Bike Women's Pro Cycling Team",
    totalenergies: 'TotalEnergies - FDJ United',
  },
};

// A bare name that belongs to a gendered entry in ITS peloton only: normalized
// input → the one peloton it resolves in. Everywhere else (a men's race, or a
// lookup that names no peloton) the string is left exactly as it came — it is
// NOT rewritten and NOT grouped with that entry. "EF Education" is the women's
// WorldTeam from 2027, but in men's results it is loose shorthand for
// EF Education - EasyPost, which this registry deliberately does not expand.
const PELOTON_ONLY = {
  'ef education': 'women',
};

export function normalizeTeam(s) {
  return String(s ?? '')
    .toLowerCase()
    .replace(/[–—]/g, '-')
    .replace(/[|/]+/g, ' ')
    .replace(/[^a-z0-9]+/g, ' ')
    .replace(/\b(team|pro|cycling)\b/g, ' ')
    .trim()
    .replace(/\s+/g, ' ');
}

// normalized string → [{ entry, former? }]. One string can belong to two entries
// (a name two pelotons share, or shared until a rename); pick() chooses.
const INDEX = new Map();
function addToIndex(str, hit) {
  const norm = normalizeTeam(str);
  if (!INDEX.has(norm)) INDEX.set(norm, []);
  INDEX.get(norm).push(hit);
}
for (const entry of TEAMS) {
  addToIndex(entry.name, { entry });
  for (const a of entry.aliases || []) addToIndex(a, { entry });
  for (const f of entry.former || []) {
    for (const s of [f.name, ...(f.aliases || [])]) addToIndex(s, { entry, former: f });
  }
}

// The entry for this peloton first, then the entry without `gender`, then
// whatever there is; within that, a current spelling before a former name.
function pick(norm, gender) {
  const hits = INDEX.get(norm);
  if (!hits) return null;
  const rank = h => (h.entry.gender === gender ? 0 : h.entry.gender ? 4 : 2) + (h.former ? 1 : 0);
  return hits.reduce((best, h) => (rank(h) < rank(best) ? h : best));
}

// An override holds only while the entry carries the name it points at: a bare
// "TotalEnergies" in a women's race means TotalEnergies - FDJ United from 2027, not before.
function resolve(norm, gender, asOf) {
  if (PELOTON_ONLY[norm] && PELOTON_ONLY[norm] !== gender) return null;
  const target = GENDER_OVERRIDES[gender]?.[norm];
  const hit = target && pick(normalizeTeam(target), gender);
  return hit && nameAsOf(hit.entry, asOf) === target ? { entry: hit.entry } : pick(norm, gender);
}

// `key` always derives from the entry's CURRENT name, so it is stable across
// seasons; the suffix keeps two entries with one name (Team Jayco GreenEDGE) apart.
function keyOf(entry) {
  const key = normalizeTeam(entry.name);
  return entry.gender ? key + ' ' + entry.gender : key;
}

// Set only when `asOf` is that season's last day, i.e. the archive's build clock.
function archiveName(entry, asOf) {
  const year = asOf.slice(0, 4);
  return asOf === year + '-12-31' ? entry.archiveName?.[year] : undefined;
}

// The name an entry carried on `asOf`: the earliest `former` name still valid
// then, else the current one. (INEOS Grenadiers, until 2026-05-07, is not the
// 2026 display name; a name retired on 2026-12-31 is.)
function nameAsOf(entry, asOf) {
  const valid = (entry.former || []).filter(f => f.until >= asOf).sort((a, b) => a.until.localeCompare(b.until));
  return archiveName(entry, asOf) || (valid.length ? valid[0].name : entry.name);
}

export function canonicalTeam(name, { gender, date, asOf = season.seasonEnd } = {}) {
  const raw = String(name ?? '').trim();
  const norm = normalizeTeam(raw);
  if (!norm) return { name: raw, key: '', canonical: false, former: false, note: '' };

  const hit = resolve(norm, gender, asOf);
  if (!hit) return { name: raw, key: norm, canonical: true, former: false, note: '' };

  const { entry, former } = hit;
  const key = keyOf(entry);
  const display = nameAsOf(entry, asOf);
  // A former name that is no longer the display name on `asOf`: grouped under the
  // display name, and flagged while it was still the team's name on `date`. (An
  // archive published before the rename was recorded shows no such note.)
  if (former && former.name !== display && !archiveName(entry, asOf)) {
    const stillValid = !date || date <= former.until;
    return { name: display, key, canonical: false, former: stillValid, note: former.note };
  }
  // The current spelling, a variant of it, or a former name that still IS the
  // team's name at the end of this season (then it is the house spelling here).
  return { name: display, key, canonical: raw === display, former: false, note: '' };
}

export function teamKey(name, opts) { return canonicalTeam(name, opts).key; }

export function printRegistry() {
  for (const t of TEAMS) {
    const extra = [
      ...(t.aliases || []),
      ...(t.former || []).flatMap(f => [f.name, ...(f.aliases || [])].map(n => n + ' (until ' + f.until + ')')),
    ];
    console.log(t.name + (t.gender ? ' [' + t.gender + ']' : '') + (extra.length ? '\n    ← ' + extra.join(' · ') : ''));
  }
}
