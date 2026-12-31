import { NextRequest, NextResponse } from 'next/server'
import { createClient } from '@supabase/supabase-js'
import { requireAdmin } from '@/lib/admin-auth'
import { FALL_SURVEY_DEFAULT_START } from '@/lib/fall-survey-window'

const supabase = createClient(
  process.env.NEXT_PUBLIC_SUPABASE_URL!,
  process.env.SUPABASE_SERVICE_ROLE_KEY!
)

function countUnique(answers: any[], questionKey: string) {
  // For each student, find their best answer:
  // - Use most recent non-blank answer
  const byStudent = new Map<string, { answer: string; bookedAt: string }>()

  answers
    .filter((a: any) => a.intake_questions?.question_key === questionKey)
    .forEach((a: any) => {
      const email    = a.student_email
      const answer   = a.answer_text?.trim()
const bookedAt = a.booked_at

      if (!email || !answer) return

     const existing = byStudent.get(email)

      if (!existing) {
        // First answer we've seen for this student
        byStudent.set(email, { answer, bookedAt })
      } else if (bookedAt > existing.bookedAt) {
        // More recent booking — use this answer (it's not blank since we checked above)
        byStudent.set(email, { answer, bookedAt })
      }
      // If older booking, keep existing
    })

  const map: Record<string, number> = {}
  byStudent.forEach(({ answer }) => {
    map[answer] = (map[answer] ?? 0) + 1
  })

  return Object.entries(map).sort((a, b) => b[1] - a[1])
}

function countMultiselect(answers: any[], questionKey: string) {
  // For multiselect, count each selected option per student (most recent booking)
  const byStudent = new Map<string, { answers: string[]; bookedAt: string }>()

  answers
    .filter((a: any) => a.intake_questions?.question_key === questionKey)
    .forEach((a: any) => {
      const email    = a.student_email
      const answer   = a.answer_text?.trim()
const bookedAt = a.booked_at
      if (!email || !answer) return

      const existing = byStudent.get(email)

      if (!existing || bookedAt > existing.bookedAt) {
        // Start fresh for this student's most recent booking
        if (!existing || bookedAt > existing.bookedAt) {
          byStudent.set(email, { answers: [answer], bookedAt })
        }
      } else if (bookedAt === existing.bookedAt) {
        // Same booking, add to the list
        existing.answers.push(answer)
      }
    })

  const map: Record<string, number> = {}
  byStudent.forEach(({ answers }) => {
    answers.forEach(answer => {
      // Group "Other: xxx" entries under "Other" for chart display
      const key = answer.startsWith('Other:') ? 'Other' : answer
      map[key] = (map[key] ?? 0) + 1
    })
  })

 return Object.entries(map).sort((a, b) => b[1] - a[1])
}

function countAllAnswers(answers: any[], questionKey: string) {
  // Count every distinct answer a student has ever given (not just most recent)
  const byStudent = new Map<string, Set<string>>()

  answers
    .filter((a: any) => a.intake_questions?.question_key === questionKey)
    .forEach((a: any) => {
      const email  = a.student_email
      const answer = a.answer_text?.trim()
      if (!email || !answer) return

      if (!byStudent.has(email)) byStudent.set(email, new Set())
      byStudent.get(email)!.add(answer)
    })

  const map: Record<string, number> = {}
  byStudent.forEach(answerSet => {
    answerSet.forEach(answer => {
      map[answer] = (map[answer] ?? 0) + 1
    })
  })

  return Object.entries(map).sort((a, b) => b[1] - a[1])
}

function getOtherResponses(answers: any[], questionKey: string): string[] {
  const otherResponses: string[] = []
  answers
    .filter((a: any) => a.intake_questions?.question_key === questionKey)
    .forEach((a: any) => {
      const answer = a.answer_text?.trim()
      if (answer?.startsWith('Other:')) {
        const text = answer.replace('Other:', '').trim()
        if (text && !otherResponses.includes(text)) {
          otherResponses.push(text)
        }
      }
    })
  return otherResponses
}

