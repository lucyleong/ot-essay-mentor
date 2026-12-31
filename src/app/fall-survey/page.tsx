'use client'
import { useEffect, useState, Suspense } from 'react'
import { useSearchParams } from 'next/navigation'

type Ratings = {
  ease: number | null
  newIdeas: number | null
  nextSteps: number | null
  challenged: number | null
  lessStressed: number | null
  betterWriter: number | null
  cares: number | null
  recommend: number | null
}

const emptyRatings: Ratings = {
  ease: null, newIdeas: null, nextSteps: null, challenged: null,
  lessStressed: null, betterWriter: null, cares: null, recommend: null,
}

const ratingQuestions: { key: keyof Ratings; text: string }[] = [
  { key: 'ease',         text: 'It was easy for me to get an appointment.' },
  { key: 'newIdeas',     text: 'My mentor helped me come up with new ideas.' },
  { key: 'nextSteps',    text: 'My mentor gave me clear next steps.' },
  { key: 'challenged',   text: 'My mentor challenged me to make my essays better.' },
  { key: 'lessStressed', text: 'Working with a mentor helped me feel less stressed about my applications.' },
  { key: 'betterWriter', text: 'My mentor helped me become a better writer.' },
  { key: 'cares',        text: 'My mentor cares about my stories.' },
  { key: 'recommend',    text: 'I would recommend this service to a Tech Junior.' },
]

function PageHeader() {
  return (
    <div style={{ background: '#582C83', marginBottom: 32 }}>
      <div style={{ maxWidth: 560, margin: '0 auto', padding: '20px 1rem', display: 'flex', alignItems: 'center', gap: 12 }}>
        <img src="/bulldog.png" alt="Oakland Tech Bulldog" style={{ width: 50, height: 50, objectFit: 'contain', flexShrink: 0 }} />
        <div style={{ flex: 1, minWidth: 0 }}>
          <p style={{ color: '#EEEDFE', fontSize: 11, fontWeight: 500, letterSpacing: '.06em', textTransform: 'uppercase', margin: '0 0 2px' }}>Oakland Tech</p>
          <h1 style={{ color: '#ffffff', fontSize: 18, fontWeight: 500, margin: 0, whiteSpace: 'nowrap', overflow: 'hidden', textOverflow: 'ellipsis' }}>College Essay Mentor Program</h1>
        </div>
      </div>
    </div>
  )
}

function RatingRow({ text, value, onChange }: { text: string; value: number | null; onChange: (v: number) => void }) {
  return (
    <div style={{ marginBottom: 16 }}>
      <p style={{ fontSize: 14, margin: '0 0 8px' }}>{text}</p>
      <div style={{ display: 'flex', gap: 8 }}>
        {[1, 2, 3, 4, 5].map(n => (
          <button
            key={n}
            onClick={() => onChange(n)}
            style={{
              flex: 1, height: 40, borderRadius: 8, fontSize: 14,
              fontWeight: value === n ? 600 : 400,
              background: value === n ? '#582C83' : '#ffffff',
              color:      value === n ? '#ffffff' : '#2C2C2A',
              border:     `0.5px solid ${value === n ? '#582C83' : '#D3D1C7'}`,
              cursor: 'pointer',
            }}
          >
            {n}
          </button>
        ))}
      </div>
    </div>
  )
}

