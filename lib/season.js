// The active season — resolved once, at import time, from --season / NSC_SEASON /
// data/race-data.json. Everything (helpers, layout, rules) lives in
// lib/season-core.js, which has no side effects; this module adds only the
// resolution, so `import season from './lib/season.js'` keeps working everywhere.
//
// Importing this file THROWS when the season cannot be resolved (unknown year,
// missing data/race-data.json). That is deliberate for generators and tests; a
// tool that has to run in that state imports lib/season-core.js instead.

export * from './season-core.js';
import { resolveSeason } from './season-core.js';

const season = resolveSeason();
export default season;
