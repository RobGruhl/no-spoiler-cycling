<!-- Rewritten 2026-08-16 from a probe audit (see docs/agent-probes.md). Expiry: re-derive from a
     fresh probe run by 2027-02-16 or on the next model generation, whichever comes first.
     Budget: 100 lines. Adding a line means evicting one. -->

**Mission**: a spoiler-free cycling calendar (main site) plus a spoiler-gated results subsystem
(`/results/`). Static site: curated JSON → node generators → HTML. Architecture and commands are in
`README.md`; workflow recipes are the `.claude/commands/` skills; this file holds only what code,
docs, and git history cannot tell you.

## Hard rules

- Never edit `data/race-data.json` by hand (it outgrows your file-read limit — 1.9MB by season's
  end; read it with `node -e` or Grep). Write via `scripts/update-race.js` / `scripts/add-race.js`.
  Footage URLs go ONLY through `scripts/set-race-footage.js`, which vets the video's real oEmbed
  title and writes the review record the render gate requires. Script headers document usage.
- Everything under `race-details/`, `results/`, `riders/`, `riders-women/`, every `<year>/` tree,
  plus `index.html`, `riders.html`, `riders-women.html`, `404.html` is GENERATED. Fix the data or
  the generator, rebuild — never HTML. (`about.html`, `privacy.html`, `site-info.html`: by hand.)
- Spoiler-safety canon: `no-spoiler-youtube-explainer.md` (verdict ladder — winner revealed only at
  the natural finish) plus the guardrails in `docs/daily-calendar-footage-routine.md`. When in
  doubt, skip: a missing highlight is a non-event; a leaked result is the project's worst failure.
- Gap ≠ absence: curated data that is silent where it should speak (a started team with no
  `teamStories` chapter, a rider with no performance entry) is a research gap, not proof of
  absence. Research it and write an honest entry, or omit only after confirming (e.g. DNS). Never
  fabricate. Procedure: `/race-rider-team-results` skill, "Coverage-gap recognition".

## Commands

- Build: `npm run build:all` (calendar) + `npm run build:results` (results — `build:all` does NOT
  cover it). Verify: `npm run test:smoke` + `npm run test:results` + `npm run test:site-links`.
- Test: `npm test` (all races + footage-review leak check, ~2s); one race:
  `npm run test:race -- RACE_ID`; archives: `npm run test:archives`; CI runs `npm run test:ci`.
- Schema enums (terrain, stage types, gender): `lib/race-schema.js` (pages render `SUM`, no emoji).

## Seasons

- Live season (`event.year` in `data/race-data.json`): data in `data/`, output at the root.
  Archived season Y: `data/seasons/Y/` → `Y/`, a complete snapshot. `lib/season.js` alone decides
  years, paths and the build clock; `NSC_SEASON=Y` selects an archive (`--season Y` only on
  direct `node` calls). Research helpers in `lib/` default `year` to the live season.
- Archives are FROZEN (clock pinned to Y-12-31): writers refuse them unless `NSC_ARCHIVE_WRITE=1`;
  rebuild with `NSC_SEASON=Y npm run build:archive`. New year: `scripts/rollover-season.js --to Y+1`.
- Gate keys (spoiler-critical): 2026 keeps the legacy `nsc:results:*` localStorage names, later
  seasons suffix the year (`…all-clear:2027`); race ids must contain their season year.

## Cross-repo and environment facts (not discoverable from this repo)

- Deep research in LOCAL sessions: the Toolbelt Perplexity client (read its `CLAUDE.md`;
  `node ~/Toolbelt/tools/perplexity/pplx.mjs search "<q>"`). In-repo `lib/perplexity-utils.js`
  (search only; returns `{error}` instead of throwing — check it) and `lib/firecrawl-utils.js`
  read `.env` via `node --env-file=.env`; cloud checkouts have only these in-repo wrappers.
