# Daily pre-race upkeep routine (runbook)

> **STATUS: LIVE since 2026-12-31.** Cloud trigger `trig_01RXQ5ytNsBUKSEq5tAsvTQf`, daily at 14:23 UTC, approved by the owner with a cost ceiling of $75 a month. If you are the scheduled agent: this is your runbook, follow it.

**History.** The first draft let the cloud agent write prose onto the calendar behind a result-word list; two dry runs rejected it. The owner approved a redesign (**structured facts only; everything that needs a sentence or a judgment is a flag for a human**), and two review rounds narrowed it further: no atom is free text (a stage is a number, a day, a type and a distance), a stage list is written only when every stage stands on its own row of the organiser's page, a broadcaster report is a flag, and no hand-written note is replaced. Reasons, measurements and limits: `docs/daily-prerace-design.md` (not needed to run the routine).

Self-contained runbook for the scheduled cloud routine *"daily pre-race upkeep"*: fresh GitHub checkout, 14:23 UTC (between the footage routine at 08:23 and the results routine at 19:23), commits straight to `main`, ends with a Slack post.

## The one principle

**You never author a string that is published, committed or posted.** You submit ATOMS (dates, numbers, enum values, ids that exist in a repo registry, addresses of pages the script saved) in a small JSON *facts file* per race. No atom is text: there is no name, title, place or note to type. `scripts/prerace-apply.js` validates every atom, checks it against pages it saved itself, composes every string from fixed templates in `lib/prerace-core.js`, performs every write, builds the commit message and prints the Slack report. What cannot be said in atoms becomes a typed **flag** in `data/prerace-flags.json` for the owner.

What the script can write, and nothing else: "checked" stamps; a stage list (numbers only) for a stage race that has none, with a template course summary and one added template note; flags. It never changes a date, a status, a story, a description, favourites, `topRiders`, a broadcaster, a footage field, an existing stage list or note, and never adds or deletes a race.

## The run: five commands, in this order, always

