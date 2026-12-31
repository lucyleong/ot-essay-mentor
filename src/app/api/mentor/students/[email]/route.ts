import { NextRequest, NextResponse } from 'next/server'
import { createServerSupabaseClient } from '@/lib/supabase-server'
import { createClient } from '@supabase/supabase-js'

const serviceSupabase = createClient(
  process.env.NEXT_PUBLIC_SUPABASE_URL!,
  process.env.SUPABASE_SERVICE_ROLE_KEY!
)

export async function GET(
  request: NextRequest,
  context: { params: Promise<{ email: string }> }
) {
  const supabase = await createServerSupabaseClient()
  const { email } = await context.params
  let studentEmail = decodeURIComponent(email).toLowerCase().trim()

  // If this is a known old/alias email (merged into a canonical one, e.g.
  // a school @ousd.org address consolidated onto a personal Gmail), look
  // up the canonical one transparently so an old link or search still
  // lands on the right profile.
  const { data: aliasMatch } = await serviceSupabase
    .from('student_email_aliases')
    .select('student_email')
    .eq('alias_email', studentEmail)
    .maybeSingle()

  if (aliasMatch) studentEmail = aliasMatch.student_email

  const { data: { user } } = await supabase.auth.getUser()
  if (!user) return NextResponse.json({ error: 'Unauthorized' }, { status: 401 })

  const { data: mentor } = await supabase
    .from('mentor_profiles')
    .select('id')
    .eq('auth_user_id', user.id)
    .maybeSingle()

 const isAdmin = user.app_metadata?.role === 'admin'

  if (!mentor && !isAdmin) return NextResponse.json({ error: 'No mentor profile' }, { status: 401 })

  // Build bookings query — admins see all, mentors only see their own students
  let bookingsQuery = serviceSupabase
    .from('student_bookings')
    .select(`
    id, student_name, student_email, student_phone,
      booked_at, confirmation_code, meeting_type, cancelled_at,
      sms_consent, sms_confirmed_at,
      appointment_slots (
        start_time, end_time, meeting_type, google_meet_link,
        mentor_profiles ( full_name )
      ),
      booking_question_answers (
        answer_text,
        intake_questions ( question_text, sort_order )
      ),
      survey_responses (
        additional_answers
      ),
      student_essays (
        id, essay_type, google_doc_url, file_name, file_path,
        note_to_mentor, uploaded_at
      )
    `)
    .eq('student_email', studentEmail)
    .order('booked_at', { ascending: false })

  const { data: bookings, error: bookingsError } = await bookingsQuery

  // Notes — admins see all, mentors only see non-private notes from others + all their own
  let notesQuery = serviceSupabase
    .from('mentor_student_notes')
    .select('id, body, is_private, created_at, mentor_id, mentor_profiles(full_name)')
    .eq('student_email', studentEmail)
    .order('created_at', { ascending: false })

  if (!isAdmin && mentor) {
    notesQuery = notesQuery.or(`is_private.eq.false,mentor_id.eq.${mentor.id}`)
  }

  const { data: notes } = await notesQuery

  // Other emails this same student has used in the past, if any were
  // merged onto this one (see student_email_aliases)
  const { data: aliases } = await serviceSupabase
    .from('student_email_aliases')
    .select('alias_email')
    .eq('student_email', studentEmail)

  const { data: collegeOutcomes } = await serviceSupabase
    .from('college_outcomes')
    .select('id, school_name, decision, submitted_at')
    .eq('student_email', studentEmail)
    .order('submitted_at', { ascending: false })

  // Generate signed URLs for file uploads
  const bookingsWithUrls = await Promise.all((bookings ?? []).map(async (booking: any) => {
    const essaysWithUrls = await Promise.all((booking.student_essays ?? []).map(async (essay: any) => {
      if (essay.essay_type === 'file_upload' && essay.file_path) {
        const { data: signed } = await serviceSupabase.storage
          .from('essays')
          .createSignedUrl(essay.file_path, 60 * 60)
        return { ...essay, signed_url: signed?.signedUrl ?? null }
      }
      return essay
    }))
    return { ...booking, student_essays: essaysWithUrls }
  }))


  return NextResponse.json({
    bookings: bookingsWithUrls,
    notes:    notes ?? [],
    mentorId: mentor?.id ?? null,
    canonicalEmail: studentEmail,
    aliasEmails: (aliases ?? []).map(a => a.alias_email),
    collegeOutcomes: collegeOutcomes ?? [],
  })
}