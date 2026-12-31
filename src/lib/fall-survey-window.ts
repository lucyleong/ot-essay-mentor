// The fall survey's default date window, shared between the admin send
// endpoint (who gets surveyed) and the student-facing survey page (which
// mentors to pre-check) — both need to agree on what counts as "this term"
// or a student can end up getting surveyed without their real mentor being
// recognized. The end is always "now" rather than a fixed date since the
// program is still running.
export const FALL_SURVEY_DEFAULT_START = '2026-08-20T00:00:00-07:00'
export function fallSurveyDefaultEnd() {
  return new Date().toISOString()
}
