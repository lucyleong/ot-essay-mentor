'use client'
import { useEffect, useState, Suspense } from 'react'
import { useSearchParams } from 'next/navigation'

type Outcome = {
  id: string
  school_name: string
  decision: 'accepted' | 'rejected' | 'waitlisted' | 'enrolled'
  submitted_at: string
}

const decisionLabels: Record<Outcome['decision'], string> = {
  accepted: 'Accepted',
  rejected: 'Rejected',
  waitlisted: 'Waitlisted',
  enrolled: 'Enrolled',
}

const decisionColors: Record<Outcome['decision'], { bg: string; color: string }> = {
  accepted:   { bg: '#E1F5EE', color: '#085041' },
  rejected:   { bg: '#FCEBEB', color: '#791F1F' },
  waitlisted: { bg: '#FAEEDA', color: '#854F0B' },
  enrolled:   { bg: '#582C83', color: '#ffffff' },
}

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

function CollegeOutcomesForm() {
  const searchParams = useSearchParams()
  const email = (searchParams.get('email') ?? '').trim().toLowerCase()

  const [schoolName, setSchoolName] = useState('')
  const [decision, setDecision] = useState<Outcome['decision'] | null>(null)
  const [submitting, setSubmitting] = useState(false)
  const [error, setError] = useState('')
  const [justAdded, setJustAdded] = useState(false)
  const [outcomes, setOutcomes] = useState<Outcome[]>([])
  const [loading, setLoading] = useState(true)

  async function loadOutcomes() {
    if (!email) { setLoading(false); return }
    const res = await fetch(`/api/college-outcomes?email=${encodeURIComponent(email)}`)
    const data = await res.json()
    setOutcomes(data.outcomes ?? [])
    setLoading(false)
  }

  useEffect(() => { loadOutcomes() }, [email])

  async function handleSubmit() {
    if (!schoolName.trim() || !decision) {
      setError('Please enter a school name and select a decision.')
      return
    }
    setSubmitting(true)
    setError('')

    const res = await fetch('/api/college-outcomes', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ email, schoolName, decision }),
    })

    setSubmitting(false)

    if (res.ok) {
      setSchoolName('')
      setDecision(null)
      setJustAdded(true)
      loadOutcomes()
    } else {
      setError('Something went wrong. Please try again.')
    }
  }

  if (!email) {
    return (
      <main style={{ background: '#f5f4f0', minHeight: '100vh' }}>
        <PageHeader />
        <div style={{ maxWidth: 500, margin: '0 auto', padding: '1rem 1rem 3rem', textAlign: 'center' }}>
          <p style={{ color: '#888780' }}>This link is missing some information. Please use the link we sent you.</p>
        </div>
      </main>
    )
  }

  return (
    <main style={{ background: '#f5f4f0', minHeight: '100vh' }}>
      <PageHeader />
      <div style={{ maxWidth: 500, margin: '0 auto', padding: '0 1rem 2rem' }}>
      <h1 style={{ fontSize: 20, fontWeight: 500, margin: '0 0 4px' }}>How did it go?</h1>
      <p style={{ fontSize: 14, color: '#5F5E5A', margin: '0 0 24px' }}>
        Tell us which schools you've heard from — come back and add more any time you hear from another one.
      </p>

      {error && (
        <div style={{ background: '#FCEBEB', border: '0.5px solid #F09595', borderRadius: 8, padding: '10px 14px', marginBottom: 16, fontSize: 13, color: '#791F1F' }}>
          {error}
        </div>
      )}

      {justAdded && (
        <div style={{ background: '#E1F5EE', border: '0.5px solid #5DCAA5', borderRadius: 8, padding: '10px 14px', marginBottom: 16, fontSize: 13, color: '#085041' }}>
          Got it — thanks for letting us know!
        </div>
      )}

      <div style={{ background: '#ffffff', border: '0.5px solid #e8e6de', borderRadius: 12, padding: '1.25rem', marginBottom: 20 }}>
        <label style={{ display: 'block', fontSize: 12, fontWeight: 500, color: '#5F5E5A', marginBottom: 4 }}>
          School name
        </label>
        <input
          type="text"
          value={schoolName}
          onChange={e => setSchoolName(e.target.value)}
          placeholder="e.g. UC Berkeley"
          style={{ width: '100%', boxSizing: 'border-box', marginBottom: 16 }}
        />

        <p style={{ fontSize: 12, fontWeight: 500, color: '#5F5E5A', margin: '0 0 8px' }}>Decision</p>
        <div style={{ display: 'flex', gap: 8, marginBottom: 16 }}>
          {(['accepted', 'rejected', 'waitlisted', 'enrolled'] as const).map(opt => (
            <button key={opt} onClick={() => setDecision(opt)} style={{
              flex: 1, padding: '10px 0', borderRadius: 8, fontSize: 13,
              fontWeight: decision === opt ? 600 : 400,
              background: decision === opt ? '#582C83' : '#ffffff',
              color: decision === opt ? '#ffffff' : '#2C2C2A',
              border: `0.5px solid ${decision === opt ? '#582C83' : '#D3D1C7'}`,
              cursor: 'pointer',
            }}>{decisionLabels[opt]}</button>
          ))}
        </div>

        <button
          onClick={handleSubmit}
          disabled={submitting}
          style={{ width: '100%', fontSize: 14, background: '#582C83', color: '#ffffff', border: 'none' }}
        >
          {submitting ? 'Saving...' : 'Add this school'}
        </button>
      </div>

      {!loading && outcomes.length > 0 && (
        <div>
          <p style={{ fontSize: 13, fontWeight: 500, color: '#5F5E5A', margin: '0 0 8px' }}>
            What you've told us so far
          </p>
          <div style={{ background: '#ffffff', border: '0.5px solid #e8e6de', borderRadius: 12, padding: '.75rem 1rem' }}>
            {outcomes.map(o => (
              <div key={o.id} style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', padding: '8px 0', borderBottom: '0.5px solid #e8e6de' }}>
                <p style={{ fontSize: 14, margin: 0 }}>{o.school_name}</p>
                <span style={{
                  fontSize: 11, fontWeight: 500, padding: '2px 10px', borderRadius: 20,
                  background: decisionColors[o.decision].bg, color: decisionColors[o.decision].color,
                }}>
                  {decisionLabels[o.decision]}
                </span>
              </div>
            ))}
          </div>
        </div>
      )}
      </div>
    </main>
  )
}

export default function CollegeOutcomesPage() {
  return (
    <Suspense fallback={<p style={{ padding: '2rem', color: '#888780' }}>Loading...</p>}>
      <CollegeOutcomesForm />
    </Suspense>
  )
}
