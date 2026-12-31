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

  const [{ data: invites }, { data: responses, error }] = await Promise.all([
    supabase.from('fall_survey_invites').select('student_email, responded_at'),
    supabase.from('fall_survey_responses').select('*'),
  ])

  if (error) return NextResponse.json({ error: error.message }, { status: 500 })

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
  })
}