// Computes aggregate student-survey stats for a given set of survey rows.
// The rows are already scoped by the caller's meeting-type filter (if any —
// same ?type= param used across the rest of this report). In-person
// responses never set rating_overall or mentor_on_time (those questions
// aren't asked), so avgRating and the mentorOnTime breakdown naturally come
// back empty/null when viewing in-person-only results.
function computeSurveyStats(surveyRows: any[]) {
  const ratings = surveyRows.map(s => s.rating_overall).filter(Boolean)
  const avgRating = ratings.length
    ? (ratings.reduce((a, b) => a + b, 0) / ratings.length).toFixed(1)
    : null

  const mentorOnTimeMap: Record<string, number> = { Yes: 0, No: 0 }
  const nextStepsMap: Record<string, number> = { Yes: 0, No: 0, 'Not sure': 0 }
  const workAgainMap: Record<string, number> = { Yes: 0, No: 0, 'Not sure': 0 }

  const mentorIssuesMap: Record<string, { lateCount: number; wouldNotWorkAgainCount: number; noNextStepsCount: number; details: any[] }> = {}

  surveyRows.forEach((s: any) => {
    const onTime    = s.additional_answers?.mentor_on_time
    const nextSteps = s.additional_answers?.next_steps
    const workAgain = s.additional_answers?.work_again
    const mentorName = s.student_bookings?.appointment_slots?.mentor_profiles?.full_name ?? 'Unknown'

    if (onTime    && mentorOnTimeMap[onTime]    !== undefined) mentorOnTimeMap[onTime]++
    if (nextSteps && nextStepsMap[nextSteps]     !== undefined) nextStepsMap[nextSteps]++
    if (workAgain && workAgainMap[workAgain]     !== undefined) workAgainMap[workAgain]++

    // Track issues per mentor
    if (onTime === 'No' || workAgain === 'No' || nextSteps === 'No') {
      if (!mentorIssuesMap[mentorName]) {
        mentorIssuesMap[mentorName] = { lateCount: 0, wouldNotWorkAgainCount: 0, noNextStepsCount: 0, details: [] }
      }
      if (onTime === 'No') mentorIssuesMap[mentorName].lateCount++
      if (workAgain === 'No') mentorIssuesMap[mentorName].wouldNotWorkAgainCount++
      if (nextSteps === 'No') mentorIssuesMap[mentorName].noNextStepsCount++
      mentorIssuesMap[mentorName].details.push({
        onTime: onTime === 'No',
        wouldNotWorkAgain: workAgain === 'No',
        noNextSteps: nextSteps === 'No',
      })
    }
  })

  const mentorIssues = Object.entries(mentorIssuesMap).map(([name, data]) => ({
    mentorName: name,
    lateCount: data.lateCount,
    wouldNotWorkAgainCount: data.wouldNotWorkAgainCount,
    noNextStepsCount: data.noNextStepsCount,
    totalIssues: data.lateCount + data.wouldNotWorkAgainCount + data.noNextStepsCount,
  })).sort((a, b) => b.totalIssues - a.totalIssues)

  return {
    avgRating,
    totalResponses: surveyRows.length,
    mentorOnTime: Object.entries(mentorOnTimeMap),
    nextSteps:    Object.entries(nextStepsMap),
    workAgain:    Object.entries(workAgainMap),
    howHeard:     surveyRows
      .map((s: any) => s.additional_answers?.how_heard)
      .filter((a: any) => a && a.trim().length > 0),
    mentorIssues,
  }
}

