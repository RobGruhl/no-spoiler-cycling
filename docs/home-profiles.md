# Home page profiles

From the 2027 season each row of the calendar shows a small side view of the race, and a tour
shows one per stage. The terrain filter uses the same facts: pick any number of kinds, and in a
tour the matching stages are underlined. `lib/race-terrain.js` does both; `generate-page.js`
places them. `npm run test:home-profiles` checks them.

## What a row is drawn from, best first

| Source | Looks like | Comes from |
|---|---|---|
| Real course | filled, climbs in red, caption says "real" | `data/routes/` (see `docs/route-views.md`) |
| Real climbs | red peaks on a line, each in its published place | `raceDetails.keyClimbs[]` with `kmFromFinish` |
| Climbing total | stand-in shape, black outline | `data/climbing.json` |
| Label only | stand-in shape, gray outline | `terrain[]`, or a stage's `stageType` |

The build picks the source, so a row improves by itself when a course file, a climb's position
or a total is added. Never fill a gap with a guess: a gray outline is the honest answer.

## Scale

Real heights and real climbs use `SEASON_SCALE` in `lib/route-views.js`, set by famous mountain
stages. A stand-in has no heights. It is as tall as its climbing per km, squared, against the
2026 Tour de France stage 20 over the Galibier (5,450 m in 170.9 km), which is one of the stages
that set that scale. Squared, because on the courses we can measure that comes closest to their
real height difference; it is a symbol, not a measurement.

Levels by meters of climbing per km: Flat under 7, Rolling from 7, Hilly from 11, Very hilly
from 15, Extreme from 20. "Mountain" is the calendar's own label, whatever the figure.

## `data/climbing.json`

- `races`: `{ "km", "climbM" }` for the whole race, from the same source and the same edition.
  `"usual": true` marks figures of a previous or traditional course, and the page then says "about".
- `stages`: climbing in meters by stage number. The distance comes from the stage.
- Edited by hand. Only published totals that we have read; the race's own text says where from.
  Watch for totals **per lap**: multiply by the laps or leave them out.
- Remove `usual` and update both numbers when this edition's figures are published.

`node scripts/test-home-profiles.js --missing` lists the upcoming races still drawn from a label.

## Starting filters

A first-time visitor to a live season starts on road races rated four stars and up (`STARTER` in
`generate-page.js`), with a note and a button that shows every race.

- `DEFAULTS` stays "no filter". The `nsc-filters` cookie stores only what differs from it, so changing
  `DEFAULTS` would change what returning visitors saved.
- The `nsc-consent` cookie tells visitors apart: none or `no-new` starts on `STARTER`; `yes` uses the
  saved filters, or every race if none are saved; `no` (from before 2027) sees every race.
- An archived season starts on every race.
