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
  const startDate = body.startDate ? `${body.startDate}T00:00:00-07:00` : '2026-08-20T00:00:00-07:00'
  // Default end is "now", not a fixed date — the program is still running,
  // so each run should cover everything completed up to whenever it's run.
  const endDate   = body.endDate   ? `${body.endDate}T23:59:59-08:00`   : new Date().toISOString()

  const { data: bookings, error } = await supabase
    .from('student_bookings')
    .select(`
      student_email, student_name, student_phone, sms_consent,
      appointment_slots ( start_time ),
      survey_responses ( respondent_type, additional_answers )
    `)
    .is('cancelled_at', null)

  if (error) return NextResponse.json({ error: error.message }, { status: 500 })

  // Two records are the same person if they share an email (always — one
  // email is one account) OR if they share a phone number AND a name (the
  // same person can show up with a different email, e.g. a school @ousd.org
  // address on one booking and a personal Gmail on another; phone number
  // alone is NOT enough — that would risk merging siblings who share a
  // family phone, so a phone match also requires the name to match).
  // Grouping by a single lookup key misses the case where the SAME email
  // has two different phone numbers on file (typo, a later booking with a
  // different number, etc.) — so this does a proper union-find over every
  // booking plus every past invite, merging on either signal transitively.
  const normalizePhone = (p: string | null) => (p ?? '').replace(/\D/g, '')
  const normalizeName  = (n: string) => n.trim().toLowerCase().replace(/\s+/g, ' ')

  const { data: alreadyInvited } = await supabase
    .from('fall_survey_invites')
    .select('student_email, student_name, student_phone')

  const inRange = (b: any) => {
    const slot = Array.isArray(b.appointment_slots) ? b.appointment_slots[0] : b.appointment_slots
    const start = slot?.start_time
    return !!start && start >= startDate && start <= endDate
  }

  // A mentor-reported no-show or "did not meet" connection issue means this
  // particular appointment never actually happened — doesn't make sense to
  // ask "how was your session" about it. Only matters if ALL of a student's
  // in-range appointments were like this; if even one actually happened,
  // they still get surveyed.
  const didNotMeet = (b: any) => (b.survey_responses ?? []).some((s: any) =>
    s.respondent_type === 'mentor' && (
      s.additional_answers?.no_show === 'Yes' ||
      s.additional_answers?.meet_issue === 'Yes - did not meet'
    )
  )

  type Node = { email: string; name: string; phone: string | null; canText: boolean; isPastInvite: boolean; didNotMeet: boolean }
  const nodes: Node[] = []

  for (const b of bookings ?? []) {
    if (!inRange(b)) continue
    const email = b.student_email?.trim().toLowerCase()
    if (!email) continue
    nodes.push({
      email,
      name:    b.student_name ?? '',
      phone:   b.student_phone || null,
      canText: !!b.student_phone && b.sms_consent === true,
      isPastInvite: false,
      didNotMeet: didNotMeet(b),
    })
  }
  for (const inv of alreadyInvited ?? []) {
    const email = inv.student_email?.trim().toLowerCase()
    if (!email) continue
    nodes.push({ email, name: inv.student_name ?? '', phone: inv.student_phone || null, canText: false, isPastInvite: true, didNotMeet: false })
  }

  const parent = nodes.map((_, i) => i)
  const find = (i: number): number => {
    while (parent[i] !== i) { parent[i] = parent[parent[i]]; i = parent[i] }
    return i
  }
  const union = (i: number, j: number) => {
    const ri = find(i), rj = find(j)
    if (ri !== rj) parent[ri] = rj
  }

  const byEmail = new Map<string, number[]>()
  const byPhoneName = new Map<string, number[]>()
  nodes.forEach((n, i) => {
    const emailList = byEmail.get(n.email) ?? []
    emailList.push(i)
    byEmail.set(n.email, emailList)

    const normPhone = normalizePhone(n.phone)
    if (normPhone) {
      const key = `${normPhone}|${normalizeName(n.name)}`
      const list = byPhoneName.get(key) ?? []
      list.push(i)
      byPhoneName.set(key, list)
    }
  })
  for (const list of byEmail.values())     for (let k = 1; k < list.length; k++) union(list[0], list[k])
  for (const list of byPhoneName.values()) for (let k = 1; k < list.length; k++) union(list[0], list[k])

  const components = new Map<number, number[]>()
  nodes.forEach((_, i) => {
    const root = find(i)
    const list = components.get(root) ?? []
    list.push(i)
    components.set(root, list)
  })

  const recipients: Recipient[] = []
  for (const idxs of components.values()) {
    const members = idxs.map(i => nodes[i])
    if (members.some(m => m.isPastInvite)) continue // already contacted

    const bookingMembers = members.filter(m => !m.isPastInvite)
    if (bookingMembers.length === 0) continue
    if (bookingMembers.every(m => m.didNotMeet)) continue // none of their sessions actually happened

    let email = bookingMembers[0].email
    for (const m of bookingMembers) {
      if (!email.endsWith('@gmail.com') && m.email.endsWith('@gmail.com')) email = m.email
    }
    const name = bookingMembers[0].name

    // If any of this person's bookings actually consented to texts, text the
    // phone number from THAT booking specifically — not just whichever phone
    // happens to come first, which could be a different, non-consenting
    // number (e.g. a typo on an earlier booking).
    const consentingMember = bookingMembers.find(m => m.canText)
    const phone   = consentingMember?.phone ?? bookingMembers.find(m => m.phone)?.phone ?? null
    const canText = !!consentingMember

    recipients.push({ email, name, phone, channel: canText ? 'sms' : 'email' })
  }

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