| Phase | Command | What it does |
|---|---|---|
| 0 | `npm ci && node scripts/prerace-apply.js preflight` | Fixes the run date, checks keys, a clean tree with no commits of its own and push access, snapshots the data, builds the work-list, compares every cited UCI calendar entry (free, or one Firecrawl scrape per discipline when the network does not reach `www.uci.org`), and — when anything is due — checks that `main` passes its gates and that both API keys answer. Prints the queue with the exact commands to run. |
| 1 | `… search <id> <topic>` / `… scrape <id> <url>` / `… uci --find "<text>"` | Research, race by race, in queue order. Details below. |
| 2 | write `/tmp/prerace/facts/<id>.json` | Only for a race where something is new. Schema below. |
| 3 | `node scripts/prerace-apply.js apply` | Validates all facts, writes through `scripts/update-race.js`, proves data-after equals what the facts derive, rebuilds exactly the changed pages, runs `npm test`, `npm run test:smoke`, `npm run test:site-links`. Any failure reverts everything. |
| 4 | `node scripts/prerace-apply.js publish` | Stages only the files apply recorded (each checked against its hash), commits as "no-spoiler-cycling upkeep", pushes. If `main` moved, it resets to `origin/main` and applies the same facts again, once, by itself. |
| 5 | `node scripts/prerace-apply.js report` | Prints the complete Slack message. Post it **verbatim** to `C0BBV37T43H` (#no-spoiler-cycling) with `slack_send_message`. Do not add, remove or reword a line. |

Run 3, 4 and 5 **every day**, also when nothing was due or found: they are instant no-ops then, and silence is a failure signal. Each command ends with a `NEXT:` line; follow it.

**Exit codes.** `0`: done; this includes the research outcomes `SCRAPE_PAGE_UNREACHABLE`, `RESEARCH_HALTED` and `SEARCH empty`, which are not failures (read the line the command prints). `1` with `FAIL <code>`: the run has failed and is over; run `report` (it prints the failure line for that code), post it, and stop. Do not retry, do not work around it, do not use other credentials; every other command refuses from then on. `2`: a refused request or invalid facts; nothing was written; read the message, correct the request or the atom, and go on.

The run folder is `/tmp/prerace` (`PRERACE_DIR` overrides it for rehearsals; preflight empties it, and refuses a folder that is not an earlier run of its own). The run date is fixed once by preflight (UTC today; `--today YYYY-MM-DD` to rehearse another day) and every stamp, flag and report line uses it. If the run outlives its day, the script goes by the real UTC day for every start-day rule.

## Phase 1 — research

Work through the queue **in the order printed**: at most 8 races a run, plus any further race on the eve of its start. Preflight prints, per race, the questions to answer today and one `search` command per question. Per race you have **3 searches and 5 scrapes** (enforced; re-reading a saved page is free). Most races end after one search that shows nothing new: then you write **no facts file** and move on. The script marks a race "checked" from its own call log (at least one call that returned something, and no failing API call), not from anything you say.

```bash
node scripts/prerace-apply.js search <id> <route|start-list|broadcast|course|date|undated> [--domain example.org] [--recency week] [--extra "local name"]
node scripts/prerace-apply.js scrape <id> <https url> [--grep "text|other text"] [--from 60] [--lines 80]
node scripts/prerace-apply.js uci --find "part of the name" [--discipline ROA|CRO|GRA]     # list UCI calendar entries (a lead, never a fact by itself)
```

`search` builds the query from a fixed template and prints each result's publication date when the service gives one; `scrape` saves the whole page and prints a bounded excerpt (`--grep` shows only lines containing the given plain text, `a|b` for either; `--from` pages through it). On a guide or listing page use `--grep` with the region or broadcaster: such pages carry more than the listing. **A fact can only cite a page that `scrape` saved in this run.**

| Question | What you are looking for | If found |
|---|---|---|
| `route` (stage race with no stage list) | The organiser's published route for this edition, on the organiser's own site, where **each stage's number, date and distance stand together**: one table row, card or page per stage. Not a leak, not an "expected route", not a database placeholder, not last edition's page. | Scrape that page (up to 4 pages of the one site) and one page of another site that gives the number of stages and the total distance or the stage distances. Submit a `route` fact: numbers and types only. If the route cannot be expressed (two stages on one day, distances only in a PDF or image, no dates beside the stages): `route-published-not-added`. |
| `broadcast` (regions in brackets) | A source **independent of every broadcaster** (the organiser's where-to-watch page, a day listing, the TV guide of a cycling publication) that names this race and puts a carrier with the region on one line (a series-wide guide counts when the page names the race). | One `broadcast-reported` fact per region, only for a broadcaster id preflight printed. Any other carrier: `broadcaster-not-in-registry`. A line that says "expected", "to be confirmed" or names last edition's carrier: nothing. All of it becomes one flag for the owner, who verifies and lists. |
| `course` (one-day race whose page lists no distance) | The organiser has published this edition's course with its distance. | `course-published` with that distance. You do not describe the course. |
| `start-list` (from 3 days before the start) | The **official** start list (organiser, or the organiser's page on a timing site). | `start-list-published` with that page. The script counts which programme riders are missing; you name nobody. |
| `date` (a date story) | Preflight compared the UCI entry and printed when the story was last checked and which sites it cites. Your part: has the organiser, the UCI or a federation said anything **published since that day**, on a page the story does not cite yet? | A statement with a different date: `organiser-announced-date`. A provisional date given as settled: `date-confirmed-by-organiser`. Any other news since that day: `story-development`. A cancellation: `cancellation-reported`. Nothing new, a page published before the last check, or only pages the story cites: nothing. |
| `undated` (Mondays) | Preflight prints what the entry already holds (the event's window is **not news**) and what is still missing: usually the day of this one race. | `undated-date-published` with **the day of that race**, printed on the cited page (a stage race: first day as `date`, last as `endDate`), or `cancellation-reported` if it is off for the season. If only the event's known window is published: nothing. |

Two facts may be filed for **any** race that has not started, queued or not: `cancellation-reported` and `organiser-announced-date` (scrape the page under the id of the race you are working on).

### Rules that still depend on your judgment

- **Never search for, open or read towards a result.** No query about results, winners, reports, standings, highlights or an earlier edition. Never open a race report, a results, standings, rankings, history or live-ticker page **or tab** of any site, or a race database page other than a start list. The script refuses the obvious ones; the rule is wider than its lists. Search snippets will sometimes show how an earlier race ended: that is not material, it has nowhere to go because you type no text, and you do not repeat it in your own notes or messages.
- **Never research a race on or after a day it may start** (the listed date, or an announced one). The work-list never queues one and the script refuses the call.
- **Source hierarchy:** the organiser's own site first; the UCI calendar for dates; specialist press as the second source; race databases only as a hint where to look. Never Wikipedia, social media, a blog platform or a generic "how to watch with a VPN" article.
- **A page must be about this race, not its sister race** (the men's and the women's race of one event, the road race and the time trial of one championship). The script drops a fact whose page does not name the race, and then does not mark the race checked.
- **The bar per fact.** Route: the organiser's publication for this edition, plus one page of a different site that agrees on the number of stages and the distances. Broadcaster: named for this region in a broadcaster-independent source. **A FloBikes event page is not evidence of US rights** (FloSports publishes pages for races where it holds Canada-only rights), and neither is a guide that cites the broadcaster's own schedule. A page that says "no broadcaster confirmed" and mentions services in passing lists nothing.
- **`stageType` is your reading of the organiser's own description** of the stage (`flat`, `hilly`, `mountain`, `summit-finish`, `itt`, `ttt`, `prologue`, `rest-day`). When the organiser does not characterise a stage, use `hilly` for a road stage with classified climbs and `flat` for one without.
- **Copy, never compose.** A distance and a date are the organiser's, read from the stage's own row. If you want to explain something, that is a flag, or nothing. **When in doubt, submit nothing.**
- **`RESEARCH_HALTED`** (the service is failing: two Perplexity errors in a row, Firecrawl out of credit or rate-limited, or no answer even for a test page): start no further race and go to `apply`. **`SCRAPE_PAGE_UNREACHABLE`** is one page only, however often it happens: try one other page for the same fact, else leave the fact and carry on. Neither ever means "nothing found".

## Phase 2 — facts files

One file per race, named `<id>.json`, in `/tmp/prerace/facts/`. Shape: `{ "id": "<race id or watchlist id>", "facts": [ … ] }`. Each fact has a `kind` and exactly the keys shown; an unknown key, a missing key or an untyped value rejects the whole run's facts (exit 2, nothing written). A fact is accepted only while its question is asked for that race today (the two exceptions are above). One fact per kind per race; one broadcast fact per region. Every URL must be a page `scrape` saved in this run. No fact carries a name, a place or any text.

```json
{ "id": "volta-comunitat-valenciana-2027", "facts": [
  { "kind": "route",
    "organiserPages": ["https://organiser.example.org/route"],
    "secondSource": "https://press.example.net/route-presented",
    "stages": [
      { "stageNumber": 1, "date": "2027-02-03", "stageType": "flat", "distanceKm": 160.5 },
      { "stageNumber": 2, "date": "2027-02-04", "stageType": "itt", "distanceKm": 12.3 },
      { "stageNumber": 0, "date": "2027-02-05", "stageType": "rest-day" },
      { "stageNumber": 3, "date": "2027-02-06", "stageType": "summit-finish", "distanceKm": 142 } ] },
  { "kind": "broadcast-reported", "geo": "UK", "broadcasterId": "hbo-max-uk", "source": "https://guide.example.net/tv-guide" },
  { "kind": "broadcaster-not-in-registry", "geo": "AU", "source": "https://organiser.example.org/where-to-watch" },
  { "kind": "start-list-published", "source": "https://organiser.example.org/start-list" } ] }
```

```json
{ "id": "some-classic-2027", "facts": [
  { "kind": "course-published", "source": "https://organiser.example.org/course", "distanceKm": 201.3 },
  { "kind": "organiser-announced-date", "date": "2027-04-18", "sources": ["https://organiser.example.org/new-date"] },
  { "kind": "story-development", "sources": ["https://organiser.example.org/statement", "https://press.example.net/an-article"] } ] }
```

```json
{ "id": "us-road-nationals-men-2027", "facts": [ { "kind": "undated-date-published", "date": "2027-06-19", "sources": ["https://federation.example.org/schedule"] } ] }
```

The remaining kinds have the same shape: `route-published-not-added` and `route-differs-from-stages` take `source`; `date-confirmed-by-organiser` takes `date` (the listed date) and `source`; `cancellation-reported` takes `sources` (1 to 3) and stands alone in its file. A stage race's date adds `"endDate"`. A real file holds the one or two kinds that apply, never two that contradict each other (a route and "route not added", an announced date and a confirmation).

| Kind | Atoms | Checked by the script | Result |
|---|---|---|---|
| `route` | `organiserPages` (1–4 pages of one site), `secondSource` (another site), `stages[]`: one entry per day from the first to the last, each with `stageNumber` (1, 2, 3 …; a prologue and a rest day are 0), `date`, `stageType`, and for a racing stage `distanceKm` | The site is not press, a database, a publishing platform or a broadcaster. Its pages name the race and the season; **for every racing stage, its number, day and distance stand on one row, stage card or stage page that belongs to that stage alone**; a bare "3.2" is not a date and a named weekday must be the right one; the page marks no stage beyond your last. The second source is about this race and season, gives the same number of stages, and prints the total distance or two thirds of the stage distances. First and last stage on the race's `raceDate` and `endDate`. | Stages written from templates, **or** a flag (`route-published-not-added` with the reason, `route-dates-differ-from-calendar`). |
| `broadcast-reported` | `geo` (US, CA, UK, AU), `broadcasterId` (as printed by preflight), `source` | The region is asked today; the id is a registry entry for that region; the source is no broadcaster's or broadcaster group's site, names the race, and puts the broadcaster's name with the region on one line. | One `broadcast-reported` flag per race, naming the regions, **or** not accepted (reason printed and reported). Nothing is written to the page. |
| `course-published` | `source`, `distanceKm` | The page names the race and the season and prints that distance with its unit. | A flag carrying the distance, or not accepted. |
| the other flag kinds | sources, and where shown a `geo` or a `date` | The kinds that stop research for a race (`cancellation-reported`, `organiser-announced-date`, `undated-date-published`, `date-confirmed-by-organiser`) need a source whose own text names the race, and a typed date must be printed on a cited page. Dates are in the season and after today; an announced date lies at most 31 days before the listed one; an undated date is not the window already on file. `story-development` needs a page the story does not cite yet. | A flag, or not accepted. |

A fact the script does not accept is printed as `NOT ACCEPTED (<reason>)` and reported to the owner. **Do not resubmit it with another source.**

## What apply writes (all from templates)

- **Stamps**, with the run date, for every queued race that had at least one research call that returned something and no failing API call: `raceDetails.lastFetched` (upcoming), `lastChecked` in the watchlist (undated), and for a date story `statusDetail.lastChecked` (printed on the race page). The `date` of the story's UCI source and the `settledOn` / `checksSinceSettled` counters move only when the UCI entry was read on this run and shows the listed date. Never on or after a day the race may start. **While a flag about the race's date is open (opened today, or waiting for the owner) the story's stamp does not move**: the day of the research is kept on the flag.
- **Stages** (race had none): `name` "Stage N" (" (ITT)" / " (TTT)", "Prologue", "Rest Day N"), a one-sentence `description` from type and distance, `terrain` from the type, `platform` and `url` "TBD", no `stageDetails`, no place names. With them: the race-level `distance`; `raceDetails.courseSummary` **replaced** by a template sentence (count, total km, counts by type); one template note of kind `general` **added** (a route has since been published, the stage list was added from it that day, earlier text may predate it); every existing note stays; and the flag `route-published-prose-stale` so the owner adds the towns and refreshes the hand-written text.
- **Flags** in `data/prerace-flags.json`, including the ones the script derives itself (`uci-date-differs` when a cited UCI entry shows other dates or has gone). It also closes, as `expired`, every open flag whose race has started.

The exact strings are `TEMPLATES` in `lib/prerace-core.js`, pinned by `scripts/test-prerace-apply.js`. None calls anything official, final or confirmed.

## Flags

A flag is `{ id, raceId, code, params, sources: [{ domain, ref }], openedOn, lastSeenOn }`, plus `closedOn` and `closedAs` once closed: typed atoms only, no text; a source keeps its site in clear and its address encoded (`flags --urls` prints it). An **open** flag answers its question for that race, so the work-list stops asking. Closing is the owner's manual step, never the routine's: `flags --close <id>… --as done|wrong` or `flags --close --race <id> --as done|wrong`, then a commit. *done*: dealt with. *wrong*: the report was wrong; the question is open again, but the same finding from the same source is not raised again. A flag whose race has started is closed as *expired* by the next `apply`. When a finding changes while its flag is open, a second flag opens beside it and is reported as new.

| Code | Opened when | Answers |
|---|---|---|
| `cancellation-reported` | a cancellation is reported | everything for that race |
| `uci-date-differs` | the cited UCI entry shows other dates, or is gone | date story |
| `organiser-announced-date` | a cited page announces another date (params: date) | date story; the race is also never researched from that date on |
| `undated-date-published` | a watchlist race has a date | that entry |
| `date-confirmed-by-organiser` | a provisional date is given as settled | date story |
| `story-development` | news in a date story | nothing: the story is researched on, and only the same source is not flagged twice |
| `start-list-published` | official start list is out (params: programme riders listed / found / missing, missing ids) | start list (also once closed as done) |
| `course-published` | a one-day race's course is out (params: the cited distance) | course (also once closed as done) |
| `route-published-prose-stale` | the routine added stages | — |
| `route-published-not-added` | a route is out but could not be expressed or backed (params: reason) | route |
| `route-dates-differ-from-calendar` | a backed route starts or ends on other days than the page | route |
| `route-differs-from-stages` | you report that a published route differs from the stage list on the page | — |
| `broadcast-reported` | a listing names a broadcaster with a region; one flag per race (params: per region a registry id, or none for a carrier outside the registry) | those regions |

## Failure codes

`report` prints `⚠️ daily pre-race upkeep failed: <sentence> (<code>)`; you never write the sentence. Use `report --fail <code>` only when a command died without recording one (`unexpected`), or for `facts-invalid`.

| Code | Meaning | Recorded by |
|---|---|---|
| `missing-keys`, `local-commits`, `push-auth`, `flags-invalid`, `worklist-failed` | preflight could not start | preflight |
| `dirty-tree` | the checkout holds a change the run did not make (before it started or while it ran); nothing is overwritten | preflight, apply |
| `main-fails-gates` | `main` fails a gate before any change | preflight |
| `perplexity-key`, `firecrawl-key` | a live test call failed (the key, or the service) | preflight |
| `no-run`, `preflight-incomplete`, `not-applied` | the run never reached the end of preflight or of apply (never reported as a quiet day) | report |
| `facts-invalid` | a facts file was rejected and you could not correct it by fixing an atom or deleting the fact | you, with `--fail` |
| `apply-mismatch` | data-after was not what the facts derive | apply |
| `gate-failed` | a page build or a gate failed after the update | apply |
| `staging-refused` | the tree held a file apply did not record, or one that changed after apply | apply, publish |
| `push-rejected-twice`, `push-failed` | `main` moved twice, or the push failed or was refused by the server | publish |
| `unexpected` | anything else | any |

## What this routine must never do

- Type a sentence, a name, a place, a headline or a quotation anywhere: not in a facts file, not in a commit message, not in Slack. Never edit a line of the report, and never repeat a result you happened to read in your own messages.
- Search for results, reports, standings, highlights or an earlier edition; open a results, standings, history or live-ticker page or tab; research a race on or after a day it may start.
- Write a data file or generated HTML itself, by any means, or run `scripts/update-race.js`, `scripts/add-race.js`, a generator, `npm run build:all`, `git add`, `git commit` or `git push`: `apply` and `publish` do all of it.
- Submit a fact it cannot back with a saved page, "fix" a rejected atom into something the page does not say, or resubmit a fact that was not accepted with a different source.
- Report a broadcaster because its own event page exists, or from a page that does not name the carrier for that region.
- Close a flag, edit `data/prerace-flags.json`, write anything inside the run folder other than its facts files, or touch `lib/`, `scripts/`, `.github/`, `package.json`, rider files, results, `data/seasons/` or any `<year>/` archive.
- Set `PRERACE_OFFLINE`, `PRERACE_FIXTURES`, `PRERACE_CLOCK` or `NSC_SEASON`, force-push, retry a failed push with other credentials, or run any command but `report` after a `FAIL`.
- Create, edit or run a cloud trigger, or change its own runbook or prompt.
- Stay silent: every run ends with the `report` text in Slack.

## Idempotency and cadence

- **The data carries the memory.** `raceDetails.lastFetched`, `statusDetail.lastChecked`, the watchlist's `lastChecked` and the flags file decide what is due; a second run on the same day takes what `--max 8` dropped. Nothing is keyed to "yesterday": after an outage the next run finds more due and works through it in queue order.
- **`apply` is a pure function of (`main`, facts)** and always starts from the preflight snapshot, so it can be run again after a corrected facts file, and `publish` can re-apply after `main` moved (a race cancelled in between only loses its own facts; the UCI comparison is made again). It refuses (`dirty-tree`) when the checkout holds a change that is neither the snapshot nor its own earlier output. A run that fails before its commit leaves no trace.
- **Upcoming race:** first check when it enters the 10-day window, then every third day, then on the eve of the start; never on or after a day it may start. A race is due only while it has a question no flag answers: `route` (stage race without stages), `broadcast` (rated 3 or more, a region missing), `course` (one-day road or gravel race with a `future` note and no distance on its page), `start-list` (from 3 days out). An eve check is never dropped by the limit of 8. A race whose every question a flag answers is not looked at again, its eve included.
- **Date story:** every third day while the race is within 120 days, and once more on the eve, unless a flag that settles or moves the date is open (`story-development` does not stop it). Once the date is settled (`dateProvisional` not true) two more checks that the UCI entry agreed with are counted, then the story retires from the list and stays on the page. The free UCI comparison runs for every cited entry on every run, due or not, flag or not, and a difference opens a flag at once. When the feed cannot be read, the report says the comparison was skipped.
- **Undated race:** Mondays; overdue entries first. An entry whose expected window has started, or that has none on file, is never researched; the work-list reports it as a problem until the owner settles it.
- **An open flag costs nothing:** it is not re-researched, and one that is only seen again produces no commit.
- **Capacity** (simulation of 1 January to 31 October of the 2027 calendar, stamping whatever was queued): at `--max 8`, 4.6 races a day on average, all 342 races with a question checked on their eve, 299 of them four times; work was dropped on 40 of 304 days (at most 6 in a day) and picked up by the cadence.

## Cost expectations (an estimate, not a measurement)

No run has been metered. API calls are exact and small: at list price $0.005 a search and $0.001 a scrape, a race costs about $0.01, and the enforced ceiling for a full 8-race day is 24 searches and 40 scrapes, about $0.16.

Claude tokens are the real cost and the part nobody has measured. The report's figure is a heuristic passed to `scripts/cost-ledger.js`: 60k tokens in for the run (this runbook is about 7k) plus 45k in and 3k out per race checked. Those numbers are this design's own guess; two cold rehearsals put a busy day's cumulative input at 600k to 900k tokens, mostly cacheable, against the heuristic's 420k. The script has no rate for `claude-sonnet-5` and prices at its `claude-sonnet-4-6` entry ($3 / $15 per million). On that basis: a quiet day about $0.18, a full 8-race day about $1.60, and with 4.6 races a day **roughly $30 to $40 a month, plausibly anywhere from $15 to $60**. Compare the first week's Slack figures with console.anthropic.com/settings/usage and correct the three numbers in `costBlock()` and this section.
