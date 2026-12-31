import { NextRequest, NextResponse } from 'next/server'
import { createClient } from '@supabase/supabase-js'
import { requireAdmin } from '@/lib/admin-auth'
import { formatShortDateNumericPST, formatLocaleTimePST } from '@/lib/utils'

const supabase = createClient(
  process.env.NEXT_PUBLIC_SUPABASE_URL!,
  process.env.SUPABASE_SERVICE_ROLE_KEY!
)

export async function GET(request: NextRequest) {
  const auth = await requireAdmin(request)
  if ('error' in auth) return auth.error

  const { data: bookings } = await supabase
    .from('student_bookings')
    .select(`
     id, student_name, student_email, student_phone,
      confirmation_code, booked_at, cancelled_at, meeting_type,
      appointment_slots (
        start_time, end_time, meeting_type,
        mentor_profiles ( full_name )
      ),
      booking_question_answers (
        answer_text,
        intake_questions ( question_text, sort_order )
      )
    `)
    .order('booked_at', { ascending: false })

  const { data: surveys } = await supabase
    .from('survey_responses')
    .select('booking_id, respondent_type, rating_overall, additional_answers')

  const { data: aliases } = await supabase
    .from('student_email_aliases')
    .select('student_email, alias_email')

  if (!bookings) {
    return new NextResponse('No data', { status: 404 })
  }

  // Build a lookup of old/alias emails a student used to be on file under,
  // e.g. a school @ousd.org address consolidated onto their personal Gmail.
  const aliasesByEmail = new Map<string, string[]>()
  ;(aliases ?? []).forEach((a: any) => {
    const list = aliasesByEmail.get(a.student_email) ?? []
    list.push(a.alias_email)
    aliasesByEmail.set(a.student_email, list)
  })

  // Get all unique question texts sorted by sort_order
  const questionMap = new Map<number, string>()
  bookings.forEach((b: any) => {
    ;(b.booking_question_answers ?? []).forEach((a: any) => {
      const q = a.intake_questions
      if (q) questionMap.set(q.sort_order, q.question_text)
    })
  })
  const sortedQuestions = Array.from(questionMap.entries())
    .sort((a, b) => a[0] - b[0])

  // Build survey lookup by booking ID
  const surveyByBooking = new Map<string, any>()
  ;(surveys ?? []).forEach((s: any) => {
    if (!surveyByBooking.has(s.booking_id)) {
      surveyByBooking.set(s.booking_id, {})
    }
    const entry = surveyByBooking.get(s.booking_id)
    if (s.respondent_type === 'student') {
      entry.sessionEase = s.rating_overall
      entry.mentorOnTime = s.additional_answers?.mentor_on_time
      entry.nextSteps    = s.additional_answers?.next_steps
      entry.workAgain     = s.additional_answers?.work_again
      entry.howHeard      = s.additional_answers?.how_heard
    }
    if (s.respondent_type === 'mentor') {
      entry.noShow     = s.additional_answers?.no_show
      entry.meetIssue  = s.additional_answers?.meet_issue
    }
  })

  // Build CSV headers
  const headers = [
    'Student Name',
    'Email',
    'Previously Used Email(s)',
    'Phone',
    'Confirmation Code',
    'Booked At',
    'Cancelled',
    'Appointment Date',
    'Appointment Time',
    'Meeting Type',
    'Mentor',
    ...sortedQuestions.map(([, text]) => text),
    'Student: Ease of Connecting',
    'Student: Mentor On Time',
    'Student: Next Steps Given',
    'Student: Would Work Again',
    'Student: How Heard / Comments',
    'Mentor: No Show',
    'Mentor: Meet Issue',
  ]

  // Build CSV rows
  const rows = bookings.map((b: any) => {
    const slot   = b.appointment_slots
    const mentor = slot?.mentor_profiles

    // Build answer lookup for this booking
    const answerMap = new Map<number, string>()
    ;(b.booking_question_answers ?? []).forEach((a: any) => {
      if (a.intake_questions?.sort_order) {
        answerMap.set(a.intake_questions.sort_order, a.answer_text)
      }
    })

  const apptDate = slot?.start_time ? formatShortDateNumericPST(slot.start_time) : ''
    const apptTime = slot?.start_time ? formatLocaleTimePST(slot.start_time) : ''

    const survey = surveyByBooking.get(b.id) ?? {}

    return [
      b.student_name,
      b.student_email,
      (aliasesByEmail.get(b.student_email) ?? []).join('; '),
      b.student_phone ?? '',
      b.confirmation_code,
formatShortDateNumericPST(b.booked_at),
      b.cancelled_at ? 'Yes' : 'No',
      apptDate,
      apptTime,
slot?.meeting_type ?? b.meeting_type ?? '',
      mentor?.full_name ?? '',
      ...sortedQuestions.map(([order]) => answerMap.get(order) ?? ''),
      survey.sessionEase ?? '',
      survey.mentorOnTime ?? '',
      survey.nextSteps ?? '',
      survey.workAgain ?? '',
      survey.howHeard ?? '',
      survey.noShow ?? '',
      survey.meetIssue ?? '',
    ]
  })

  // Convert to CSV string
  const escape = (val: string) => `"${String(val ?? '').replace(/"/g, '""')}"`

  const csv = [
    headers.map(escape).join(','),
    ...rows.map(row => row.map(escape).join(',')),
  ].join('\n')

  return new NextResponse(csv, {
    headers: {
      'Content-Type':        'text/csv',
      'Content-Disposition': `attachment; filename="ot-essay-mentors-${new Date().toISOString().slice(0, 10)}.csv"`,
    },
  })
}