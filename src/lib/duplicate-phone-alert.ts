import { SupabaseClient } from '@supabase/supabase-js'
import { sendEmail } from '@/lib/email'

function normalizePhone(p: string) {
  return p.replace(/\D/g, '')
}

// Checks whether this phone number is already on file under a different
// email anywhere in the system (any booking, past or future, virtual or
// in-person) and emails the admin a heads-up if so. Never merges or blocks
// anything automatically — a shared phone (e.g. siblings) can be entirely
// legitimate, so this is just a nudge for a human to review and merge by
// hand if it turns out to be the same person.
export async function alertIfDuplicatePhone({
  supabase,
  studentPhone,
  studentEmail,
  studentName,
  excludeBookingId,
}: {
  supabase: SupabaseClient
  studentPhone: string | null | undefined
  studentEmail: string
  studentName: string
  excludeBookingId: string
}) {
  if (!studentPhone) return

  try {
    const newPhoneNormalized = normalizePhone(studentPhone)

    const { data: phoneMatches } = await supabase
      .from('student_bookings')
      .select('id, student_name, student_email, student_phone')
      .not('student_phone', 'is', null)
      .is('cancelled_at', null)
      .neq('id', excludeBookingId)

    const samePhoneDifferentEmail = (phoneMatches ?? []).filter((b: any) =>
      normalizePhone(b.student_phone) === newPhoneNormalized &&
      b.student_email?.toLowerCase() !== studentEmail.toLowerCase().trim()
    )

    if (samePhoneDifferentEmail.length === 0) return

    const names = samePhoneDifferentEmail.map((b: any) => `${b.student_name} (${b.student_email})`).join(', ')
    await sendEmail({
      to: process.env.PROGRAM_ACCOUNT_EMAIL!,
      subject: `⚠️ Same phone number, different email — please review`,
      html: `
        <p>A student just booked an appointment using a phone number that's already on file under a different email.</p>
        <p><strong>New booking:</strong> ${studentName} (${studentEmail})</p>
        <p><strong>Same phone number also used by:</strong> ${names}</p>
        <p>This may be the same person using a different email, or a legitimate shared/family phone (e.g. siblings) — we never merge these automatically. Please review and merge by hand if it's the same person.</p>
      `,
      notificationType: 'duplicate_phone_alert',
      recipientType: 'mentor',
    })
  } catch (err) {
    console.error('Duplicate phone alert failed:', err)
  }
}
