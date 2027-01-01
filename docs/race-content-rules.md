# Race content rules

The single source of truth for writing spoiler-free race content into `data/race-data.json` (and the small shared files beside it). It is lifted from how the 2027 calendar content was written and applies to every writer: a person in a local session, a slash command, or an unattended cloud routine.

Everything in `data/race-data.json` is published on the spoiler-free calendar. A reader opens a race page precisely because they have not watched the race yet, so one sentence that gives away an outcome is the worst failure this project has. When in doubt, leave it out: a thin page is a non-event, a leaked result is not.

## 1. The three seasons

Every rule below is written in terms of three seasons, counted from `event.year` in `data/race-data.json`:

| Name | Which | Today |
|---|---|---|
| **Live season** | `event.year` | 2027 |
| **Previous season** | `event.year − 1`, the newest archive under `data/seasons/` | 2026 |
| **Season before last** | `event.year − 2` | 2025 |

The previous season is not "history". It is an archive that people are still watching, behind the same spoiler gates as the live one. Treat a previous-season result exactly like a live-season result.

## 2. Hard rules

1. **No outcome of any race of the live season or the previous season, anywhere** (one exception: the `buzz` box may mention the previous season, see section 4)**.** No winner, no podium, no finishing position, no time gap, no jersey holder, no "defending" or "reigning", no "title defence", no "returns as champion". This covers every field, including ones that look harmless: `editorialNotes`, broadcast `notes`, `statusNote`, `statusDetail`, a stage `name`, a source `title`.
2. **No streak or count that includes those two seasons.** "Three in a row", "unbeaten here since", "a record fifth title", "most wins by any rider" all reveal what happened in the seasons a reader has not finished watching. A count is only safe when it is closed and dated at or before the season before last.
3. **History stops at the end of the season before last, and only when it cannot reveal a later result.** A dated fact from that season or earlier is fine ("first held in 1999", "the summit finish was introduced in 2012", "X won the 2023 and 2025 editions"). The same fact phrased as a present-tense standing is not: "X holds the record with five" asserts that nobody passed five in the previous season, which is a result. If a rider who is still racing could have changed the statement in the previous or the live season, do not make it.
4. **Riders are named only on a publicly announced start or target**, and described by rider type and current team, never by results. The announcement must come from the race, the team or the rider, and the sentence says which ("confirmed by the race", "on the organiser's early list of expected starters", "has said he will open his season here"). "Rider type" is a role: climber, sprinter, puncheur, time triallist, all-rounder, classics rider. Not "last season's runner-up", not "the in-form rider", not a ranking.
5. **Team names use the house spelling** from `lib/team-names.js` (print it with `node scripts/normalize-team-names.js --list`): `Lease a Bike Men's Pro Cycling Team`, `UAE Team Emirates - XRG`, `Red Bull - BORA - hansgrohe`, `Netcompany INEOS Cycling Team`. Never copy an article's spelling. A team is the one the rider rides for in the live season, under the name it races under in the live season.
6. **Nothing invented.** Every distance, climb, gradient, date, start town and broadcaster comes from a source you read. Carry a course feature over from earlier editions only when it is fixed (a velodrome finish, a named summit that defines the race), and say which parts are confirmed for this edition and which are the traditional layout. If sources disagree, say so in an editorial note and publish neither figure, as several 2027 pages do.
7. **No relative-time phrases.** A page is read for months and the archive for years, so "this year", "last year", "next year", "last season", "recently", "currently", "today", "tomorrow" all go stale or mislead. Write "this edition", "the previous edition", or an absolute date ("announced on 20 November 2026"). `description` carries no year and no date at all. Elsewhere the edition year appears only as a plain label of the edition ("the 2027 route is officially published"); prefer "this edition".
8. **Gap is not absence.** If the data is silent where it should speak, research it and write an honest entry, or say in an editorial note what is not known. Never fill the gap with a guess.

### What the tests do and do not check

`npm test` validates the schema, the broadcast registry and broadcaster/URL consistency. Its spoiler scan (`lib/spoiler-scanner.js`) only looks at races whose `raceDate` is already in the past, so **text written about an upcoming race is not scanned by any test**. An editorial note of kind `future` also turns warnings in the broadcast and race-detail sections into passes. For pre-race content the rules on this page are the only guard.

