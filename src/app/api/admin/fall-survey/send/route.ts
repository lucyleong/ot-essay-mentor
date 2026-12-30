import { NextRequest, NextResponse } from 'next/server'
import { createClient } from '@supabase/supabase-js'
import { sendSMS } from '@/lib/sms'
import { sendEmail } from '@/lib/email'
import { fallSurveyEmail } from '@/lib/email-templates/fall-survey'

const supabase = createClient(
  process.env.NEXT_PUBLIC_SUPABASE_URL!,
  process.env.SUPABASE_SERVICE_ROLE_KEY!
)

const SMS_BODY_TEMPLATE = (link: string) =>
  `Hi! This is a message from the Oakland Tech College Essay Mentors! We enjoyed spending time this fall working with you.\n\nNow we're hoping you'll spend 90 seconds telling us how it was for you. Fair, right? Here's the link.\n${link}`

type Recipient = {
  email: string
  name: string
  phone: string | null
  channel: 'sms' | 'email'
}

// One-off, admin-triggered: reaches every student with a completed (not
// cancelled) virtual or in-person session in the given date range who
// hasn't already been sent this survey, with a link to /fall-survey —
// by text if they've consented to SMS, by email otherwise (everyone has
// an email on file; not everyone has consented to texts).
//
// Pass { "preview": true } to see who WOULD be contacted, and how, without
// sending anything — recommended before a real send, since this isn't
// reversible. Pass { "startDate": "YYYY-MM-DD", "endDate": "YYYY-MM-DD" } to
// override the default fall-term window below.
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

  if (error) return NextResponse.json({ error: error.message }, { status: 500 })

  // Identify by phone when we have one (the same student can have multiple
  // bookings under different emails — e.g. a personal Gmail on one, a
  // school @ousd.org address on another — and phone is the one thing
  // that's actually consistent per person); fall back to email for anyone
  // with no phone on file at all.
  const normalizePhone = (p: string | null) => (p ?? '').replace(/\D/g, '')
  const identityKey = (email: string, phone: string | null) => {
    const normalized = normalizePhone(phone)
    return normalized || email
  }

  const { data: alreadyInvited } = await supabase
    .from('fall_survey_invites')
    .select('student_email, student_phone')

  const invitedKeys = new Set(
    (alreadyInvited ?? []).map(r => identityKey(r.student_email, r.student_phone))
  )

  const inRange = (b: any) => {
    const slot = Array.isArray(b.appointment_slots) ? b.appointment_slots[0] : b.appointment_slots
    const start = slot?.start_time
    return !!start && start >= startDate && start <= endDate
  }

  type Group = { email: string; name: string; phone: string | null; canText: boolean }
  const byIdentity = new Map<string, Group>()

  for (const b of bookings ?? []) {
    if (!inRange(b)) continue
    const email = b.student_email?.trim().toLowerCase()
    if (!email) continue
    const phone = b.student_phone || null
    const key = identityKey(email, phone)
    if (invitedKeys.has(key)) continue

    const canText = !!phone && b.sms_consent === true
    const existing = byIdentity.get(key)

    if (!existing) {
      byIdentity.set(key, { email, name: b.student_name, phone, canText })
    } else {
      // Prefer a Gmail address for the link, and treat consent as true if
      // ANY of this person's bookings consented
      const preferThisEmail = !existing.email.endsWith('@gmail.com') && email.endsWith('@gmail.com')
      byIdentity.set(key, {
        email: preferThisEmail ? email : existing.email,
        name:  existing.name,
        phone: existing.phone ?? phone,
        canText: existing.canText || canText,
      })
    }
  }

  const recipients: Recipient[] = Array.from(byIdentity.values()).map(g => ({
    email: g.email,
    name: g.name,
    phone: g.phone,
    channel: g.canText ? 'sms' : 'email',
  }))

  if (preview) {
    const bySms = recipients.filter(r => r.channel === 'sms').length
    return NextResponse.json({ wouldSend: recipients.length, bySms, byEmail: recipients.length - bySms, recipients })
  }

  let sent = 0
  const failures: { email: string; error: string }[] = []

  for (const r of recipients) {
    const link = `${process.env.NEXT_PUBLIC_APP_URL}/fall-survey?email=${encodeURIComponent(r.email)}`
    try {
      if (r.channel === 'sms' && r.phone) {
        await sendSMS({ to: r.phone, body: SMS_BODY_TEMPLATE(link) })
      } else {
        const { subject, html } = fallSurveyEmail(link)
        await sendEmail({
          to: r.email,
          subject,
          html,
          notificationType: 'fall_survey_invite',
          recipientType: 'student',
        })
      }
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
