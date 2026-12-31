'use client'
import { useEffect, useState, use, Suspense } from 'react'
import { createClient } from '@/lib/supabase-client'
import { useRouter, useSearchParams } from 'next/navigation'
import { format, parseISO } from 'date-fns'
import { formatShortDateWithYearPST } from '@/lib/utils'

type BookingWithAnswers = {
  id: string
  student_name: string
  student_email: string
  student_phone: string | null
  booked_at: string
  cancelled_at: string | null
  sms_consent: boolean
  sms_confirmed_at: string | null
  appointment_slots: {
    start_time: string
    end_time: string
    meeting_type: string
    google_meet_link: string | null
  }
  booking_question_answers: {
    answer_text: string
    intake_questions: {
      question_text: string
      sort_order: number
    }
  }[]
  survey_responses: {
    additional_answers: Record<string, string> | null
  }[]
  student_essays: {
    id: string
    essay_type: string
    google_doc_url: string | null
    file_name: string | null
    file_path: string | null
    note_to_mentor: string | null
    uploaded_at: string
    signed_url?: string | null
  }[]
}



const decisionLabels: Record<string, string> = { accepted: 'Accepted', rejected: 'Rejected', waitlisted: 'Waitlisted' }
const decisionColors: Record<string, { bg: string; color: string }> = {
  accepted:   { bg: '#E1F5EE', color: '#085041' },
  rejected:   { bg: '#FCEBEB', color: '#791F1F' },
  waitlisted: { bg: '#FAEEDA', color: '#854F0B' },
}

function shortenLabel(label: string) {
  // Only shorten labels that have standard parenthetical options (Yes/No/etc)
  // Don't shorten "Other" free-text answers
  if (label.toLowerCase().startsWith('other')) return label
  return label.split(' (')[0]
}