export async function GET(request: NextRequest) {
  const auth = await requireAdmin(request)
  if ('error' in auth) return auth.error

  const meetingType = request.nextUrl.searchParams.get('type')
   // 'virtual', 'in_person', or null for all

  // Which booking outcomes to include in demographics — checkboxes on the
  // admin UI, defaulting to upcoming + completed (students who actually
  // showed up, or still will).
  const demographicsCategoriesParam = request.nextUrl.searchParams.get('demographicsCategories')
  const demographicsCategories = demographicsCategoriesParam
    ? demographicsCategoriesParam.split(',')
    : ['upcoming', 'completed']

  const now = new Date()
  function categorizeBooking(booking: {
    cancelled_at: string | null
    meeting_type: string
    start_time: string | null
    survey_responses: any[] | null
  }) {
    if (booking.cancelled_at) return 'cancelled'
    const isNoShow = booking.survey_responses?.some((s: any) => s.additional_answers?.no_show === 'Yes')
    if (isNoShow) return 'no_show'
    const isConnectionIssueDidNotMeet = booking.survey_responses?.some((s: any) => s.additional_answers?.meet_issue === 'Yes - did not meet')
    if (isConnectionIssueDidNotMeet) return 'connection_issue'
    const isUpcoming = booking.meeting_type === 'virtual' && !!booking.start_time && new Date(booking.start_time) >= now
    if (isUpcoming) return 'upcoming'
    return 'completed'
  }

  // Total bookings
  let bookingsQuery = supabase
    .from('student_bookings')
    .select('*', { count: 'exact', head: true })

  if (meetingType) bookingsQuery = bookingsQuery.eq('meeting_type', meetingType)

  // Intake answers joined with student email for deduplication
 let intakeQuery = supabase
    .from('booking_question_answers')
    .select(`
      answer_text,
      intake_questions ( question_text, sort_order, question_key ),
      booking_id,
      student_bookings!booking_question_answers_booking_id_fkey (
        student_email, booked_at, cancelled_at, meeting_type,
        appointment_slots ( start_time ),
        survey_responses ( additional_answers )
      )
    `)

  if (meetingType) {
    intakeQuery = intakeQuery.eq('student_bookings.meeting_type', meetingType)
  }

  // Mentor activity
  let mentorActivityQuery = supabase
    .from('student_bookings')
    .select(`
      cancelled_at, meeting_type,
      appointment_slots ( start_time, mentor_profiles ( full_name ) ),
      survey_responses ( additional_answers )
    `)

  if (meetingType) mentorActivityQuery = mentorActivityQuery.eq('meeting_type', meetingType)

  // Student survey ratings
  let studentSurveysQuery = supabase
    .from('survey_responses')
    .select(`
      rating_overall, additional_answers,
      student_bookings (
        meeting_type,
        appointment_slots (
          mentor_profiles ( full_name )
        )
      )
    `)
    .eq('respondent_type', 'student')

  if (meetingType) studentSurveysQuery = studentSurveysQuery.eq('student_bookings.meeting_type', meetingType)

  // None of these queries depend on each other's results — fire them all
  // together instead of waiting for each one before starting the next.
  const [
    { count: totalBookings },
    { data: virtualData },
    { count: inPersonBookings },
    { count: activeBookings },
    { count: cancelledBookings },
    { count: totalSlots },
    { count: unbookedSlots },
    { data: helpedData },
    { data: noShowData },
    { data: intakeAnswers },
    { data: mentorActivity },
    { data: studentSurveys },
  ] = await Promise.all([
    bookingsQuery,
    // Virtual bookings (non-cancelled, non-no-show, non-connection-issue-did-not-meet)
    supabase
      .from('student_bookings')
      .select(`
        id,
        survey_responses ( additional_answers )
      `)
      .eq('meeting_type', 'virtual')
      .is('cancelled_at', null),
    supabase
      .from('student_bookings')
      .select('*', { count: 'exact', head: true })
      .eq('meeting_type', 'in_person')
      .is('cancelled_at', null),
    supabase
      .from('student_bookings')
      .select('*', { count: 'exact', head: true })
      .is('cancelled_at', null),
    supabase
      .from('student_bookings')
      .select('*', { count: 'exact', head: true })
      .not('cancelled_at', 'is', null),
    // Unused capacity - slots that were never booked or got cancelled and not rebooked
    supabase
      .from('appointment_slots')
      .select('*', { count: 'exact', head: true })
      .eq('is_cancelled', false),
    supabase
      .from('appointment_slots')
      .select('*', { count: 'exact', head: true })
      .eq('is_cancelled', false)
      .eq('is_booked', false)
      .lt('start_time', new Date().toISOString()),
    // Unique students helped - matches the Appointments tab's "isCompleted" definition:
    // not cancelled, not a no-show, not a connection-issue-did-not-meet, and (for virtual) not still upcoming
    supabase
      .from('student_bookings')
      .select(`
        student_email,
        meeting_type,
        booked_at,
        appointment_slots ( start_time ),
        survey_responses ( additional_answers )
      `)
      .is('cancelled_at', null),
    // No shows and meet issues from mentor surveys
    supabase
      .from('survey_responses')
      .select('additional_answers')
      .eq('respondent_type', 'mentor'),
    intakeQuery,
    mentorActivityQuery,
    studentSurveysQuery,
  ])

  const virtualBookings = (virtualData ?? []).filter(b =>
    !(b as any).survey_responses?.some((s: any) =>
      s.additional_answers?.no_show === 'Yes' ||
      s.additional_answers?.meet_issue === 'Yes - did not meet'
    )
  ).length

  // Scoped to the current term (Aug 20 onward) rather than all-time, so this
  // tracks the same window the fall survey send uses. In-person walk-ins
  // often have no appointment_slots row (slot_id is null until a mentor is
  // assigned), so fall back to booked_at — the actual walk-in date — rather
  // than excluding them outright.
  const termStart = FALL_SURVEY_DEFAULT_START
  const uniqueStudentsHelped = new Set(
    (helpedData ?? [])
      .filter((b: any) => {
        const effectiveDate = b.appointment_slots?.start_time ?? b.booked_at
        return effectiveDate >= termStart
      })
      .filter((b: any) => categorizeBooking({
        cancelled_at: null,
        meeting_type: b.meeting_type,
        start_time: b.appointment_slots?.start_time ?? null,
        survey_responses: b.survey_responses,
      }) === 'completed')
      .map((b: any) => b.student_email)
  ).size

  const noShows   = (noShowData ?? []).filter(r => r.additional_answers?.no_show === 'Yes').length
  const meetIssues = (noShowData ?? []).filter(r => (r.additional_answers?.meet_issue ?? '').startsWith('Yes')).length
  const meetIssuesDidNotMeet = (noShowData ?? []).filter(r => r.additional_answers?.meet_issue === 'Yes - did not meet').length
  const meetIssuesStillMet   = (noShowData ?? []).filter(r => r.additional_answers?.meet_issue === 'Yes - still met').length

  // Returning students only get re-asked a couple of intake questions
  // (help_with, private_counselor) — most demographic answers only exist on
  // their very first booking. So the category filter decides which STUDENTS
  // are in scope (via any one of their bookings matching), but once a
  // student is in scope we pull answers from all of their bookings, not
  // just the ones matching the filter — otherwise a returning student's
  // upcoming appointment would show no first-gen/ethnicity/etc. data at all.
  const eligibleEmails = new Set<string>()
  ;(intakeAnswers ?? []).forEach((a: any) => {
    if (meetingType && a.student_bookings?.meeting_type !== meetingType) return
    const category = categorizeBooking({
      cancelled_at:      a.student_bookings?.cancelled_at ?? null,
      meeting_type:      a.student_bookings?.meeting_type,
      start_time:        a.student_bookings?.appointment_slots?.start_time ?? null,
      survey_responses:  a.student_bookings?.survey_responses ?? null,
    })
    if (demographicsCategories.includes(category) && a.student_bookings?.student_email) {
      eligibleEmails.add(a.student_bookings.student_email)
    }
  })

  // Flatten with student email
  const answersWithEmail = (intakeAnswers ?? [])
    .filter((a: any) => !meetingType || a.student_bookings?.meeting_type === meetingType)
    .filter((a: any) => eligibleEmails.has(a.student_bookings?.student_email))
    .map((a: any) => ({
      answer_text:      a.answer_text,
      student_email:    a.student_bookings?.student_email,
      booked_at:        a.student_bookings?.booked_at,
      intake_questions: a.intake_questions,
    }))

// First gen (sort_order 15)
const firstGenEntries = countUnique(answersWithEmail, 'first_gen')

  const mentorMap: Record<string, number> = {}
  ;(mentorActivity ?? [])
    .filter((b: any) => demographicsCategories.includes(categorizeBooking({
      cancelled_at:      b.cancelled_at,
      meeting_type:      b.meeting_type,
      start_time:        b.appointment_slots?.start_time ?? null,
      survey_responses:  b.survey_responses,
    })))
    .forEach((b: any) => {
      const name = b.appointment_slots?.mentor_profiles?.full_name?.split(' ')[0]
      if (name) mentorMap[name] = (mentorMap[name] ?? 0) + 1
    })

  // The query-level filter on this nested field isn't reliable on its own
  // (same reason answersWithEmail re-filters intakeAnswers below) — always
  // pair it with an explicit JS-level filter.
  const filteredStudentSurveys = (studentSurveys ?? [])
    .filter((s: any) => !meetingType || s.student_bookings?.meeting_type === meetingType)
  const surveyStats = computeSurveyStats(filteredStudentSurveys)

 return NextResponse.json({
    bookings: {
      total:     totalBookings ?? 0,
      active:    activeBookings ?? 0,
      virtual:   virtualBookings,
      cancelled: cancelledBookings ?? 0,
      inPerson:  inPersonBookings ?? 0,
      noShows,
      meetIssues,
      meetIssuesDidNotMeet,
      meetIssuesStillMet,
      totalSlots:    totalSlots ?? 0,
      unbookedSlots: unbookedSlots ?? 0,
      uniqueStudentsHelped,
    },
    demographics: {
     firstGen:        firstGenEntries,
ethnicity:       countMultiselect(answersWithEmail, 'ethnicity'),
     ethnicityOther:  getOtherResponses(answersWithEmail, 'ethnicity'),
      helpWith:        countAllAnswers(answersWithEmail, 'help_with'),
      teachers:        countUnique(answersWithEmail, 'teacher'),
      privateCounselor: countUnique(answersWithEmail, 'private_counselor'),
      immigrants:      countUnique(answersWithEmail, 'immigrant_status'),
      lgbtq:           countUnique(answersWithEmail, 'lgbtq'),
    },
    mentorActivity: Object.entries(mentorMap).sort((a, b) => b[1] - a[1]),
    surveys: surveyStats,
  })
}