**The unattended pre-race routine writes no prose at all, on purpose.** A word list cannot tell a safe sentence from a leak (an earlier draft of the routine tried, and its list caught 1 of 25 fresh leak sentences), so the routine in `docs/daily-prerace-routine.md` is not trusted with sentences. It submits typed atoms (dates, numbers, enum values, registry ids, addresses of pages the script saved; no name, no place, no text of any kind) to `scripts/prerace-apply.js`, which composes every string it publishes from the fixed templates in `lib/prerace-core.js`: a stage list for a stage race that has none (stage number, day, type and distance: "Stage 3", no towns), the template course summary and the one template note that go with it, and "checked" stamps. Everything else on this page (the towns of a stage, a description, a course summary in real sentences, favourites, narratives, a broadcaster listing, a date story, a date change, a cancellation) is written by a person in a session, under these rules, and the routine hands it over as a flag in `data/prerace-flags.json`. The rules on this page say what is safe to publish; the routine's narrowness says what an unattended writer is trusted with.

## 3. How `scripts/update-race.js` merges

`data/race-data.json` is never edited by hand. `scripts/update-race.js` applies a payload to one race, and what it does depends on the field:

| Field in the payload | What happens |
|---|---|
| Top-level scalar (`raceDate`, `raceDay`, `status`, `dateProvisional`, …) | replaced |
| `raceDetails`, `broadcast` | deep-merged: keys you send are added or replaced, keys you omit are kept. An array inside is replaced whole. `null` is skipped, so a key cannot be deleted this way. |
| `topRiders` | merged by `id`. To drop a rider send `removeTopRiders: ["<id>"]`. On a road or cyclocross race the list is derived data and is not hand-edited at all: see "`topRiders[]`" below. |
| `stages` | **replaced whole**. Sending one stage deletes the others, with their `stageDetails` and any footage record. |
| `editorialNotes`, `statusDetail`, `terrain`, `jerseys` and any other top-level array or object | **replaced whole**. Read the current value, change it, send all of it. |

To clear a boolean send `false` (`"dateProvisional": false`), not `null`. Always run with `--dry-run` first when the payload contains `stages`, `editorialNotes` or `statusDetail`.

## 4. Field by field

The JSON blocks below show the shape of each field with one compact example. Most are cut down from published 2027 pages; the dates and `lastFetched` stamps in them are illustrative.

### Core fields

Required for every race: `id`, `name`, `raceDate`, `gender`, `discipline`, `raceFormat`. The `id` carries the season year (`paris-roubaix-2027`). `raceDay` is the weekday of `raceDate` and must be changed with it. A stage race has `endDate`. Enums (`gender`, `discipline`, `raceFormat`, `terrain`, stage types, `status`) live in `lib/race-schema.js`. Undiscovered footage stays `"platform": "TBD", "url": "TBD"`; those two fields belong to the footage routine.

```json
{ "id": "tour-down-under-2027", "name": "Tour Down Under", "raceDate": "2027-01-19", "endDate": "2027-01-24", "raceDay": "Tuesday",
  "location": "Australia", "locationDetail": "Adelaide, South Australia", "category": "2.UWT", "rating": 4,
  "raceFormat": "stage-race", "terrain": ["hilly", "summit-finish"], "gender": "men", "discipline": "road",
  "platform": "TBD", "url": "TBD" }
```

### `description`

One evergreen sentence: what the race is, where, and what kind of race it is. No year, no date, no rider, no edition-specific detail, nothing that will be untrue next season.

```json
{ "description": "Australia's WorldTour stage race around Adelaide, the Barossa and the Adelaide Hills, traditionally the opening event of the men's top-tier season." }
```

### `raceDetails`

`lastFetched` (ISO timestamp of the last time the race was researched or checked) and `spoilerSafe: true` are always present. The prose fields:

- `courseSummary`: the route of this edition. Open by saying whether it is officially published or still the traditional layout.
- `keyClimbs[]`: on a stage race only the climbs that can decide the overall, each tagged with its `stage`. `keySectors[]`: cobbles, gravel, sand, or a technical feature.
- `favorites`: an object of arrays keyed by rider type (`gcContenders`, `sprinters`, `puncheurs`, `climbers`, `classicsRiders`, `rouleurs`, `timeTrialists`, `stageHunters`, `allRounders`, and for cyclocross `cxSpecialists`, `sandSpecialists`). Each item is either a named rider under rule 4, or a sentence about which type of rider the course suits. With no announced starters, write only the second kind.
- `narratives[]`: what is new or at stake in this edition, as facts about the route, the format, the calendar slot. Not form, not rivalries built on recent results.
- `historicalContext`: rule 3 applies in full.
- `watchNotes`: where on the course to pay attention, start times, and viewing warnings. `gcDynamics`: for stage races, how the route distributes its decisive days.

