import { NextRequest, NextResponse } from 'next/server'
import { createClient } from '@supabase/supabase-js'
import { assertGmail } from '@/lib/validators'
import { sendEmail } from '@/lib/email'
import { studentConfirmationEmail } from '@/lib/email-templates/student-confirmation'
import { format, parseISO, addDays, differenceInCalendarDays } from 'date-fns'
import { addStudentToCalendarEvent } from '@/lib/calendar'
import { sendSMS } from '@/lib/sms'
import { formatDatePST, formatTimePST } from '@/lib/utils'

export async function POST(request: NextRequest) {
  const supabase = createClient(
    process.env.NEXT_PUBLIC_SUPABASE_URL!,
    process.env.SUPABASE_SERVICE_ROLE_KEY!
  
  )
  const body = await request.json()
// Verify Turnstile token
  const turnstileRes = await fetch('https://challenges.cloudflare.com/turnstile/v0/siteverify', {
    method: 'POST',
    headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
    body: new URLSearchParams({
      secret:   process.env.TURNSTILE_SECRET_KEY!,
      response: body.turnstileToken ?? '',
    }),
  })
  const turnstileData = await turnstileRes.json()
  if (!turnstileData.success) {
    return NextResponse.json({ error: 'Security check failed. Please try again.' }, { status: 400 })
  }
  // Validate Gmail address
  try {
    assertGmail(body.studentEmail)
  } catch (err: any) {
    return NextResponse.json({ error: err.message }, { status: 422 })
  }

  // Require the AI statement to be signed
  if (!body.aiStatementSignature || !body.aiStatementSignature.trim()) {
    return NextResponse.json(
      { error: 'Please type your name to sign the AI statement.' },
      { status: 422 }
    )
  }

const { data: existingBookings } = await supabase
    .from('student_bookings')
    .select('id, appointment_slots(start_time, meeting_type, mentor_profiles(full_name)), survey_responses(additional_answers)')
    .eq('student_email', body.studentEmail.toLowerCase().trim())
    .is('cancelled_at', null)

  const existingBooking = (existingBookings ?? []).find((b: any) => {
    const slot = b.appointment_slots
    return slot && new Date(slot.start_time) > new Date()
  })

  const existingSlot = existingBooking?.appointment_slots as any

  if (existingBooking) {
    const slot        = existingBooking.appointment_slots as any
    const mentorName  = slot?.mentor_profiles?.full_name ?? 'your mentor'
   const apptDate = slot?.start_time ? formatDatePST(slot.start_time) : 'a future date'

    return NextResponse.json(
      {
        error: `You already have an upcoming appointment with ${mentorName} on ${apptDate}. One appointment per student at a time only. Please complete your current appointment before booking a new one.`,
      },
      { status: 409 }
    )
  }const { data: slot, error: slotError } = await supabase
    .from('appointment_slots')
    .select('id, is_booked, is_cancelled, mentor_id, start_time, end_time, meeting_type, google_meet_link, mentor_profiles(full_name, email)')
    .eq('id', body.slotId)
    .single()

  if (slotError || !slot) {
    return NextResponse.json(
      { error: 'Slot not found.' },
      { status: 404 }
    )
  }

  if (slot.is_booked || slot.is_cancelled) {
    return NextResponse.json(
      { error: 'Sorry, this slot was just booked by someone else. Please choose another time.' },
      { status: 409 }
    )
  }

  // Require a 5-day gap since the student's last virtual appointment they
  // actually kept — not cancelled, and not a later-reported no-show/connection
  // issue (mentors log those via a post-appointment survey, so cancelled_at
  // stays null on those bookings). Only applies when booking another virtual
  // slot — a future upcoming booking of any type is already blocked above,
  // so this only ever needs to look at past appointments.
  if (slot.meeting_type === 'virtual') {
    const pastVirtualBookings: any[] = (existingBookings ?? []).filter((b: any) => {
      const s = b.appointment_slots
      if (!s || s.meeting_type !== 'virtual' || new Date(s.start_time) > new Date()) return false
      const hadNoShowOrConnectionIssue = (b.survey_responses ?? []).some((sr: any) =>
        sr.additional_answers?.no_show === 'Yes' || sr.additional_answers?.meet_issue === 'Yes - did not meet'
      )
      return !hadNoShowOrConnectionIssue
    })

    if (pastVirtualBookings.length > 0) {
      const mostRecent = pastVirtualBookings.reduce((latest: any, b: any) =>
        new Date(b.appointment_slots.start_time) > new Date(latest.appointment_slots.start_time) ? b : latest
      )
      const daysSinceLastVirtual = differenceInCalendarDays(
        new Date(slot.start_time),
        new Date(mostRecent.appointment_slots.start_time)
      )

      if (daysSinceLastVirtual < 5) {
        const nextEligibleDate = formatDatePST(addDays(parseISO(mostRecent.appointment_slots.start_time), 5).toISOString())
        return NextResponse.json(
          {
            error: `Please choose a virtual appointment on or after ${nextEligibleDate} — your last one was ${formatDatePST(mostRecent.appointment_slots.start_time)}, and we ask for at least 5 days between virtual appointments to give you time to work on your essay.`,
          },
          { status: 409 }
        )
      }
    }
  }

  // Generate confirmation code
  const confirmationCode = Math.random()
    .toString(36)
    .substring(2, 8)
    .toUpperCase()

  // Create the booking
  const { data: booking, error: bookingError } = await supabase
    .from('student_bookings')
    .insert({
      slot_id:           body.slotId,
      student_name:      `${body.firstName} ${body.lastName}`,
      student_email:     body.studentEmail.toLowerCase().trim(),
      student_phone:     body.studentPhone,
      sms_consent:       !!body.smsConsent,
      confirmation_code: confirmationCode,
      ai_statement_signature: body.aiStatementSignature.trim(),
    })
    .select()
    .single()
if (bookingError) {
    console.error('Booking insert error:', bookingError)
    // Check for unique constraint violation (slot already booked)
    if (bookingError.code === '23505') {
      return NextResponse.json(
        { error: 'This slot was just booked by someone else. Please select a different time.' },
        { status: 409 }
      )
    }
    return NextResponse.json(
      { error: (bookingError as any).message },
      { status: 500 }
    )
  }
  // Mark the slot as booked
  const { error: markBookedError } = await supabase
    .from('appointment_slots')
    .update({ is_booked: true })
    .eq('id', body.slotId)

  if (markBookedError) {
    console.error('Failed to mark slot as booked:', markBookedError)
  }

// Check for this phone number appearing under a different email anywhere in
  // the system — not just upcoming bookings — and alert if found. This never
  // merges anything automatically (a shared family phone, e.g. siblings,
  // is common and legitimate); it only gives the admin a heads-up to review
  // and merge by hand if it turns out to be the same person.
  if (body.studentPhone) {
    try {
      const normalizePhone = (p: string) => p.replace(/\D/g, '')
      const newPhoneNormalized = normalizePhone(body.studentPhone)

      const { data: phoneMatches } = await supabase
        .from('student_bookings')
        .select('id, student_name, student_email, student_phone, appointment_slots(start_time)')
        .not('student_phone', 'is', null)
        .is('cancelled_at', null)
        .neq('id', booking.id)

      const samePhoneDifferentEmail = (phoneMatches ?? []).filter((b: any) =>
        normalizePhone(b.student_phone) === newPhoneNormalized &&
        b.student_email?.toLowerCase() !== body.studentEmail.toLowerCase().trim()
      )

      if (samePhoneDifferentEmail.length > 0) {
        const names = samePhoneDifferentEmail.map((b: any) => `${b.student_name} (${b.student_email})`).join(', ')
        await sendEmail({
          to: process.env.PROGRAM_ACCOUNT_EMAIL!,
          subject: `⚠️ Same phone number, different email — please review`,
          html: `
            <p>A student just booked an appointment using a phone number that's already on file under a different email.</p>
            <p><strong>New booking:</strong> ${body.firstName} ${body.lastName} (${body.studentEmail})</p>
            <p><strong>Same phone number also used by:</strong> ${names}</p>
            <p>This may be the same person using a different email, or a legitimate shared/family phone (e.g. siblings) — we never merge these automatically. Please review and merge by hand if it's the same person.</p>
          `,
          notificationType: 'duplicate_phone_alert',
          recipientType: 'mentor',
        })
      }
    } catch (phoneCheckErr) {
      console.error('Phone duplicate check failed:', phoneCheckErr)
    }
  }
  // Save intake question answers
  if (body.answers && body.answers.length > 0) {
    const answersToInsert = body.answers
      .filter((a: any) => a.answer && a.answer.toString().trim() !== '')
      .map((a: any) => ({
        booking_id:  booking.id,
        question_id: a.questionId,
        answer_text: Array.isArray(a.answer)
          ? a.answer.join(', ')
          : a.answer.toString(),
      }))

    if (answersToInsert.length > 0) {
      await supabase
        .from('booking_question_answers')
        .insert(answersToInsert)
    }
  }
// Add student to Google Calendar event
let meetLink = slot.google_meet_link

try {
  const calResult = await addStudentToCalendarEvent(booking.id)
  if (calResult.meetLink) {
    meetLink = calResult.meetLink
    await supabase
      .from('appointment_slots')
      .update({ google_meet_link: calResult.meetLink })
      .eq('id', body.slotId)
  }
} catch (calErr) {
  console.error('Calendar update failed:', calErr)
}

// Send SMS if student consented
  if (body.studentPhone && body.smsConsent) {
    try {
      const isReturningStudent = (existingBookings ?? []).length > 0
      const hoursUntil = (new Date(slot.start_time).getTime() - Date.now()) / 3600_000
      const isImminentBooking = hoursUntil >= 12 && hoursUntil <= 49

      if (isImminentBooking && isReturningStudent) {
        // Returning student booking within 12-49 hours — just send reminder, skip confirmed text
        const apptDate = formatDatePST(slot.start_time)
        const apptTime = formatTimePST(slot.start_time)
        await sendSMS({
          to:   body.studentPhone,
          body: `Hi, your appointment with the Oakland Tech College Mentor Program is coming up on ${apptDate} at ${apptTime}. Please press 1 to CONFIRM or 9 to CANCEL. Reply HELP for help or STOP to opt-out.`,
        })
        await supabase
          .from('student_bookings')
          .update({ sms_confirm_sent: true })
          .eq('id', booking.id)
      } else {
        // Send welcome or confirmed text
        await sendSMS({
          to:   body.studentPhone,
          body: isReturningStudent
            ? `Your appointment with the Oakland Tech College Mentor Program has been confirmed. Reply HELP for help or STOP to opt-out.`
            : `Welcome to the Oakland Tech College Mentor Program! You have opted-in to appointment reminders. Message frequency varies. Message and data rates may apply. Reply HELP for help or STOP to opt-out.`,
        })

        // If first-time student booking within 12-49 hours, also send immediate reminder
        if (!isReturningStudent && isImminentBooking) {
          const apptDate = formatDatePST(slot.start_time)
          const apptTime = formatTimePST(slot.start_time)
          await sendSMS({
            to:   body.studentPhone,
            body: `Hi, your appointment with the Oakland Tech College Mentor Program is coming up on ${apptDate} at ${apptTime}. Please press 1 to CONFIRM or 9 to CANCEL. Reply HELP for help or STOP to opt-out.`,
          })
          await supabase
            .from('student_bookings')
            .update({ sms_confirm_sent: true })
            .eq('id', booking.id)
        }
      }
    } catch (smsErr) {
      console.error('Booking SMS failed:', smsErr)
    }
  }

  // Send student confirmation email
  try {
    const { subject, html } = studentConfirmationEmail({
      cancelUrl: `${process.env.NEXT_PUBLIC_APP_URL}/book/${booking.id}/cancel`,
  studentName:      `${body.firstName} ${body.lastName}`,
mentorName: (slot.mentor_profiles as any).full_name.split(' ')[0],
  mentorDepartment: (slot.mentor_profiles as any).department ?? '',
  startTime:        slot.start_time,
  endTime:          slot.end_time,
  meetingType:      slot.meeting_type,
  meetLink:         meetLink,
  confirmationCode: booking.confirmation_code,
 essayUploadUrl :   `${process.env.NEXT_PUBLIC_APP_URL}/book/${booking.id}/essays`,
})

    await sendEmail({
      to:               body.studentEmail.toLowerCase().trim(),
      subject,
      html,
      bookingId:        booking.id,
      notificationType: 'booking_confirmation',
      recipientType:    'student',
    })
  } catch (emailErr) {
    console.error('Confirmation email failed:', emailErr)
    // Don't fail the booking if email fails
  }

  return NextResponse.json({
    success:          true,
    bookingId:        booking.id,
    confirmationCode: booking.confirmation_code,
    meetLink:         slot.google_meet_link,
  })
}