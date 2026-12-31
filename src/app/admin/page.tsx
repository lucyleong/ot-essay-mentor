'use client'
import { useEffect, useState } from 'react'
import { createClient } from '@/lib/supabase-client'
import { useRouter } from 'next/navigation'
import { formatDateTimePST } from '@/lib/utils'

type Mentor = {
  id: string
  full_name: string
  email: string
  phone: string | null
  is_active: boolean
  is_virtual_available: boolean
  is_in_person_available: boolean
  created_at: string
}

type Booking = {
  id: string
  student_name: string
  student_email: string
  booked_at: string
  cancelled_at: string | null
  confirmation_code: string
  sms_consent: boolean
  sms_confirm_sent: boolean
  sms_confirmed_at: string | null
  meeting_type: string | null
  appointment_slots: any
  survey_responses: any[]
  student_essays: { id: string }[]
}

function generateTimeOptions(startAfter?: string) {
  const options = []
  for (let hour = 9; hour <= 21; hour++) {
    for (let min = 0; min < 60; min += 30) {
      const val  = `${String(hour).padStart(2, '0')}:${String(min).padStart(2, '0')}`
      if (startAfter && val <= startAfter) continue
      const h    = hour % 12 || 12
      const ampm = hour < 12 ? 'AM' : 'PM'
      const m    = String(min).padStart(2, '0')
      options.push({ value: val, label: `${h}:${m} ${ampm}` })
    }
  }
  return options
}
const timeOptions = generateTimeOptions()

function shortenLabel(label: string) {
  return label.split(' (')[0]
}

// The intake form has two separate "Yes" options here ("Yes, I am an
// immigrant" and "Yes, one or both of my parents are immigrants") —
// abbreviate both for display, dropping the repeated "Yes," prefix so the
// legend reads more compactly.
function shortenImmigrantEntries(entries: [string, number][]): [string, number][] {
  return entries.map(([label, count]) => {
    if (/^yes,?\s+one\s+or\s+both/i.test(label)) return ['One or both parents', count]
    if (/^yes,?\s+i\s+am\s+an\s+immigrant/i.test(label)) return ['I am an immigrant', count]
    return [label, count]
  })
}

const pieColors = ['#582C83', '#1D9E75', '#D85A30', '#D4537E', '#888780', '#378ADD', '#E8A838', '#9B59B6', '#16A085', '#C0392B', '#2C7BB6', '#F4A261']

function PieLegend({ entries }: { entries: [string, number][] }) {
  return (
    <div style={{ display: 'flex', flexWrap: 'wrap', gap: '4px 12px', marginTop: 10 }}>
      {entries.map(([label, count], i) => (
        <span key={label} style={{ display: 'inline-flex', alignItems: 'center', gap: 5, fontSize: 11, lineHeight: 1, color: '#5F5E5A' }}>
          <span style={{ width: 9, height: 9, borderRadius: 2, background: pieColors[i % pieColors.length], flexShrink: 0 }} />
          {label} ({count})
        </span>
      ))}
    </div>
  )
}

function surveyBarColor(label: string) {
  return label === 'Yes' ? '#1D9E75' : label === 'No' ? '#E24B4A' : '#E8A838'
}

function SurveyBar({ question, entries }: { question: string; entries: [string, number][] }) {
  const shown = entries.filter(([, count]) => count > 0)
  const total = shown.reduce((sum, [, count]) => sum + count, 0)
  return (
    <div>
      <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'baseline', marginBottom: 6 }}>
        <p style={{ fontSize: 13, fontWeight: 500, margin: 0 }}>{question}</p>
        <span style={{ fontSize: 12, color: '#888780' }}>{total} response{total !== 1 ? 's' : ''}</span>
      </div>
      {total > 0 ? (
        <>
          <div style={{ display: 'flex', height: 18, borderRadius: 6, overflow: 'hidden', background: '#F1EFE8' }}>
            {shown.map(([label, count]) => {
              const pct = count / total
              return (
                <div key={label} style={{ width: `${pct * 100}%`, background: surveyBarColor(label), display: 'flex', alignItems: 'center', justifyContent: 'flex-end', paddingRight: 6 }}>
                  {pct >= 0.12 && <span style={{ fontSize: 10, color: '#ffffff', fontWeight: 600, lineHeight: 1 }}>{Math.round(pct * 100)}%</span>}
                </div>
              )
            })}
          </div>
          <div style={{ display: 'flex', flexWrap: 'wrap', gap: '4px 12px', marginTop: 6 }}>
            {shown.map(([label, count]) => (
              <span key={label} style={{ display: 'inline-flex', alignItems: 'center', gap: 5, fontSize: 11, lineHeight: 1, color: '#5F5E5A' }}>
                <span style={{ width: 9, height: 9, borderRadius: 2, background: surveyBarColor(label), flexShrink: 0 }} />
                {label} ({count})
              </span>
            ))}
          </div>
        </>
      ) : (
        <p style={{ fontSize: 12, color: '#888780', margin: 0 }}>No responses yet</p>
      )}
    </div>
  )
}

function RatingBar({ question, rating, outOf = 5, goodAt = 4 }: { question: string; rating: number; outOf?: number; goodAt?: number }) {
  const pct = Math.max(0, Math.min(1, rating / outOf))
  const color = rating >= goodAt ? '#1D9E75' : '#E24B4A'
  return (
    <div>
      <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'baseline', marginBottom: 6 }}>
        <p style={{ fontSize: 13, fontWeight: 500, margin: 0 }}>{question}</p>
        <span style={{ fontSize: 12, color: '#888780' }}>{rating}/{outOf} avg</span>
      </div>
      <div style={{ height: 18, borderRadius: 6, overflow: 'hidden', background: '#F1EFE8' }}>
        <div style={{ width: `${pct * 100}%`, height: '100%', background: color }} />
      </div>
    </div>
  )
}