```json
{ "raceDetails": {
    "lastFetched": "2027-01-12T14:23:00.000Z", "spoilerSafe": true,
    "courseSummary": "The 2027 route is officially published: six road stages and about 874 km, with no prologue or time trial.",
    "keyClimbs": [ { "name": "Willunga Hill", "category": "1", "stage": 5, "length": 3, "avgGradient": "7.4%", "maxGradient": "11%", "notes": "Climbed twice, the second time as the summit finish." } ],
    "favorites": {
      "gcContenders": [ "Jai Hindley (Red Bull - BORA - hansgrohe) — Australian climber and the first headline starter announced by the race." ],
      "climbers": [ "Short, steep efforts of two to ten minutes favour punchy climbers over pure high-mountain specialists." ] },
    "narratives": [ "No prologue and no time trial: the overall will be decided on short, steep climbs and by seconds at the finish line." ],
    "historicalContext": "First held in 1999, the race joined the sport's top tier in 2008. The summit finish on Willunga Hill was introduced in 2012.",
    "watchNotes": "With no time trial, the overall is settled by seconds on short climbs. Men's stages start at 10:40 local time." } }
```

```json
{ "raceDetails": { "keySectors": [ { "name": "Descent to Mounts Bay Road", "kmFromFinish": 5.4, "surface": "road", "difficulty": 3, "description": "Flagged in the organiser's technical guide: a fast downhill into a 90-degree left turn onto the riverside road." } ] } }
```

### `stages[]`

Add `stages[]` only when the route is **officially published** by the organiser (route presentation, roadbook, official stage pages). A leaked map, a newspaper's "expected route" or a database's placeholder list is not a route. Until then the race keeps an empty `stages[]` and a `future` note that says so.

- Every stage has `stageNumber`, `date` and `stageType`, and its `date` lies inside `raceDate .. endDate`. Dates run in order.
- `stageType` is one of `flat`, `hilly`, `mountain`, `itt`, `ttt`, `prologue`, `summit-finish`, `rest-day`. A prologue and a rest day use `stageNumber: 0`.
- `name` is `Stage N: Start → Finish`. `distance` is in kilometres, a number. `platform` and `url` are `"TBD"`.
- `stageDetails` (route, every climb of the day, stage-level `watchNotes`) is optional but, once present, a stage page is generated and must be committed.
- `stages` is replaced whole by `update-race.js`. Add stages to a race that has none. Do not rewrite a published stage list from an unattended run.

```json
{ "stages": [ {
    "stageNumber": 1, "name": "Stage 1: Henley Beach → Gumeracha", "stageType": "hilly", "terrain": ["hilly"], "distance": 164.9,
    "date": "2027-01-19", "platform": "TBD", "url": "TBD",
    "description": "Three ascents of the 600 m Checker Hill wall and an uphill finish in Gumeracha.",
    "stageDetails": { "lastFetched": "2027-01-12T14:23:00.000Z", "spoilerSafe": true,
      "courseSummary": "The race starts on the coast at Henley Beach and loops through the northern Adelaide Hills, taking in Checker Hill three times.",
      "keyClimbs": [ { "name": "Checker Hill (3rd ascent)", "category": "1", "length": 0.6, "avgGradient": "14.2%", "kmFromFinish": 5.9 } ],
      "watchNotes": "Positioning into the foot of the final ascent matters as much as the legs." } } ] }
```

### `topRiders[]`

The ranked-rider table on a race page. Who owns it depends on the race:

| Race | Where `topRiders` comes from | How to change it |
|---|---|---|
| Road, men or women; cyclocross, men or women | **Derived.** `populate-race-riders.js` rebuilds it for every upcoming race from the riders' programmes in the rider tables (`data/riders.json` + `data/outsiders.json`, `data/riders-women.json`, the two cyclocross tables; see the header of `lib/rider-utils.js`). | **Never by hand, and never through `update-race.js`.** The next rider refresh rebuilds the list: a rider removed here comes back and a rider added here disappears. To keep a non-starter out, record the race in that rider's `raceProgram.excluded` in the rider table and re-run the refresh. To add a starter, add the race to the rider's programme (a row marked `source: "announced"`). |
| Races no table owns: gravel, mixed relays | Hand-curated. The refresh leaves it exactly as it is. | `update-race.js`: the list is merged by `id`, and `removeTopRiders` drops a rider confirmed absent. |

Rule 4 decides who may be listed. Every `id` must exist in the rider tables; copy `name`, `team`, `ranking`, `nationality`, `nationalityCode` and `specialties` from there. The number shown beside a name must be the ranking of the discipline being raced, so a road-table rider is never added to a gravel race.

