# No Spoiler Cycling

A spoiler-free cycling race calendar for fans who want to watch races without knowing the results.

> **Unofficial fan project.** Not affiliated with, endorsed by, or connected to the UCI, race organizers, teams, riders, or broadcasters. Race names and trademarks belong to their respective owners and are used nominatively. See [`THIRD_PARTY_NOTICES.md`](./THIRD_PARTY_NOTICES.md).

**[View the Calendar](https://nospoilercycling.com/)** · **[About](https://nospoilercycling.com/about.html)**

## The Problem

Cycling fans who can't watch races live face a dilemma: finding race footage without accidentally seeing results. Sports news sites, YouTube thumbnails, and social media are landmines of spoilers. Even searching for "Tour de France Stage 15" might show "How Pogacar Won Stage 15" in the results.

## The Solution

A curated UCI calendar of professional races with direct links to spoiler-safe content:

- **Full race replays** — complete coverage from start to finish
- **Safe highlights** — winner revealed only at the natural finish, neutral titles
- **Where-to-watch** — broadcaster deep links by region (FloBikes, Discovery+, Max, Peacock, SBS, 7plus, TNT Sports, national-broadcaster YouTube channels)

Every link is evaluated for spoiler safety before being added.

The live season is 2027: 378 races on the calendar, each date checked against the UCI calendar, with course notes for every race and full stage lists where the 2027 route is published. Pages say plainly what is not announced yet. The complete [2026 season](https://nospoilercycling.com/2026/) stays browsable as an archive.

## Features

- **UCI calendar, season by season** — Grand Tours, Monuments, Classics, Worlds, Cyclocross, Gravel; 2027 live, 2026 archived in full
- **Men's & Women's** — full coverage of both calendars with dedicated rider indexes
- **Stage races** — per-stage detail pages with terrain, climbs, key sectors, GC context
- **Filtering** — by rating, discipline, gender, format, terrain, and prestige
- **Top riders** — the top 50 men and women by ProCyclingStats ranking with their announced programmes, and the announced starters on each race page
- **Race status** — cancelled races and unsettled dates carry the story: what happened, why, who said what, what happens next, with sources
- **Broadcast guide** — region-by-region rights, primary + alternatives, subscription info

## Design

The site uses a roadbook-style aesthetic — paper/ink tones, a system font stack (sans + mono, no external web fonts), and a rainbow accent bar (blue/red/black/yellow/green). All pages share `shared.css`.

## How it's built

Two parallel page systems share the same project:

1. **The calendar** (the main site) is spoiler-safe. Race pages, stage detail sheets, rider pages, and broadcast info — all curated to never reveal results.
2. **The results subsystem** (under `/results/`) is spoiler-gated. Each race / stage / rider page lives behind a click-through interstitial; once dismissed it persists per-browser. This is where podiums, narratives, GC standings, per-rider performances, and team storylines live.

Both systems link to each other — the calendar page for a finished stage has a small "View Results →" link that lands on the gate; the results page for the same stage has a link back to the spoiler-safe view. The gate makes the boundary explicit: nothing accidentally leaks.

Data is curated, not scraped at request time. `data/race-data.json` is the spoiler-safe calendar source; `data/results/{races,stages,riders}/*.json` is the results-subsystem source. Generators turn JSON into HTML. See `CLAUDE.md` for the full architecture + skill recipes.

### Seasons

The site holds one **live** season and any number of **archived** ones. `lib/season.js` is the single place that decides which season a generator, script or test works on and where its files live.

| | Data | Output |
|---|---|---|
| Live season (`event.year` in `data/race-data.json`, now 2027) | `data/race-data.json`, `data/riders*.json`, `data/outsiders.json`, `data/results/**` | the repo root: `index.html`, `riders.html`, `riders-women.html`, `riders/`, `riders-women/`, `race-details/`, `results/`, `404.html` |
| Archived season `Y` (2026) | `data/seasons/Y/` — same file names and structure | `Y/` — same relative structure, plus its own `shared.css` and `results/_assets/` |

Course maps: `data/routes/*.json`, drawn into race and stage pages by `lib/race-routes.js`. Format, sources and licence: `docs/route-views.md`.

Home page profiles and terrain filter: `lib/race-terrain.js`, with climbing totals in `data/climbing.json`. Rules: `docs/home-profiles.md`.

Shared by every season: `data/broadcasters.json`, `data/broadcast-rights.json` (keyed by race family + year), `lib/`, and the hand-maintained root pages (`about.html`, `privacy.html`, `site-info.html`).

- **Select a season** with `NSC_SEASON=2026` in the environment. With nothing set, everything works on the live season. A season that is neither live nor archived is an error, never a silent fallback. `--season 2026` also works, but only on a direct `node <file>` call: npm appends extra arguments to the last command of a chained script (`build:all`, `build:results`, `test`, `test:ci`), so `npm run build:all -- --season 2026` would build the live season and is refused with an error. Use `NSC_SEASON` with npm scripts.
- **An archive's clock is frozen** at the last day of its season (`season.now()` in `lib/season-core.js`): rider ages, "is this race past" and the build stamps do not move when an archive is rebuilt in a later year, and rider season logs are stamped from their data. Rebuilding an unchanged archive reproduces it byte for byte.
- **An archive is a complete, frozen snapshot.** It carries its own stylesheet and results assets, so the live design can change without breaking it, and it links out only to the root pages and the live calendar. Every archive page wears a banner saying the season is complete, with a link to the current one; live pages link back under "Past seasons". Scripts that write season data refuse an archive unless `NSC_ARCHIVE_WRITE=1` is set for a deliberate repair.
- **Spoiler gates are per season.** The results pages remember consent in `localStorage`. 2026 keeps its original key names; every later season adds its year to the keys that are not already unique to it (`nsc:results:all-clear:2027`, `nsc:results:seen-rider:2027:<slug>`, `nsc:results:seen-teams:2027`), so ticking "I'm caught up" in one season never unlocks another. Race ids must carry their season year (`paris-roubaix-2027`) — the per-race keys and the old-URL redirect rely on it.
- **Old URLs** such as `/race-details/paris-roubaix-2026.html` are caught by `404.html`, which sends an id from an archived year to the same path under `/2026/` (a results URL lands on the same gated page) and otherwise offers the live calendar and the archives.
- **A new year** is one command: `node scripts/rollover-season.js --to 2028 --dry-run`, then without `--dry-run`. It moves the current season's data to `data/seasons/<year>/`, clears its generated pages from the root, seeds an empty new season (riders carried over with their race programmes reset), and prints the follow-up checklist.

## For Developers

Static site: vanilla HTML/CSS/JS, generated from `data/race-data.json` and `data/results/*`. No backend, no database, deployed on GitHub Pages.

```bash
# Regenerate the live season
npm run build:all                 # calendar system (+ 404.html, results manifest)
npm run build:results             # results system (build:all does not cover it)

# Individual builds
npm run build                     # calendar
npm run build:riders              # men's riders index
npm run build:riders-women        # women's riders index
node generate-race-details.js --all   # per-race detail pages

# Rebuild an archived season (output under 2026/, asset snapshot included)
NSC_SEASON=2026 npm run build:archive

# Verify (add NSC_SEASON=2026 to check the archive instead of the live season)
npm test && npm run test:smoke && npm run test:results
npm run test:site-links           # every internal link and #anchor, live season + all archives
npm run test:routes               # course files and the drawings made from them
npm run test:home-profiles        # small profiles and climbing totals on the home page
npm run test:archives             # smoke + spoiler-gate keys + footage gate for every archive
```

**Never edit `race-data.json` by hand** — use the scripts:

```bash
node scripts/update-race.js --id RACE_ID --file /tmp/updates.json
node scripts/add-race.js --file /tmp/new-race.json
node scripts/test-race-quality.js --race RACE_ID
```

A brand-new season's `data/race-data.json` is written only by `scripts/rollover-season.js`; races are then added with `scripts/add-race.js`.

Rider tables and start lists:

```bash
node populate-race-riders.js              # rider tables → race start lists (men, women, cyclocross — one run)
node scripts/update-rider-programs.js --dry-run   # refresh programmes from PCS (never replaces a programme with an empty scrape)
node scripts/normalize-riders.js          # ISO nationality codes + site race slugs in the rider files (dry run; --write)
node scripts/normalize-team-names.js      # team names → lib/team-names.js house spelling (dry run; --write)
```

The rule for what belongs in a rider's programme is at the top of `lib/rider-utils.js`. The numbers on rider and road-race pages are **ProCyclingStats** ranking positions ("PCS #"); cyclocross start lists use the UCI cyclocross ranking ("UCI CX #"). PCS race slug → site race id lives in one place, `lib/race-slug-map.js`; nationality → ISO code → flag in `lib/nationality.js`.

See [`CLAUDE.md`](./CLAUDE.md) for the full working-session flow, data schema, and content rules.

## Content Sources

- FloBikes (North America) · Discovery+ / TNT Sports (UK/EU) · Max · Peacock (US) · SBS / 7plus (AU)
- Official YouTube channels (national broadcasters + trusted highlight channels)

## Built With

Conversational AI-assisted curation via [Claude Code](https://claude.ai/download). See the [About page](./about.html) for how the pipeline works.

## Contributing

Found a spoiler-safe race link? Broadcast info for your region? Issues and PRs welcome.

## Licence

MIT
