/**
 * Footage-review gate — the render-time enforcement for spoiler-video quarantine.
 *
 * WHY THIS EXISTS: the daily calendar-footage routine finds YouTube highlights and
 * commits them straight to `main`. `npm test` cannot tell a spoiler VIDEO from a
 * safe one (a URL is opaque — see docs/daily-calendar-footage-routine.md). So an
 * auto-found video must not render until a human has reviewed it. Every footage
 * entry (a race or stage carrying a watch `url`) gets a `review` record:
 *
 *   review: { status: "approved" | "pending" | "rejected", addedBy, added }
 *
 * The generators render a footage link ONLY when its entry is APPROVED. This is a
 * fail-CLOSED gate: anything not explicitly approved (pending, rejected, or missing
 * a review record entirely) does not render. That direction is deliberate — the
 * project's worst failure is a leaked result on the spoiler-free calendar, and a
 * missing highlight is a non-event ("when in doubt, skip").
 *
 * All footage that existed before the quarantine gate was migrated to `approved`
 * (addedBy "grandfather") by scripts/migrate-footage-review.js, so this gate never
 * silently drops the site's pre-existing videos.
 */

/** The review status of a footage entry, or 'unreviewed' if it has no review record. */
export function footageStatus(entry) {
  const s = entry && entry.review && entry.review.status;
  return typeof s === 'string' ? s : 'unreviewed';
}

/** True only if this footage entry has been explicitly approved for rendering. */
export function isFootageApproved(entry) {
  return footageStatus(entry) === 'approved';
}

/** True if the entry actually carries a watch URL (a real, non-TBD footage link). */
export function hasFootageUrl(entry) {
  return !!entry && typeof entry.url === 'string' && entry.url && entry.url !== 'TBD';
}

// ── The footage watchNote ─────────────────────────────────────────────────
// scripts/set-race-footage.js writes one of two FIXED sentences into
// raceDetails.watchNotes ("watch the linked video(s) directly…"). They are canon:
// the routine must use them verbatim (docs/daily-calendar-footage-routine.md,
// Phase 3), which is what lets the generators recognise them here.
export const FOOTAGE_WATCH_NOTES = Object.freeze({
  stageRace: 'Spoiler-safe stage highlights on YouTube — watch the linked videos directly and in stage order. Disable autoplay and avoid the sidebar, comments, and video descriptions, which can reveal results.',
  oneDay: 'Spoiler-safe race highlights on YouTube — watch the linked video directly. Disable autoplay and avoid the sidebar, comments, and video description, which can reveal results.',
});

/** True when `text` is one of the fixed footage watchNotes (not curated viewing advice). */
export function isFootageWatchNote(text) {
  const t = typeof text === 'string' ? text.trim() : '';
  return t === FOOTAGE_WATCH_NOTES.stageRace || t === FOOTAGE_WATCH_NOTES.oneDay;
}

/**
 * True when the build actually shows a footage link for this race. Only APPROVED
 * per-stage videos render (generate-race-details.js, stage pages); a race-level
 * `url` is rendered by no generator.
 */
export function raceShowsFootage(race) {
  return (race?.stages || []).some(s => hasFootageUrl(s) && !!s.platform && isFootageApproved(s));
}

/**
 * raceDetails.watchNotes as it should be printed: curated advice always; the
 * footage note only while there is a linked video to watch. A pending (quarantined)
 * video must not leave "watch the linked video" on a page that links none.
 */
export function watchNotesToRender(race) {
  const notes = race?.raceDetails?.watchNotes;
  if (!notes) return '';
  return isFootageWatchNote(notes) && !raceShowsFootage(race) ? '' : notes;
}