function FallSurveyForm() {
  const searchParams = useSearchParams()
  const email = (searchParams.get('email') ?? '').trim().toLowerCase()

  const [loading, setLoading] = useState(true)
  const [mentorNames, setMentorNames] = useState<string[]>([])
  const [submitted, setSubmitted] = useState(false)
  const [submitting, setSubmitting] = useState(false)
  const [error, setError] = useState('')

  const [selectedMentors, setSelectedMentors] = useState<string[]>([])
  const [otherChecked, setOtherChecked] = useState(false)
  const [otherMentorName, setOtherMentorName] = useState('')
  const [onlyMentorHelped, setOnlyMentorHelped] = useState<boolean | null>(null)
  const [ratings, setRatings] = useState<Ratings>(emptyRatings)
  const [additionalComments, setAdditionalComments] = useState('')
  const [isAnonymousToMentor, setIsAnonymousToMentor] = useState(false)

  useEffect(() => {
    if (!email) { setLoading(false); return }
    fetch(`/api/fall-survey?email=${encodeURIComponent(email)}`)
      .then(r => r.json())
      .then(data => {
        setMentorNames(data.mentorNames ?? [])
        // We already know which mentors this student worked with from their
        // bookings, so pre-check those boxes — they can still uncheck one
        // if it's wrong, but shouldn't have to re-select what we already know.
        setSelectedMentors(data.mentorNames ?? [])
        if (data.alreadySubmitted) setSubmitted(true)
        setLoading(false)
      })
  }, [email])

  function toggleMentor(name: string) {
    setSelectedMentors(prev => prev.includes(name) ? prev.filter(n => n !== name) : [...prev, name])
  }

  const allRatingsAnswered = ratingQuestions.every(q => ratings[q.key] !== null)
  const hasOther = otherChecked && otherMentorName.trim().length > 0
  const canSubmit = (selectedMentors.length > 0 || hasOther) && onlyMentorHelped !== null && allRatingsAnswered

  async function handleSubmit() {
    if (!canSubmit) {
      setError('Please answer all questions before submitting.')
      return
    }
    setSubmitting(true)
    setError('')

    const res = await fetch('/api/fall-survey', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        email,
        mentorNames: hasOther ? [...selectedMentors, otherMentorName.trim()] : selectedMentors,
        onlyMentorHelped,
        ratings,
        additionalComments,
        isAnonymousToMentor,
      }),
    })

    setSubmitting(false)

    if (res.ok) {
      setSubmitted(true)
    } else {
      setError('Something went wrong. Please try again.')
    }
  }

  if (!email) {
    return (
      <main style={{ background: '#f5f4f0', minHeight: '100vh' }}>
        <PageHeader />
        <div style={{ maxWidth: 500, margin: '0 auto', padding: '1rem 1rem 3rem', textAlign: 'center' }}>
          <p style={{ color: '#888780' }}>This link is missing some information. Please use the link from the text message we sent you.</p>
        </div>
      </main>
    )
  }

  if (loading) {
    return (
      <main style={{ background: '#f5f4f0', minHeight: '100vh' }}>
        <PageHeader />
        <p style={{ textAlign: 'center', color: '#888780' }}>Loading...</p>
      </main>
    )
  }

  if (submitted) {
    return (
      <main style={{ background: '#f5f4f0', minHeight: '100vh' }}>
        <PageHeader />
        <div style={{ maxWidth: 500, margin: '0 auto', padding: '1rem 1rem 3rem', textAlign: 'center' }}>
          <div style={{ background: '#E1F5EE', border: '0.5px solid #5DCAA5', borderRadius: 12, padding: '2rem' }}>
            <p style={{ fontSize: 20, fontWeight: 500, color: '#085041', margin: '0 0 8px' }}>
              Thanks for telling us about your experience!
            </p>
            <p style={{ fontSize: 14, color: '#0F6E56', margin: '0 0 16px' }}>
              We would love to hear how your college applications worked out! Please use this link to tell us
              which schools you've heard from and whether you were accepted, rejected or wait listed. We're rooting for you!
            </p>
            <a
              href={`/college-outcomes?email=${encodeURIComponent(email)}`}
              style={{
                display: 'inline-block', fontSize: 14, fontWeight: 500,
                background: '#582C83', color: '#ffffff', textDecoration: 'none',
                padding: '10px 20px', borderRadius: 8,
              }}
            >
              Tell us how it went →
            </a>
          </div>
        </div>
      </main>
    )
  }

  return (
    <main style={{ background: '#f5f4f0', minHeight: '100vh' }}>
      <PageHeader />
      <div style={{ maxWidth: 500, margin: '0 auto', padding: '0 1rem 2rem' }}>
      <h1 style={{ fontSize: 20, fontWeight: 500, margin: '0 0 4px' }}>
        Oakland Tech College Essay Mentors: Fall 2026 Survey
      </h1>
      <p style={{ fontSize: 14, color: '#5F5E5A', margin: '0 0 24px' }}>
        Thanks for taking a minute to tell us about your experience working with us! We loved working with you!
      </p>

      {error && (
        <div style={{ background: '#FCEBEB', border: '0.5px solid #F09595', borderRadius: 8, padding: '10px 14px', marginBottom: 16, fontSize: 13, color: '#791F1F' }}>
          {error}
        </div>
      )}

      {/* I worked with */}
      <div style={{ background: '#ffffff', border: '0.5px solid #e8e6de', borderRadius: 12, padding: '1.25rem', marginBottom: 12 }}>
        <p style={{ fontWeight: 500, fontSize: 14, margin: '0 0 4px' }}>I worked with:</p>
        <p style={{ fontSize: 12, color: '#888780', margin: '0 0 10px' }}>You may choose more than one.</p>
        <div style={{ display: 'flex', flexDirection: 'column', gap: 8 }}>
          {mentorNames.map(name => (
            <label key={name} style={{ display: 'flex', alignItems: 'center', gap: 10, fontSize: 14, cursor: 'pointer' }}>
              <input
                type="checkbox"
                checked={selectedMentors.includes(name)}
                onChange={() => toggleMentor(name)}
                style={{ width: 18, height: 18 }}
              />
              {name}
            </label>
          ))}
          <label style={{ display: 'flex', alignItems: 'center', gap: 10, fontSize: 14, cursor: 'pointer' }}>
            <input
              type="checkbox"
              checked={otherChecked}
              onChange={e => setOtherChecked(e.target.checked)}
              style={{ width: 18, height: 18 }}
            />
            Other
          </label>
          {otherChecked && (
            <input
              type="text"
              value={otherMentorName}
              onChange={e => setOtherMentorName(e.target.value)}
              placeholder="Who helped you?"
              style={{ fontSize: 13, padding: '8px 10px', borderRadius: 6, border: '0.5px solid #D3D1C7', marginLeft: 28 }}
            />
          )}
        </div>
      </div>

      {/* Only mentor */}
      <div style={{ background: '#ffffff', border: '0.5px solid #e8e6de', borderRadius: 12, padding: '1.25rem', marginBottom: 12 }}>
        <p style={{ fontWeight: 500, fontSize: 14, margin: '0 0 12px' }}>
          Oakland Tech College Essay Mentor Program mentors were the only people who helped me with my essays.
        </p>
        <div style={{ display: 'flex', gap: 8 }}>
          {[{ label: 'Yes', value: true }, { label: 'No', value: false }].map(opt => (
            <button key={opt.label} onClick={() => setOnlyMentorHelped(opt.value)} style={{
              flex: 1, padding: '10px 0', borderRadius: 8, fontSize: 14,
              fontWeight: onlyMentorHelped === opt.value ? 600 : 400,
              background: onlyMentorHelped === opt.value ? '#582C83' : '#ffffff',
              color: onlyMentorHelped === opt.value ? '#ffffff' : '#2C2C2A',
              border: `0.5px solid ${onlyMentorHelped === opt.value ? '#582C83' : '#D3D1C7'}`,
              cursor: 'pointer',
            }}>{opt.label}</button>
          ))}
        </div>
      </div>

      {/* Ratings */}
      <div style={{ background: '#ffffff', border: '0.5px solid #e8e6de', borderRadius: 12, padding: '1.25rem', marginBottom: 12 }}>
        <p style={{ fontWeight: 500, fontSize: 14, margin: '0 0 2px' }}>
          Please tell us more about your experience.
        </p>
        <p style={{ fontSize: 12, color: '#888780', margin: '0 0 16px' }}>
          1 = strongly disagree. 5 = strongly agree.
        </p>
        {ratingQuestions.map(q => (
          <RatingRow
            key={q.key}
            text={q.text}
            value={ratings[q.key]}
            onChange={v => setRatings(prev => ({ ...prev, [q.key]: v }))}
          />
        ))}
      </div>

      {/* Open feedback */}
      <div style={{ background: '#ffffff', border: '0.5px solid #e8e6de', borderRadius: 12, padding: '1.25rem', marginBottom: 12 }}>
        <p style={{ fontWeight: 500, fontSize: 14, margin: '0 0 8px' }}>What else would you like us to know?</p>
        <p style={{ fontSize: 12, color: '#888780', margin: '0 0 8px' }}>Optional</p>
        <textarea
          value={additionalComments}
          onChange={e => setAdditionalComments(e.target.value)}
          rows={3}
          style={{ width: '100%', boxSizing: 'border-box', fontSize: 13, padding: '8px', borderRadius: 6, border: '0.5px solid #D3D1C7', resize: 'vertical' }}
        />
        <label style={{ display: 'flex', alignItems: 'center', gap: 8, fontSize: 13, color: '#5F5E5A', marginTop: 10, cursor: 'pointer' }}>
          <input
            type="checkbox"
            checked={isAnonymousToMentor}
            onChange={e => setIsAnonymousToMentor(e.target.checked)}
            style={{ width: 16, height: 16 }}
          />
          Keep my comments anonymous from my mentor
        </label>
      </div>

      <p style={{ fontSize: 12, color: '#888780', margin: '0 0 16px' }}>
        Your responses are confidential — only program staff can see them.
      </p>

      <button
        onClick={handleSubmit}
        disabled={!canSubmit || submitting}
        style={{ width: '100%', fontSize: 14, background: '#582C83', color: '#ffffff', border: 'none' }}
      >
        {submitting ? 'Submitting...' : 'Submit feedback'}
      </button>
      </div>
    </main>
  )
}

export default function FallSurveyPage() {
  return (
    <Suspense fallback={<p style={{ padding: '2rem', color: '#888780' }}>Loading...</p>}>
      <FallSurveyForm />
    </Suspense>
  )
}