The unattended pre-race routine edits neither `topRiders` nor `raceDetails.favorites`, on any race. When an official start list is published it opens a `start-list-published` flag in `data/prerace-flags.json`; the script itself counts which of the page's `topRiders` it cannot find on the saved start-list page and records their ids in the flag, for the owner to check and record in the rider table. The block below shows the shape; send it only for a race no table owns.

```json
{ "topRiders": [ { "id": "paul-magnier", "name": "MAGNIER Paul", "team": "Soudal Safety Jogger", "ranking": 12, "nationality": "France", "nationalityCode": "FR", "specialties": ["one-day", "sprinter"] } ],
  "removeTopRiders": ["some-rider-confirmed-absent"] }
```

### `broadcast`

A region (`US`, `CA`, `UK`, `AU`, and others when known) is listed only on one of two bases, and the entry's `notes` says which:

1. **Confirmed for this edition**: the broadcaster's own schedule or the race's official where-to-watch page lists this edition, and a broadcaster-independent source agrees (coursedujour.com day pages, the organiser's broadcast page, a trap-aware guide).
2. **A multi-year rights agreement that names the race and covers the live season**, verified the same way. The note says the listing rests on the agreement, not on a published schedule.

Rules that have already cost a wrong page:

- **A FloBikes event page is not evidence of US rights.** FloSports publishes "Watch X on FloBikes" pages for races where it holds Canada-only rights, and how-to-watch articles syndicate the claim. Verify US and CA separately.
- **Never a previous edition's event URL.** A link with last season's year or event id in it is a link to last season's race, and its page may show that result. Until the edition's own page exists, link the broadcaster's cycling landing page and say so in `notes`.
- **The URL must pass `lib/url-validator.js`**: a deep link or cycling hub, not a bare homepage. The only accepted homepages are the login-gated services in `ACCEPTABLE_ROOT_DOMAINS`.
- `broadcasterId` is the id from `data/broadcasters.json` when the broadcaster is listed there. For a broadcaster that is **not** listed, send `"broadcasterId": ""` (the empty string) rather than leaving the key out: `broadcast` is deep-merged, so on a region whose carrier is being replaced an omitted key keeps the old carrier's id. The empty string passes the tests.
- A carrier that cannot be verified is not listed. Say what is unknown in `broadcast.notes` and in a `broadcast` editorial note.
- **The pre-race routine never lists a broadcaster.** It cannot tell a listing that affirms a carrier from one that denies it or copies the broadcaster's own schedule, so it only reports: one `broadcast-reported` flag per race, naming for each region the registry id (of an entry of `data/broadcasters.json` that carries `aliases`, the names a listing prints it under) or "not in the registry" for any other carrier, with its sources. Verifying the report and writing the listing, its link and its notes under the rules above is the owner's step.

```json
{ "broadcast": { "lastUpdated": "2027-01-12T14:23:00.000Z",
    "geos": { "AU": { "primary": { "broadcaster": "Seven / 7plus", "broadcasterId": "7plus", "type": "free", "url": "https://7plus.com.au/santos-tour-down-under",
        "coverage": "live", "subscription": false,
        "notes": "Free live coverage on Seven and 7plus under a multi-year rights agreement; the official race site lists Seven and 7plus as where to watch." } } },
    "notes": "Only the Australian broadcaster is confirmed so far. Carriers for the United States, Canada and the United Kingdom have not been announced for this edition." } }
```

**`data/broadcast-rights.json`** is the registry of carriers verified for one edition against a broadcaster-independent source. `npm test` fails when a race's primary broadcaster contradicts it. Add an entry only on basis 1, with the source and the date; a listing that rests on a multi-year agreement alone is not a verified carrier and gets no entry. `raceFamily` is the race id without its trailing `-YYYY`, and the test rebuilds the id as `raceFamily-year`. **A race whose id does not end in the season year cannot have an entry**: the cyclocross World Cup rounds and championships and the gravel championships carry the year in the middle (`cx-world-cup-benidorm-2027-men`), so no `raceFamily` matches them and an entry would be a permanent "no matching race" warning that is never enforced. For those races write no entry and name the confirming source in the `broadcast` editorial note. The block shows the shape and is not a recorded fact.

```json
{ "raceFamily": "tour-down-under", "year": 2027, "geo": "AU", "broadcaster": "Seven / 7plus", "source": "official race site where-to-watch page + coursedujour.com day listing 2027-01-19", "verifiedOn": "2027-01-18" }
```

### `editorialNotes[]`

Notes are printed on the race page under "What we know & don't know". Each is `{ "kind", "text" }` with at least a full sentence of text. They also tell the quality test that a gap was researched and is acknowledged, so a note must be true.

| `kind` | Use it for |
|---|---|
| `future` | A promise: something about this edition is not published yet (route, start list, date), what the page shows meanwhile, and that the page will be updated. |
| `broadcast` | What is and is not known about where to watch, by region. |
| `general` | A fact about this edition a reader should know: a new format, a renamed race, a date that moved. |
| `data-limited` | Sources are thin or disagree; says where the page's facts come from and which figure is withheld. |
| `raceDetails` | A specific sourcing remark on course details, such as two published distances and which one is used. |

**The `future` note.** Add one whenever the page describes something that is not final. Because it suppresses test warnings and because `scripts/prerace-worklist.js` reads it as a promise (on a one-day race whose page lists no distance it makes the routine watch for the published course; on any race, for the start list), it must not outlive the gap. The routine never edits, replaces or removes a note: when it adds a stage list it appends one template note of kind `general` (a route has since been published, the stage list was added from it on that day, earlier text may predate it) and flags the page (`route-published-prose-stale`), so a `future` note that still says the route is not out stands beside it until a person revises it. Notes are a person's to keep true:

- When part of the promise is kept (the route is out, the start list is not), **replace** the note with one that says only what is still open.
- When everything it promised is published and on the page, **drop** it. If the reader should know where the facts came from, leave a `general` note in its place ("The official start list was published by the organiser on 15 January and the favourites notes follow it.").
- Never drop it to make a page look finished, and never leave it saying "not announced yet" once it has been announced.

```json
{ "editorialNotes": [
    { "kind": "future", "text": "The route is final and published by the organiser. The start list is still provisional: the riders named here are those announced by the race or their teams, and the page will be updated when the official start list is released in race week." },
    { "kind": "broadcast", "text": "Australian coverage on Seven and 7plus is confirmed. Broadcasters for the US, Canada and UK had not been announced when this page was prepared; they will be added once published." } ] }
```

### `status`, `statusNote`, `statusDetail`, `dateProvisional`

These carry scheduling news: a cancellation, a postponement, a date that is not settled. They never carry a result.

- `status` is absent for a scheduled race. The only value is `"cancelled"`, which also covers an edition postponed to a later season.
- `statusNote` is one sentence for the banner on a cancelled race: what, who announced it, when, and why in a clause.
- `dateProvisional: true` marks a race whose listed date is on the UCI calendar but is expected to change. The calendar shows it as unconfirmed. It always comes with a `statusDetail` that tells the story and a `general` note that begins "Date provisional." Clear it with `false` when the organiser and the UCI calendar agree on a date.
- **`raceDate` changes only when the organiser and the UCI calendar show the same date.** When the organiser has announced a date and the UCI calendar does not show it yet, `raceDate` stays, the flag stays `true`, and the organiser's date is recorded in `statusDetail.announcedDate` (below) until the two agree.
- **When a date changes or is confirmed, every string that mentions it changes with it.** A page whose `raceDate` moved must not still say "11 April" or "the date is not settled" in `raceDetails.courseSummary`, `narratives`, `watchNotes`, an editorial note, `statusNote` or the `statusDetail` headline. The "Date provisional." note is replaced by a `general` note that begins "Date changed." ("Date changed. The race moved from 11 April 2027 to 18 April 2027, confirmed by the organiser and on the UCI calendar.") or "Date confirmed."; that note and the story's own history (`whatHappened`, `why`, `reaction`) are the only places the old date may remain.
- `statusDetail` is the story, printed in the page's Status section:

| Key | Content |
|---|---|
| `headline` | Short and plain: "The date is not settled", "Why there is no AlUla Tour in 2027". |
| `whatHappened` | The facts in order, each with its date and who said it. Required. |
| `why` | The stated reasons, attributed. Mark reporting as reporting and context as context. |
| `reaction[]` | `{ "who", "text" }`: who they are and what they said, paraphrased. |
| `whatNext` | What is known about the next step, and what the reader should assume meanwhile. |
| `sources[]` | `{ "publisher", "url", "date" }`, with an optional `"title"`. At least one is required by the schema; use at least two from different publishers, with the organiser or the UCI among them when they have spoken. The page shows the publisher and the date as the link, never the title. **Leave `title` out of a new source**: a headline is where a result or a quotation slips in, and it adds nothing the reader sees. `date` is the day the source was published, or for a page that is re-read on every check (the UCI calendar entry) the day it was last read. |
| `lastChecked` | `YYYY-MM-DD`, the last day the story was checked against its sources, changed or not. |
| `announcedDate` | Optional, `YYYY-MM-DD`. A date the organiser has announced while the UCI calendar, and therefore `raceDate`, still shows another. It is not shown on the page (the page generator ignores keys it does not know); `whatHappened` and `whatNext` tell the reader. `scripts/prerace-worklist.js` reads it: the race is then never researched on the listed date **or** on this one, and every run reports the disagreement until the two dates agree. Remove the key when `raceDate` is changed to it or the announcement is withdrawn. Written by a person only: the routine records an announced date as an open `organiser-announced-date` flag instead, which the work-list treats the same way. |
| `settledOn`, `checksSinceSettled` | Optional bookkeeping, written only by `scripts/prerace-apply.js` once `dateProvisional` is no longer true: the day the date was settled and the number of checks made since. After two the work-list stops re-checking the story. Not shown on the page. Leave them alone when editing by hand. |

Rules for the text: every claim is **sourced** and **attributed** to who said it; everything is **paraphrased**, with at most **one short direct quote** in the whole object; dates are absolute; nothing is speculation of our own; and there is **no race result** in it, including in a source's `title` or in the words of its URL (cite a different page if the address itself states a result). The quote limit counts the prose a reader sees (`headline`, `whatHappened`, `why`, `reaction[].text`, `whatNext`). A source `title` is a bibliographic field that the page does not print, so the quotation marks inside the titles of sources already on file do not count toward it; new sources carry no title at all. When the situation changes, **keep the story**: add what happened to `whatHappened`, rewrite `whatNext`, append the new source and any new reaction, bump `lastChecked`. Never start the story over, and never drop a source or a reaction that is already there. `statusDetail` is replaced whole by `update-race.js`, so send the complete object. The unattended routine never writes the story's text: on a re-check it only sets `lastChecked`, the `date` of the UCI source it re-read and the two bookkeeping fields, and it reports anything new (a statement, an announced date, a date the UCI calendar shows differently, a cancellation) as a flag. While such a flag is open it does not move `lastChecked` either: the page must not say "checked today" on a day the routine knew something the page does not say.

```json
{ "dateProvisional": true,
  "statusDetail": {
    "headline": "The date is not settled",
    "whatHappened": "The race is on the UCI WorldTour calendar for Sunday 11 April 2027. On 23 December 2026 the first round of the French presidential election was set for the same day. The organiser has not announced a new date.",
    "why": "French media report that holding the race on polling day is widely seen as unworkable because of road closures and policing.",
    "reaction": [ { "who": "Pierre-Yves Thouault, deputy director of cycling at ASO (organiser)", "text": "Told L'Équipe on 23 December 2026 that ASO would study the change calmly and could not yet say whether the race would move earlier or later." } ],
    "whatNext": "ASO has given no timetable for a decision. Treat 11 April as provisional until a new date is confirmed.",
    "sources": [
      { "publisher": "L'Équipe", "url": "https://www.lequipe.fr/Cyclisme-sur-route/Actualites/Et-si-le-premier-tour-de-l-election-presidentielle-impactait-paris-roubaix-prevu-le-meme-jour-le-11-avril/1752942", "date": "2026-12-23" },
      { "publisher": "UCI", "url": "https://www.uci.org/competition-details/2027/ROA/79712", "date": "2026-12-30" } ],
    "lastChecked": "2026-12-30" } }
```

```json
{ "status": "cancelled",
  "statusNote": "Cancelled: on 9 December 2026 the organising association announced that the race planned for 31 January 2027 will not take place, because reduced local-authority funding left the budget unbalanced; it says it intends to return in 2028." }
```

### `buzz` (dish, rumors and controversy)

The gossip column of the race page, titled "Dish, rumors and controversy": feuds, leadership fights, snubs, transfer talk, contract fights, route complaints, jury decisions, tactical blame, pointed quotes, and only then predictions and form. It is closed by default and its label says it may mention previous-season results. **By the owner's decision of 2026-12-31 it is the one place where rules 1 to 4 are relaxed for the previous season:** an item may say who won, how a rider finished and what form they were in during 2026, and may name a rider the press expects or tips without an announced start. Every other field keeps the old rules, so nothing from the box is copied into `narratives`, `favorites`, `description` or a commit message. **On 2027-01-01 the owner asked for more "spicy dish and rumors and controversy": a box that only lists form and predictions is a dull box.**

**What to look for, in this order.** Who is cross with whom? Who wanted something and was told no? Who is leaving, staying, or being shopped around? Who was left at home and said so? Who complained about the course, the calendar, the jury, the start money, the kit? Who took a shot at a rival, a team, an organiser? What does nobody agree on? Then: what the press expects, comebacks, form. An item belongs in a box when it is about the race, or about a rider or team expected at it. The same story may appear on at most three pages, each time from that race's angle.

**How it should sound.** Like a well-informed friend leaning over the cafe table: short sentences, active verbs, names first, the disagreement in the first line, the best detail or quote last. Report who wanted what, who said no and what happened next, not "there has been some discussion about". Be funny about situations, never about a person's body, accent, injury, grief, family or intelligence. The person you write about may read it, and should be able to say "fair enough".

- **Never a result of the live season, from any race.** Not this race, not one held the week before, not a jersey, a crash, an abandon or "in-form after January". A race held in January 2027 belongs to the live season even when it is a round of the 2026-27 cyclocross World Cup; one held in December 2026 belongs to the previous season. An article published during the live season usually assumes the reader knows the latest results: take the news out of it, not the framing. When an item only makes sense with a live-season result, leave it out.
- **The spice is in the source, never in our wording.** Five kinds:

| `kind` | Label | Use it for |
|---|---|---|
| `controversy` | Controversy | An open disagreement, complaint, snub, protest, jury decision or legal or contract dispute. Both sides, or "has not responded in the article" when the source says so. |
| `rumor` | Rumor | Something a named outlet or a named person reports and nobody has confirmed. Say who reports it and that it is unconfirmed. |
| `talk` | Talk | A prediction, criticism or opinion, with the name of who holds it. |
| `news` | News | Confirmed, and by whom. |
| `form` | Form | A previous-season result or a rider's stated condition. At most two in a box. |

- **Attribute everything that is not a fact** ("Cyclingnews reports", "the team manager told Het Nieuwsblad"). We never add speculation of our own, never join two stories into a feud no source describes, and never turn a mild remark into a "blast" or a "war of words". If the source says "disappointed", we do not say "furious".
- **Never repeat a claim about health, doping or private life** that is not confirmed by the person, the team or a governing body, not even as "rumor has it", and not as a hint, a question or a joke.
- **One item, one source, read in full.** `url` is the article the text rests on, `date` the day it was published, and `text` one to three sentences in our own words (40 to 420 characters, absolute dates only). One short direct quote per item (at most 20 words) is welcome when it is the best line in the story: exactly as printed, or faithfully translated. A source that could not be opened in full is not a source.
- **Every item has a `hook`**: its own headline, 10 to 70 characters, in our words. It names the tension ("Simmons asked to share Flanders. Lidl-Trek said no."). It may not claim more than the text under it, may not be a question that insinuates, and is never a copied headline.
- **Two to eight items.** Do not pad; an honest box of two beats six of filler. Aim for at least half `controversy`, `rumor` or pointed `talk`. Order does not matter: the page prints controversy first, then rumors, talk, news, form.
- **The address must be clean too:** no link whose words state a live-season result.
- **Written before the race only.** `scripts/set-race-buzz.js` (never `update-race.js`) refuses a race that may have started anywhere in the world, a source dated on or after the race's first day, and anything out of shape. It cannot recognise a live-season result in a sentence, or a hook that oversells: a second reader who did not write the item checks every item against its source before it is published.

```json
{ "tour-down-under-2027": [ { "kind": "controversy", "date": "2026-12-20", "publisher": "Cyclingnews", "url": "https://www.cyclingnews.com/example-article/",
    "hook": "Sprinters lose their easy day, and the race meant it",
    "text": "The race director told Cyclingnews that dropping the flat opening stage was meant to stop sprinters controlling the ochre jersey from the first day." } ] }
```

### Results pages: `talk` (after the race)

The same column after the finish, in `data/results/races/<id>.json` and `data/results/stages/<id>-stage-N.json`, shown as "The talk afterwards" on the results page. It sits behind the spoiler gate, so results are fine there and nowhere else. Who blamed whom, the sprint that went to the jury, the team car that said wait, the protest, the fine, the sulk, the withering quote, the transfer talk the result set off. Same voice, same kinds, same `hook`, same limits as `buzz` above, with three differences:

- A source must be dated **on or after the day of the race or stage**, and is about that race.
- `form` is not used: the rest of the page is the form.
- Nothing may be copied from it to a calendar page, a commit message, Slack or a `buzz` box of the live season.

Shape: `"talk": { "checkedOn": "YYYY-MM-DD", "items": [ { "kind", "date", "hook", "text", "publisher", "url" } ] }`, one to eight items. Looked and found nothing worth telling: `"items": []`, and the page shows no section. Jury decisions are stated as the jury's ("relegated for deviating from his line, the commissaires ruled"), blame as its speaker's. `scripts/test-results-completeness.js` fails on a malformed section; a second reader checks each item (`docs/daily-stage-backfill-routine.md`, 2g).

### `data/calendar-watchlist.json`

Races known to exist in the live season that are not on the calendar because no date is published. Nothing in it is rendered, but the repo is public, so the same rules apply. `known` and `missing` are required; `caution` records a trap (a stale date still shown by a race database). When the organiser and the UCI calendar give a date, the race is added with `scripts/add-race.js` and the entry is deleted: by a person. The routine only bumps `lastChecked` and opens an `undated-date-published` flag. It researches an entry only while its `expectedWindow` lies ahead: once the window has started a search would return reports of the race, and without a window nothing says when that is, so give every entry an `expectedWindow` (`from`, `to`) and settle an entry whose window has started by hand. The window itself is not news to the routine: what it reports is the day of the race. `matchNames` (optional) lists further names of the event as a plain page prints them ("Pro Road National Championships"), so the routine can tell that a page is about this entry; give one to an entry whose `name` is a composite no site would print.

```json
{ "id": "mex-tour-2027", "name": "MEX Tour", "gender": "men", "discipline": "road", "raceFormat": "stage-race", "category": "2.1", "location": "Mexico", "rating": 2,
  "known": "A new five-stage 2.1 race, announced for 19-23 January 2027 and postponed in late November 2026 to the second half of 2027.",
  "missing": "New dates.",
  "caution": "Some race databases still show the January dates. They are stale: do not publish them.",
  "sources": [ { "publisher": "Cyclingnews", "url": "https://www.cyclingnews.com/pro-cycling/racing/two-mexican-races-postponed-adding-to-disrupted-start-of-2027-season/" } ],
  "addedOn": "2026-12-30", "lastChecked": "2026-12-29" }
```

### `data/prerace-flags.json`

The pre-race routine's hand-off queue to a person. A flag is `{ id, raceId, code, params, sources: [{ domain, ref }], openedOn, lastSeenOn }`, plus `closedOn` and `closedAs` once it is closed. It carries **no free text**: `code` is one of the fixed codes in `lib/prerace-core.js` (`FLAG_CODES`), `params` holds typed atoms only (dates, counts, kilometres, regions, rider ids, registry ids, a reason from a fixed list), and a source is the site in clear plus the page's address encoded (`ref`, base64url), because the words of an address can be a headline. Nothing in it is rendered, but the repo is public and served as the website, so do not add fields or notes to it by hand. Flags are opened only by `node scripts/prerace-apply.js apply`. To work through them: `node scripts/prerace-apply.js flags` (add `--urls` for the addresses), make the change on the page under the rules above, then close and commit: `flags --close <id>… --as done` when it is dealt with, `--as wrong` when the report was wrong (`flags --close --race <race-id> --as done|wrong` closes all open flags of one race). An open flag stops the routine from asking the same question about that race again. Closed as done, a `start-list-published` or `course-published` flag keeps doing so for the rest of the edition. Closed as wrong, the question is asked again, but the same finding from the same source is never raised again (the same holds for a closed `uci-date-differs` flag while the UCI entry shows the same dates). A flag whose race has started is closed by the routine itself, as `expired`.

```json
{ "id": "tour-down-under-2027:start-list-published:2027-01-16", "raceId": "tour-down-under-2027", "code": "start-list-published",
  "params": { "listed": 14, "found": 12, "missing": 2, "missingIds": ["some-rider", "another-rider"] },
  "sources": [ { "domain": "tourdownunder.com.au", "ref": "aHR0cHM6Ly90b3VyZG93bnVuZGVyLmNvbS5hdS9yYWNlL21lbnMvc3RhcnQtbGlzdA" } ], "openedOn": "2027-01-16", "lastSeenOn": "2027-01-16" }
```

## 5. Before you write: a checklist

1. Is every fact from a source I read, and can I name it?
2. Does any sentence say or imply how a race of the live or the previous season finished? Would it still be safe if the reader has not watched last season's edition?
3. Is every named rider on an announced start or target, described by type and current team in the house spelling?
4. Does the page say what is confirmed for this edition and what is the traditional layout?
5. Any "this year", "last year", "recently", "currently"? Any year in `description`?
6. Stages only from an officially published route, every date inside the race window?
7. Broadcast: basis stated in `notes`, verified against an independent source, URL is this edition's page or a landing page?
8. Is the `future` note still true? Does anything I added make it false?
9. If a date changed or was confirmed: does any string on the page still state the old date or say the date is open? Do the organiser and the UCI calendar both show the new one?
10. `topRiders`: is this a race a rider table owns? Then it is not edited here.
