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