- `.github/scripts/check-paths.mjs` is a COPY; canon is
  `~/Projects/cycling-agent/scripts/check-paths.mjs` (tested there). Change canon first, then
  re-copy. Synced 2026-08-16 (predates `404.html`, `<year>/`, `data/seasons/`); re-sync by hand.
- Four claude.ai cloud routines commit straight to main: calendar footage (08:23 UTC daily, author
  "no-spoiler-cycling footage"), pre-race upkeep (14:23, "… upkeep"; facts and flags only, queue in
  `data/prerace-flags.json`), results backfill (19:23, "… backfill"), news and speculation (Mon/Thu
  16:23, "… buzz"). Runbooks and versioned prompts: `docs/*-routine.md`, `docs/*-trigger-prompt.md`.
  Expect their commits when diffing recent history, and fetch before pushing.
- Metrics (since 2026-08-20): nospoilercycling.com is proxied through Cloudflare (Rob's account,
  zone `51c5d807aa6566c53c738c13fb69572b`; SSL mode "Full", NOT strict — GitHub Pages cannot
  renew its Let's Encrypt origin cert while proxied, so strict 526'd the site 2026-10-02→04 when
  it expired; DNS edits now happen in the Cloudflare dash, NOT Porkbun — Porkbun only holds the
  registration). Page views/visits are counted at the edge, zero scripts on the site
  (privacy.html discloses this — keep it in sync).
  Dashboard: https://robgruhl.github.io/apollo-telemetry/nsc.html, regenerated 4×/hour by
  `~/Projects/apollo-telemetry` (`scripts/refresh.py`, day-series history in
  `data/nsc-history.json`). Caveat: Porkbun's MX email-forwarding records were carried over, but
  Porkbun forwarding may require their nameservers — if `@nospoilercycling.com` mail matters,
  verify it or switch to Cloudflare Email Routing.

## Data curation standards (editorial; not derivable from code)

- Stage races need BOTH race-level `raceDetails` (GC context, favorites, narratives, gcDynamics)
  AND per-stage `stages[].stageDetails` (route, climbs, stage-level watchNotes). One-day races
  need only `raceDetails`. Race-level `keyClimbs` = GC-decisive only, tagged with stage number;
  stage-level lists all climbs for that stage.
- Future/undiscovered content: `platform: "TBD"`, `url: "TBD"`; always include `raceDate` +
  `raceDay`; no date text in descriptions. A race with `broadcast.geos` populated is not "TBD"
  even without video URLs. Broadcast links must be deep links; the login-gated root-URL
  exceptions are encoded in `lib/url-validator.js`.
- A FloBikes event page is NOT evidence of US rights — FloSports publishes "Watch X on FloBikes"
  pages for races where it holds Canada-only rights, and how-to-watch articles syndicate the
  claim (Renewi Tour 2026 shipped wrong this way; many 2026 races moved US-side to HBO Max).
  Verify geo carriers against broadcaster-independent listings (coursedujour.com day pages) and
  record verified facts in `data/broadcast-rights.json` (enforced by `npm run test:rights`).
- Content rules: `docs/race-content-rules.md`. Spoiler-free pages carry no result of the live OR
  previous season: no "defending champion"; riders named only on an announced start. Exception: the
  closed `buzz` box may give previous-season results (`docs/buzz-routine.md`). `statusDetail` and
  `dateProvisional` (DATE TBC badge) are schema-checked.
- Riders: road rank = ProCyclingStats ("PCS #"), cyclocross = UCI. Programme rule and refresh
  guards: `lib/rider-utils.js` header; refresh only via `scripts/update-rider-programs.js`, link
  start lists with `node populate-race-riders.js`. Photos stay removed (licensing): never re-fetch.

## Mid-migration state (2026-08-16 — delete these lines when resolved)

- `.github/workflows/{path-guard,auto-merge}.yml` are committed but the GitHub-side setup (branch
  protection, `AGENT_BOT_LOGIN`) is unverified; the routines push straight to main on inline guards.
- Race-level `url` on calendar races is written but rendered by no generator; the approved-footage
  render path is per-stage. Don't assume setting it produces a visible link.
