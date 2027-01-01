# Home page terrain

From the 2027 season each row of the calendar shows terrain tiles, and the terrain filter takes
any number of picks. `lib/race-terrain.js` does both; `generate-page.js` places them.
`npm run test:home-terrain` checks them.

## Reading a tile

One square. The outline is the climbing per km in five levels, and the fill is the ground: solid
for road, stones for cobbles, dots for gravel, waves with a loop for cyclocross, a clock for a time
trial. A tour shows one tile per kind of stage, flattest first, with a count. When a filter is on,
the tiles that hold a matching stage get a red frame and the rest fade.

Levels by meters of climbing per km, the same for every race of the season: Flat under 7, Rolling
from 7, Hilly from 11, Very hilly from 15, Extreme from 20. "Mountain" in the filter and the
captions is the calendar's own label, whatever the figure.

| Tile | Comes from |
|---|---|
| Black | a climbing figure: a course file in `data/routes/`, else `data/climbing.json` |
| Gray | the label only: `terrain[]`, or a stage's `stageType`. In a tour, one such stage makes its tile gray |
| Low band, "climbing not known" | the ground is known and the climbing isn't |

The build picks the source, so a tile improves by itself when a figure is added. Never fill a gap
with a guess: gray is the honest answer.

## `data/climbing.json`

- `races`: `{ "km", "climbM" }` for the whole race, from the same source and the same edition.
  `"usual": true` marks figures of a previous or traditional course, and the page then says "about".
- `stages`: climbing in meters by stage number. The distance comes from the stage.
- Edited by hand. Only published totals that we have read; the race's own text says where from.
  Watch for totals **per lap**: multiply by the laps or leave them out.
- Remove `usual` and update both numbers when this edition's figures are published.

`node scripts/test-home-terrain.js --missing` lists the upcoming races still going by a label.

## Starting filters

A first-time visitor to a live season starts on road races rated four stars and up (`STARTER` in
`generate-page.js`), with a note and a button that shows every race.

- `DEFAULTS` stays "no filter". The `nsc-filters` cookie stores only what differs from it, so changing
  `DEFAULTS` would change what returning visitors saved.
- The `nsc-consent` cookie tells visitors apart: none or `no-new` starts on `STARTER`; `yes` uses the
  saved filters, or every race if none are saved; `no` (from before 2027) sees every race.
- An archived season starts on every race.