export default function AdminPage() {
const [activePanel, setActivePanel] = useState('reports')
const [chartsReady, setChartsReady] = useState(false)

  // Chart.js loads from an external <script> tag with no React signal when
  // it's ready — poll for it so chart effects don't silently no-op if the
  // reports data arrives before the script finishes loading.
  useEffect(() => {
    if (typeof window === 'undefined') return
    if ((window as any).Chart) { setChartsReady(true); return }
    const interval = setInterval(() => {
      if ((window as any).Chart) {
        setChartsReady(true)
        clearInterval(interval)
      }
    }, 200)
    return () => clearInterval(interval)
  }, [])

  useEffect(() => {
    const params = new URLSearchParams(window.location.search)
    const panel = params.get('panel')
    if (panel) {
      setActivePanel(panel)
      // Deep-linking straight into a grouped sub-item (e.g. from a student
      // profile's back button) should open its group, not leave it hidden.
      const group = (navItems.find(item => item.key === panel) as any)?.group
      if (group) setOpenGroups(g => ({ ...g, [group]: true }))
    }
  }, [])

 const [menuOpen, setMenuOpen] = useState(false)
 const [mentors,     setMentors]     = useState<Mentor[]>([])
  const [scheduleMentorId, setScheduleMentorId] = useState('')
  const [scheduleDate,     setScheduleDate]     = useState('')
  const [scheduleStart,    setScheduleStart]    = useState('')
  const [scheduleEnd,      setScheduleEnd]      = useState('')
  const [scheduleBreak,    setScheduleBreak]    = useState('10')
  const [scheduleRecurrence, setScheduleRecurrence] = useState('none')
  const [scheduleUntil,    setScheduleUntil]    = useState('')
  const [scheduleType,     setScheduleType]     = useState('virtual')
  const [addingSchedule,   setAddingSchedule]   = useState(false)
  const [scheduleSuccess,  setScheduleSuccess]  = useState('')
  const [scheduleError,    setScheduleError]    = useState('')
  const [bookings,    setBookings]    = useState<Booking[]>([])
  const [loading,     setLoading]     = useState(true)
  const [connected,   setConnected]   = useState(false)
  const [reports,     setReports]     = useState<any>(null)
const [reportsLoading, setReportsLoading] = useState(false)
const [fallSurveyResults, setFallSurveyResults] = useState<any>(null)
const [fallSurveyResultsLoading, setFallSurveyResultsLoading] = useState(false)
const [collegeOutcomesResults, setCollegeOutcomesResults] = useState<any>(null)
const [collegeOutcomesLoading, setCollegeOutcomesLoading] = useState(false)
  const [error,       setError]       = useState<string | null>(null)
  const [endSessionConfirm, setEndSessionConfirm] = useState('')
const [endingSession,     setEndingSession]     = useState(false)
const [sessionEnded,      setSessionEnded]      = useState(false)
const [showAllComments, setShowAllComments] = useState(false)
const [cancellingId, setCancellingId] = useState<string | null>(null)
const [restoringId, setRestoringId] = useState<string | null>(null)
const [expandedActionsId, setExpandedActionsId] = useState<string | null>(null)
const [availableSlots, setAvailableSlots] = useState<any[]>([])
const [mentorFilter, setMentorFilter] = useState<string>('all')
const [transferringId, setTransferringId] = useState<string | null>(null)
const [reschedulingId, setReschedulingId] = useState<string | null>(null)
const [rescheduleDate, setRescheduleDate] = useState('')
const [rescheduleTime, setRescheduleTime] = useState('')
const [rescheduling, setRescheduling] = useState(false)
const [transferMentorId, setTransferMentorId] = useState('')
const [transferring, setTransferring] = useState(false)
const [changingMentorId, setChangingMentorId] = useState<string | null>(null)
const [changeMentorId, setChangeMentorId] = useState('')
const [changingMentor, setChangingMentor] = useState(false)
const [shadowingId, setShadowingId] = useState<string | null>(null)
const [shadowMentorId, setShadowMentorId] = useState('')
const [savingShadow, setSavingShadow] = useState(false)
const [deletingMentorId, setDeletingMentorId] = useState<string | null>(null)
const [bookingSort, setBookingSort] = useState<'booked_at' | 'start_time_asc' | 'start_time_desc' | 'student_name'>('booked_at')
const [reportsMeetingType, setReportsMeetingType] = useState<'all' | 'virtual' | 'in_person'>('all')
const [demographicsCategories, setDemographicsCategories] = useState<string[]>(['upcoming', 'completed'])
const [pendingDemographicsCategories, setPendingDemographicsCategories] = useState<string[]>(['upcoming', 'completed'])
const [walkinQueue, setWalkinQueue] = useState<any[]>([])
const [unresolvedWalkins, setUnresolvedWalkins] = useState<any[]>([])
const [mentorAvailabilityLog, setMentorAvailabilityLog] = useState<any[]>([])
const [resolvingWalkinId, setResolvingWalkinId] = useState<string | null>(null)
const [helpedByMentorId, setHelpedByMentorId] = useState<Record<string, string>>({})
const [bookingMeetingType, setBookingMeetingType] = useState<'all' | 'virtual' | 'in_person'>('all')
const [bookingStatus, setBookingStatus] = useState<'all' | 'upcoming' | 'completed' | 'cancelled' | 'available' | 'expired' | 'issues'>('all')
const [scheduleSlots, setScheduleSlots] = useState<any[]>([])
const [programEndDate, setProgramEndDate] = useState('')
const [openGroups, setOpenGroups] = useState<Record<string, boolean>>({ settings: false, finalsurvey: false })
const [cancelMentorId, setCancelMentorId] = useState('')
const [cancelMentorSlots, setCancelMentorSlots] = useState<any[]>([])
const [shadowLinks, setShadowLinks] = useState<any[]>([])
const [resourcesProgramInfo, setResourcesProgramInfo] = useState('')
const [resourcesEmergencyProcedures, setResourcesEmergencyProcedures] = useState('')
const [savedResourcesProgramInfo, setSavedResourcesProgramInfo] = useState('')
const [savedResourcesEmergencyProcedures, setSavedResourcesEmergencyProcedures] = useState('')
const [savingResources, setSavingResources] = useState(false)

// Add mentor form
  const [newName,     setNewName]     = useState('')
  const [newEmail,    setNewEmail]    = useState('')
  const [adding,      setAdding]      = useState(false)
  const [addError,    setAddError]    = useState('')
  const [addSuccess,  setAddSuccess]  = useState('')

  const router   = useRouter()
  const supabase = createClient()

  useEffect(() => {
    const params = new URLSearchParams(window.location.search)
    if (params.get('connected') === 'google') setConnected(true)
    if (params.get('error')) setError(params.get('error'))
    loadData()
    loadReports()
  }, [])
  useEffect(() => {
    if (activePanel === 'reports') loadReports()
  }, [reportsMeetingType, demographicsCategories])

  useEffect(() => {
    if (activePanel === 'fallsurvey' && !fallSurveyResults) loadFallSurveyResults()
    if (activePanel === 'collegeoutcomes' && !collegeOutcomesResults) loadCollegeOutcomesResults()
  }, [activePanel])

  useEffect(() => {
    if (activePanel === 'qrcodes' && typeof window !== 'undefined' && (window as any).QRCode) {
      const bookingEl = document.getElementById('qr-booking')
      const checkinEl = document.getElementById('qr-checkin')

      if (bookingEl) {
        bookingEl.innerHTML = ''
       new (window as any).QRCode(bookingEl, {
          text: `https://www.otessaymentors.org/book?code=${process.env.NEXT_PUBLIC_BOOKING_CODE}`,
          width: 500,
          height: 500,
        })
      }

      if (checkinEl) {
        checkinEl.innerHTML = ''
       new (window as any).QRCode(checkinEl, {
          text: `https://www.otessaymentors.org/checkin?code=${process.env.NEXT_PUBLIC_CHECKIN_CODE}`,
          width: 500,
          height: 500,
        })
      }
    }
  }, [activePanel])

  useEffect(() => {
    function drawMentorIssuesChart(attemptsLeft = 40) {
      const canvas = document.getElementById('mentor-issues-chart') as HTMLCanvasElement
      if (!canvas) {
        if (attemptsLeft > 0) setTimeout(() => drawMentorIssuesChart(attemptsLeft - 1), 150)
        return
      }

      const existingChart = (window as any).Chart.getChart(canvas)
      if (existingChart) existingChart.destroy()
      if ((window as any).ChartDataLabels) {
        (window as any).Chart.register((window as any).ChartDataLabels)
      }
      const issues = reports.surveys.mentorIssues
      new (window as any).Chart(canvas, {
        type: 'bar',
        data: {
          labels: issues.map((m: any) => m.mentorName),
          datasets: [
            { label: 'Late', data: issues.map((m: any) => m.lateCount), backgroundColor: '#C9851A' },
            { label: "Wouldn't work with again", data: issues.map((m: any) => m.wouldNotWorkAgainCount), backgroundColor: '#E24B4A' },
            { label: 'No next steps given', data: issues.map((m: any) => m.noNextStepsCount), backgroundColor: '#888780' },
          ],
        },
        options: {
          indexAxis: 'y',
          responsive: true,
          maintainAspectRatio: false,
          scales: {
            x: { stacked: true, beginAtZero: true, ticks: { stepSize: 1 } },
            y: { stacked: true },
          },
          plugins: {
            legend: { display: false },
           datalabels: {
              color: '#ffffff',
              font: { weight: 500, size: 12 },
              formatter: (value: number) => value > 0 ? value : '',
              anchor: 'end',
              align: 'start',
            },
          },
        },
      })
    }

    if (activePanel === 'reports' && reports?.surveys?.mentorIssues?.length > 0 && chartsReady) {
      drawMentorIssuesChart()
    }
  }, [activePanel, reports, chartsReady])
  useEffect(() => {
    if (activePanel === 'reports' && reports?.demographics && chartsReady) {
    function renderPie(canvasId: string, entries: [string, number][], showLegend = true, attemptsLeft = 40) {
        const canvas = document.getElementById(canvasId) as HTMLCanvasElement
        if (!canvas) {
          if (attemptsLeft > 0) {
            setTimeout(() => renderPie(canvasId, entries, showLegend, attemptsLeft - 1), 150)
          }
          return
        }
        const existing = (window as any).Chart.getChart(canvas)
        if (existing) existing.destroy()

        try {
          new (window as any).Chart(canvas, {
            type: 'pie',
            data: {
              labels: entries.map(([label, count]) => `${label} (${count})`),
              datasets: [{
                data: entries.map(([, count]) => count),
                backgroundColor: entries.map((_, i) => pieColors[i % pieColors.length]),
              }],
            },
            options: {
              responsive: true,
              maintainAspectRatio: false,
              plugins: {
                legend: { display: showLegend, position: 'bottom', labels: { boxWidth: 10, font: { size: 11 } } },
                datalabels: {
                  color: '#ffffff',
                  font: { weight: 500, size: 12 },
                  formatter: (value: number) => value > 0 ? value : '',
                },
              },
            },
          })
        } catch (err) {
          console.error('renderPie', canvasId, 'failed:', err)
        }
      }
      renderPie('pie-lgbtq', reports.demographics.lgbtq, false)
      // Teacher/mentor lists can grow long, so their legend is a custom HTML
      // list below the chart instead (see PieLegend) — keeps the pie itself
      // a fixed, consistent size instead of chart.js stretching or shrinking
      // it to make room for an unpredictable number of legend rows.
      renderPie('pie-teachers', reports.demographics.teachers, false)
      renderPie('pie-first-gen', reports.demographics.firstGen, false)
      renderPie('pie-private-counselor', reports.demographics.privateCounselor, false)
      renderPie('pie-immigrants', shortenImmigrantEntries(reports.demographics.immigrants ?? []), false)
      renderPie('pie-help-with', reports.demographics.helpWith, false)

      function renderHorizontalBar(canvasId: string, entries: [string, number][], attemptsLeft = 40) {
        const canvas = document.getElementById(canvasId) as HTMLCanvasElement
        if (!canvas) {
          if (attemptsLeft > 0) {
            setTimeout(() => renderHorizontalBar(canvasId, entries, attemptsLeft - 1), 150)
          }
          return
        }
        const existing = (window as any).Chart.getChart(canvas)
        if (existing) existing.destroy()

        const sorted = [...entries].sort((a, b) => b[1] - a[1])
        const barColors = ['#582C83', '#1D9E75', '#D85A30', '#D4537E', '#378ADD', '#BA7517', '#639922', '#888780', '#993556', '#0F6E56']

        new (window as any).Chart(canvas, {
          type: 'bar',
          data: {
            labels: sorted.map(([label]) => shortenLabel(label)),
            datasets: [{
              data: sorted.map(([, count]) => count),
              backgroundColor: sorted.map((_, i) => barColors[i % barColors.length]),
            }],
          },
          options: {
            indexAxis: 'y',
            responsive: true,
            maintainAspectRatio: false,
            scales: {
              x: { beginAtZero: true, ticks: { stepSize: 1 } },
            },
            plugins: {
              legend: { display: false },
              datalabels: {
                color: '#ffffff',
                font: { weight: 500, size: 12 },
                formatter: (value: number) => value > 0 ? value : '',
                anchor: 'end',
                align: 'start',
              },
            },
          },
        })
      }

      renderHorizontalBar('bar-mentor-activity', reports.mentorActivity ?? [])
      renderHorizontalBar('bar-ethnicity', reports.demographics.ethnicity)
    }
  }, [activePanel, reports, chartsReady])

  useEffect(() => {
    if (activePanel === 'fallsurvey' && fallSurveyResults && chartsReady) {
      function renderMentorsBar(canvasId: string, entries: [string, number][], attemptsLeft = 40) {
        const canvas = document.getElementById(canvasId) as HTMLCanvasElement
        if (!canvas) {
          if (attemptsLeft > 0) setTimeout(() => renderMentorsBar(canvasId, entries, attemptsLeft - 1), 150)
          return
        }
        const existing = (window as any).Chart.getChart(canvas)
        if (existing) existing.destroy()

        const sorted = [...entries].sort((a, b) => b[1] - a[1])

        new (window as any).Chart(canvas, {
          type: 'bar',
          data: {
            labels: sorted.map(([label]) => label),
            datasets: [{
              data: sorted.map(([, count]) => count),
              backgroundColor: sorted.map((_, i) => pieColors[i % pieColors.length]),
            }],
          },
          options: {
            indexAxis: 'y',
            responsive: true,
            maintainAspectRatio: false,
            scales: {
              x: { beginAtZero: true, ticks: { stepSize: 1 } },
            },
            plugins: {
              legend: { display: false },
              datalabels: {
                color: '#ffffff',
                font: { weight: 500, size: 12 },
                formatter: (value: number) => value > 0 ? value : '',
                anchor: 'end',
                align: 'start',
              },
            },
          },
        })
      }

      function renderRatingsBar(canvasId: string, entries: { shortLabel: string; average: number | null }[], attemptsLeft = 40) {
        const canvas = document.getElementById(canvasId) as HTMLCanvasElement
        if (!canvas) {
          if (attemptsLeft > 0) setTimeout(() => renderRatingsBar(canvasId, entries, attemptsLeft - 1), 150)
          return
        }
        const existing = (window as any).Chart.getChart(canvas)
        if (existing) existing.destroy()

        // Green/yellow/red by score, same read as the rest of the dashboard,
        // rather than a rotating palette per bar.
        const colorForAverage = (avg: number) => avg >= 4 ? '#1D9E75' : avg >= 3 ? '#E8A838' : '#E24B4A'

        new (window as any).Chart(canvas, {
          type: 'bar',
          data: {
            labels: entries.map(e => e.shortLabel),
            datasets: [{
              data: entries.map(e => e.average ?? 0),
              backgroundColor: entries.map(e => colorForAverage(e.average ?? 0)),
            }],
          },
          options: {
            indexAxis: 'y',
            responsive: true,
            maintainAspectRatio: false,
            scales: {
              x: { min: 0, max: 5, ticks: { stepSize: 1 } },
            },
            plugins: {
              legend: { display: false },
              datalabels: {
                color: '#ffffff',
                font: { weight: 500, size: 12 },
                formatter: (value: number) => value > 0 ? value.toFixed(2) : '',
                anchor: 'end',
                align: 'start',
              },
            },
          },
        })
      }

      if (fallSurveyResults.mentorCounts?.length > 0) renderMentorsBar('bar-fallsurvey-mentors', fallSurveyResults.mentorCounts)
      if (fallSurveyResults.ratingAverages?.length > 0) renderRatingsBar('bar-fallsurvey-ratings', fallSurveyResults.ratingAverages)
    }
  }, [activePanel, fallSurveyResults, chartsReady])

  useEffect(() => {
    if (activePanel !== 'bookings' || bookingStatus !== 'expired' || !chartsReady) return

    // Same bright palette the charts always used — just assigned by day
    // instead of by position, so each day (and each mentor's primary day)
    // is consistently the same color instead of shifting around.
    const dayColors: Record<string, string> = {
      Sunday:    '#582C83',
      Monday:    '#1D9E75',
      Tuesday:   '#D85A30',
      Wednesday: '#378ADD',
      Thursday:  '#D4537E',
      Friday:    '#BA7517',
      Saturday:  '#639922',
    }

    function renderBar(canvasId: string, entries: [string, number][], sortByCount: boolean, colorForLabel: (label: string) => string, attemptsLeft = 40) {
      const canvas = document.getElementById(canvasId) as HTMLCanvasElement
      if (!canvas) {
        if (attemptsLeft > 0) setTimeout(() => renderBar(canvasId, entries, sortByCount, colorForLabel, attemptsLeft - 1), 150)
        return
      }
      const existing = (window as any).Chart.getChart(canvas)
      if (existing) existing.destroy()

      const sorted = sortByCount ? [...entries].sort((a, b) => b[1] - a[1]) : entries

      try {
        new (window as any).Chart(canvas, {
          type: 'bar',
          data: {
            labels: sorted.map(([label]) => label),
            datasets: [{
              data: sorted.map(([, count]) => count),
              backgroundColor: sorted.map(([label]) => colorForLabel(label)),
            }],
          },
          options: {
            indexAxis: 'y',
            responsive: true,
            maintainAspectRatio: false,
            scales: {
              x: { beginAtZero: true, ticks: { stepSize: 1 } },
            },
            plugins: {
              legend: { display: false },
              datalabels: {
                color: '#ffffff',
                font: { weight: 500, size: 12 },
                formatter: (value: number) => value > 0 ? value : '',
                anchor: 'end',
                align: 'start',
              },
            },
          },
        })
      } catch (err) {
        console.error('renderBar', canvasId, 'failed:', err)
      }
    }

    const weekdayOrder = ['Sunday', 'Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday', 'Saturday']
    const expiredSlots = availableSlots
      .filter((slot: any) => new Date(slot.start_time) < new Date())
      .filter((slot: any) => mentorFilter === 'all' || slot.mentor_profiles?.full_name === mentorFilter)
      .filter((slot: any) => bookingMeetingType === 'all' || slot.meeting_type === bookingMeetingType)

    const dayCounts: Record<string, number> = {}
    const mentorCounts: Record<string, number> = {}
    expiredSlots.forEach((slot: any) => {
      const day = new Date(slot.start_time).toLocaleDateString('en-US', { weekday: 'long', timeZone: 'America/Los_Angeles' })
      dayCounts[day] = (dayCounts[day] ?? 0) + 1
      const mentorName = slot.mentor_profiles?.full_name ?? 'Unknown'
      mentorCounts[mentorName] = (mentorCounts[mentorName] ?? 0) + 1
    })
    const sortedDays = weekdayOrder.filter(day => dayCounts[day]).map(day => [day, dayCounts[day]] as [string, number])
    const sortedMentors = Object.entries(mentorCounts)

    // Same "mentor's primary day" logic as the list below, so the by-mentor
    // chart's colors match what's shown per mentor in the list.
    const mentorDayFrequency: Record<string, Record<string, number>> = {}
    availableSlots.forEach((slot: any) => {
      const name = slot.mentor_profiles?.full_name
      if (!name) return
      const day = new Date(slot.start_time).toLocaleDateString('en-US', { weekday: 'long', timeZone: 'America/Los_Angeles' })
      if (!mentorDayFrequency[name]) mentorDayFrequency[name] = {}
      mentorDayFrequency[name][day] = (mentorDayFrequency[name][day] ?? 0) + 1
    })
    const mentorMainDay: Record<string, string> = {}
    Object.entries(mentorDayFrequency).forEach(([name, counts]) => {
      mentorMainDay[name] = Object.entries(counts).sort((a, b) => b[1] - a[1])[0][0]
    })

    renderBar('bar-expired-by-day', sortedDays, false, (day) => dayColors[day] ?? '#888780')
    renderBar('bar-expired-by-mentor', sortedMentors, true, (mentor) => dayColors[mentorMainDay[mentor]] ?? '#888780')
  }, [activePanel, bookingStatus, chartsReady, availableSlots, mentorFilter, bookingMeetingType])

 function toLA(dateStr: string, timeStr: string): Date {
  // Calculate DST boundaries for the year
  const [y, m, d] = dateStr.split('-').map(Number)
  const year = y
  
  // DST starts: second Sunday in March
  const dstStart = new Date(Date.UTC(year, 2, 1))
  dstStart.setUTCDate(1 + (7 - dstStart.getUTCDay()) % 7 + 7)
  
  // DST ends: first Sunday in November
  const dstEnd = new Date(Date.UTC(year, 10, 1))
  dstEnd.setUTCDate(1 + (7 - dstEnd.getUTCDay()) % 7)
  
  const date = new Date(Date.UTC(y, m - 1, d))
  const isPDT = date >= dstStart && date < dstEnd
  const offsetHours = isPDT ? 7 : 8
  
  const [hour, minute] = timeStr.split(':').map(Number)
  return new Date(Date.UTC(y, m - 1, d, hour + offsetHours, minute))
}
async function getAuthHeader(): Promise<Record<string, string>> {
    const { data: { session } } = await supabase.auth.getSession()
    return session?.access_token 
      ? { 'Authorization': `Bearer ${session.access_token}` }
      : {}
  }

  async function loadData() {
let authHeader = await getAuthHeader()
    if (!authHeader.Authorization) {
      // Right after a fresh login the auth session can take a moment to be
      // ready — wait and grab it again rather than firing every request
      // below with no auth token.
      await new Promise(resolve => setTimeout(resolve, 800))
      authHeader = await getAuthHeader()
    }
    // All of these are independent of each other — fire them together
    // instead of waiting for each one before starting the next.
    const [
      mentorData,
      shadowData,
      bookingData,
      slotsData,
      walkinData,
      unresolvedData,
      availabilityLogData,
      scheduleSlotsData,
      { data: endDateSetting },
      { data: resourceSettings },
    ] = await Promise.all([
      fetch('/api/admin/mentors/list', { headers: authHeader }).then(r => r.json()),
      fetch('/api/admin/mentors/shadow', { headers: authHeader }).then(r => r.json()),
      fetch('/api/admin/bookings', { headers: authHeader }).then(r => r.json()),
      fetch('/api/admin/slots/available', { headers: authHeader }).then(r => r.json()),
      fetch('/api/ccc/queue', { headers: authHeader }).then(r => r.json()),
      fetch('/api/admin/walkin-queue/unresolved', { headers: authHeader }).then(r => r.json()),
      fetch('/api/ccc/mentor-availability-log', { headers: authHeader }).then(r => r.json()),
      fetch('/api/admin/schedules/list', { headers: authHeader }).then(r => r.json()),
      supabase.from('program_settings').select('value').eq('key', 'program_end_date').maybeSingle(),
      supabase.from('program_settings').select('key, value').in('key', ['mentor_resources_program_info', 'mentor_resources_emergency_procedures']),
    ])

    const sortedMentors = (mentorData ?? []).sort((a: Mentor, b: Mentor) => {
      if (a.is_active === b.is_active) return 0
      return a.is_active ? -1 : 1
    })
    setMentors(sortedMentors)
    setShadowLinks(Array.isArray(shadowData) ? shadowData : [])
    setBookings(bookingData ?? [])
    setAvailableSlots(slotsData ?? [])
    setWalkinQueue(walkinData.queue ?? [])
    setUnresolvedWalkins(unresolvedData.queue ?? [])
    setMentorAvailabilityLog(availabilityLogData.log ?? [])
    setScheduleSlots(scheduleSlotsData ?? [])
    if (endDateSetting) setProgramEndDate(endDateSetting.value)

    ;(resourceSettings ?? []).forEach((s: any) => {
      if (s.key === 'mentor_resources_program_info') {
        setResourcesProgramInfo(s.value ?? '')
        setSavedResourcesProgramInfo(s.value ?? '')
      }
      if (s.key === 'mentor_resources_emergency_procedures') {
        setResourcesEmergencyProcedures(s.value ?? '')
        setSavedResourcesEmergencyProcedures(s.value ?? '')
      }
    })

    setLoading(false)
  }

  async function markWalkinHelped(queueId: string) {
    const mentorId = helpedByMentorId[queueId]
    if (!mentorId) return
    setResolvingWalkinId(queueId)
    const res = await fetch('/api/ccc/assign', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', ...await getAuthHeader() },
      body: JSON.stringify({ queueId, mentorId }),
    })
    setResolvingWalkinId(null)
    if (!res.ok) {
      const data = await res.json().catch(() => ({}))
      alert(`Failed to mark as helped: ${data.error ?? res.statusText}`)
      return
    }
    loadData()
  }

  async function handleSignOut() {
    await supabase.auth.signOut()
    router.push('/login')
  }

  async function addMentor() {
    if (!newName.trim() || !newEmail.trim()) {
      setAddError('Please fill in both name and email.')
      return
    }
    setAdding(true)
    setAddError('')
    setAddSuccess('')

  const res = await fetch('/api/admin/mentors/add', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', ...await getAuthHeader() },
      body: JSON.stringify({ fullName: newName.trim(), email: newEmail.trim().toLowerCase() }),
    })
    const data = await res.json()
    const error = res.ok ? null : { message: data.error }

    setAdding(false)

    if (error) {
      setAddError(error.message)
      return
    }

    setAddSuccess(`${newName} added successfully!`)
    setNewName('')
    setNewEmail('')
    loadData()
  }

  async function assignShadow(mentorId: string) {
    if (!shadowMentorId) return
    setSavingShadow(true)
    const res = await fetch('/api/admin/mentors/shadow', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', ...await getAuthHeader() },
      body: JSON.stringify({ shadowMentorId: mentorId, leadMentorId: shadowMentorId }),
    })
    setSavingShadow(false)
    if (!res.ok) {
      const data = await res.json().catch(() => ({}))
      alert(`Failed to save shadow assignment: ${data.error ?? res.statusText}`)
      return
    }
    setShadowingId(null)
    setShadowMentorId('')
    loadData()
  }

  async function removeShadowLink(linkId: string) {
    const res = await fetch('/api/admin/mentors/shadow', {
      method: 'DELETE',
      headers: { 'Content-Type': 'application/json', ...await getAuthHeader() },
      body: JSON.stringify({ id: linkId }),
    })
    if (!res.ok) {
      const data = await res.json().catch(() => ({}))
      alert(`Failed to remove shadow assignment: ${data.error ?? res.statusText}`)
      return
    }
    loadData()
  }

 async function toggleMentorActive(mentor: Mentor) {
   await fetch('/api/admin/mentors/toggle', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', ...await getAuthHeader() },
      body: JSON.stringify({
        mentorId: mentor.id,
        field: 'is_active',
        value: !mentor.is_active,
      }),
    })
    loadData()
  }
async function toggleMentorVirtual(mentor: Mentor) {
   await fetch('/api/admin/mentors/toggle', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', ...await getAuthHeader() },
      body: JSON.stringify({
        mentorId: mentor.id,
        field: 'is_virtual_available',
        value: !mentor.is_virtual_available,
      }),
    })
    loadData()
  }
  async function loadReports() {
    setReportsLoading(true)
    const searchParams = new URLSearchParams()
    if (reportsMeetingType !== 'all') searchParams.set('type', reportsMeetingType)
    searchParams.set('demographicsCategories', demographicsCategories.join(','))
    const params = `?${searchParams.toString()}`

    let res = await fetch(`/api/admin/reports${params}`, { headers: await getAuthHeader() })
    if (!res.ok) {
      // Right after a fresh login the auth session can take a moment to be
      // ready — retry once rather than silently showing blank reports.
      await new Promise(resolve => setTimeout(resolve, 800))
      res = await fetch(`/api/admin/reports${params}`, { headers: await getAuthHeader() })
    }

    const data = await res.json()
    setReports(data)
    setReportsLoading(false)
  }

  async function loadFallSurveyResults() {
    setFallSurveyResultsLoading(true)
    const res = await fetch('/api/admin/fall-survey/results', { headers: await getAuthHeader() })
    const data = await res.json()
    setFallSurveyResults(data)
    setFallSurveyResultsLoading(false)
  }

  async function loadCollegeOutcomesResults() {
    setCollegeOutcomesLoading(true)
    const res = await fetch('/api/admin/college-outcomes/list', { headers: await getAuthHeader() })
    const data = await res.json()
    setCollegeOutcomesResults(data)
    setCollegeOutcomesLoading(false)
  }

