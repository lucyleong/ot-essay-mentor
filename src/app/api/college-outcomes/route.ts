import { NextRequest, NextResponse } from 'next/server'
import { createClient } from '@supabase/supabase-js'

const supabase = createClient(
  process.env.NEXT_PUBLIC_SUPABASE_URL!,
  process.env.SUPABASE_SERVICE_ROLE_KEY!
)

export async function GET(request: NextRequest) {
  const email = request.nextUrl.searchParams.get('email')?.trim().toLowerCase()

  if (!email) {
    return NextResponse.json({ error: 'Missing email' }, { status: 400 })
  }

  const { data, error } = await supabase
    .from('college_outcomes')
    .select('id, school_name, decision, submitted_at')
    .eq('student_email', email)
    .order('submitted_at', { ascending: false })

  if (error) return NextResponse.json({ error: error.message }, { status: 500 })

  return NextResponse.json({ outcomes: data ?? [] })
}

export async function POST(request: NextRequest) {
  const body = await request.json()
  const email      = body.email?.trim().toLowerCase()
  const schoolName = body.schoolName?.trim()
  const decision   = body.decision

  if (!email || !schoolName || !decision) {
    return NextResponse.json({ error: 'Missing email, school name, or decision' }, { status: 400 })
  }

  if (!['accepted', 'rejected', 'waitlisted', 'enrolled'].includes(decision)) {
    return NextResponse.json({ error: 'Invalid decision' }, { status: 400 })
  }

  // A student can hear back more than once for the same school (e.g.
  // waitlisted, then later accepted off the waitlist) — treat a resubmit
  // for a school they've already logged as a correction, not a new entry.
  const { data: existing } = await supabase
    .from('college_outcomes')
    .select('id')
    .eq('student_email', email)
    .ilike('school_name', schoolName)
    .maybeSingle()

  const { error } = existing
    ? await supabase
        .from('college_outcomes')
        .update({ decision, submitted_at: new Date().toISOString() })
        .eq('id', existing.id)
    : await supabase
        .from('college_outcomes')
        .insert({ student_email: email, school_name: schoolName, decision })

  if (error) return NextResponse.json({ error: error.message }, { status: 500 })

  return NextResponse.json({ ok: true })
}
