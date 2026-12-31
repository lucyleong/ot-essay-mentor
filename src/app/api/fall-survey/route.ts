import { NextRequest, NextResponse } from 'next/server'
import { createClient } from '@supabase/supabase-js'
import { FALL_SURVEY_DEFAULT_START, fallSurveyDefaultEnd } from '@/lib/fall-survey-window'

const supabase = createClient(
  process.env.NEXT_PUBLIC_SUPABASE_URL!,
  process.env.SUPABASE_SERVICE_ROLE_KEY!
)

// The fall term window used to figure out which mentors a given student
// actually worked with (for the "I worked with" checklist) — shared with
// /api/admin/fall-survey/send so a student who gets surveyed always has
// their real mentor(s) recognized here too.
const FALL_TERM_START = FALL_SURVEY_DEFAULT_START
const FALL_TERM_END   = fallSurveyDefaultEnd()

export async function GET(request: NextRequest) {
  const email = request.nextUrl.searchParams.get('email')?.trim().toLowerCase()

  if (!email) {
    return NextResponse.json({ error: 'Missing email' }, { status: 400 })
  }

  const { data: existing } = await supabase
    .from('fall_survey_responses')
    .select('id')
    .eq('student_email', email)
    .maybeSingle()

  // Mentors this student actually worked with this fall, from their own
  // booking history — falls back to the full active mentor list if we
  // can't find any (e.g. a mismatched email).
  const { data: bookings } = await supabase
    .from('student_bookings')
    .select(`
      appointment_slots ( start_time, mentor_profiles ( full_name ) )
    `)
    .eq('student_email', email)
    .is('cancelled_at', null)

  const namesFromHistory = Array.from(new Set(
    (bookings ?? [])
      .map((b: any) => {
        const slot = Array.isArray(b.appointment_slots) ? b.appointment_slots[0] : b.appointment_slots
        if (!slot?.start_time) return null
        if (slot.start_time < FALL_TERM_START || slot.start_time > FALL_TERM_END) return null
        return slot.mentor_profiles?.full_name ?? null
      })
      .filter((name: string | null): name is string => !!name)
  ))

  let mentorNames = namesFromHistory

  if (mentorNames.length === 0) {
    const { data: allMentors } = await supabase
      .from('mentor_profiles')
      .select('full_name')
      .eq('is_active', true)
      .order('full_name')
    mentorNames = (allMentors ?? []).map(m => m.full_name)
  } else {
    mentorNames = mentorNames.sort()
  }

  return NextResponse.json({
    mentorNames,
    alreadySubmitted: !!existing,
  })
}

export async function POST(request: NextRequest) {
  const body = await request.json()
  const email = body.email?.trim().toLowerCase()

  if (!email) {
    return NextResponse.json({ error: 'Missing email' }, { status: 400 })
  }

  const { data: existing } = await supabase
    .from('fall_survey_responses')
    .select('id')
    .eq('student_email', email)
    .maybeSingle()

  if (existing) return NextResponse.json({ ok: true }) // Already submitted, silently succeed

  // The frontend never collects a name from the student directly — look it
  // up from their most recent booking instead of leaving it null.
  const { data: recentBooking } = await supabase
    .from('student_bookings')
    .select('student_name')
    .eq('student_email', email)
    .order('booked_at', { ascending: false })
    .limit(1)
    .maybeSingle()

  const { error } = await supabase
    .from('fall_survey_responses')
    .insert({
      student_email:          email,
      student_name:           recentBooking?.student_name ?? null,
      mentor_names:           body.mentorNames ?? [],
      only_mentor_helped:     body.onlyMentorHelped ?? null,
      rating_ease:            body.ratings?.ease ?? null,
      rating_new_ideas:       body.ratings?.newIdeas ?? null,
      rating_next_steps:      body.ratings?.nextSteps ?? null,
      rating_challenged:      body.ratings?.challenged ?? null,
      rating_less_stressed:   body.ratings?.lessStressed ?? null,
      rating_better_writer:   body.ratings?.betterWriter ?? null,
      rating_cares:           body.ratings?.cares ?? null,
      rating_recommend:       body.ratings?.recommend ?? null,
      additional_comments:    body.additionalComments ?? null,
      is_anonymous_to_mentor: body.isAnonymousToMentor ?? false,
    })

  if (error) return NextResponse.json({ error: error.message }, { status: 500 })

  // Best-effort: mark the invite as responded, if one exists
  await supabase
    .from('fall_survey_invites')
    .update({ responded_at: new Date().toISOString() })
    .eq('student_email', email)
    .is('responded_at', null)

  return NextResponse.json({ ok: true })
}
