import { NextRequest, NextResponse } from 'next/server'
import { createClient } from '@supabase/supabase-js'
import { sendSMS } from '@/lib/sms'
import { sendEmail } from '@/lib/email'
import { fallSurveyEmail } from '@/lib/email-templates/fall-survey'
import { FALL_SURVEY_DEFAULT_START, fallSurveyDefaultEnd } from '@/lib/fall-survey-window'
import { findFallTermRecipients } from '@/lib/fall-term-recipients'

const supabase = createClient(
  process.env.NEXT_PUBLIC_SUPABASE_URL!,
  process.env.SUPABASE_SERVICE_ROLE_KEY!
)

const SMS_BODY_TEMPLATE = (link: string) =>
  `Hi! This is a message from the Oakland Tech College Essay Mentors! We enjoyed spending time this fall working with you.\n\nNow we're hoping you'll spend 90 seconds telling us how it was for you. Fair, right? Here's the link.\n${link}`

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
  const startDate = body.startDate ? `${body.startDate}T00:00:00-07:00` : FALL_SURVEY_DEFAULT_START
  const endDate   = body.endDate   ? `${body.endDate}T23:59:59-08:00`   : fallSurveyDefaultEnd()

  const recipients = await findFallTermRecipients(supabase, { startDate, endDate, pastInviteTable: 'fall_survey_invites' })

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
