import { NextRequest, NextResponse } from 'next/server'
import { createClient } from '@supabase/supabase-js'
import { sendSMS } from '@/lib/sms'
import { sendEmail } from '@/lib/email'
import { collegeOutcomesEmail } from '@/lib/email-templates/college-outcomes'
import { FALL_SURVEY_DEFAULT_START, fallSurveyDefaultEnd } from '@/lib/fall-survey-window'
import { findFallTermRecipients } from '@/lib/fall-term-recipients'

const supabase = createClient(
  process.env.NEXT_PUBLIC_SUPABASE_URL!,
  process.env.SUPABASE_SERVICE_ROLE_KEY!
)

const SMS_BODY_TEMPLATE = (link: string) =>
  `Hi! This is a message from the Oakland Tech College Essay Mentors! We'd love to hear how your college applications worked out.\n\nPlease use this link to tell us which schools you've heard from and whether you were accepted, rejected, or waitlisted. We're rooting for you!\n${link}`

// Admin-triggered, meant to be run more than once over the admissions
// cycle (decisions trickle in through spring) — reaches every student
// eligible for the fall survey (same population, see
// findFallTermRecipients), with a link to /college-outcomes. Unlike the
// fall survey, this is NOT a one-time send: every run reaches the full
// eligible population again, since a student who had nothing to report in
// February may have decisions by April. /college-outcomes itself treats a
// resubmission for the same school as a correction, not a duplicate, so
// re-contacting someone who already reported some decisions is safe.
//
// Pass { "preview": true } to see who WOULD be contacted, and how, without
// sending anything. Pass { "startDate": "YYYY-MM-DD", "endDate": "YYYY-MM-DD" }
// to override the default fall-term window below.
export async function POST(request: NextRequest) {
  const auth = request.headers.get('authorization')
  if (auth !== `Bearer ${process.env.INTERNAL_API_SECRET}`) {
    return NextResponse.json({ error: 'Unauthorized' }, { status: 401 })
  }

  const body = await request.json().catch(() => ({}))
  const preview   = body.preview === true
  const startDate = body.startDate ? `${body.startDate}T00:00:00-07:00` : FALL_SURVEY_DEFAULT_START
  const endDate   = body.endDate   ? `${body.endDate}T23:59:59-08:00`   : fallSurveyDefaultEnd()

  const recipients = await findFallTermRecipients(supabase, { startDate, endDate })

  if (preview) {
    const bySms = recipients.filter(r => r.channel === 'sms').length
    return NextResponse.json({ wouldSend: recipients.length, bySms, byEmail: recipients.length - bySms, recipients })
  }

  let sent = 0
  const failures: { email: string; error: string }[] = []

  for (const r of recipients) {
    const link = `${process.env.NEXT_PUBLIC_APP_URL}/college-outcomes?email=${encodeURIComponent(r.email)}`
    try {
      if (r.channel === 'sms' && r.phone) {
        await sendSMS({ to: r.phone, body: SMS_BODY_TEMPLATE(link) })
      } else {
        const { subject, html } = collegeOutcomesEmail(link)
        await sendEmail({
          to: r.email,
          subject,
          html,
          notificationType: 'college_outcomes_invite',
          recipientType: 'student',
        })
      }
      sent++
    } catch (err) {
      failures.push({ email: r.email, error: err instanceof Error ? err.message : String(err) })
    }
  }

  return NextResponse.json({ sent, failures })
}
