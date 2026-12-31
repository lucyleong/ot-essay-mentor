import { NextRequest, NextResponse } from 'next/server'
import { sendSMS } from '@/lib/sms'
import { sendEmail } from '@/lib/email'
import { fallSurveyEmail } from '@/lib/email-templates/fall-survey'

const SMS_BODY_TEMPLATE = (link: string) =>
  `Hi! This is a message from the Oakland Tech College Essay Mentors! We enjoyed spending time this fall working with you.\n\nNow we're hoping you'll spend 90 seconds telling us how it was for you. Fair, right? Here's the link.\n${link}`

// Sends the exact real fall-survey email/text to a handful of test contacts
// (e.g. yourself, a staff member) so you can see exactly what it looks like
// before the real send. Does NOT touch fall_survey_invites, so it has no
// effect on who the real send will later reach.
//
// Body: { "recipients": [{ "email": "you@gmail.com", "phone": "5105551234" }] }
// phone is optional — include it to also get a test text, omit for email only.
export async function POST(request: NextRequest) {
  const auth = request.headers.get('authorization')
  if (auth !== `Bearer ${process.env.INTERNAL_API_SECRET}`) {
    return NextResponse.json({ error: 'Unauthorized' }, { status: 401 })
  }

  const body = await request.json().catch(() => ({}))
  const recipients: { email: string; phone?: string }[] = body.recipients ?? []
  if (!Array.isArray(recipients) || recipients.length === 0) {
    return NextResponse.json({ error: 'Provide { recipients: [{ email, phone? }] }' }, { status: 400 })
  }

  const results: { email: string; email_sent: boolean; sms_sent: boolean; error?: string }[] = []

  for (const r of recipients) {
    const link = `${process.env.NEXT_PUBLIC_APP_URL}/fall-survey?email=${encodeURIComponent(r.email)}`
    let emailSent = false
    let smsSent = false
    let error: string | undefined

    try {
      const { subject, html } = fallSurveyEmail(link)
      await sendEmail({
        to: r.email,
        subject: `[TEST] ${subject}`,
        html,
        notificationType: 'fall_survey_invite',
        recipientType: 'student',
      })
      emailSent = true

      if (r.phone) {
        await sendSMS({ to: r.phone, body: `[TEST] ${SMS_BODY_TEMPLATE(link)}` })
        smsSent = true
      }
    } catch (err) {
      error = err instanceof Error ? err.message : String(err)
    }

    results.push({ email: r.email, email_sent: emailSent, sms_sent: smsSent, error })
  }

  return NextResponse.json({ results })
}
