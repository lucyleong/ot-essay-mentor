import { NextRequest, NextResponse } from 'next/server'
import { createClient } from '@supabase/supabase-js'
import { requireAdmin } from '@/lib/admin-auth'

const supabase = createClient(
  process.env.NEXT_PUBLIC_SUPABASE_URL!,
  process.env.SUPABASE_SERVICE_ROLE_KEY!
)

const RATING_FIELDS = [
  { key: 'rating_ease',          label: 'It was easy to work with my mentor',             shortLabel: 'Easy to work with' },
  { key: 'rating_new_ideas',     label: 'My mentor gave me new ideas for my essays',       shortLabel: 'New ideas' },
  { key: 'rating_next_steps',    label: 'I knew what to do next after each session',       shortLabel: 'Knew next steps' },
  { key: 'rating_challenged',    label: 'My mentor challenged me to improve my writing',   shortLabel: 'Challenged me' },
  { key: 'rating_less_stressed', label: 'I felt less stressed about my essays',            shortLabel: 'Less stressed' },
  { key: 'rating_better_writer', label: 'I became a better writer',                        shortLabel: 'Better writer' },
  { key: 'rating_cares',         label: 'My mentor cared about my success',                shortLabel: 'Mentor cared' },
  { key: 'rating_recommend',     label: 'I would recommend this program to a friend',      shortLabel: 'Would recommend' },
] as const

export async function GET(request: NextRequest) {
  const auth = await requireAdmin(request)
  if ('error' in auth) return auth.error

  const [{ data: invites }, { data: responses, error }, { data: outcomes }] = await Promise.all([
    supabase.from('fall_survey_invites').select('student_email, responded_at'),
    supabase.from('fall_survey_responses').select('*'),
    supabase.from('college_outcomes').select('id, student_email, school_name, decision, submitted_at').order('submitted_at', { ascending: false }),
  ])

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

  // Sort by whatever timestamp column the table actually has, newest first —
  // don't assume the exact column name since this table was hand-created.
  const sortedResponses = [...(responses ?? [])].sort((a: any, b: any) => {
    const ta = a.created_at ?? a.submitted_at ?? ''
    const tb = b.created_at ?? b.submitted_at ?? ''
    return tb.localeCompare(ta)
  })

  const totalInvited   = invites?.length ?? 0
  const totalResponded = responses?.length ?? 0

  const ratingAverages = RATING_FIELDS.map(f => {
    const values = (responses ?? [])
      .map((r: any) => r[f.key])
      .filter((v: any): v is number => typeof v === 'number')
    const average = values.length > 0 ? values.reduce((a, b) => a + b, 0) / values.length : null
    return { key: f.key, label: f.label, shortLabel: f.shortLabel, average, count: values.length }
  })

  const onlyMentorHelped = {
    yes: (responses ?? []).filter((r: any) => r.only_mentor_helped === true).length,
    no:  (responses ?? []).filter((r: any) => r.only_mentor_helped === false).length,
  }

  // How many responses mention each mentor — a student who saw more than
  // one mentor counts toward each of them.
  const mentorCountMap = new Map<string, number>()
  ;(responses ?? []).forEach((r: any) => {
    ;(r.mentor_names ?? []).forEach((name: string) => {
      mentorCountMap.set(name, (mentorCountMap.get(name) ?? 0) + 1)
    })
  })
  const mentorCounts = Array.from(mentorCountMap.entries()).sort((a, b) => b[1] - a[1])

  return NextResponse.json({
    totalInvited,
    totalResponded,
    responseRate: totalInvited > 0 ? totalResponded / totalInvited : null,
    ratingAverages,
    onlyMentorHelped,
    mentorCounts,
    responses: sortedResponses,
    collegeOutcomes,
    decisionCounts,
    schoolCounts,
  })
}