const navItems = [
    { key: 'reports',   label: 'Reports' },
    { key: 'bookings',  label: 'Appointments' },
    { key: 'schedules', label: 'Scheduling' },
    { key: 'walkin',    label: 'Walk-in Queue' },
    { key: 'finalsurvey', label: 'Final Survey' },
{ key: 'fallsurvey',      label: 'Fall Survey',       indent: true, group: 'finalsurvey' },
{ key: 'collegeoutcomes', label: 'College Outcomes',  indent: true, group: 'finalsurvey' },
  { key: 'settings',  label: 'Settings' },
{ key: 'mentors',   label: 'Mentors', indent: true, group: 'settings' },
{ key: 'program',   label: 'Program Settings', indent: true, group: 'settings' },
{ key: 'qrcodes',   label: 'QR Codes', indent: true, group: 'settings' },
{ key: 'resources', label: 'Mentor Resources', indent: true, group: 'settings' },
{ key: 'calendar',  label: 'Google Calendar', indent: true, group: 'settings' },
{ key: 'session',   label: 'End Session', indent: true, group: 'settings' },
  ]

  return (
    <div className="mentor-layout" style={{ display: 'flex', minHeight: '100vh', background: '#f5f4f0' }}>
     
     {/* Mobile hamburger button — admin */}
      <div className="hamburger-btn" style={{ display: 'none' }}>
        <div style={{
          position: 'fixed', top: 0, left: 0, right: 0, zIndex: 100,
          background: '#ffffff', borderBottom: '0.5px solid #e8e6de',
          padding: '12px 16px', display: 'flex', justifyContent: 'space-between', alignItems: 'center'
        }}>
          <p style={{ fontSize: 14, fontWeight: 500, margin: 0 }}>Admin</p>
          <button
            onClick={() => setMenuOpen(!menuOpen)}
            style={{ background: 'none', border: 'none', fontSize: 22, cursor: 'pointer', padding: '0 4px' }}
          >
            {menuOpen ? '✕' : '☰'}
          </button>
        </div>
        {menuOpen && (
          <div style={{
            position: 'fixed', top: 49, left: 0, right: 0, bottom: 0,
            background: '#ffffff', zIndex: 99, overflowY: 'auto',
            borderTop: '0.5px solid #e8e6de',
          }}>
           {navItems.map(item => (
  item.key === 'settings' || item.key === 'finalsurvey' ? (
    <button
      key={item.key}
      onClick={() => setOpenGroups(g => ({ ...g, [item.key]: !g[item.key] }))}
      style={{
        display: 'flex', alignItems: 'center', justifyContent: 'space-between',
        padding: '9px 16px', fontSize: 13, cursor: 'pointer',
        background: 'transparent', color: '#5F5E5A',
        fontWeight: 400, border: 'none', width: '100%', textAlign: 'left',
      }}
    >
      {item.label} {openGroups[item.key] ? '▾' : '▸'}
    </button>
  ) : item.indent && !openGroups[(item as any).group] ? null : (
    <button
      key={item.key}
      onClick={() => {
        setActivePanel(item.key)
        setMenuOpen(false)
        const url = new URL(window.location.href)
        url.searchParams.set('panel', item.key)
        window.history.pushState({}, '', url)
      }}
      style={{
        display: 'flex', alignItems: 'center',
        padding: item.indent ? '12px 20px 12px 36px' : '14px 20px',
fontSize: item.indent ? 13 : 15,
        cursor: 'pointer',
        background: activePanel === item.key ? '#f5f4f0' : 'transparent',
        color: activePanel === item.key ? '#2C2C2A' : item.indent ? '#888780' : '#5F5E5A',
        fontWeight: activePanel === item.key ? 500 : 400,
        border: 'none', width: '100%', textAlign: 'left',
      }}
    >
      {item.label}
    </button>
  )
))}
           <div style={{ padding: '16px 20px', borderTop: '0.5px solid #e8e6de' }}>
              <a href="/" style={{ display: 'block', fontSize: 14, color: '#888780', textDecoration: 'none', marginBottom: 12 }}>
                ← Home
              </a>
              <button
                onClick={handleSignOut}
                style={{ fontSize: 14, color: '#888780', background: 'none', border: 'none', cursor: 'pointer', padding: 0 }}
              >
                Sign out
              </button>
           </div>
          </div>
        )}
      </div>

      {/* Sidebar */}
    <div className="admin-sidebar" style={{
        width: 200, flexShrink: 0, background: '#ffffff',
        borderRight: '0.5px solid #e8e6de',
        display: 'flex', flexDirection: 'column', padding: '16px 0',
        position: 'sticky', top: 0, height: '100vh', overflowY: 'auto',
      }}>
        <div style={{ padding: '12px 16px 16px', borderBottom: '0.5px solid #e8e6de', marginBottom: 8 }}>
          <p style={{ fontSize: 13, fontWeight: 500, margin: '0 0 2px' }}>Admin</p>
<p style={{ fontSize: 11, color: '#888780', margin: 0 }}>Oakland Tech<br />College Essay Mentor Program</p>        </div>

       {navItems.map(item => (
  item.key === 'settings' || item.key === 'finalsurvey' ? (
    <button
      key={item.key}
      onClick={() => setOpenGroups(g => ({ ...g, [item.key]: !g[item.key] }))}
      style={{
        display: 'flex', alignItems: 'center', justifyContent: 'space-between',
        padding: '9px 16px', fontSize: 13, cursor: 'pointer',
        background: 'transparent', color: '#5F5E5A',
        fontWeight: 400, border: 'none', width: '100%', textAlign: 'left',
      }}
    >
      {item.label} {openGroups[item.key] ? '▾' : '▸'}
    </button>
  ) : item.indent && !openGroups[(item as any).group] ? null : (
    <button
      key={item.key}
     onClick={() => {
        setActivePanel(item.key)
        setMenuOpen(false)
        const url = new URL(window.location.href)
        url.searchParams.set('panel', item.key)
        window.history.pushState({}, '', url)
      }}
      style={{
        display: 'flex', alignItems: 'center',
        padding: item.indent ? '7px 16px 7px 28px' : '9px 16px',
        fontSize: item.indent ? 12 : 13,
        cursor: 'pointer',
        background: activePanel === item.key ? '#f5f4f0' : 'transparent',
        color: activePanel === item.key ? '#2C2C2A' : item.indent ? '#888780' : '#5F5E5A',
        fontWeight: activePanel === item.key ? 500 : 400,
        border: 'none', width: '100%', textAlign: 'left',
      }}
    >
      {item.label}
    </button>
  )
))}

      <div style={{ marginTop: 16, padding: '12px 16px', borderTop: '0.5px solid #e8e6de' }}>
  <a href="/" style={{ display: 'block', fontSize: 12, color: '#888780', textDecoration: 'none', marginBottom: 8 }}>
            ← Home
          </a>
        <button
            onClick={() => router.push('/mentor/dashboard')}
            style={{ fontSize: 12, color: '#582C83', background: 'none', border: 'none', cursor: 'pointer', padding: 0, display: 'block', marginBottom: 8 }}
          >
            Mentor view →
          </button>
          <button
            onClick={handleSignOut}
            style={{ fontSize: 12, color: '#888780', background: 'none', border: 'none', cursor: 'pointer', padding: 0 }}
          >
            Sign out
          </button>
        </div>
      </div>

      {/* Main content */}
      <div style={{ flex: 1, padding: '24px 28px', minWidth: 0 }}>
        {loading ? (
          <p style={{ color: '#888780' }}>Loading...</p>
        ) : (
          <>
            {/* MENTORS */}
            {activePanel === 'mentors' && (
              <div>
                <h1 style={{ fontSize: 20, fontWeight: 500, margin: '0 0 4px' }}>Mentors</h1>
                <p style={{ fontSize: 13, color: '#888780', margin: '0 0 20px' }}>
                  {mentors.filter(m => m.is_active).length} active mentors
                </p>

               {/* Mentor list */}
                <div style={{ background: '#ffffff', border: '0.5px solid #e8e6de', borderRadius: 12, padding: '.75rem 1rem' }}>
                 {mentors.filter(m => m.is_active).map(mentor => (
                    <div key={mentor.id} style={{
                      padding: '10px 0', borderBottom: '0.5px solid #e8e6de',
                    }}>
                      {/* Top row: avatar + name/email */}
                      <div style={{ display: 'flex', alignItems: 'center', gap: 10, marginBottom: 8 }}>
                        <div style={{
                          width: 32, height: 32, borderRadius: '50%',
                          background: '#EEEDFE', display: 'flex', alignItems: 'center',
                          justifyContent: 'center', fontSize: 11, fontWeight: 500,
                          color: '#3C3489', flexShrink: 0,
                        }}>
                          {mentor.full_name.split(' ').map(n => n[0]).join('').slice(0, 2)}
                        </div>
                        <div style={{ flex: 1, minWidth: 0 }}>
                          <p style={{ fontWeight: 500, fontSize: 13, margin: '0 0 2px', overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>{mentor.full_name}</p>
                          <p style={{ fontSize: 12, color: '#888780', margin: 0, overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>
                            {mentor.email}{mentor.phone ? ` · ${mentor.phone}` : ''}
                          </p>
                        </div>
                      </div>
                      {/* Bottom row: badges + buttons */}
                      <div style={{ display: 'flex', gap: 6, flexWrap: 'wrap', alignItems: 'center' }}>
                        <span style={{
                          fontSize: 11, padding: '2px 8px', borderRadius: 20, lineHeight: 1,
                          background: mentor.is_virtual_available ? '#EEEDFE' : '#F1EFE8',
                          color: mentor.is_virtual_available ? '#3C3489' : '#5F5E5A',
                        }}>
                          {mentor.is_virtual_available ? 'Virtual' : 'No virtual'}
                        </span>
                        <button
                          onClick={() => toggleMentorVirtual(mentor)}
                          style={{ fontSize: 12, padding: '4px 10px' }}
                        >
                          {mentor.is_virtual_available ? 'No virtual' : 'Add to virtual'}
                        </button>
                        <span style={{
                          fontSize: 11, padding: '2px 8px', borderRadius: 20, lineHeight: 1,
                          background: '#E1F5EE', color: '#085041',
                        }}>
                          Active
                        </span>
                        <button
                          onClick={() => toggleMentorActive(mentor)}
                          style={{ fontSize: 12, padding: '4px 10px' }}
                        >
                          Deactivate
                        </button>
                      </div>
                      {/* Shadow mentor assignment */}
                      <div style={{ display: 'flex', gap: 6, flexWrap: 'wrap', alignItems: 'center', marginTop: 8 }}>
                        {shadowLinks.filter(l => l.shadow_mentor_id === mentor.id).map(link => (
                          <span key={link.id} style={{ display: 'inline-flex', alignItems: 'center', gap: 6 }}>
                            <span style={{ fontSize: 11, padding: '2px 8px', borderRadius: 20, lineHeight: 1, background: '#FAEEDA', color: '#854F0B' }}>
                              Shadowing {link.lead_mentor?.full_name}
                            </span>
                            <button
                              onClick={() => removeShadowLink(link.id)}
                              style={{ fontSize: 12, padding: '4px 10px' }}
                            >
                              Remove
                            </button>
                          </span>
                        ))}
                        {shadowingId === mentor.id ? (
                          <>
                            <select
                              value={shadowMentorId}
                              onChange={e => setShadowMentorId(e.target.value)}
                              style={{ fontSize: 12, padding: '4px 8px' }}
                            >
                              <option value="">Select lead mentor…</option>
                              {mentors.filter(m => m.is_active && m.id !== mentor.id).map(m => (
                                <option key={m.id} value={m.id}>{m.full_name}</option>
                              ))}
                            </select>
                            <button
                              onClick={() => assignShadow(mentor.id)}
                              disabled={!shadowMentorId || savingShadow}
                              style={{ fontSize: 12, padding: '4px 10px' }}
                            >
                              {savingShadow ? 'Saving...' : 'Save'}
                            </button>
                            <button
                              onClick={() => { setShadowingId(null); setShadowMentorId('') }}
                              style={{ fontSize: 12, padding: '4px 10px' }}
                            >
                              Cancel
                            </button>
                          </>
                        ) : (
                          <button
                            onClick={() => { setShadowingId(mentor.id); setShadowMentorId('') }}
                            style={{ fontSize: 12, padding: '4px 10px' }}
                          >
                            Add shadow assignment
                          </button>
                        )}
                      </div>
                    </div>
                  ))}
                </div>

                {mentors.some(m => !m.is_active) && (
                  <>
                    <p style={{ fontSize: 14, fontWeight: 500, margin: '20px 0 10px', color: '#5F5E5A' }}>
                      Inactive Mentors
                    </p>
                    <div style={{ background: '#ffffff', border: '0.5px solid #e8e6de', borderRadius: 12, padding: '.75rem 1rem' }}>
                    {mentors.filter(m => !m.is_active).map(mentor => (
                        <div key={mentor.id} style={{
                          padding: '10px 0', borderBottom: '0.5px solid #e8e6de',
                        }}>
                          <div style={{ display: 'flex', alignItems: 'center', gap: 10, marginBottom: 8 }}>
                            <div style={{
                              width: 32, height: 32, borderRadius: '50%',
                              background: '#EEEDFE', display: 'flex', alignItems: 'center',
                              justifyContent: 'center', fontSize: 11, fontWeight: 500,
                              color: '#3C3489', flexShrink: 0,
                            }}>
                              {mentor.full_name.split(' ').map(n => n[0]).join('').slice(0, 2)}
                            </div>
                            <div style={{ flex: 1, minWidth: 0 }}>
                              <p style={{ fontWeight: 500, fontSize: 13, margin: '0 0 2px', overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>{mentor.full_name}</p>
                              <p style={{ fontSize: 12, color: '#888780', margin: 0, overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>
                            {mentor.email}{mentor.phone ? ` · ${mentor.phone}` : ''}
                          </p>
                            </div>
                          </div>
                       <div style={{ display: 'flex', gap: 6, flexWrap: 'wrap', alignItems: 'center' }}>
                            <span style={{
                              fontSize: 11, padding: '2px 8px', borderRadius: 20, lineHeight: 1,
                              background: '#FCEBEB', color: '#791F1F',
                            }}>
                              Inactive
                            </span>
                            <button
                              onClick={() => toggleMentorActive(mentor)}
                              style={{ fontSize: 12, padding: '4px 10px' }}
                            >
                              Activate
                            </button>
                            {deletingMentorId === mentor.id ? (
                              <>
                                <button
                                  onClick={async () => {
                                    await fetch(`/api/admin/mentors/delete`, {
                                      method: 'POST',
headers: { 'Content-Type': 'application/json', ...await getAuthHeader() },
                                      body: JSON.stringify({ mentorId: mentor.id }),
                                    })
                                    setDeletingMentorId(null)
                                    loadData()
                                  }}
                                  style={{ fontSize: 12, padding: '4px 10px', background: '#E24B4A', color: '#ffffff', border: 'none' }}
                                >
                                  Confirm delete
                                </button>
                                <button
                                  onClick={() => setDeletingMentorId(null)}
                                  style={{ fontSize: 12, padding: '4px 10px' }}
                                >
                                  Never mind
                                </button>
                              </>
                            ) : (
                              <button
                                onClick={() => setDeletingMentorId(mentor.id)}
                                style={{ fontSize: 12, padding: '4px 10px', color: '#791F1F', borderColor: '#F09595' }}
                              >
                                Delete
                              </button>
                            )}
                          </div>
                        </div>
                      ))}
                    </div>
                  </>
                )}

                {/* Add mentor form — moved to the bottom since it's a rare action */}
                <div style={{ background: '#ffffff', border: '0.5px solid #e8e6de', borderRadius: 12, padding: '1.25rem', marginTop: 24 }}>
                  <p style={{ fontWeight: 500, fontSize: 14, margin: '0 0 12px' }}>Add a mentor</p>

                  {addSuccess && (
                    <div style={{ background: '#E1F5EE', border: '0.5px solid #5DCAA5', borderRadius: 8, padding: '8px 12px', marginBottom: 10, fontSize: 13, color: '#085041' }}>
                      {addSuccess}
                    </div>
                  )}
                  {addError && (
                    <div style={{ background: '#FCEBEB', border: '0.5px solid #F09595', borderRadius: 8, padding: '8px 12px', marginBottom: 10, fontSize: 13, color: '#791F1F' }}>
                      {addError}
                    </div>
                  )}

                  <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr auto', gap: 8, alignItems: 'end' }}>
                    <div>
                      <label style={{ display: 'block', fontSize: 12, fontWeight: 500, color: '#5F5E5A', marginBottom: 4 }}>Full name</label>
                      <input type="text" value={newName} onChange={e => setNewName(e.target.value)} placeholder="e.g. Maria Reyes" style={{ width: '100%', boxSizing: 'border-box' }} />
                    </div>
                    <div>
                      <label style={{ display: 'block', fontSize: 12, fontWeight: 500, color: '#5F5E5A', marginBottom: 4 }}>Email</label>
                      <input type="email" value={newEmail} onChange={e => setNewEmail(e.target.value)} placeholder="mentor@email.com" style={{ width: '100%', boxSizing: 'border-box' }} />
                    </div>
                 <button onClick={addMentor} disabled={adding} style={{
                        fontSize: 12, whiteSpace: 'nowrap',
                        background: newName && newEmail ? '#582C83' : undefined,
                        color: newName && newEmail ? '#ffffff' : undefined,
                        border: newName && newEmail ? 'none' : undefined,
                      }}>
                      {adding ? 'Adding...' : 'Add mentor'}
                    </button>
                  </div>
                </div>
              </div>
            )}

            {/* ALL BOOKINGS */}
            {activePanel === 'bookings' && (
              <div>
<h1 style={{ fontSize: 20, fontWeight: 500, margin: '0 0 4px' }}>All appointments</h1>             <p style={{ fontSize: 13, color: '#888780', margin: '0 0 16px' }}>
                  {(() => {
                    const isNoShow = (b: Booking) => !!b.survey_responses?.some((s: any) => s.additional_answers?.no_show === 'Yes')
                    const isConnectionIssueDidNotMeet = (b: Booking) => !!b.survey_responses?.some((s: any) => s.additional_answers?.meet_issue === 'Yes - did not meet')
                    const isActive = (b: Booking) => b.meeting_type === 'virtual' && !b.cancelled_at && new Date((b.appointment_slots as any)?.start_time) >= new Date()
                    const isCompleted = (b: Booking) => !b.cancelled_at && !isNoShow(b) && !isConnectionIssueDidNotMeet(b) && !isActive(b)
                    const isCancelled = (b: Booking) => !!b.cancelled_at // includes in-person walk-outs, which use the same cancelled_at
                    const isVirtualNoShow = (b: Booking) => b.meeting_type === 'virtual' && !b.cancelled_at && isNoShow(b)
                    const isVirtualConnectionIssue = (b: Booking) => b.meeting_type === 'virtual' && !b.cancelled_at && isConnectionIssueDidNotMeet(b)
                    return (
                      <>
                        {bookings.filter(isActive).length} upcoming ·{' '}
                        {bookings.filter(isCompleted).length} completed ·{' '}
                        {bookings.filter(isCancelled).length} cancelled ·{' '}
                        {bookings.filter(isVirtualNoShow).length} no-shows ·{' '}
                        {bookings.filter(isVirtualConnectionIssue).length} connection issue - did not meet ·{' '}
                        {new Set(bookings.filter(isCompleted).map(b => b.student_email)).size} unique students helped
                      </>
                    )
                  })()}
                </p>

    {/* Filters */}
                <div style={{ display: 'flex', gap: 8, flexWrap: 'wrap', marginBottom: 12, alignItems: 'center', justifyContent: 'space-between' }}>
                  <div style={{ display: 'flex', gap: 8, alignItems: 'center', flexWrap: 'wrap' }}>
                    <select
                      value={bookingMeetingType}
                      onChange={e => setBookingMeetingType(e.target.value as any)}
                      style={{ fontSize: 12, padding: '4px 12px', borderRadius: 20, lineHeight: 1, height: 28, width: 'auto' }}
                    >
                      <option value="all">All types</option>
                      <option value="virtual">Virtual</option>
                      <option value="in_person">In Person</option>
                    </select>
                    <select
                      value={bookingStatus}
                      onChange={e => setBookingStatus(e.target.value as any)}
                      style={{ fontSize: 12, padding: '4px 12px', borderRadius: 20, lineHeight: 1, height: 28, width: 'auto' }}
                    >
                    <option value="all">Bookings: All</option>
                      <option value="upcoming">Upcoming</option>
                      <option value="completed">Completed</option>
                      <option value="cancelled">Cancelled</option>
                      <option value="available">Open slots</option>
                      <option value="expired">Expired / unclaimed</option>
                      <option value="issues">No shows / connection issues</option>
                    </select>
                  </div>
                  <div style={{ display: 'flex', gap: 8, alignItems: 'center' }}>
                    <select
                      value={mentorFilter}
                      onChange={e => setMentorFilter(e.target.value)}
                      style={{ fontSize: 12, padding: '4px 12px', borderRadius: 20, lineHeight: 1, height: 28, width: 'auto' }}
                    >
                      <option value="all">All mentors</option>
                      {mentors.filter(m => m.full_name !== process.env.PROGRAM_ACCOUNT_EMAIL).map(m => (
                        <option key={m.id} value={m.full_name}>{m.full_name}</option>
                      ))}
                    </select>
                    <select
                      value={bookingSort}
                      onChange={e => setBookingSort(e.target.value as any)}
                      style={{ fontSize: 12, padding: '4px 12px', borderRadius: 20, lineHeight: 1, height: 28, width: 'auto' }}
                    >
                      <option value="booked_at">Most recent booking</option>
                      <option value="start_time_asc">Appointment date ↑</option>
                      <option value="start_time_desc">Appointment date ↓</option>
                      <option value="student_name">Student name</option>
                    </select>
                  </div>
                </div>

               {bookingStatus !== 'available' && bookingStatus !== 'expired' && <div style={{ background: '#ffffff', border: '0.5px solid #e8e6de', borderRadius: 12, padding: '.75rem 1rem' }}>
              {(() => {
              const uniqueStudentNumbers = new Map<string, number>()
              // In-person walk-ins only get an appointment_slot (and so a
              // start_time) once a mentor picks them up — one cancelled
              // before that never has one. Sorting/grouping by date falls
              // back to when they were cancelled, or else when they booked
              // (walked in), so they land near their actual visit instead
              // of all clumping at one end with no header.
              const effectiveSortTime = (b: any) =>
                (b.appointment_slots as any)?.start_time ?? b.cancelled_at ?? b.booked_at ?? ''
              return bookings.filter(booking => {
                    const startTime = (booking.appointment_slots as any)?.start_time
                    const isPast = startTime ? new Date(startTime) < new Date() : false
                    const mentorName = (booking.appointment_slots as any)?.mentor_profiles?.full_name ?? ''

              if (bookingMeetingType === 'virtual' && booking.meeting_type !== 'virtual') return false
if (bookingMeetingType === 'in_person' && booking.meeting_type !== 'in_person') return false
                    const hasNoShowOrConnectionIssue = booking.survey_responses?.some((s: any) =>
                      s.additional_answers?.no_show === 'Yes' || s.additional_answers?.meet_issue === 'Yes - did not meet'
                    )
                    if (bookingStatus === 'upcoming' && (booking.cancelled_at || isPast)) return false
                    if (bookingStatus === 'completed' && (booking.cancelled_at || !isPast || hasNoShowOrConnectionIssue)) return false
                    if (bookingStatus === 'cancelled' && !booking.cancelled_at) return false
                    if (bookingStatus === 'issues' && !booking.survey_responses?.some((s: any) => s.additional_answers?.no_show === 'Yes' || s.additional_answers?.meet_issue === 'Yes - did not meet')) return false
                    if (mentorFilter !== 'all' && mentorName !== mentorFilter) return false
               return true
                  }).sort((a, b) => {
                    if (bookingSort === 'student_name') return a.student_name.localeCompare(b.student_name)
                    if (bookingSort === 'start_time_asc') {
                      return effectiveSortTime(a).localeCompare(effectiveSortTime(b))
                    }
                    if (bookingSort === 'start_time_desc') {
                      return effectiveSortTime(b).localeCompare(effectiveSortTime(a))
                    }
                return new Date(b.booked_at).getTime() - new Date(a.booked_at).getTime()
              }).reduce((acc: any[], booking, index, arr) => {
                    const startTime = (booking.appointment_slots as any)?.start_time
                    const isPast = startTime ? new Date(startTime) < new Date() : false
                    if (!uniqueStudentNumbers.has(booking.student_email)) {
                      uniqueStudentNumbers.set(booking.student_email, uniqueStudentNumbers.size + 1)
                    }
                    const studentNumber = uniqueStudentNumbers.get(booking.student_email)!
                    const isGroupedByStudent = bookingSort === 'student_name'
                    const isFirstInGroup = !isGroupedByStudent || index === 0 || arr[index - 1].student_email !== booking.student_email
                    const isLastInGroup = !isGroupedByStudent || index === arr.length - 1 || arr[index + 1].student_email !== booking.student_email

                    // Add date header if sorting by date and date changes — falls
                    // back to cancelled_at/booked_at (see effectiveSortTime above)
                    // so a cancelled walk-in with no start_time still gets a
                    // header for its approximate date instead of none at all.
                    const effectiveTime = effectiveSortTime(booking)
                    if ((bookingSort === 'start_time_asc' || bookingSort === 'start_time_desc') && effectiveTime) {
                      const dateStr = new Date(effectiveTime).toLocaleDateString('en-US', {
                        weekday: 'long', month: 'long', day: 'numeric', timeZone: 'America/Los_Angeles'
                      })
                      const prevEffectiveTime = index > 0 ? effectiveSortTime(arr[index-1]) : null
                      const prevDateStr = prevEffectiveTime ? new Date(prevEffectiveTime).toLocaleDateString('en-US', {
                        weekday: 'long', month: 'long', day: 'numeric', timeZone: 'America/Los_Angeles'
                      }) : null
                      
                      if (dateStr !== prevDateStr) {
                        acc.push(
                        <div key={`header-${dateStr}`} style={{ 
                            fontSize: 12, fontWeight: 700, color: '#582C83',
                            padding: '12px 0 4px', borderBottom: '0.5px solid #e8e6de',
                            textTransform: 'uppercase', letterSpacing: '.06em'
                          }}>
                            {dateStr}
                          </div>
                        )
                      }
                    }

                    acc.push(
                   <div key={booking.id} style={{

                      padding: isFirstInGroup ? '10px 0 4px' : '2px 0 4px',
                      borderBottom: isLastInGroup ? '0.5px solid #e8e6de' : 'none',
                    }}>
                     {isFirstInGroup && (
                       <>
                         {/* Top row: name + essay badge */}
                         <div style={{ display: 'flex', alignItems: 'center', gap: 6, marginBottom: 2 }}>
                           {bookingSort === 'student_name' && (
                             <span title="Unique student # within this filtered list" style={{ fontSize: 13, color: '#888780', flexShrink: 0 }}>
                               {studentNumber}.
                             </span>
                           )}
                           <a href={`/mentor/students/${encodeURIComponent((booking as any).student_email)}?from=${activePanel}`} style={{ fontWeight: 500, fontSize: 13, color: '#582C83', textDecoration: 'none' }}>
                             {booking.student_name}
                             {isGroupedByStudent && (
                               <span style={{ color: '#888780', fontWeight: 400 }}>
                                 {' '}({arr.filter((b: any) => b.student_email === booking.student_email && !b.cancelled_at).length})
                               </span>
                             )}
                           </a>
                           {booking.student_essays?.length > 0 && (
                             <a
                               href={`/mentor/students/${encodeURIComponent((booking as any).student_email)}?from=${activePanel}`}
                               style={{ fontSize: 11, padding: '2px 8px', borderRadius: 20, lineHeight: 1, background: '#EEEDFE', color: '#3C3489', textDecoration: 'none', flexShrink: 0 }}
                             >
                               {booking.student_essays.length} essay{booking.student_essays.length !== 1 ? 's' : ''}
                             </a>
                           )}
                         </div>
                         {/* Second row: email */}
                         <p style={{ fontSize: 12, color: '#888780', margin: '0 0 1px' }}>
                           {booking.student_email}
                         </p>
                       </>
                     )}
                      {/* Per-appointment row: SMS status · mentor · date · time + type/status/issue badges */}
                      <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: 8, marginBottom: 2 }}>
                        <p style={{ fontSize: 12, color: '#888780', margin: 0 }}>
                          {startTime ? (
                            <>
                              {(booking.appointment_slots as any)?.mentor_profiles?.full_name?.split(' ')[0]} ·{' '}
                              {new Date(startTime).toLocaleDateString('en-US', { month: 'short', day: 'numeric', timeZone: 'America/Los_Angeles' })} ·{' '}
                              {new Date(startTime).toLocaleTimeString('en-US', { hour: 'numeric', minute: '2-digit', timeZone: 'America/Los_Angeles' })}
                            </>
                          ) : 'No mentor assigned'}
                          {!booking.cancelled_at && (
                            <>
                              {' · '}
                              <span style={{
                                fontWeight: 500,
                                color: !booking.sms_consent ? '#6B7280' : (booking.sms_confirmed_at ? '#15803D' : '#B45309'),
                              }}>
                                {!booking.sms_consent ? 'No SMS consent' : (booking.sms_confirmed_at ? 'Confirmed' : 'No reply')}
                              </span>
                            </>
                          )}
                          {booking.cancelled_at && (
                            <span style={{ color: '#E24B4A', fontWeight: 500 }}>
                              {' · Canceled '}{formatDateTimePST(booking.cancelled_at)}
                            </span>
                          )}
                        </p>
                        <div style={{ display: 'flex', gap: 4, alignItems: 'center', flexWrap: 'wrap', justifyContent: 'flex-end' }}>
<span style={{ fontSize: 11, padding: '1px 6px', borderRadius: 20, lineHeight: 1, background: booking.meeting_type === 'in_person' ? '#FEF3E8' : '#E8F1FD', color: booking.meeting_type === 'in_person' ? '#9A4E00' : '#1A5EA8' }}>                            {booking.meeting_type === 'in_person' ? 'In Person' : 'Virtual'}
                          </span>
                          {(booking.cancelled_at || !(booking as any).survey_responses?.some((s: any) =>
                            s.additional_answers?.no_show === 'Yes' || s.additional_answers?.meet_issue === 'Yes - did not meet'
                          )) && (
                            <span style={{
                              fontSize: 11, padding: '2px 8px', borderRadius: 20, lineHeight: 1, flexShrink: 0,
                              background: booking.cancelled_at ? '#F1EFE8' : (isPast ? '#EEEDFE' : '#E1F5EE'),
                              color: booking.cancelled_at ? '#5F5E5A' : (isPast ? '#3C3489' : '#085041'),
                            }}>
                              {booking.cancelled_at ? 'Cancelled' : (isPast ? 'Completed' : 'Active')}
                            </span>
                          )}
                          {(booking as any).survey_responses?.some((s: any) => s.additional_answers?.no_show === 'Yes') && (
                            <span style={{ fontSize: 12, fontWeight: 700, padding: '3px 10px', borderRadius: 20, lineHeight: 1.6, background: '#E24B4A', color: '#ffffff' }}>
                              No-show
                            </span>
                          )}
                          {(booking as any).survey_responses?.some((s: any) => s.additional_answers?.meet_issue === 'Yes - did not meet') && (
                            <span style={{ fontSize: 11, padding: '1px 6px', borderRadius: 20, lineHeight: 1, background: '#FCEBEB', color: '#791F1F' }}>
                              Connection issue - did not meet
                            </span>
                          )}
                          {(booking as any).survey_responses?.some((s: any) => s.additional_answers?.meet_issue === 'Yes - still met') && (
                            <span style={{ fontSize: 11, padding: '1px 6px', borderRadius: 20, lineHeight: 1, background: '#FAEEDA', color: '#854F0B' }}>
                              Connection issue - still met
                            </span>
                          )}
                          {(booking as any).survey_responses?.some((s: any) => s.additional_answers?.meet_issue === 'Yes') && (
                            <span style={{ fontSize: 11, padding: '1px 6px', borderRadius: 20, lineHeight: 1, background: '#FAEEDA', color: '#854F0B' }}>
                              Connection issue
                            </span>
                          )}
                          <button
                            onClick={() => setExpandedActionsId(expandedActionsId === booking.id ? null : booking.id)}
                            style={{
                              fontSize: 11, padding: '2px 8px', borderRadius: 20, lineHeight: 1.4,
                              background: expandedActionsId === booking.id ? '#EEEDFE' : '#ffffff',
                              color: '#582C83', borderColor: '#C9C5F7', flexShrink: 0,
                            }}
                          >
                            Actions {expandedActionsId === booking.id ? '▴' : '▾'}
                          </button>
                        </div>
                      </div>
                     {expandedActionsId === booking.id && (
                      <div style={{ display: 'flex', flexWrap: 'wrap', gap: 8, alignItems: 'center', background: '#F7F6F2', borderRadius: 8, padding: '8px 10px', marginBottom: 6 }}>

                      {/* Restore button — in-person only, undoes a cancellation
                          (e.g. correcting a walk-in accidentally marked walked
                          out). If a mentor was already on record (helped,
                          then cancelled), no picker needed — just restores
                          to them. If never assigned (e.g. walked out straight
                          from waiting), a mentor has to be picked now. */}
                      {booking.cancelled_at && (
                        (booking as any).appointment_slots ? (
                          <button
                            disabled={restoringId === booking.id}
                            onClick={async () => {
                              setRestoringId(booking.id)
                              const res = await fetch('/api/admin/bookings/restore-in-person', {
                                method: 'POST',
                                headers: { 'Content-Type': 'application/json', ...await getAuthHeader() },
                                body: JSON.stringify({ bookingId: booking.id }),
                              })
                              setRestoringId(null)
                              if (!res.ok) {
                                const data = await res.json().catch(() => ({}))
                                alert(`Failed to restore: ${data.error ?? res.statusText}`)
                                return
                              }
                              loadData()
                            }}
                            style={{ fontSize: 12, padding: '4px 10px', color: '#085041', borderColor: '#A8DDC9', marginTop: 4 }}
                          >
                            {restoringId === booking.id
                              ? 'Restoring...'
                              : (booking.meeting_type === 'in_person' ? 'Mark as helped' : 'Undo cancellation')}
                          </button>
                        ) : (
                          <div style={{ display: 'flex', gap: 8, alignItems: 'center', flexWrap: 'wrap', marginTop: 4 }}>
                            <select
                              value={helpedByMentorId[booking.id] ?? ''}
                              onChange={e => setHelpedByMentorId(prev => ({ ...prev, [booking.id]: e.target.value }))}
                              style={{ fontSize: 12, padding: '4px 8px', height: 30, width: 'auto' }}
                            >
                              <option value="">Helped by...</option>
                              {mentors.filter(m => m.is_active).map(m => (
                                <option key={m.id} value={m.id}>{m.full_name}</option>
                              ))}
                            </select>
                            <button
                              disabled={restoringId === booking.id || !helpedByMentorId[booking.id]}
                              onClick={async () => {
                                setRestoringId(booking.id)
                                const res = await fetch('/api/admin/bookings/restore-in-person', {
                                  method: 'POST',
                                  headers: { 'Content-Type': 'application/json', ...await getAuthHeader() },
                                  body: JSON.stringify({ bookingId: booking.id, mentorId: helpedByMentorId[booking.id] }),
                                })
                                setRestoringId(null)
                                if (!res.ok) {
                                  const data = await res.json().catch(() => ({}))
                                  alert(`Failed to restore: ${data.error ?? res.statusText}`)
                                  return
                                }
                                loadData()
                              }}
                              style={{ fontSize: 12, padding: '4px 10px', background: '#582C83', color: '#ffffff', border: 'none' }}
                            >
                              {restoringId === booking.id ? 'Restoring...' : 'Mark as helped'}
                            </button>
                          </div>
                        )
                      )}

                      {!booking.cancelled_at && !isPast && booking.meeting_type === 'virtual' && (
                        cancellingId === booking.id ? (
                          <>
                            <button
                              onClick={async () => {
                                await fetch(`/api/bookings/${booking.id}/cancel`, { method: 'POST' })
                                setCancellingId(null)
                                loadData()
                              }}
                              style={{ fontSize: 12, padding: '4px 10px', background: '#E24B4A', color: '#ffffff', border: 'none' }}
                            >
                              Confirm
                            </button>
                            <button
                              onClick={() => setCancellingId(null)}
                              style={{ fontSize: 12, padding: '4px 10px' }}
                            >
                              Never mind
                            </button>
                          </>
                       ) : (
                          <button
                            onClick={() => setCancellingId(booking.id)}
                            style={{ fontSize: 12, padding: '4px 10px', color: '#791F1F', borderColor: '#F09595' }}
                          >
                            Cancel
                          </button>
                        )
                      )}

                      {/* Cancel button — completed virtual appointments, for
                          correcting a mistaken record after the fact. Live/
                          upcoming virtual cancellations use the button above
                          instead, which also frees the slot and notifies. */}
                      {!booking.cancelled_at && isPast && booking.meeting_type === 'virtual' && (
                        <button
                          disabled={cancellingId === booking.id}
                          onClick={async () => {
                            setCancellingId(booking.id)
                            const res = await fetch('/api/admin/bookings/cancel-in-person', {
                              method: 'POST',
                              headers: { 'Content-Type': 'application/json', ...await getAuthHeader() },
                              body: JSON.stringify({ bookingId: booking.id }),
                            })
                            setCancellingId(null)
                            if (!res.ok) {
                              const data = await res.json().catch(() => ({}))
                              alert(`Failed to cancel: ${data.error ?? res.statusText}`)
                              return
                            }
                            loadData()
                          }}
                          style={{ fontSize: 12, padding: '4px 10px', color: '#791F1F', borderColor: '#F09595' }}
                        >
                          {cancellingId === booking.id ? 'Canceling...' : 'Mark as canceled'}
                        </button>
                      )}

                      {/* Cancel button — in-person (e.g. correcting a walk-in
                          accidentally marked helped), any date, not just today */}
                      {!booking.cancelled_at && booking.meeting_type === 'in_person' && (
                        cancellingId === booking.id ? (
                          <>
                            <button
                              onClick={async () => {
                                const res = await fetch('/api/admin/bookings/cancel-in-person', {
                                  method: 'POST',
                                  headers: { 'Content-Type': 'application/json', ...await getAuthHeader() },
                                  body: JSON.stringify({ bookingId: booking.id }),
                                })
                                setCancellingId(null)
                                if (!res.ok) {
                                  const data = await res.json().catch(() => ({}))
                                  alert(`Failed to cancel: ${data.error ?? res.statusText}`)
                                  return
                                }
                                loadData()
                              }}
                              style={{ fontSize: 12, padding: '4px 10px', background: '#E24B4A', color: '#ffffff', border: 'none' }}
                            >
                              Confirm
                            </button>
                            <button
                              onClick={() => setCancellingId(null)}
                              style={{ fontSize: 12, padding: '4px 10px' }}
                            >
                              Never mind
                            </button>
                          </>
                       ) : (
                          <button
                            onClick={() => setCancellingId(booking.id)}
                            style={{ fontSize: 12, padding: '4px 10px', color: '#791F1F', borderColor: '#F09595' }}
                          >
                            Mark as walked out
                          </button>
                        )
                      )}

                      {/* Change mentor — in-person, already helped (corrects
                          which mentor the student actually saw), any date */}
                      {!booking.cancelled_at && booking.meeting_type === 'in_person' && (booking as any).appointment_slots && (
                        changingMentorId === booking.id ? (
                          <div style={{ display: 'flex', gap: 6, alignItems: 'center', marginTop: 6 }}>
                            <select
                              value={changeMentorId}
                              onChange={e => setChangeMentorId(e.target.value)}
                              style={{ fontSize: 12, padding: '4px 8px', borderRadius: 6 }}
                            >
                              <option value="">Select mentor</option>
                              {mentors
                                .filter(m => m.is_active && m.id !== (booking.appointment_slots as any)?.mentor_profiles?.id)
                                .map(m => (
                                  <option key={m.id} value={m.id}>{m.full_name}</option>
                                ))
                              }
                            </select>
                            <button
                              onClick={async () => {
                                if (!changeMentorId) return
                                setChangingMentor(true)
                                const res = await fetch('/api/admin/bookings/change-mentor-in-person', {
                                  method: 'POST',
                                  headers: { 'Content-Type': 'application/json', ...await getAuthHeader() },
                                  body: JSON.stringify({ bookingId: booking.id, newMentorId: changeMentorId }),
                                })
                                const data = await res.json().catch(() => ({}))
                                setChangingMentor(false)
                                setChangingMentorId(null)
                                setChangeMentorId('')
                                if (!res.ok) {
                                  alert(data.error ?? 'Failed to change mentor')
                                  return
                                }
                                loadData()
                              }}
                              disabled={!changeMentorId || changingMentor}
                              style={{ fontSize: 12, padding: '4px 10px', background: '#582C83', color: '#ffffff', border: 'none' }}
                            >
                              {changingMentor ? 'Saving...' : 'Confirm'}
                            </button>
                            <button
                              onClick={() => { setChangingMentorId(null); setChangeMentorId('') }}
                              style={{ fontSize: 12, padding: '4px 10px' }}
                            >
                              Never mind
                            </button>
                          </div>
                        ) : (
                          <button
                            onClick={() => setChangingMentorId(booking.id)}
                            style={{ fontSize: 12, padding: '4px 10px', color: '#582C83', borderColor: '#C9C5F7' }}
                          >
                            Change mentor
                          </button>
                        )
                      )}

                      {/* Transfer button */}
                      {!booking.cancelled_at && !isPast && booking.meeting_type === 'virtual' && (
                        transferringId === booking.id ? (
                          <div style={{ display: 'flex', gap: 6, alignItems: 'center', marginTop: 6 }}>
                            <select
                              value={transferMentorId}
                              onChange={e => setTransferMentorId(e.target.value)}
                              style={{ fontSize: 12, padding: '4px 8px', borderRadius: 6 }}
                            >
                              <option value="">Select new mentor</option>
                              {mentors
                                .filter(m => m.is_active && m.id !== (booking.appointment_slots as any)?.mentor_profiles?.id)
                                .map(m => (
                                  <option key={m.id} value={m.id}>{m.full_name}</option>
                                ))
                              }
                            </select>
                            <button
                              onClick={async () => {
                                if (!transferMentorId) return
                                setTransferring(true)
                                const res = await fetch('/api/admin/bookings/transfer', {
                                  method: 'POST',
headers: { 'Content-Type': 'application/json', ...await getAuthHeader() },
                                  body: JSON.stringify({ bookingId: booking.id, newMentorId: transferMentorId }),
                                })
                                const data = await res.json()
                                setTransferring(false)
                                setTransferringId(null)
                                setTransferMentorId('')
                                if (res.ok) {
                                  loadData()
                                } else {
                                  alert(data.error ?? 'Transfer failed')
                                }
                              }}
                              disabled={!transferMentorId || transferring}
                              style={{ fontSize: 12, padding: '4px 10px', background: '#582C83', color: '#fff', border: 'none' }}
                            >
                              {transferring ? 'Transferring...' : 'Confirm'}
                            </button>
                            <button
                              onClick={() => { setTransferringId(null); setTransferMentorId('') }}
                              style={{ fontSize: 12, padding: '4px 10px' }}
                            >
                              Never mind
                            </button>
                          </div>
                        ) : (
                          <button
                            onClick={() => setTransferringId(booking.id)}
                            style={{ fontSize: 12, padding: '4px 10px', color: '#582C83', borderColor: '#C9C5F7' }}
                          >
                            Transfer
                          </button>
                        )
                      )}

                      {/* Reschedule button */}
                      {!booking.cancelled_at && !isPast && booking.meeting_type === 'virtual' && (
                        reschedulingId === booking.id ? (
                          <div style={{ display: 'flex', gap: 6, alignItems: 'center', marginTop: 6, flexWrap: 'wrap' }}>
                            <input
                              type="date"
                              value={rescheduleDate}
                              onChange={e => setRescheduleDate(e.target.value)}
                              style={{ fontSize: 12, padding: '4px 8px', borderRadius: 6 }}
                            />
                            <select
                              value={rescheduleTime}
                              onChange={e => setRescheduleTime(e.target.value)}
                              style={{ fontSize: 12, padding: '4px 8px', borderRadius: 6 }}
                            >
                              <option value="">Select time</option>
                              {timeOptions.map(t => (
                                <option key={t.value} value={t.value}>{t.label}</option>
                              ))}
                            </select>
                            <button
                              onClick={async () => {
                                if (!rescheduleDate || !rescheduleTime) return
                                const slot = booking.appointment_slots as any
                                const durationMs = new Date(slot.end_time).getTime() - new Date(slot.start_time).getTime()
                                const newStart = toLA(rescheduleDate, rescheduleTime)
                                const newEnd = new Date(newStart.getTime() + durationMs)
                                setRescheduling(true)
                                const res = await fetch('/api/admin/bookings/reschedule', {
                                  method: 'POST',
                                  headers: { 'Content-Type': 'application/json', ...await getAuthHeader() },
                                  body: JSON.stringify({
                                    bookingId:    booking.id,
                                    newStartTime: newStart.toISOString(),
                                    newEndTime:   newEnd.toISOString(),
                                  }),
                                })
                                const data = await res.json()
                                setRescheduling(false)
                                setReschedulingId(null)
                                setRescheduleDate('')
                                setRescheduleTime('')
                                if (res.ok) {
                                  loadData()
                                } else {
                                  alert(data.error ?? 'Reschedule failed')
                                }
                              }}
                              disabled={!rescheduleDate || !rescheduleTime || rescheduling}
                              style={{ fontSize: 12, padding: '4px 10px', background: '#582C83', color: '#fff', border: 'none' }}
                            >
                              {rescheduling ? 'Rescheduling...' : 'Confirm'}
                            </button>
                            <button
                              onClick={() => { setReschedulingId(null); setRescheduleDate(''); setRescheduleTime('') }}
                              style={{ fontSize: 12, padding: '4px 10px' }}
                            >
                              Never mind
                            </button>
                          </div>
                        ) : (
                          <button
                            onClick={() => setReschedulingId(booking.id)}
                            style={{ fontSize: 12, padding: '4px 10px', color: '#582C83', borderColor: '#C9C5F7' }}
                          >
                            Reschedule
                          </button>
                        )
                      )}
                      </div>
                     )}
                   </div>
                    )
                    return acc
                  }, [])
              })()}
             </div>}

{bookingStatus === 'available' && bookingMeetingType === 'in_person' && (
                  <div style={{ background: '#ffffff', border: '0.5px solid #e8e6de', borderRadius: 12, padding: '2rem', textAlign: 'center' }}>
                    <p style={{ color: '#888780', fontSize: 13, margin: 0 }}>In-person appointments are walk-in only — no available slots.</p>
                  </div>
                )}

{bookingStatus === 'available' && bookingMeetingType !== 'in_person' && (() => {
  const futureSlots = availableSlots.filter((slot: any) => new Date(slot.start_time) >= new Date())
  return (
                      <div style={{ background: '#ffffff', border: '0.5px solid #e8e6de', borderRadius: 12, padding: '.75rem 1rem' }}>
                    {futureSlots.length === 0 ? (
                      <p style={{ color: '#888780', fontSize: 13, padding: '10px 0' }}>No available slots.</p>
                    ) : (
[...futureSlots].filter((slot: any) => {
                          if (mentorFilter !== 'all' && slot.mentor_profiles?.full_name !== mentorFilter) return false
                          return true
                        }).sort((a, b) => {                          if (bookingSort === 'start_time_desc') return new Date(b.start_time).getTime() - new Date(a.start_time).getTime()
                          if (bookingSort === 'student_name') return (a.mentor_profiles?.full_name ?? '').localeCompare(b.mentor_profiles?.full_name ?? '')
                          return new Date(a.start_time).getTime() - new Date(b.start_time).getTime()
                        }).reduce((acc: any[], slot: any, index: number, arr: any[]) => {
                        // Add a date header whenever the list is in date order and the date changes
                        if (bookingSort !== 'student_name') {
                          const dateStr = new Date(slot.start_time).toLocaleDateString('en-US', {
                            weekday: 'long', month: 'long', day: 'numeric', timeZone: 'America/Los_Angeles'
                          })
                          const prevDateStr = index > 0 ? new Date(arr[index - 1].start_time).toLocaleDateString('en-US', {
                            weekday: 'long', month: 'long', day: 'numeric', timeZone: 'America/Los_Angeles'
                          }) : null
                          if (dateStr !== prevDateStr) {
                            acc.push(
                              <div key={`header-${dateStr}`} style={{
                                fontSize: 12, fontWeight: 700, color: '#582C83',
                                padding: '12px 0 4px', borderBottom: '0.5px solid #e8e6de',
                                textTransform: 'uppercase', letterSpacing: '.06em'
                              }}>
                                {dateStr}
                              </div>
                            )
                          }
                        }

                        const isPast = new Date(slot.start_time) < new Date()
                        acc.push(
                          <div key={slot.id} style={{
                            display: 'flex', alignItems: 'center', gap: 12,
                            padding: '10px 0', borderBottom: '0.5px solid #e8e6de',
                          }}>
                            <div style={{ flex: 1 }}>
                              <p style={{ fontWeight: 500, fontSize: 13, margin: '0 0 2px' }}>
                                {slot.mentor_profiles?.full_name}
                              </p>
                              <p style={{ fontSize: 12, color: '#888780', margin: 0 }}>
                                {formatDateTimePST(slot.start_time)}
                              </p>
                            </div>
                            <span style={{
                              fontSize: 11, padding: '2px 8px', borderRadius: 20, lineHeight: 1,
                              background: isPast ? '#F1EFE8' : '#E1F5EE',
                              color: isPast ? '#5F5E5A' : '#085041',
                            }}>
                              {isPast ? 'Past' : 'Available'}
                            </span>
                         </div>
                        )
                        return acc
                   }, [])
                    )}
                  </div>
  )
})()}

{bookingStatus === 'expired' && (() => {
  const expiredSlots = availableSlots
    .filter((slot: any) => new Date(slot.start_time) < new Date())
    .filter((slot: any) => mentorFilter === 'all' || slot.mentor_profiles?.full_name === mentorFilter)
    .filter((slot: any) => bookingMeetingType === 'all' || slot.meeting_type === bookingMeetingType)

  const weekdayOrder = ['Sunday', 'Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday', 'Saturday']
  const dayCounts: Record<string, number> = {}
  const mentorCounts: Record<string, number> = {}
  expiredSlots.forEach((slot: any) => {
    const day = new Date(slot.start_time).toLocaleDateString('en-US', { weekday: 'long', timeZone: 'America/Los_Angeles' })
    dayCounts[day] = (dayCounts[day] ?? 0) + 1
    const mentorName = slot.mentor_profiles?.full_name ?? 'Unknown'
    mentorCounts[mentorName] = (mentorCounts[mentorName] ?? 0) + 1
  })
  const sortedDays = Object.entries(dayCounts).sort((a, b) => weekdayOrder.indexOf(a[0]) - weekdayOrder.indexOf(b[0]))
  const sortedMentors = Object.entries(mentorCounts).sort((a, b) => b[1] - a[1])

  return (
    <>
      {expiredSlots.length > 0 && (
        <>
        <p style={{ fontWeight: 500, fontSize: 13, margin: '0 0 12px' }}>
          {expiredSlots.length} expired slot{expiredSlots.length !== 1 ? 's' : ''}
        </p>
        <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: 16, marginBottom: 12 }}>
          <div>
            <p style={{ fontSize: 13, fontWeight: 500, margin: '0 0 8px' }}>By day of week</p>
            <div style={{ background: '#ffffff', border: '0.5px solid #e8e6de', borderRadius: 12, padding: '1rem', position: 'relative', height: Math.max(sortedDays.length * 40 + 60, 160) }}>
              <canvas id="bar-expired-by-day" role="img" aria-label="Horizontal bar chart of expired slots by day of week"></canvas>
            </div>
          </div>
          <div>
            <p style={{ fontSize: 13, fontWeight: 500, margin: '0 0 8px' }}>By mentor</p>
            <div style={{ background: '#ffffff', border: '0.5px solid #e8e6de', borderRadius: 12, padding: '1rem', position: 'relative', height: Math.max(sortedMentors.length * 40 + 60, 160) }}>
              <canvas id="bar-expired-by-mentor" role="img" aria-label="Horizontal bar chart of expired slots by mentor"></canvas>
            </div>
          </div>
        </div>
        </>
      )}

      <div style={{ background: '#ffffff', border: '0.5px solid #e8e6de', borderRadius: 12, padding: '.75rem 1rem' }}>
        {expiredSlots.length === 0 ? (
          <p style={{ color: '#888780', fontSize: 13, padding: '10px 0' }}>No expired slots.</p>
        ) : (
          [...expiredSlots].sort((a: any, b: any) => {
            if (bookingSort === 'student_name') return (a.mentor_profiles?.full_name ?? '').localeCompare(b.mentor_profiles?.full_name ?? '')
            if (bookingSort === 'start_time_asc') return new Date(a.start_time).getTime() - new Date(b.start_time).getTime()
            return new Date(b.start_time).getTime() - new Date(a.start_time).getTime()
          }).map((slot: any) => (
            <div key={slot.id} style={{
              display: 'flex', alignItems: 'center', gap: 12,
              padding: '10px 0', borderBottom: '0.5px solid #e8e6de',
            }}>
              <div style={{ flex: 1 }}>
                <p style={{ fontWeight: 500, fontSize: 13, margin: '0 0 2px' }}>
                  {slot.mentor_profiles?.full_name}
                </p>
                <p style={{ fontSize: 12, color: '#888780', margin: 0 }}>
                  {formatDateTimePST(slot.start_time)}
                </p>
              </div>
              <span style={{ fontSize: 11, padding: '2px 8px', borderRadius: 20, lineHeight: 1, background: '#F1EFE8', color: '#5F5E5A' }}>
                {new Date(slot.start_time).toLocaleDateString('en-US', { weekday: 'short', timeZone: 'America/Los_Angeles' })}
              </span>
            </div>
          ))
        )}
      </div>
    </>
  )
})()}
              </div>
            )}

{/* REPORTS */}
            {activePanel === 'reports' && (
              <div data-panel="reports">
            <div style={{ display: 'flex', flexWrap: 'wrap', justifyContent: 'space-between', alignItems: 'center', gap: 8, marginBottom: 20 }}>
                  <div>
                    <h1 style={{ fontSize: 20, fontWeight: 500, margin: '0 0 4px' }}>Reports</h1>
                    <p style={{ fontSize: 13, color: '#888780', margin: 0 }}>Program statistics and demographics</p>
                  </div>
                <div style={{ display: 'flex', flexWrap: 'wrap', gap: 8, alignItems: 'center' }}>
                    {/* Filters everything below: bookings, surveys, and demographics */}
                    <div style={{ display: 'flex', flexWrap: 'wrap', gap: 6 }}>
                      {(['all', 'virtual', 'in_person'] as const).map(t => (
                        <button
                          key={t}
                          onClick={() => setReportsMeetingType(t)}
                          style={{
                            fontSize: 11, padding: '3px 10px', borderRadius: 20, lineHeight: 1,
                            background: reportsMeetingType === t ? '#582C83' : '#ffffff',
                            color: reportsMeetingType === t ? '#ffffff' : '#5F5E5A',
                            border: `0.5px solid ${reportsMeetingType === t ? '#582C83' : '#D3D1C7'}`,
                          }}
                        >
                          {t === 'all' ? 'All' : t === 'virtual' ? 'Virtual' : 'In Person'}
                        </button>
                      ))}
                    </div>
                    {reports && (
                      <button
                       onClick={async () => {
const exportHeaders = await getAuthHeader()
                          const exportRes = await fetch('/api/admin/reports/export', { headers: exportHeaders })
                          const blob = await exportRes.blob()
                          const url = URL.createObjectURL(blob)
                          const a = document.createElement('a')
                          a.href = url
                          a.download = `ot-essay-mentors-${new Date().toISOString().slice(0, 10)}.csv`
                          a.click()
                          URL.revokeObjectURL(url)
                                                }}
                        style={{ fontSize: 12, lineHeight: 1, padding: '4px 10px', display: 'flex', alignItems: 'center', justifyContent: 'center' }}
                      >
                        Export CSV
                      </button>
                    )}
                  </div>
                </div>

                {!reports && !reportsLoading && (
                  <div style={{ background: '#ffffff', border: '0.5px solid #e8e6de', borderRadius: 12, padding: '2rem', textAlign: 'center' }}>
                    <p style={{ color: '#888780', margin: 0 }}>Click "Load reports" to view program statistics.</p>
                  </div>
                )}

                {reports && (
                  <div>
                    {/* Booking stats — grouped by meaning via color: volume
                        (good to see grow, purple) vs. issues to watch (good
                        to see shrink, amber), all in one compact row so a
                        glance tells you which numbers need a second look */}
                    <p style={{ fontSize: 14, fontWeight: 500, margin: '0 0 10px' }}>Bookings</p>
                    <div className="summary-stats-grid" style={{ display: 'grid', gridTemplateColumns: 'repeat(8, 1fr)', gap: 6 }}>
                      {[
                        { label: 'Virtual', value: reports.bookings.virtual, group: 'volume' },
                        { label: 'In person', value: reports.bookings.inPerson, group: 'volume' },
                        { label: 'Unique helped', value: reports.bookings.uniqueStudentsHelped, group: 'volume' },
                        { label: 'Expired slots', value: reports.bookings.unbookedSlots, group: 'volume' },
                        { label: 'Canceled', value: reports.bookings.cancelled, group: 'issue' },
                        { label: 'No shows', value: reports.bookings.noShows, group: 'issue' },
                        { label: 'Issue - no meet', value: reports.bookings.meetIssuesDidNotMeet, group: 'issue' },
                        { label: 'Issue - met', value: reports.bookings.meetIssuesStillMet, group: 'issue' },
                      ].map(stat => (
                        <div
                          key={stat.label}
                          style={{
                            background: stat.group === 'volume' ? '#F0EFFE' : '#FEF3E8',
                            border: `0.5px solid ${stat.group === 'volume' ? '#C9C5F7' : '#F3D9B8'}`,
                            borderRadius: 10, padding: '10px 6px', textAlign: 'center',
                          }}
                        >
                          <p style={{ fontSize: 19, fontWeight: 500, margin: '0 0 4px', color: stat.group === 'volume' ? '#582C83' : '#9A4E00' }}>{stat.value}</p>
                          <p style={{ fontSize: 10.5, color: '#888780', margin: 0 }}>{stat.label}</p>
                        </div>
                      ))}
                    </div>
                    <div style={{ display: 'flex', gap: 16, margin: '10px 0 20px' }}>
                      <span style={{ display: 'flex', alignItems: 'center', gap: 5, fontSize: 11, color: '#5F5E5A' }}>
                        <span style={{ width: 9, height: 9, borderRadius: 2, background: '#582C83' }} />
                        Volume
                      </span>
                      <span style={{ display: 'flex', alignItems: 'center', gap: 5, fontSize: 11, color: '#5F5E5A' }}>
                        <span style={{ width: 9, height: 9, borderRadius: 2, background: '#9A4E00' }} />
                        Issues to watch
                      </span>
                    </div>

                    {/* Survey stats */}
                    {reports.surveys.totalResponses > 0 && (
                      <div style={{ background: '#F0EFFE', border: '0.5px solid #C9C5F7', borderRadius: 12, padding: '1rem', marginBottom: 20 }}>
                        <p style={{ fontSize: 14, fontWeight: 500, margin: '0 0 10px' }}>
                          Student surveys from {reportsMeetingType === 'all' ? 'virtual and in-person' : reportsMeetingType === 'virtual' ? 'virtual' : 'in-person'} appointments ({reports.surveys.totalResponses} responses)
                        </p>
                     {/* Mentor issues - full width, moved to top */}
                      {reports.surveys.mentorIssues?.length > 0 && (
                        <div style={{ marginBottom: 20 }}>
                          <p style={{ fontSize: 13, fontWeight: 500, margin: '0 0 8px' }}>
                            Flagged mentor issues
                          </p>
                          <div style={{ display: 'flex', flexWrap: 'wrap', gap: 16, marginBottom: 8, fontSize: 12, color: '#888780' }}>
                            <span style={{ display: 'flex', alignItems: 'center', gap: 4 }}>
                              <span style={{ width: 10, height: 10, borderRadius: 2, background: '#C9851A' }} />
                              Late
                            </span>
                            <span style={{ display: 'flex', alignItems: 'center', gap: 4 }}>
                              <span style={{ width: 10, height: 10, borderRadius: 2, background: '#E24B4A' }} />
                              Wouldn't work with again
                            </span>
                            <span style={{ display: 'flex', alignItems: 'center', gap: 4 }}>
                              <span style={{ width: 10, height: 10, borderRadius: 2, background: '#888780' }} />
                              No next steps given
                            </span>
                          </div>
                          <div style={{ background: '#ffffff', border: '0.5px solid #e8e6de', borderRadius: 12, padding: '1rem', position: 'relative', height: Math.max(reports.surveys.mentorIssues.length * 40 + 80, 160) }}>
                            <canvas id="mentor-issues-chart" role="img" aria-label="Bar chart of flagged mentor issues by type"></canvas>
                          </div>
                        </div>
                      )}

                      <div style={{ background: '#ffffff', border: '0.5px solid #e8e6de', borderRadius: 12, padding: '1rem', display: 'flex', flexDirection: 'column', gap: 18, marginBottom: 20 }}>
                          {/* Ease of connecting / Mentor on time — not asked of in-person students */}
                          {reportsMeetingType !== 'in_person' && reports.surveys.avgRating !== null && (
                            <RatingBar question="Ease of connecting" rating={reports.surveys.avgRating} />
                          )}
                          {reportsMeetingType !== 'in_person' && (
                            <SurveyBar question="Mentor on time" entries={reports.surveys.mentorOnTime} />
                          )}
                          <SurveyBar question="Gave next steps" entries={reports.surveys.nextSteps} />
                          <SurveyBar question="Would work with mentor again" entries={reports.surveys.workAgain} />
                      </div>

                      {/* How heard - full width */}
                      {reports.surveys.howHeard?.length > 0 && (
                        <div style={{ gridColumn: '1 / -1' }}>
                          <p style={{ fontSize: 13, fontWeight: 500, margin: '0 0 8px' }}>
                            How they heard / comments ({reports.surveys.howHeard.length})
                          </p>
                          <div style={{ background: '#ffffff', border: '0.5px solid #e8e6de', borderRadius: 12, padding: '.75rem 1rem', maxHeight: showAllComments ? 'none' : 200, overflow: 'hidden' }}>
                            {reports.surveys.howHeard.map((answer: string, i: number) => (
                              <p key={i} style={{ margin: '0 0 6px', fontSize: 13, color: '#2C2C2A', borderBottom: '0.5px solid #e8e6de', paddingBottom: 6 }}>
                                "{answer}"
                              </p>
                            ))}
                          </div>
                       {reports.surveys.howHeard.length > 4 && (
                            <button
                              onClick={() => setShowAllComments(!showAllComments)}
                              style={{ fontSize: 12, marginTop: 8 }}
                            >
                              {showAllComments ? 'Show less' : `Show all ${reports.surveys.howHeard.length} comments`}
                            </button>
                          )}
                        </div>
                      )}

                    </div>
                    )}
                    
               {/* Demographics */}
                    <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: 10 }}>
                      <p style={{ fontSize: 14, fontWeight: 500, margin: 0 }}>Intake form responses &amp; mentor activity</p>
                    </div>
                    <div className="flex-row" style={{ display: 'flex', gap: 14, flexWrap: 'nowrap', overflowX: 'auto', alignItems: 'center', marginBottom: 14, fontSize: 12, color: '#5F5E5A', paddingBottom: 2 }}>
                      {([
                        { key: 'upcoming', label: 'Upcoming' },
                        { key: 'completed', label: 'Completed' },
                        { key: 'cancelled', label: 'Cancelled' },
                        { key: 'no_show', label: 'No-shows' },
                        { key: 'connection_issue', label: 'Connection issue' },
                      ] as const).map(({ key, label }) => (
                        <label key={key} style={{ display: 'flex', alignItems: 'center', gap: 5, cursor: 'pointer', flexShrink: 0, whiteSpace: 'nowrap' }}>
                          <input
                            type="checkbox"
                            checked={pendingDemographicsCategories.includes(key)}
                            onChange={e => {
                              setPendingDemographicsCategories(prev =>
                                e.target.checked ? [...prev, key] : prev.filter(c => c !== key)
                              )
                            }}
                          />
                          {label}
                        </label>
                      ))}
                      <button
                        onClick={() => setDemographicsCategories(pendingDemographicsCategories)}
                        disabled={[...pendingDemographicsCategories].sort().join(',') === [...demographicsCategories].sort().join(',')}
                        style={{
                          fontSize: 11, padding: '3px 12px', borderRadius: 20, lineHeight: 1, background: '#582C83', color: '#ffffff', border: 'none',
                          opacity: [...pendingDemographicsCategories].sort().join(',') === [...demographicsCategories].sort().join(',') ? 0.5 : 1,
                          flexShrink: 0, whiteSpace: 'nowrap',
                        }}
                      >
                        Apply
                      </button>
                    </div>
                    <div className="demographics-pie-grid" style={{ display: 'grid', gridTemplateColumns: '1fr 1fr 1fr', gap: 16 }}>

                 {/* Mentor activity */}
                      <div style={{ gridColumn: '1 / -1' }}>
                        <p style={{ fontSize: 14, fontWeight: 500, margin: '0 0 10px' }}>Mentor appointments</p>
                        <div style={{ background: '#ffffff', border: '0.5px solid #e8e6de', borderRadius: 12, padding: '1rem', position: 'relative', height: Math.max((reports.mentorActivity ?? []).length * 32 + 40, 160) }}>
                          <canvas id="bar-mentor-activity" role="img" aria-label="Horizontal bar chart of appointments per mentor"></canvas>
                        </div>
                      </div>

                 {/* Teacher distribution */}
                      <div>
                        <p style={{ fontSize: 14, fontWeight: 500, margin: '0 0 10px' }}>Senior English teacher</p>
                        <div style={{ background: '#ffffff', border: '0.5px solid #e8e6de', borderRadius: 12, padding: '.75rem 1rem' }}>
                          <div style={{ position: 'relative', height: 200 }}>
                            <canvas id="pie-teachers" role="img" aria-label="Pie chart of senior English and advisory teacher distribution"></canvas>
                          </div>
                          <PieLegend entries={reports.demographics.teachers ?? []} />
                        </div>
                      </div>

                      {/* Private counselor */}
                      <div>
                        <p style={{ fontSize: 14, fontWeight: 500, margin: '0 0 10px' }}>Using private counselor</p>
                        <div style={{ background: '#ffffff', border: '0.5px solid #e8e6de', borderRadius: 12, padding: '.75rem 1rem' }}>
                          <div style={{ position: 'relative', height: 200 }}>
                            <canvas id="pie-private-counselor" role="img" aria-label="Pie chart of private counselor usage responses"></canvas>
                          </div>
                          <PieLegend entries={reports.demographics.privateCounselor ?? []} />
                        </div>
                      </div>

  {/* What they want help with */}
                      <div>
                        <p style={{ fontSize: 14, fontWeight: 500, margin: '0 0 10px' }}>What students want help with</p>
                        <div style={{ background: '#ffffff', border: '0.5px solid #e8e6de', borderRadius: 12, padding: '.75rem 1rem' }}>
                          <div style={{ position: 'relative', height: 200 }}>
                            <canvas id="pie-help-with" role="img" aria-label="Pie chart of what students want help with"></canvas>
                          </div>
                          <PieLegend entries={reports.demographics.helpWith ?? []} />
                        </div>
                      </div>

                      {/* LGBTQ */}
                      <div>
                        <p style={{ fontSize: 14, fontWeight: 500, margin: '0 0 10px' }}>LGBTQIAA+ / Gender nonconforming</p>
                        <div style={{ background: '#ffffff', border: '0.5px solid #e8e6de', borderRadius: 12, padding: '.75rem 1rem' }}>
                          <div style={{ position: 'relative', height: 200 }}>
                            <canvas id="pie-lgbtq" role="img" aria-label="Pie chart of LGBTQIAA+ and gender nonconforming responses"></canvas>
                          </div>
                          <PieLegend entries={reports.demographics.lgbtq ?? []} />
                        </div>
                      </div>

                      {/* Immigrants */}
                      <div>
                        <p style={{ fontSize: 14, fontWeight: 500, margin: '0 0 10px' }}>Immigrant family</p>
                        <div style={{ background: '#ffffff', border: '0.5px solid #e8e6de', borderRadius: 12, padding: '.75rem 1rem' }}>
                          <div style={{ position: 'relative', height: 200 }}>
                            <canvas id="pie-immigrants" role="img" aria-label="Pie chart of immigrant family status responses"></canvas>
                          </div>
                          <PieLegend entries={shortenImmigrantEntries(reports.demographics.immigrants ?? [])} />
                        </div>
                      </div>

  {/* First gen */}
                      <div>
                        <p style={{ fontSize: 14, fontWeight: 500, margin: '0 0 10px' }}>First in family going to college</p>
                        <div style={{ background: '#ffffff', border: '0.5px solid #e8e6de', borderRadius: 12, padding: '.75rem 1rem' }}>
                          <div style={{ position: 'relative', height: 200 }}>
                            <canvas id="pie-first-gen" role="img" aria-label="Pie chart of first generation college student responses"></canvas>
                          </div>
                          <PieLegend entries={reports.demographics.firstGen ?? []} />
                        </div>
                      </div>

                  {/* Ethnicity - full width */}
                      <div style={{ gridColumn: '1 / -1' }}>
                          <p style={{ fontSize: 14, fontWeight: 500, margin: '0 0 10px' }}>Ethnicity</p>
                        <div style={{ background: '#ffffff', border: '0.5px solid #e8e6de', borderRadius: 12, padding: '1rem', position: 'relative', height: Math.max(reports.demographics.ethnicity.length * 40 + 60, 160) }}>
                          <canvas id="bar-ethnicity" role="img" aria-label="Horizontal bar chart of ethnicity responses, students may select multiple"></canvas>
                        </div>
                        {reports.demographics.ethnicityOther?.length > 0 && (
                          <p style={{ fontSize: 12, color: '#5F5E5A', margin: '8px 0 0' }}>
                            <strong>Other responses:</strong> {reports.demographics.ethnicityOther.join(', ')}
                          </p>
                        )}
                      </div>

                   </div>
                  </div>
                )}
              </div>
            )}
            {/* FALL SURVEY RESULTS */}
            {activePanel === 'fallsurvey' && (
              <div>
                <h1 style={{ fontSize: 20, fontWeight: 500, margin: '0 0 4px' }}>Fall Survey</h1>
                <p style={{ fontSize: 13, color: '#888780', margin: '0 0 24px' }}>
                  Responses to the end-of-fall student survey.
                </p>

                {fallSurveyResultsLoading && <p style={{ color: '#888780' }}>Loading...</p>}

                {fallSurveyResults && !fallSurveyResultsLoading && (
                  <>
                    <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(140px, 1fr))', gap: 12, marginBottom: 20 }}>
                      {[
                        { label: 'Invited',        value: fallSurveyResults.totalInvited },
                        { label: 'Responded',      value: fallSurveyResults.totalResponded },
                        { label: 'Response rate',  value: fallSurveyResults.responseRate != null ? `${Math.round(fallSurveyResults.responseRate * 100)}%` : '—' },
                      ].map(stat => (
                        <div key={stat.label} style={{ background: '#ffffff', border: '0.5px solid #e8e6de', borderRadius: 12, padding: '1rem' }}>
                          <p style={{ fontSize: 22, fontWeight: 600, margin: '0 0 2px' }}>{stat.value}</p>
                          <p style={{ fontSize: 12, color: '#888780', margin: 0 }}>{stat.label}</p>
                        </div>
                      ))}
                    </div>

                    <div style={{ background: '#ffffff', border: '0.5px solid #e8e6de', borderRadius: 12, padding: '.75rem 1rem', marginBottom: 20 }}>
                      <p style={{ fontSize: 14, fontWeight: 500, margin: '0 0 10px' }}>Average ratings (1–5)</p>
                      <div style={{ position: 'relative', height: Math.max(fallSurveyResults.ratingAverages.length * 32 + 40, 160) }}>
                        <canvas id="bar-fallsurvey-ratings" role="img" aria-label="Horizontal bar chart of average fall survey ratings, 1 to 5"></canvas>
                      </div>
                      <div style={{ paddingTop: 14, borderTop: '0.5px solid #f0efe9', marginTop: 14 }}>
                        <SurveyBar
                          question="Program mentors were the only ones who helped"
                          entries={[['Yes', fallSurveyResults.onlyMentorHelped.yes], ['No', fallSurveyResults.onlyMentorHelped.no]]}
                        />
                      </div>
                    </div>

                    {fallSurveyResults.mentorCounts.length > 0 && (
                      <div style={{ background: '#ffffff', border: '0.5px solid #e8e6de', borderRadius: 12, padding: '.75rem 1rem', marginBottom: 20 }}>
                        <p style={{ fontSize: 14, fontWeight: 500, margin: '0 0 10px' }}>Mentors seen (by response)</p>
                        <div style={{ position: 'relative', height: Math.max(fallSurveyResults.mentorCounts.length * 32 + 20, 160) }}>
                          <canvas id="bar-fallsurvey-mentors" role="img" aria-label="Horizontal bar chart of how many fall survey responses mention each mentor"></canvas>
                        </div>
                      </div>
                    )}

                    {(() => {
                      const withComments = fallSurveyResults.responses.filter((r: any) => r.additional_comments)
                      return (
                        <>
                          <p style={{ fontWeight: 500, fontSize: 14, margin: '0 0 10px' }}>Comments ({withComments.length})</p>
                          {withComments.length === 0 && (
                            <p style={{ fontSize: 13, color: '#888780' }}>No comments yet.</p>
                          )}
                          {withComments.map((r: any) => (
                            <div key={r.id} style={{ background: '#ffffff', border: '0.5px solid #e8e6de', borderRadius: 12, padding: '1rem', marginBottom: 10 }}>
                              <p style={{ fontWeight: 500, fontSize: 14, margin: '0 0 4px' }}>{r.student_name || r.student_email}</p>
                              <p style={{ fontSize: 13, color: '#5F5E5A', margin: '6px 0 0', fontStyle: 'italic' }}>
                                "{r.additional_comments}"{r.is_anonymous_to_mentor ? ' (anonymous to mentor)' : ''}
                              </p>
                            </div>
                          ))}
                        </>
                      )
                    })()}
                  </>
                )}
              </div>
            )}
{/* COLLEGE OUTCOMES */}
            {activePanel === 'collegeoutcomes' && (
              <div>
                <h1 style={{ fontSize: 20, fontWeight: 500, margin: '0 0 4px' }}>College Outcomes</h1>
                <p style={{ fontSize: 13, color: '#888780', margin: '0 0 20px' }}>
                  What students have told us about their admissions decisions.
                </p>
                {collegeOutcomesLoading || !collegeOutcomesResults ? (
                  <p style={{ fontSize: 13, color: '#888780' }}>Loading...</p>
                ) : collegeOutcomesResults.collegeOutcomes.length === 0 ? (
                  <p style={{ fontSize: 13, color: '#888780' }}>No decisions reported yet.</p>
                ) : (
                  <>
                    {(() => {
                      const decisionLabels: Record<string, string> = { accepted: 'Accepted', rejected: 'Rejected', waitlisted: 'Waitlisted' }
                      const decisionColors: Record<string, { bg: string; color: string }> = {
                        accepted:   { bg: '#E1F5EE', color: '#085041' },
                        rejected:   { bg: '#FCEBEB', color: '#791F1F' },
                        waitlisted: { bg: '#FAEEDA', color: '#854F0B' },
                      }
                      return (
                        <>
                          <div style={{ display: 'flex', gap: 16, marginBottom: 14, fontSize: 13 }}>
                            {collegeOutcomesResults.decisionCounts.map(([decision, count]: [string, number]) => (
                              <span key={decision} style={{ display: 'inline-flex', alignItems: 'center', gap: 6 }}>
                                <span style={{ padding: '2px 8px', borderRadius: 20, fontSize: 12, fontWeight: 500, background: decisionColors[decision]?.bg ?? '#F1EFE8', color: decisionColors[decision]?.color ?? '#5F5E5A' }}>
                                  {decisionLabels[decision] ?? decision}
                                </span>
                                {count}
                              </span>
                            ))}
                          </div>
                          {(() => {
                            // School is free text, so this only catches casing/spacing
                            // differences ("Harvard" vs "harvard") — not spelled-out
                            // variants like "Harvard University" vs "Harvard".
                            const repeated = collegeOutcomesResults.schoolCounts.filter(([, count]: [string, number]) => count > 1)
                            return repeated.length > 0 && (
                              <div style={{ marginBottom: 14, fontSize: 13 }}>
                                <span style={{ color: '#888780', marginRight: 8 }}>Mentioned more than once:</span>
                                {repeated.map(([school, count]: [string, number]) => (
                                  <span key={school} style={{ display: 'inline-flex', alignItems: 'center', gap: 4, marginRight: 14 }}>
                                    <span style={{ fontWeight: 500 }}>{school}</span>
                                    <span style={{ color: '#888780' }}>({count})</span>
                                  </span>
                                ))}
                              </div>
                            )
                          })()}
                          {collegeOutcomesResults.collegeOutcomes.map((o: any) => (
                            <div key={o.id} style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', background: '#ffffff', border: '0.5px solid #e8e6de', borderRadius: 12, padding: '.75rem 1rem', marginBottom: 8 }}>
                              <div>
                                <p style={{ fontWeight: 500, fontSize: 14, margin: '0 0 2px' }}>{o.studentName || o.studentEmail}</p>
                                <p style={{ fontSize: 13, color: '#5F5E5A', margin: 0 }}>{o.schoolName}</p>
                              </div>
                              <span style={{ padding: '3px 10px', borderRadius: 20, fontSize: 12, fontWeight: 500, background: decisionColors[o.decision]?.bg ?? '#F1EFE8', color: decisionColors[o.decision]?.color ?? '#5F5E5A' }}>
                                {decisionLabels[o.decision] ?? o.decision}
                              </span>
                            </div>
                          ))}
                        </>
                      )
                    })()}
                  </>
                )}
              </div>
            )}
{/* WALK-IN QUEUE */}
            {activePanel === 'walkin' && (
              <div>
                <h1 style={{ fontSize: 20, fontWeight: 500, margin: '0 0 4px' }}>Walk-in Queue</h1>
                <p style={{ fontSize: 13, color: '#888780', margin: '0 0 20px' }}>
                  {new Date().toLocaleDateString('en-US', { weekday: 'long', year: 'numeric', month: 'long', day: 'numeric', timeZone: 'America/Los_Angeles' })}
                </p>

                <div style={{ marginBottom: 24 }}>
                  <h2 style={{ fontSize: 15, fontWeight: 500, margin: '0 0 4px' }}>
                    Currently available for walk-ins
                  </h2>
                  {mentors.filter(m => m.is_active && m.is_in_person_available).length === 0 ? (
                    <div style={{ background: '#ffffff', border: '0.5px solid #e8e6de', borderRadius: 12, padding: '.75rem 1rem' }}>
                      <p style={{ color: '#888780', margin: 0, fontSize: 13 }}>No mentors currently marked available for walk-ins.</p>
                    </div>
                  ) : (
                    <div style={{ background: '#ffffff', border: '0.5px solid #e8e6de', borderRadius: 12, padding: '.75rem 1rem', display: 'flex', flexWrap: 'wrap', gap: 8 }}>
                      {mentors.filter(m => m.is_active && m.is_in_person_available).map(m => (
                        <span key={m.id} style={{ fontSize: 12, padding: '3px 10px', borderRadius: 20, lineHeight: 1, background: '#E1F5EE', color: '#085041' }}>
                          {m.full_name}
                        </span>
                      ))}
                    </div>
                  )}
                </div>

                {mentorAvailabilityLog.length > 0 && (
                  <div style={{ marginBottom: 24 }}>
                    <h2 style={{ fontSize: 15, fontWeight: 500, margin: '0 0 4px' }}>
                      Who toggled in-person availability today
                    </h2>
                    <p style={{ fontSize: 12, color: '#888780', margin: '0 0 10px' }}>
                      So you know who to ask about the queue on a given day.
                    </p>
                    <div style={{ background: '#ffffff', border: '0.5px solid #e8e6de', borderRadius: 12, padding: '.75rem 1rem' }}>
                      {mentorAvailabilityLog.map((entry: any) => (
                        <div key={entry.id} style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: 8, padding: '6px 0', borderBottom: '0.5px solid #e8e6de' }}>
                          <p style={{ fontSize: 13, margin: 0 }}>{entry.mentor_profiles?.full_name ?? 'Unknown mentor'}</p>
                          <span style={{
                            fontSize: 12, padding: '2px 8px', borderRadius: 20, lineHeight: 1,
                            background: entry.is_available ? '#E1F5EE' : '#F1EFE8',
                            color:      entry.is_available ? '#085041' : '#5F5E5A',
                          }}>
                            {entry.is_available ? 'Available' : 'Unavailable'} · {formatDateTimePST(entry.toggled_at)}
                          </span>
                        </div>
                      ))}
                    </div>
                  </div>
                )}

                {unresolvedWalkins.length > 0 && (
                  <div style={{ marginBottom: 24 }}>
                    <h2 style={{ fontSize: 15, fontWeight: 500, margin: '0 0 4px', color: '#791F1F' }}>
                      Unresolved from previous days
                    </h2>
                    <p style={{ fontSize: 12, color: '#888780', margin: '0 0 10px' }}>
                      These students checked in but were never marked helped or walked out — likely no mentor was available that day.
                    </p>
                    <div style={{ background: '#FCEBEB', border: '0.5px solid #F09595', borderRadius: 12, padding: '.75rem 1rem' }}>
                      {unresolvedWalkins.map((entry: any) => (
                        <div key={entry.id} style={{ display: 'flex', alignItems: 'center', gap: 8, padding: '10px 0', borderBottom: '0.5px solid #F0C8C8', flexWrap: 'wrap' }}>
                          <div style={{ flex: 1, minWidth: 160 }}>
                            <p style={{ fontWeight: 500, fontSize: 13, margin: 0, color: '#2C2C2A' }}>{entry.student_name}</p>
                            <p style={{ fontSize: 12, color: '#888780', margin: '2px 0 0' }}>
                              {entry.student_email} · Checked in {formatDateTimePST(entry.checked_in_at)}
                            </p>
                          </div>
                          <select
                            value={helpedByMentorId[entry.id] ?? ''}
                            onChange={e => setHelpedByMentorId(prev => ({ ...prev, [entry.id]: e.target.value }))}
                            style={{ fontSize: 12, padding: '4px 8px', height: 30, width: 'auto' }}
                          >
                            <option value="">Helped by...</option>
                            {mentors.filter(m => m.is_active).map(m => (
                              <option key={m.id} value={m.id}>{m.full_name}</option>
                            ))}
                          </select>
                          <button
                            disabled={resolvingWalkinId === entry.id || !helpedByMentorId[entry.id]}
                            onClick={() => markWalkinHelped(entry.id)}
                            style={{ fontSize: 12, padding: '5px 14px', flexShrink: 0, background: '#582C83', color: '#ffffff', border: 'none' }}
                          >
                            {resolvingWalkinId === entry.id ? 'Marking...' : 'Mark as helped'}
                          </button>
                          <button
                            disabled={resolvingWalkinId === entry.id}
                            onClick={async () => {
                              setResolvingWalkinId(entry.id)
                              const res = await fetch(`/api/mentor/walkin-queue/${entry.id}/walkout`, {
                                method: 'POST',
                                headers: await getAuthHeader(),
                              })
                              setResolvingWalkinId(null)
                              if (!res.ok) {
                                const data = await res.json().catch(() => ({}))
                                alert(`Failed to mark as walked out: ${data.error ?? res.statusText}`)
                                return
                              }
                              loadData()
                            }}
                            style={{ fontSize: 12, padding: '5px 14px', flexShrink: 0 }}
                          >
                            {resolvingWalkinId === entry.id ? 'Marking...' : 'Mark as walked out'}
                          </button>
                        </div>
                      ))}
                    </div>
                  </div>
                )}

                <h2 style={{ fontSize: 15, fontWeight: 500, margin: '0 0 10px' }}>
                  Today's walk-in students
                </h2>
                {walkinQueue.length === 0 ? (
                  <div style={{ background: '#ffffff', border: '0.5px solid #e8e6de', borderRadius: 12, padding: '2rem', textAlign: 'center' }}>
                    <p style={{ color: '#888780', margin: 0 }}>No walk-in students today.</p>
                  </div>
                ) : (
                  <div style={{ background: '#ffffff', border: '0.5px solid #e8e6de', borderRadius: 12, padding: '.75rem 1rem' }}>
                    {walkinQueue.map((entry: any, index: number) => (
                      <div key={entry.id} style={{ display: 'flex', alignItems: 'center', gap: 12, padding: '10px 0', borderBottom: '0.5px solid #e8e6de' }}>
                        <div style={{
                          width: 28, height: 28, borderRadius: '50%',
                          background: entry.status === 'helped' ? '#E1F5EE' : entry.status === 'walked_out' ? '#F1EFE8' : '#EEEDFE',
                          display: 'flex', alignItems: 'center', justifyContent: 'center',
                          fontSize: 12, fontWeight: 500, flexShrink: 0,
                          color: entry.status === 'helped' ? '#085041' : entry.status === 'walked_out' ? '#5F5E5A' : '#3C3489',
                        }}>
                          {index + 1}
                        </div>
                        <div style={{ flex: 1 }}>
                          <div style={{ display: 'flex', alignItems: 'center', gap: 8 }}>
                            <p style={{ fontWeight: 500, fontSize: 13, margin: 0 }}>{entry.student_name}</p>
                            {entry.status === 'helped' && (
                              <span style={{ fontSize: 11, padding: '1px 6px', borderRadius: 20, lineHeight: 1, background: '#E1F5EE', color: '#085041' }}>
                                Helped by {entry.mentor_profiles?.full_name?.split(' ')[0] ?? 'a mentor'}
                              </span>
                            )}
                            {entry.status === 'walked_out' && (
                              <span style={{ fontSize: 11, padding: '1px 6px', borderRadius: 20, lineHeight: 1, background: '#F1EFE8', color: '#5F5E5A' }}>
                                Walked out
                              </span>
                            )}
                            {entry.status === 'waiting' && (
                              <span style={{ fontSize: 11, padding: '1px 6px', borderRadius: 20, lineHeight: 1, background: '#EEEDFE', color: '#3C3489' }}>
                                Waiting
                              </span>
                            )}
                          </div>
                          <p style={{ fontSize: 12, color: '#888780', margin: '2px 0 0' }}>
                            {entry.student_email} · Checked in {formatDateTimePST(entry.checked_in_at)}
                          </p>
                          {entry.status === 'waiting' && (
                            <div style={{ display: 'flex', gap: 8, alignItems: 'center', flexWrap: 'wrap', marginTop: 6 }}>
                              <select
                                value={helpedByMentorId[entry.id] ?? ''}
                                onChange={e => setHelpedByMentorId(prev => ({ ...prev, [entry.id]: e.target.value }))}
                                style={{ fontSize: 12, padding: '4px 8px', height: 30, width: 'auto' }}
                              >
                                <option value="">Helped by...</option>
                                {mentors.filter(m => m.is_active).map(m => (
                                  <option key={m.id} value={m.id}>{m.full_name}</option>
                                ))}
                              </select>
                              <button
                                disabled={resolvingWalkinId === entry.id || !helpedByMentorId[entry.id]}
                                onClick={() => markWalkinHelped(entry.id)}
                                style={{ fontSize: 12, padding: '5px 14px', flexShrink: 0, background: '#582C83', color: '#ffffff', border: 'none' }}
                              >
                                {resolvingWalkinId === entry.id ? 'Marking...' : 'Mark as helped'}
                              </button>
                              <button
                                disabled={resolvingWalkinId === entry.id}
                                onClick={async () => {
                                  setResolvingWalkinId(entry.id)
                                  const res = await fetch(`/api/mentor/walkin-queue/${entry.id}/walkout`, {
                                    method: 'POST',
                                    headers: await getAuthHeader(),
                                  })
                                  setResolvingWalkinId(null)
                                  if (!res.ok) {
                                    const data = await res.json().catch(() => ({}))
                                    alert(`Failed to mark as walked out: ${data.error ?? res.statusText}`)
                                    return
                                  }
                                  loadData()
                                }}
                                style={{ fontSize: 12, padding: '5px 14px', flexShrink: 0 }}
                              >
                                {resolvingWalkinId === entry.id ? 'Marking...' : 'Mark as walked out'}
                              </button>
                            </div>
                          )}
                          {entry.status === 'helped' && (
                            <div style={{ marginTop: 6 }}>
                              <button
                                disabled={resolvingWalkinId === entry.id}
                                onClick={async () => {
                                  setResolvingWalkinId(entry.id)
                                  const res = await fetch(`/api/mentor/walkin-queue/${entry.id}/walkout`, {
                                    method: 'POST',
                                    headers: await getAuthHeader(),
                                  })
                                  setResolvingWalkinId(null)
                                  if (!res.ok) {
                                    const data = await res.json().catch(() => ({}))
                                    alert(`Failed to mark as walked out: ${data.error ?? res.statusText}`)
                                    return
                                  }
                                  loadData()
                                }}
                                style={{ fontSize: 12, padding: '5px 14px', flexShrink: 0, color: '#791F1F', borderColor: '#F09595' }}
                              >
                                {resolvingWalkinId === entry.id ? 'Marking...' : 'Mark as walked out'}
                              </button>
                            </div>
                          )}
                          {entry.status === 'walked_out' && (
                            <div style={{ display: 'flex', gap: 8, alignItems: 'center', flexWrap: 'wrap', marginTop: 6 }}>
                              <select
                                value={helpedByMentorId[entry.id] ?? ''}
                                onChange={e => setHelpedByMentorId(prev => ({ ...prev, [entry.id]: e.target.value }))}
                                style={{ fontSize: 12, padding: '4px 8px', height: 30, width: 'auto' }}
                              >
                                <option value="">Helped by...</option>
                                {mentors.filter(m => m.is_active).map(m => (
                                  <option key={m.id} value={m.id}>{m.full_name}</option>
                                ))}
                              </select>
                              <button
                                disabled={resolvingWalkinId === entry.id || !helpedByMentorId[entry.id]}
                                onClick={() => markWalkinHelped(entry.id)}
                                style={{ fontSize: 12, padding: '5px 14px', flexShrink: 0, background: '#582C83', color: '#ffffff', border: 'none' }}
                              >
                                {resolvingWalkinId === entry.id ? 'Marking...' : 'Mark as helped'}
                              </button>
                            </div>
                          )}
                        </div>
                      </div>
                    ))}
                  </div>
                )}
              </div>
            )}
            {/* SETTINGS */}
{activePanel === 'program' && (
                <div>
                <h1 style={{ fontSize: 20, fontWeight: 500, margin: '0 0 4px' }}>Program Settings</h1>
                <p style={{ fontSize: 13, color: '#888780', margin: '0 0 20px' }}>
                  Configure program-wide settings
                </p>
                <div style={{ background: '#ffffff', border: '0.5px solid #e8e6de', borderRadius: 12, padding: '1.25rem' }}>
                  <div style={{ marginBottom: 16 }}>
                    <label style={{ display: 'block', fontSize: 12, fontWeight: 500, color: '#5F5E5A', marginBottom: 4 }}>
                      Program end date
                    </label>
                    <p style={{ fontSize: 12, color: '#888780', margin: '0 0 8px' }}>
                      Mentors cannot schedule appointments beyond this date
                    </p>
                    <input
                      type="date"
                      value={programEndDate}
                      onChange={e => setProgramEndDate(e.target.value)}
                      style={{ width: 200, boxSizing: 'border-box' }}
                    />
                  </div>
                  <button
                    onClick={async () => {
                      await supabase
                        .from('program_settings')
                        .upsert({ key: 'program_end_date', value: programEndDate })
                      alert('Program end date saved!')
                    }}
                    style={{ background: '#582C83', color: '#ffffff', border: 'none', fontSize: 13, padding: '8px 16px' }}
                  >
                    Save
                  </button>
               </div>
              </div>
            )}

            {/* END SESSION */}
            {activePanel === 'session' && (
              <div>
                <h1 style={{ fontSize: 20, fontWeight: 500, margin: '0 0 4px' }}>End Session</h1>
                <p style={{ fontSize: 13, color: '#888780', margin: '0 0 24px' }}>
                  Use this at the end of the semester to clear all program data.
                </p>

                {sessionEnded ? (
                  <div style={{ background: '#E1F5EE', border: '0.5px solid #5DCAA5', borderRadius: 12, padding: '2rem', textAlign: 'center' }}>
                    <p style={{ fontSize: 16, fontWeight: 500, color: '#085041', margin: '0 0 8px' }}>Session ended successfully</p>
                    <p style={{ fontSize: 14, color: '#0F6E56', margin: 0 }}>All program data has been cleared. Ready for next semester!</p>
                  </div>
                ) : (
                  <>
                    <div style={{ background: '#FCEBEB', border: '0.5px solid #F09595', borderRadius: 12, padding: '1.5rem', marginBottom: 20 }}>
                      <p style={{ fontWeight: 500, fontSize: 15, color: '#791F1F', margin: '0 0 12px' }}>⚠️ Warning — this cannot be undone</p>
                      <p style={{ fontSize: 14, color: '#791F1F', margin: '0 0 8px', lineHeight: 1.6 }}>
                        Ending the session will permanently delete:
                      </p>
                      <ul style={{ fontSize: 14, color: '#791F1F', margin: '0 0 12px', paddingLeft: 20, lineHeight: 2 }}>
                        <li>All student bookings</li>
                        <li>All appointment slots</li>
                        <li>All uploaded essays</li>
                        <li>All survey responses</li>
                        <li>All intake form answers</li>
                        <li>All email logs</li>
                      </ul>
                      <p style={{ fontSize: 14, color: '#791F1F', margin: 0, fontWeight: 500 }}>
                        Mentor profiles and notes will be kept. Download your CSV report first!
                      </p>
                    </div>

                    <div style={{ background: '#ffffff', border: '0.5px solid #e8e6de', borderRadius: 12, padding: '1.5rem' }}>
                      <p style={{ fontWeight: 500, fontSize: 14, margin: '0 0 8px' }}>Type END SESSION to confirm</p>
                      <input
                        type="text"
                        value={endSessionConfirm}
                        onChange={e => setEndSessionConfirm(e.target.value)}
                        placeholder="END SESSION"
                        style={{ width: '100%', boxSizing: 'border-box', marginBottom: 16 }}
                      />
                      <button
                        onClick={async () => {
                          if (endSessionConfirm !== 'END SESSION') {
                            alert('Please type END SESSION exactly to confirm.')
                            return
                          }
                          setEndingSession(true)
const res = await fetch('/api/admin/end-session', { method: 'POST', headers: await getAuthHeader() })
                          setEndingSession(false)
                          if (res.ok) {
                            setSessionEnded(true)
                            loadData()
                          } else {
                            alert('Something went wrong. Please try again.')
                          }
                        }}
                        disabled={endingSession || endSessionConfirm !== 'END SESSION'}
                        style={{
                          width: '100%', background: '#E24B4A', color: '#ffffff',
                          border: 'none', borderRadius: 8, padding: '10px',
                          fontSize: 14, fontWeight: 500, cursor: 'pointer',
                          opacity: endSessionConfirm !== 'END SESSION' ? 0.5 : 1,
                        }}
                      >
                        {endingSession ? 'Ending session...' : 'End Session'}
                      </button>
                    </div>
                  </>
                )}
              </div>
            )}
            {/* QR CODES */}
            {activePanel === 'qrcodes' && (
              <div>
            <h1 style={{ fontSize: 20, fontWeight: 500, margin: '0 0 4px' }}>QR Codes</h1>
                <p style={{ fontSize: 13, color: '#888780', margin: '0 0 20px' }}>
                  Print these for students to scan and skip typing the access code
                </p>

                <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: 16 }}>
                  <div style={{ background: '#ffffff', border: '0.5px solid #e8e6de', borderRadius: 12, padding: '1.25rem', textAlign: 'center' }}>
                    <p style={{ fontWeight: 500, fontSize: 15, margin: '0 0 4px' }}>Virtual booking</p>
                    <p style={{ fontSize: 12, color: '#888780', margin: '0 0 12px' }}>Scan to go straight to the booking form</p>
                    <div id="qr-booking" style={{ display: 'flex', justifyContent: 'center', marginBottom: 12 }} />
                    <p style={{ fontSize: 11, color: '#B4B2A9', margin: 0, wordBreak: 'break-all' }}>
                      otessaymentors.org/book?code={process.env.NEXT_PUBLIC_BOOKING_CODE}
                    </p>
                  </div>
                  <div style={{ background: '#ffffff', border: '0.5px solid #e8e6de', borderRadius: 12, padding: '1.25rem', textAlign: 'center' }}>
                    <p style={{ fontWeight: 500, fontSize: 15, margin: '0 0 4px' }}>In-person check-in</p>
                    <p style={{ fontSize: 12, color: '#888780', margin: '0 0 12px' }}>Scan to check in at the CCC</p>
                    <div id="qr-checkin" style={{ display: 'flex', justifyContent: 'center', marginBottom: 12 }} />
                    <p style={{ fontSize: 11, color: '#B4B2A9', margin: 0, wordBreak: 'break-all' }}>
                      otessaymentors.org/checkin?code={process.env.NEXT_PUBLIC_CHECKIN_CODE}
                    </p>
                  </div>
                </div>
             </div>
            )}

            {/* MENTOR RESOURCES */}
            {activePanel === 'resources' && (
              <div>
                <h1 style={{ fontSize: 20, fontWeight: 500, margin: '0 0 4px' }}>Mentor Resources</h1>
                <p style={{ fontSize: 13, color: '#888780', margin: '0 0 20px' }}>
                  Shown on every mentor's dashboard under the Resources tab. Mentor contacts are pulled automatically from the Mentors list above — nothing to edit here.
                </p>

                <div style={{ background: '#ffffff', border: '0.5px solid #e8e6de', borderRadius: 12, padding: '1.25rem', marginBottom: 16 }}>
                  <label style={{ display: 'block', fontSize: 12, fontWeight: 500, color: '#5F5E5A', marginBottom: 4 }}>
                    Program info
                  </label>
                  <p style={{ fontSize: 12, color: '#888780', margin: '0 0 8px' }}>
                    Links, essay questions, and anything else mentors need to reference (booking/check-in QR codes are already shown automatically)
                  </p>
                  <textarea
                    value={resourcesProgramInfo}
                    onChange={e => setResourcesProgramInfo(e.target.value)}
                    rows={8}
                    style={{ width: '100%', boxSizing: 'border-box', fontFamily: 'inherit', fontSize: 13, padding: 10 }}
                  />
                </div>

                <div style={{ background: '#ffffff', border: '0.5px solid #e8e6de', borderRadius: 12, padding: '1.25rem', marginBottom: 16 }}>
                  <label style={{ display: 'block', fontSize: 12, fontWeight: 500, color: '#5F5E5A', marginBottom: 4 }}>
                    Emergency procedures
                  </label>
                  <textarea
                    value={resourcesEmergencyProcedures}
                    onChange={e => setResourcesEmergencyProcedures(e.target.value)}
                    rows={8}
                    style={{ width: '100%', boxSizing: 'border-box', fontFamily: 'inherit', fontSize: 13, padding: 10 }}
                  />
                </div>

                <button
                  onClick={async () => {
                    setSavingResources(true)
                    const { error } = await supabase
                      .from('program_settings')
                      .upsert([
                        { key: 'mentor_resources_program_info', value: resourcesProgramInfo },
                        { key: 'mentor_resources_emergency_procedures', value: resourcesEmergencyProcedures },
                      ], { onConflict: 'key' })
                    setSavingResources(false)
                    if (error) {
                      alert(`Failed to save: ${error.message}`)
                      return
                    }
                    setSavedResourcesProgramInfo(resourcesProgramInfo)
                    setSavedResourcesEmergencyProcedures(resourcesEmergencyProcedures)
                    alert('Mentor resources saved!')
                  }}
                  disabled={savingResources || (resourcesProgramInfo === savedResourcesProgramInfo && resourcesEmergencyProcedures === savedResourcesEmergencyProcedures)}
                  style={
                    resourcesProgramInfo === savedResourcesProgramInfo && resourcesEmergencyProcedures === savedResourcesEmergencyProcedures
                      ? { fontSize: 13, padding: '8px 16px' }
                      : { background: '#582C83', color: '#ffffff', border: 'none', fontSize: 13, padding: '8px 16px' }
                  }
                >
                  {savingResources ? 'Saving...' : 'Save'}
                </button>
              </div>
            )}

           {/* SCHEDULES */}
            {activePanel === 'schedules' && (
              <div>          
                <h2 style={{ fontSize: 18, fontWeight: 500, margin: '0 0 4px' }}>Create mentor schedule</h2>
                <p style={{ fontSize: 13, color: '#888780', margin: '0 0 20px' }}>
                  Add availability on behalf of a mentor
                </p>

                {scheduleSuccess && (
                  <div style={{ background: '#E1F5EE', border: '0.5px solid #5DCAA5', borderRadius: 8, padding: '10px 14px', marginBottom: 14, fontSize: 13, color: '#085041' }}>
                    {scheduleSuccess}
                  </div>
                )}
                {scheduleError && (
                  <div style={{ background: '#FCEBEB', border: '0.5px solid #F09595', borderRadius: 8, padding: '10px 14px', marginBottom: 14, fontSize: 13, color: '#791F1F' }}>
                    {scheduleError}
                  </div>
                )}

                <div style={{ background: '#ffffff', border: '0.5px solid #e8e6de', borderRadius: 12, padding: '1.25rem', marginBottom: 16 }}>
                  <div style={{ marginBottom: 12 }}>
                    <label style={{ display: 'block', fontSize: 12, fontWeight: 500, color: '#5F5E5A', marginBottom: 4 }}>Mentor</label>
                    <select value={scheduleMentorId} onChange={e => setScheduleMentorId(e.target.value)} style={{ width: '100%', boxSizing: 'border-box' }}>
                      <option value="">Select a mentor</option>
                      {mentors.filter(m => m.is_active).map(m => (
                        <option key={m.id} value={m.id}>{m.full_name}</option>
                      ))}
                    </select>
                  </div>
<div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(140px, 1fr))', gap: 10, marginBottom: 12 }}>                    <div>
                      <label style={{ display: 'block', fontSize: 12, fontWeight: 500, color: '#5F5E5A', marginBottom: 4 }}>Date</label>
<input type="date" value={scheduleDate} onChange={e => setScheduleDate(e.target.value)} min={new Date().toISOString().split('T')[0]} max={programEndDate || undefined} style={{ width: '100%', boxSizing: 'border-box' }} />                    </div>
                    <div>
                      <label style={{ display: 'block', fontSize: 12, fontWeight: 500, color: '#5F5E5A', marginBottom: 4 }}>Available from</label>
                      <input
                        type="time"
                        value={scheduleStart}
                        onChange={e => setScheduleStart(e.target.value)}
                        list="admin-start-times"
                        min="09:00"
                        max="21:00"
                        style={{ width: '100%', boxSizing: 'border-box' }}
                      />
                      <datalist id="admin-start-times">
                        {timeOptions.map(t => (
                          <option key={t.value} value={t.value} />
                        ))}
                      </datalist>
                    </div>
                    <div>
                      <label style={{ display: 'block', fontSize: 12, fontWeight: 500, color: '#5F5E5A', marginBottom: 4 }}>Available until</label>
                      <input
                        type="time"
                        value={scheduleEnd}
                        onChange={e => setScheduleEnd(e.target.value)}
                        list="admin-end-times"
                        min={scheduleStart || "09:00"}
                        max="21:00"
                        style={{ width: '100%', boxSizing: 'border-box' }}
                      />
                      <datalist id="admin-end-times">
                        {generateTimeOptions(scheduleStart).map(t => (
                          <option key={t.value} value={t.value} />
                        ))}
                      </datalist>
                    </div>
                    <div>
                      <label style={{ display: 'block', fontSize: 12, fontWeight: 500, color: '#5F5E5A', marginBottom: 4 }}>Break between</label>
                      <select value={scheduleBreak} onChange={e => setScheduleBreak(e.target.value)} style={{ width: '100%', boxSizing: 'border-box' }}>
                        <option value="10">10 minutes</option>
                        <option value="5">5 minutes</option>
                      </select>
                    </div>
                  </div>

<div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(140px, 1fr))', gap: 10, alignItems: 'end', marginBottom: 12 }}>                    <div>
                      <label style={{ display: 'block', fontSize: 12, fontWeight: 500, color: '#5F5E5A', marginBottom: 4 }}>Repeat</label>
                      <select value={scheduleRecurrence} onChange={e => setScheduleRecurrence(e.target.value)} style={{ width: '100%', boxSizing: 'border-box' }}>
                        <option value="none">One time only</option>
                        <option value="daily">Every day</option>
                        <option value="weekly">Every week</option>
                        <option value="biweekly">Every 2 weeks</option>
                      </select>
                    </div>
                    {scheduleRecurrence !== 'none' && (
                      <div>
                        <label style={{ display: 'block', fontSize: 12, fontWeight: 500, color: '#5F5E5A', marginBottom: 4 }}>Repeat until</label>
                       <input
                          type="date"
                          value={scheduleUntil}
                          onChange={e => setScheduleUntil(e.target.value)}
                          max={programEndDate || undefined}
                          style={{ width: '100%', boxSizing: 'border-box' }}
                        />
                      </div>
                    )}
                    <button
                      onClick={async () => {
                        if (!scheduleMentorId) {
                          setScheduleError('Please select a mentor.')
                          return
                        }
                        if (!scheduleDate || !scheduleStart || !scheduleEnd) {
                          setScheduleError('Please fill in the date, start time, and end time.')
                          return
                        }
                        setAddingSchedule(true)
                        setScheduleError('')
                        setScheduleSuccess('')

                        const breakMinutes = parseInt(scheduleBreak)
                        const slotDuration = 20
                        const intervalMins = slotDuration + breakMinutes

                     const windowStart = toLA(scheduleDate, scheduleStart)
const windowEnd   = toLA(scheduleDate, scheduleEnd)


                        const slotTimes: { startTime: string; endTime: string }[] = []
                        let current = new Date(windowStart)

                        while (true) {
                          const slotEndTime = new Date(current.getTime() + slotDuration * 60_000)
                          if (slotEndTime > windowEnd) break
                          slotTimes.push({
                            startTime: current.toISOString(),
                            endTime:   slotEndTime.toISOString(),
                          })
                          current = new Date(current.getTime() + intervalMins * 60_000)
                        }

                        if (slotTimes.length === 0) {
                          setScheduleError('No slots fit in that time window. Please check your times.')
                          setAddingSchedule(false)
                          return
                        }

                        let data: any = {}
                        try {
                          const res = await fetch('/api/admin/schedules', {
                            method:  'POST',
headers: { 'Content-Type': 'application/json', ...await getAuthHeader() },
                            body:    JSON.stringify({
                              mentorId:        scheduleMentorId,
                              slotTimes,
                              durationMinutes: 20,
                              meetingType:     scheduleType,
                              recurrenceRule:  scheduleRecurrence === 'none' ? null : scheduleRecurrence,
                              recurrenceUntil: scheduleRecurrence === 'none' ? null : scheduleUntil,
                            }),
                          })
                          data = await res.json()
                          if (!res.ok) {
                            setScheduleError(data.error ?? 'Something went wrong.')
                            setAddingSchedule(false)
                            return
                          }
                        } catch {
                          setScheduleError('Server error. Please try again.')
                          setAddingSchedule(false)
                          return
                        }

                        setAddingSchedule(false)
                        setScheduleSuccess(`${data.slotsCreated} slot${data.slotsCreated !== 1 ? 's' : ''} added! Generating Google Meet links...`)
                        setScheduleDate('')
                        setScheduleStart('')
                        setScheduleEnd('')
                        setScheduleRecurrence('none')
                        setScheduleUntil('')

                        // Auto-sync calendar after a few seconds
                        setTimeout(async () => {
                          const syncRes = await fetch('/api/slots/sync-calendar-for-mentor', {
                            method: 'POST',
                            headers: { 'Content-Type': 'application/json' },
                            body: JSON.stringify({ mentorId: scheduleMentorId }),
                          })
                          if (syncRes.ok) {
                            setScheduleSuccess(`${data.slotsCreated} slot${data.slotsCreated !== 1 ? 's' : ''} added with Google Meet links!`)
                          }
                        }, 3000)
                      }}
                      disabled={addingSchedule}
                      style={{ background: '#582C83', color: '#ffffff', border: 'none', padding: '8px 20px', whiteSpace: 'nowrap', fontSize: 13, fontWeight: 500 }}
                    >
                      {addingSchedule ? 'Saving...' : 'Save schedule'}
                    </button>
               </div>
              </div>

              {/* Cancel mentor slots */}
                <h2 style={{ fontSize: 18, fontWeight: 500, margin: '32px 0 4px' }}>Cancel mentor slots</h2>
                <p style={{ fontSize: 13, color: '#888780', margin: '0 0 16px' }}>
                  Cancel upcoming slots on a mentor's behalf
                </p>
                <div style={{ background: '#ffffff', border: '0.5px solid #e8e6de', borderRadius: 12, padding: '1.25rem' }}>
                  <select
                    value={cancelMentorId}
                    onChange={async e => {
                      setCancelMentorId(e.target.value)
                      if (!e.target.value) { setCancelMentorSlots([]); return }
const res = await fetch(`/api/admin/schedules/list?mentorId=${e.target.value}`, { headers: await getAuthHeader() })
                      const data = await res.json()
                      setCancelMentorSlots(data ?? [])
                    }}
                    style={{ width: '100%', boxSizing: 'border-box', marginBottom: 16 }}
                  >
                    <option value="">Select a mentor...</option>
                    {mentors.filter(m => m.is_active).map(m => (
                      <option key={m.id} value={m.id}>{m.full_name}</option>
                    ))}
                  </select>

                  {cancelMentorSlots.length === 0 && cancelMentorId && (
                    <p style={{ fontSize: 13, color: '#888780', margin: 0 }}>No upcoming slots.</p>
                  )}

                  {cancelMentorSlots.map((slot: any) => (
                    <div key={slot.id} style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', padding: '8px 0', borderBottom: '0.5px solid #e8e6de' }}>
                      <div>
                        <p style={{ fontSize: 13, fontWeight: 500, margin: '0 0 2px' }}>
                          {formatDateTimePST(slot.start_time)}
                        </p>
                        <p style={{ fontSize: 12, color: '#888780', margin: 0 }}>
                          {slot.is_booked ? '⚠️ Booked' : 'Open'}
                        </p>
                      </div>
                      <button
                        onClick={async () => {
                          await fetch(`/api/slots/${slot.id}`, { method: 'DELETE' })
                          setCancelMentorSlots(prev => prev.filter(s => s.id !== slot.id))
                        }}
                        style={{ fontSize: 12, padding: '4px 10px', color: '#791F1F', borderColor: '#F09595' }}
                      >
                        Cancel
                      </button>
                    </div>
                  ))}
              </div>

              {/* Schedule summary by mentor */}
                {scheduleSlots.length > 0 && (() => {
                  const byMentor: Record<string, any[]> = {}
                  scheduleSlots.forEach((s: any) => {
                    const name = s.mentor_profiles?.full_name ?? 'Unknown'
                    if (!byMentor[name]) byMentor[name] = []
                    byMentor[name].push(s)
                  })

                  return (
                    <div style={{ background: '#ffffff', border: '0.5px solid #e8e6de', borderRadius: 12, padding: '1rem', marginBottom: 32 }}>
                      <p style={{ fontSize: 13, fontWeight: 500, margin: '0 0 12px', color: '#2C2C2A' }}>Mentor Availability Overview</p>
                      {Object.entries(byMentor).sort().map(([mentorName, slots]) => {
                        // Group by day of week, get time ranges
                        const byDay: Record<string, { start: Date, end: Date }> = {}
                        slots.forEach((s: any) => {
                          const day = new Date(s.start_time).toLocaleDateString('en-US', { weekday: 'short', timeZone: 'America/Los_Angeles' })
                          const start = new Date(s.start_time)
                          const end = new Date(s.end_time)
                          if (!byDay[day]) {
                            byDay[day] = { start, end }
                          } else {
                            if (start < byDay[day].start) byDay[day].start = start
                            if (end > byDay[day].end) byDay[day].end = end
                          }
                        })

                        const dayOrder = ['Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat', 'Sun']
                        const summary = dayOrder
                          .filter(d => byDay[d])
                          .map(d => {
                            const s = byDay[d].start.toLocaleTimeString('en-US', { hour: 'numeric', minute: '2-digit', timeZone: 'America/Los_Angeles' })
                            const e = byDay[d].end.toLocaleTimeString('en-US', { hour: 'numeric', minute: '2-digit', timeZone: 'America/Los_Angeles' })
                            return `${d} ${s}–${e}`
                          })
                          .join(' · ')

                        return (
                          <div key={mentorName} style={{ padding: '8px 0', borderBottom: '0.5px solid #e8e6de' }}>
                            <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center' }}>
                              <p style={{ fontWeight: 500, fontSize: 13, margin: '0 0 2px', color: '#2C2C2A' }}>
                                {mentorName.split(' ')[0]}
                              </p>
                              <span style={{ fontSize: 11, color: '#888780' }}>{slots.length} slots</span>
                            </div>
                            <p style={{ fontSize: 12, color: '#5F5E5A', margin: 0 }}>
                              {summary || 'No recurring pattern'}
                            </p>
                          </div>
                        )
                      })}
                    </div>
                  )
               })()}

               </div>
            )}
            {/* GOOGLE CALENDAR */}
            {activePanel === 'calendar' && (
              <div>
                <h1 style={{ fontSize: 20, fontWeight: 500, margin: '0 0 4px' }}>Google Calendar</h1>
                <p style={{ fontSize: 13, color: '#888780', margin: '0 0 20px' }}>
                  Connect the program Google account to create Meet links automatically
                </p>

                {connected && (
                  <div style={{ background: '#E1F5EE', border: '0.5px solid #5DCAA5', borderRadius: 8, padding: '10px 14px', marginBottom: 16, fontSize: 13, color: '#085041' }}>
                    Google Calendar connected successfully!
                  </div>
                )}

                {error && (
                  <div style={{ background: '#FCEBEB', border: '0.5px solid #F09595', borderRadius: 8, padding: '10px 14px', marginBottom: 16, fontSize: 13, color: '#791F1F' }}>
                    Error: {error}
                  </div>
                )}

                <div style={{ background: '#ffffff', border: '0.5px solid #e8e6de', borderRadius: 12, padding: '1.5rem' }}>
                  <p style={{ fontWeight: 500, fontSize: 14, margin: '0 0 8px' }}>Program Google account</p>
                  <p style={{ fontSize: 13, color: '#888780', margin: '0 0 16px', lineHeight: 1.6 }}>
                    All Google Meet links and calendar events are created through the program account (otessaymentors@gmail.com).
                    Click below to reconnect if Meet links stop working.
                  </p>
                 <button
                  onClick={async () => {
                      const res = await fetch('/api/admin/google-auth-token', {
                        method: 'POST',
                        headers: await getAuthHeader(),
                      })
                      const { token } = await res.json()
                      window.location.href = `/api/auth/google?token=${token}`
                    }}
                    style={{
                      background: '#582C83', color: '#ffffff',
                      fontSize: 13, fontWeight: 500,
                      padding: '8px 18px', borderRadius: 8,
                      border: 'none', cursor: 'pointer',
                    }}
                  >
                    Connect Google Calendar
                  </button>
                </div>
              </div>
            )}
          </>
        )}
      </div>
    </div>
  )
}