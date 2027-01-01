# Route views

Race and stage pages from the 2027 season show the course three ways, with a "km left"
slider that marks the same point on each:

| View | Opens first for |
|---|---|
| Ribbon: the course as a wall on its true shape, colored by slope | mountain days and summit finishes |
| Side view: height against distance | hilly days |
| Map: top-down, with roads, water and towns | flat days and lap races |

`lib/route-views.js` draws (pure functions), `lib/race-routes.js` picks the file, the first
view and the slider, and `scripts/test-routes.js` checks both (`npm run test:routes`).
A race without a file says "No course map yet".

## Rules

- **Never draw an invented line.** Roads are either known, or the file says `approx` or `order`.
- **No results.** A route file holds the course only.
- **Nothing copied from an organiser.** Their file says which roads; the line itself comes from
  open road data. Lap maps traced from someone's drawing need that owner's permission first.
- Distances count down to the **published** finish. The rebuilt line is usually a few hundred
  meters off that, and `km` spreads the gap evenly.

## One scale for the season

`SEASON_SCALE` in `lib/route-views.js` is the one setting for every ribbon, side view and mini
profile. A meter of height is drawn the same on every page, from the stage's own lowest point,
so a sprint stage looks flat beside a mountain stage and a flat stage at altitude stays flat.
Slope colors use the same steps everywhere. Stage length changes nothing: a long stage is not
drawn steeper, only more tightly packed. A stage beyond the full height gets a taller drawing.

Full height is 2,000 m, and the darkest color starts at 14%. Famous stages set both, so the
scale does not move when a new race is added:

| Stage | Figure used | Source |
|---|---|---|
| 2026 Tour de France, stage 20, over the Galibier | 170.9 km and 5,450 m of climbing. Télégraphe and Galibier (11.9 km at 7.1%, 17.7 km at 6.9%) to 2,642 m: about 1,900 m from the valley | [cyclingstage.com](https://www.cyclingstage.com/tour-de-france-2026-route/stage-20-tdf-2026/) |
| 2020 Giro d'Italia, stage 18, over the Stelvio from Prato | 1,824 m in one climb, to 2,758 m | [cyclingstage.com](https://cyclingstage.com/giro-2020-route/stage-18-italy-2020), [mycols.app](https://mycols.app/en/climb/passo-dello-stelvio-prato-allo-stelvio) |
| 2025 Vuelta a España, stage 13, to the Angliru | 12.4 km at 9.7%. The upper half averages 15%, the steepest ramp is 23.5% | [cyclingstage.com](https://cyclingstage.com/vuelta-2025-route/stage-13-spain-2025) |

### Mini profiles

`mini(route, { W = 120, label })` in `lib/route-views.js` returns a small SVG side view on the
same scale, climbs in red, no text. It returns `''` for a file without heights. Get the route
with `routeEntry(raceId, stageNumber)?.route` from `lib/race-routes.js`. Full height there is
72 px for 2,000 m; the drawing is only as tall as the stage needs, so mountain days stand out.
Stage lists use it through `stageProfile(raceId, stageNumber)`.

## File: `data/routes/<race-id>[-stage-<n>].json`

| Field | Meaning |
|---|---|
| `v` | format version, `1` |
| `id`, `raceId`, `stage` | file name, race and stage number (`null` for a one-day race) |
| `sameCourse` | other page ids on the same course (the women's Tour Down Under) |
| `level` | `full`: right roads, checked. `approx`: read from a map picture, so some stretches may differ. `order`: only the places and their order are known |
| `source` | `gpx` (checked against the organiser's file), `roadbook`, `turns`, `image`, `places` |
| `note` | the sentence shown under the drawing |
| `publishedKm`, `builtKm` | the organiser's distance, and the length of the rebuilt line |
| `laps`, `lapKm` | lap races only. The line is then one lap, and `marks` are places on the lap |
| `km`, `ll`, `z` | the course: distance (ending at `publishedKm` or `lapKm`), `[lon, lat]`, height in meters. Same length |
| `marks` | climbs and sprints by `km`: `t` (`climb` or `sprint`), `name`, `short`, `cat`, `from` (foot), `avg` |
| `stats` | see below |
| `box`, `ctx` | map frame `[west, south, east, north]`; `water`, `roads`, `towns` |
| `places` | `order` files only, instead of the line: `name`, `km`, `t`, `note`, `about` (estimated km) |

`stats`: `ascentPublishedM` (organiser), `ascentModelM` (from the heights here, often 10 to 25%
apart from the organiser's), `maxAltM`, `minAltM`, `kmOver4pct`, `kmOver8pct`, `steepest500mPct`,
`finishLast5KmM` (height gained over the last 5 km), `finishLast1KmPct`. Lap races give race totals.

## How the files are made

1. The organiser's GPX, road book or turn list says which roads the race uses.
2. Those are matched to Overture Maps roads (release 2026-12-16.0). A GPX match has to stay
   within 35 m of the organiser's line all the way.
3. The neutral start is cut, and the length is compared with the published distance.
4. Heights come from Terrain Tiles on AWS, leveled across tunnels and bridges.

The Python that does this is not in the repository yet.

## On the page

The page carries one small inline script (`client()` in `lib/race-routes.js`) and calls no outside service.

- **Turning the ribbon.** The built page holds the ribbon as SVG. The first drag, arrow key or button press
  swaps in a canvas of the same size, drawn by `ribbonPaint()`. `ribbonModel()` picks one scale and one
  picture size that fit every angle, so a turn never zooms or moves the page. Sideways drags turn it; up and
  down still scrolls. On a slow device it turns at a lower resolution and sharpens when it stops.
- **Play button.** `ridePace()` in `lib/ride-pace.js` estimates riding time from the slope and general speeds.
  It never uses this race's timing or result, and the page labels it as an estimate. The place is worked out
  from the time of day, so it is right again after the phone sleeps. Two typed "km left" numbers with at least
  4 minutes of play between them set the pace.
- **Quiet stretches.** `quietStretches()` reads the course alone: 10 km or more away from any climb, sprint,
  steep ramp or fast descent, before the last quarter. Worded as a likelihood.
- **Nearby places.** `landmarks` in a route file: `name`, `at` (km on the course where the road passes
  closest, one per pass), `off` (km from the road), `text` (ours, 130 characters or fewer) and `url` (an
  English Wikipedia page). The page holds them all and shows up to three within 2.5 km of the slider, or
  nothing. Before a page is linked its whole text is searched for cycling words and dropped on a hit, so climbs
  and towns whose pages list race winners stay out. Found with Wikidata (CC0) by coordinates.
- **Local table.** `data/local-tables.json`: one food or drink per race, or per stage, with its source.
