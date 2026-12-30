import { NextRequest, NextResponse } from 'next/server'
import { createClient } from '@supabase/supabase-js'
import { sendSMS } from '@/lib/sms'

const supabase = createClient(
  process.env.NEXT_PUBLIC_SUPABASE_URL!,
  process.env.SUPABASE_SERVICE_ROLE_KEY!
)

const SMS_BODY_TEMPLATE = (link: string) =>
  `Hi! This is a message from the Oakland Tech College Essay Mentors! We enjoyed spending time this fall working with you.\n\nNow we're hoping you'll spend 90 seconds telling us how it was for you. Fair, right? Here's the link.\n${link}`

// One-off, admin-triggered: texts every student with a completed (not
// cancelled) virtual or in-person session in the given date range who
// hasn't already been sent this survey, with a link to /fall-survey.
//
// Pass { "preview": true } to see who WOULD be texted without sending
// anything — recommended before a real send, since this isn't reversible.
// Pass { "startDate": "YYYY-MM-DD", "endDate": "YYYY-MM-DD" } to override
// the default fall-term window below.
export async function POST(request: NextRequest) {
  const auth = request.headers.get('authorization')
  if (auth !== `Bearer ${process.env.INTERNAL_API_SECRET}`) {
    return NextResponse.json({ error: 'Unauthorized' }, { status: 401 })
  }

  const body = await request.json().catch(() => ({}))
  const preview   = body.preview === true
  const startDate = body.startDate ? `${body.startDate}T00:00:00-07:00` : '2026-09-01T00:00:00-07:00'
  const endDate   = body.endDate   ? `${body.endDate}T23:59:59-08:00`   : '2026-12-19T23:59:59-08:00'

  const { data: bookings, error } = await supabase
    .from('student_bookings')
    .select(`
      student_email, student_name, student_phone, sms_consent,
      appointment_slots ( start_time )
    `)
    .is('cancelled_at', null)
    .eq('sms_consent', true)
    .not('student_phone', 'is', null)

  if (error) return NextResponse.json({ error: error.message }, { status: 500 })

  // Dedupe by phone, not email — the same student can have multiple
  // bookings under different emails (e.g. a personal Gmail on one booking,
  // a school @ousd.org address on another), which would otherwise double-
  // text the same phone number.
  const normalizePhone = (p: string | null) => (p ?? '').replace(/\D/g, '')

  const { data: alreadyInvited } = await supabase
    .from('fall_survey_invites')
    .select('student_phone')

  const invitedPhones = new Set((alreadyInvited ?? []).map(r => normalizePhone(r.student_phone)))

  const inRange = (b: any) => {
    const slot = Array.isArray(b.appointment_slots) ? b.appointment_slots[0] : b.appointment_slots
    const start = slot?.start_time
    return !!start && start >= startDate && start <= endDate
  }

  const byPhone = new Map<string, { email: string; name: string; phone: string }>()

  for (const b of bookings ?? []) {
    if (!inRange(b)) continue
    const email = b.student_email?.trim().toLowerCase()
    const phone = normalizePhone(b.student_phone)
    if (!email || !phone || invitedPhones.has(phone)) continue

    const existing = byPhone.get(phone)
    if (!existing) {
      byPhone.set(phone, { email, name: b.student_name, phone: b.student_phone })
    } else if (!existing.email.endsWith('@gmail.com') && email.endsWith('@gmail.com')) {
      // Prefer a personal Gmail address over a school one for the survey link
      byPhone.set(phone, { email, name: b.student_name, phone: b.student_phone })
    }
  }

  const recipients = Array.from(byPhone.values())

  if (preview) {
    return NextResponse.json({ wouldSend: recipients.length, recipients })
  }

  let sent = 0
  const failures: { email: string; error: string }[] = []

  for (const r of recipients) {
    const link = `${process.env.NEXT_PUBLIC_APP_URL}/fall-survey?email=${encodeURIComponent(r.email)}`
    try {
      await sendSMS({ to: r.phone, body: SMS_BODY_TEMPLATE(link) })
      await supabase.from('fall_survey_invites').insert({
        student_email: r.email,
        student_name:  r.name,
        student_phone: r.phone,
      })
      sent++
    } catch (err) {
      failures.push({ email: r.email, error: err instanceof Error ? err.message : String(err) })
    }
  }

  return NextResponse.json({ sent, failures })
}