function StudentProfileContent({
  params,
}: {
  params: Promise<{ email: string }>
}) {
  const { email: emailParam } = use(params)
  const [bookings,  setBookings]  = useState<BookingWithAnswers[]>([])
  const [loading,   setLoading]   = useState(true)
  const [notes,     setNotes]     = useState<any[]>([])
  const [newNote,   setNewNote]   = useState('')
  const [isPrivate, setIsPrivate] = useState(false)
  const [saving,    setSaving]    = useState(false)
  const [mentorId,  setMentorId]  = useState<string | null>(null)
const [showAllEssays, setShowAllEssays] = useState(false)
  const router   = useRouter()
  const searchParams = useSearchParams()
  const supabase = createClient()
  const [copied, setCopied] = useState(false)
  const [isAdmin, setIsAdmin] = useState(false)
const email = decodeURIComponent(emailParam)
  // The URL may be an old/alias email that's since been merged onto a
  // canonical one (see student_email_aliases) — writes should always use
  // the canonical email so they land on the right profile.
  const [canonicalEmail, setCanonicalEmail] = useState(email)
  const [aliasEmails, setAliasEmails] = useState<string[]>([])
  const [collegeOutcomes, setCollegeOutcomes] = useState<{ id: string; school_name: string; decision: 'accepted' | 'rejected' | 'waitlisted'; submitted_at: string }[]>([])
  useEffect(() => {
    loadData()
  }, [])

  async function loadData() {
    const { data: { user } } = await supabase.auth.getUser()
    if (!user) { router.push('/login'); return }

   // Check if user is a mentor
    const { data: mentor } = await supabase
      .from('mentor_profiles')
      .select('id')
      .eq('auth_user_id', user.id)
      .maybeSingle()

    // Check if user is an admin
    const { data: { user: fullUser } } = await supabase.auth.getUser()
    const isAdmin = fullUser?.app_metadata?.role === 'admin'

    if (!mentor && !isAdmin) { router.push('/login'); return }
    if (mentor) setMentorId(mentor.id)
    setIsAdmin(isAdmin)

    // Get all bookings for this student
    const res = await fetch(`/api/mentor/students/${encodeURIComponent(email)}`)
    const data = await res.json()
    setBookings(data.bookings ?? [])
    setNotes(data.notes ?? [])
    setMentorId(data.mentorId)
    setCanonicalEmail(data.canonicalEmail ?? email)
    setAliasEmails(data.aliasEmails ?? [])
    setCollegeOutcomes(data.collegeOutcomes ?? [])
    setLoading(false)
  }

  async function saveNote() {
    if (!newNote.trim() || (!mentorId && !isAdmin)) return
    setSaving(true)

    const { data, error } = await supabase
      .from('mentor_student_notes')
      .insert({
        mentor_id:     mentorId,
        student_email: canonicalEmail,
        body:          newNote.trim(),
        is_private:    isPrivate,
      })
      .select('id, body, is_private, created_at, mentor_id, mentor_profiles(full_name)')
      .single()

    setSaving(false)

    if (error) {
      alert(`Failed to save note: ${error.message}`)
      return
    }

    if (data) {
      setNotes(prev => [data, ...prev])
      setNewNote('')
      setIsPrivate(false)
    }
  }

  async function deleteNote(noteId: string) {
    await supabase.from('mentor_student_notes').delete().eq('id', noteId)
    setNotes(prev => prev.filter(n => n.id !== noteId))
  }

 if (loading) return <p style={{ padding: '2rem', color: '#888780' }}>Loading...</p>

  const student      = bookings[0]
  const firstBooking = bookings[bookings.length - 1]

  const allEssays = bookings.flatMap(b => b.student_essays.map(e => ({ ...e, bookingDate: b.appointment_slots.start_time })))
    .sort((a, b) => new Date(b.uploaded_at).getTime() - new Date(a.uploaded_at).getTime())

  const now = new Date()
  const upcomingBookings = bookings.filter(b => !b.cancelled_at && b.appointment_slots?.start_time && new Date(b.appointment_slots.start_time) >= now)
  const pastBookings     = bookings.filter(b => b.cancelled_at || !b.appointment_slots?.start_time || new Date(b.appointment_slots.start_time) < now)
  // "Went on" = actually happened: not cancelled/walked out, and not a
  // no-show or connection issue where they never actually met.
  const attendedCount = pastBookings.filter(b =>
    !b.cancelled_at &&
    !b.survey_responses?.some((s: any) => s.additional_answers?.no_show === 'Yes') &&
    !b.survey_responses?.some((s: any) => s.additional_answers?.meet_issue === 'Yes - did not meet')
  ).length

  function renderBookingRow(booking: any, showConfirmation = false) {
    const helpWith = booking.booking_question_answers?.find((a: any) => a.intake_questions.question_text === 'I Want Help With')?.answer_text
    const privateCounselor = booking.booking_question_answers?.find((a: any) => a.intake_questions.question_text === 'I am also working with a private counselor hired by my family')?.answer_text
    const mentorName = booking.appointment_slots?.mentor_profiles?.full_name
    const isInPerson = !booking.appointment_slots || booking.meeting_type === 'in_person'
    const isNoShow = booking.survey_responses?.some((s: any) => s.additional_answers?.no_show === 'Yes')
    const meetIssueDidNotMeet = booking.survey_responses?.some((s: any) => s.additional_answers?.meet_issue === 'Yes - did not meet')
    const meetIssueStillMet = booking.survey_responses?.some((s: any) => s.additional_answers?.meet_issue === 'Yes - still met' || s.additional_answers?.meet_issue === 'Yes')

    return (
      <div key={booking.id} style={{ padding: '10px 0', borderBottom: '0.5px solid #e8e6de' }}>
        <p style={{ fontWeight: 500, fontSize: 14, margin: '0 0 2px', display: 'flex', alignItems: 'center', gap: 8, flexWrap: 'wrap' }}>
          {booking.appointment_slots?.start_time
            ? format(parseISO(booking.appointment_slots.start_time), 'MMMM d, yyyy')
            : format(parseISO(booking.booked_at), 'MMMM d, yyyy')}
          {booking.cancelled_at && (
            <span style={{ fontSize: 11, fontWeight: 500, padding: '1px 8px', borderRadius: 20, lineHeight: 1.6, background: '#FCEBEB', color: '#791F1F' }}>
              {isInPerson ? 'Walked out' : 'Canceled'} {format(parseISO(booking.cancelled_at), 'MMM d')}
            </span>
          )}
          {isNoShow && (
            <span style={{ fontSize: 12, fontWeight: 700, padding: '3px 10px', borderRadius: 20, lineHeight: 1.6, background: '#E24B4A', color: '#ffffff' }}>
              No-show
            </span>
          )}
          {meetIssueDidNotMeet && (
            <span style={{ fontSize: 12, fontWeight: 700, padding: '3px 10px', borderRadius: 20, lineHeight: 1.6, background: '#E24B4A', color: '#ffffff' }}>
              Connection issue - did not meet
            </span>
          )}
          {meetIssueStillMet && (
            <span style={{ fontSize: 12, fontWeight: 700, padding: '3px 10px', borderRadius: 20, lineHeight: 1.6, background: '#C9851A', color: '#ffffff' }}>
              Connection issue
            </span>
          )}
        </p>
        <p style={{ fontSize: 13, color: '#888780', margin: 0, display: 'flex', alignItems: 'center', gap: 8, flexWrap: 'wrap' }}>
          {mentorName ? `With ${mentorName} · ` : ''}
          {booking.appointment_slots?.start_time
            ? `${format(parseISO(booking.appointment_slots.start_time), 'h:mm a')} – ${format(parseISO(booking.appointment_slots.end_time), 'h:mm a')} · `
            : ''}
          {isInPerson ? 'In person (walk-in)' : 'Virtual'}
          {showConfirmation && !isInPerson && (
            <span style={{
              fontSize: 11, fontWeight: 500, padding: '1px 8px', borderRadius: 20, lineHeight: 1.6,
              background: !booking.sms_consent ? '#F1EFE8' : (booking.sms_confirmed_at ? '#E1F5EE' : '#FAEEDA'),
              color: !booking.sms_consent ? '#5F5E5A' : (booking.sms_confirmed_at ? '#085041' : '#854F0B'),
            }}>
              {!booking.sms_consent ? 'No SMS consent' : (booking.sms_confirmed_at ? 'Confirmed' : 'Not confirmed yet')}
            </span>
          )}
        </p>
        {(helpWith || privateCounselor) && (
          <p style={{ fontSize: 13, color: '#2C2C2A', margin: '6px 0 0' }}>
            {helpWith && `Help with: ${helpWith}`}
            {helpWith && privateCounselor && '  ·  '}
            {privateCounselor && `Private counselor: ${privateCounselor}`}
          </p>
        )}
      </div>
    )
  }

  return (
    <main style={{ maxWidth: 720, margin: '0 auto', padding: '2rem 1rem' }}>

      {/* Back button */}
  <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: 20 }}>
       <button
        onClick={() => router.push(isAdmin ? `/admin?panel=${searchParams.get('from') ?? 'bookings'}` : '/mentor/dashboard')}
          style={{ fontSize: 13, color: '#888780', background: 'none', border: 'none', cursor: 'pointer', padding: 0 }}
        >
          ← Back to dashboard
        </button>
        <button
       onClick={async () => {
            await navigator.clipboard.writeText(window.location.href)
            setCopied(true)
            setTimeout(() => setCopied(false), 2000)
          }}
        style={{ fontSize: 12, color: copied ? '#085041' : '#582C83', background: copied ? '#E1F5EE' : 'none', border: `0.5px solid ${copied ? '#5DCAA5' : '#C9C5F7'}`, borderRadius: 8, cursor: 'pointer', padding: '5px 12px', transition: 'all 0.2s' }}
        >
          {copied ? '✓ Copied!' : 'Copy profile link'}
        </button>
      </div>

      {/* Student header */}
      {student && (
        <div style={{ display: 'flex', alignItems: 'center', gap: 14, marginBottom: 24 }}>
          <div style={{
            width: 48, height: 48, borderRadius: '50%',
            background: '#E6F1FB', display: 'flex', alignItems: 'center',
            justifyContent: 'center', fontSize: 16, fontWeight: 500,
            color: '#0C447C', flexShrink: 0,
          }}>
            {student.student_name.split(' ').map(n => n[0]).join('').slice(0, 2)}
          </div>
          <div>
            <h1 style={{ fontSize: 20, fontWeight: 500, margin: '0 0 2px' }}>
              {student.student_name}
            </h1>
            <p style={{ fontSize: 13, color: '#888780', margin: 0 }}>
              {student.student_email}
              {student.student_phone ? ` · ${student.student_phone}` : ''}
            </p>
            {aliasEmails.length > 0 && (
              <p style={{ fontSize: 12, color: '#B4B2A9', margin: '2px 0 0' }}>
                Also used: {aliasEmails.join(', ')}
              </p>
            )}
          </div>
        </div>
      )}

      {collegeOutcomes.length > 0 && (
        <div style={{
          background: '#ffffff',
          border: '0.5px solid #e8e6de',
          borderRadius: 12,
          padding: '1.25rem',
          marginBottom: 16,
        }}>
          <h2 style={{ fontSize: 15, fontWeight: 500, margin: '0 0 12px' }}>College admissions decisions</h2>
          {collegeOutcomes.map(o => (
            <div key={o.id} style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', padding: '8px 0', borderBottom: '0.5px solid #e8e6de' }}>
              <p style={{ fontSize: 14, margin: 0 }}>{o.school_name}</p>
              <span style={{
                fontSize: 11, fontWeight: 500, padding: '2px 10px', borderRadius: 20,
                background: decisionColors[o.decision]?.bg ?? '#F1EFE8', color: decisionColors[o.decision]?.color ?? '#5F5E5A',
              }}>
                {decisionLabels[o.decision] ?? o.decision}
              </span>
            </div>
          ))}
        </div>
      )}

      {upcomingBookings.length > 0 && (
        <div style={{
          background: '#ffffff',
          border: '0.5px solid #e8e6de',
          borderRadius: 12,
          padding: '1.25rem',
          marginBottom: 16,
        }}>
          <h2 style={{ fontSize: 15, fontWeight: 500, margin: '0 0 4px' }}>Upcoming appointment</h2>
          {upcomingBookings.map(b => renderBookingRow(b, true))}
        </div>
      )}

      {/* Intake info - demographic questions only asked on first booking */}
      {firstBooking && firstBooking.booking_question_answers?.length > 0 && (
        <div style={{
          background: '#ffffff',
          border: '0.5px solid #e8e6de',
          borderRadius: 12,
          padding: '1.25rem',
          marginBottom: 16,
        }}>
          <h2 style={{ fontSize: 15, fontWeight: 500, margin: '0 0 12px' }}>Intake info</h2>
      {Object.values(
              [...firstBooking.booking_question_answers]
                .filter((a: any) => !['I Want Help With', 'I am also working with a private counselor hired by my family'].includes(a.intake_questions.question_text))
                .reduce((groups: any, a: any) => {
                  const key = a.intake_questions.question_text
                  if (!groups[key]) groups[key] = { question: a.intake_questions, answers: [] }
                  groups[key].answers.push(a.answer_text)
                  return groups
                }, {})
            )
              .sort((a: any, b: any) => a.question.sort_order - b.question.sort_order)
              .map((group: any, i: number) => (
              <div key={i} style={{
                display: 'flex', gap: 12,
                padding: '7px 0',
                borderBottom: '0.5px solid #e8e6de',
              }}>
                <p style={{ fontSize: 12, color: '#888780', margin: 0, width: 200, flexShrink: 0 }}>
                  {group.question.question_text}
                </p>
                <p style={{ fontSize: 13, color: '#2C2C2A', margin: 0 }}>
                  {group.answers.map((a: string) => shortenLabel(a)).join(', ')}
                </p>
              </div>
            ))}
        </div>
      )}

      {/* Essays - all sessions, most recent 3 shown, expandable */}
      {allEssays.length > 0 && (
        <div style={{
          background: '#ffffff',
          border: '0.5px solid #e8e6de',
          borderRadius: 12,
          padding: '1.25rem',
          marginBottom: 16,
        }}>
          <h2 style={{ fontSize: 15, fontWeight: 500, margin: '0 0 12px' }}>
            Essays shared ({allEssays.length})
          </h2>
          {(showAllEssays ? allEssays : allEssays.slice(0, 3)).map(essay => (
            <div key={essay.id} style={{
              display: 'flex', alignItems: 'center', gap: 10,
              padding: '8px 0', borderBottom: '0.5px solid #e8e6de',
            }}>
              <div style={{ flex: 1 }}>
                <p style={{ fontSize: 13, fontWeight: 500, margin: '0 0 2px' }}>
                  {essay.essay_type === 'google_doc' ? 'Google Doc' : essay.file_name}
                  <span style={{ fontSize: 11, color: '#888780', fontWeight: 400, marginLeft: 8 }}>
{formatShortDateWithYearPST(essay.uploaded_at)}
                  </span>
                </p>
                {essay.note_to_mentor && (
                  <p style={{ fontSize: 12, color: '#888780', fontStyle: 'italic', margin: '2px 0 0' }}>
                    "{essay.note_to_mentor}"
                  </p>
                )}
              </div>
              {(essay.essay_type === 'google_doc' ? essay.google_doc_url : essay.signed_url) && (
                <a
                  href={essay.essay_type === 'google_doc' ? essay.google_doc_url ?? '' : essay.signed_url ?? ''}
                  target="_blank"
                  rel="noopener noreferrer"
                  style={{ fontSize: 12, color: '#582C83', textDecoration: 'none' }}
                >
                  Open
                </a>
              )}
            </div>
          ))}
          {allEssays.length > 3 && (
            <button
              onClick={() => setShowAllEssays(!showAllEssays)}
              style={{ fontSize: 12, marginTop: 8 }}
            >
              {showAllEssays ? 'Show less' : `Show all ${allEssays.length} essays`}
            </button>
          )}
        </div>
      )}

    <div style={{
        background: '#ffffff',
        border: '0.5px solid #e8e6de',
        borderRadius: 12,
        padding: '1.25rem',
        marginBottom: 16,
      }}>
        <h2 style={{ fontSize: 15, fontWeight: 500, margin: '0 0 4px' }}>Appointment history ({attendedCount})</h2>
        {pastBookings.length > 0 ? (
          pastBookings.map(b => renderBookingRow(b))
        ) : (
          <p style={{ fontSize: 13, color: '#888780', margin: 0 }}>No prior appointments.</p>
        )}
      </div>

      {/* Notes section */}
      <div style={{
        background: '#ffffff',
        border: '0.5px solid #e8e6de',
        borderRadius: 12,
        padding: '1.25rem',
        marginTop: 8,
      }}>
        <h2 style={{ fontSize: 15, fontWeight: 500, margin: '0 0 4px' }}>Notes</h2>
        <p style={{ fontSize: 12, color: '#888780', margin: '0 0 16px' }}>
          Shared notes are visible to all mentors who have worked with this student.
          Private notes are only visible to you.
        </p>

        {/* Existing notes */}
        {notes.map(note => (
          <div key={note.id} style={{
            background: note.is_private ? '#FAEEDA' : '#f5f4f0',
            borderRadius: 8,
            padding: '10px 12px',
            marginBottom: 8,
            position: 'relative',
          }}>
            <p style={{ fontSize: 13, lineHeight: 1.6, margin: '0 0 6px' }}>{note.body}</p>
            <p style={{ fontSize: 11, color: '#888780', margin: 0 }}>
              {note.mentor_profiles?.full_name ?? (note.mentor_id ? 'Mentor' : 'Admin')} ·{' '}
              {format(parseISO(note.created_at), 'MMM d, yyyy')} ·{' '}
              {note.is_private ? '🔒 Private' : 'Shared'}
            </p>
            {note.mentor_id === mentorId && (
              <button
                onClick={() => deleteNote(note.id)}
                style={{
                  position: 'absolute', top: 10, right: 10,
                  background: 'none', border: 'none', cursor: 'pointer',
                  color: '#888780', fontSize: 12, padding: 0,
                }}
              >
                Delete
              </button>
            )}
          </div>
        ))}

        {/* Add note */}
        <div style={{ marginTop: 12 }}>
          <div style={{ fontSize: 12, fontWeight: 500, color: '#5F5E5A', marginBottom: 4 }}>
            Add a note
          </div>
          <textarea
            value={newNote}
            onChange={e => setNewNote(e.target.value)}
            rows={3}
            placeholder="Add a note about this student..."
            style={{ width: '100%', boxSizing: 'border-box', resize: 'vertical', marginBottom: 8 }}
          />
          <div style={{ display: 'flex', gap: 8, alignItems: 'center' }}>
           <button
              onClick={saveNote}
              disabled={saving || !newNote.trim()}
              style={{
                fontSize: 12,
                background: newNote.trim() ? '#582C83' : undefined,
                color: newNote.trim() ? '#ffffff' : undefined,
                border: newNote.trim() ? 'none' : undefined,
              }}
            >
              {saving ? 'Saving...' : 'Save note'}
            </button>
            <label style={{ display: 'flex', alignItems: 'center', gap: 6, fontSize: 12, color: '#5F5E5A', cursor: 'pointer' }}>
              <input
                type="checkbox"
                checked={isPrivate}
                onChange={e => setIsPrivate(e.target.checked)}
                style={{ width: 'auto' }}
              />
              Make this note private
            </label>
          </div>
        </div>
      </div>

    </main>
  )
}

export default function StudentProfilePage({
  params,
}: {
  params: Promise<{ email: string }>
}) {
  return (
    <Suspense>
      <StudentProfileContent params={params} />
    </Suspense>
  )
}