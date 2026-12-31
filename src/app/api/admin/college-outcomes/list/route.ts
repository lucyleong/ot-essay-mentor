import { NextRequest, NextResponse } from 'next/server'
import { createClient } from '@supabase/supabase-js'
import { requireAdmin } from '@/lib/admin-auth'

const supabase = createClient(
  process.env.NEXT_PUBLIC_SUPABASE_URL!,
  process.env.SUPABASE_SERVICE_ROLE_KEY!
)

export async function GET(request: NextRequest) {
  const auth = await requireAdmin(request)
  if ('error' in auth) return auth.error

  const { data: outcomes, error } = await supabase
    .from('college_outcomes')
    .select('id, student_email, school_name, decision, submitted_at')
    .order('submitted_at', { ascending: false })

  if (error) return NextResponse.json({ error: error.message }, { status: 500 })

  // college_outcomes doesn't store a name — look one up from each student's
  // most recent booking, same as fall_survey_responses does at submit time.
  const outcomeEmails = Array.from(new Set((outcomes ?? []).map((o: any) => o.student_email)))
  const nameByEmail = new Map<string, string>()
  if (outcomeEmails.length > 0) {
    const { data: namedBookings } = await supabase
      .from('student_bookings')
      .select('student_email, student_name, booked_at')
      .in('student_email', outcomeEmails)
      .order('booked_at', { ascending: false })
    for (const b of namedBookings ?? []) {
      if (!nameByEmail.has(b.student_email) && b.student_name) nameByEmail.set(b.student_email, b.student_name)
    }
  }

  const collegeOutcomes = (outcomes ?? []).map((o: any) => ({
    id: o.id,
    studentEmail: o.student_email,
    studentName: nameByEmail.get(o.student_email) ?? null,
    schoolName: o.school_name,
    decision: o.decision,
    submittedAt: o.submitted_at,
  })).sort((a, b) => (a.studentName ?? a.studentEmail).localeCompare(b.studentName ?? b.studentEmail))

  const decisionCountMap = new Map<string, number>()
  for (const o of collegeOutcomes) decisionCountMap.set(o.decision, (decisionCountMap.get(o.decision) ?? 0) + 1)
  const decisionCounts = Array.from(decisionCountMap.entries())

  // school_name is free text, so the same school can show up with different
  // casing/spacing ("Harvard" vs "harvard"). Group on a normalized key for
  // counting, but display whichever exact spelling was most common in that
  // group — never rewrite what a student actually typed in the list above.
  const normalizeSchool = (s: string) => s.trim().toLowerCase().replace(/\s+/g, ' ')
  const schoolGroups = new Map<string, Map<string, number>>() // normalized -> (original -> count)
  for (const o of collegeOutcomes) {
    const key = normalizeSchool(o.schoolName)
    const variants = schoolGroups.get(key) ?? new Map<string, number>()
    variants.set(o.schoolName, (variants.get(o.schoolName) ?? 0) + 1)
    schoolGroups.set(key, variants)
  }
  const schoolCounts = Array.from(schoolGroups.values()).map(variants => {
    const total = Array.from(variants.values()).reduce((a, b) => a + b, 0)
    const label = Array.from(variants.entries()).sort((a, b) => b[1] - a[1])[0][0]
    return [label, total] as [string, number]
  }).sort((a, b) => b[1] - a[1])

  return NextResponse.json({ collegeOutcomes, decisionCounts, schoolCounts })
}
