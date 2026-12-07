'use client'

import Link from 'next/link'
import { useState } from 'react'
import useSWR, { mutate } from 'swr'
import { ArrowRight, Award, Check, CheckCircle2, ChevronRight, CircleHelp, Clock3, Code2, Database, Eye, GraduationCap, Lightbulb, LoaderCircle, LogOut, Play, Send, ShieldCheck, Sparkles, Trophy } from 'lucide-react'

type Challenge = { id: number; title: string; topic: string; difficulty: string; points: number; prompt: string; hint: string; order_index: number }
type Student = { id: number; studentCode: string; fullName: string; section: string }
type Result = { columns: string[]; rows: Record<string, unknown>[]; rowCount: number; executionMs: number; truncated?: boolean }
type Submission = { challenge_id: number; is_correct: boolean; attempts: number; hint_used: boolean; points_earned: number }
const fetcher = async (url: string) => { const res = await fetch(url); const data = await res.json(); if (!res.ok) throw new Error(data.error ?? 'Request failed'); return data }
const starterQuery = 'SELECT name, favorite_drink\nFROM student_preferences\nLIMIT 10'
function display(value: unknown) { if (value === null || value === undefined) return 'NULL'; if (typeof value === 'object') return JSON.stringify(value); return String(value) }

export function ChallengeArena() {
  const { data: challengeData, isLoading: loadingChallenges } = useSWR<{ challenges: Challenge[] }>('/api/arena/challenges', fetcher)
  const { data: profileData, mutate: refreshProfile } = useSWR<{ student: Student | null; submissions?: Submission[] }>('/api/challenges/student', fetcher)
  const challenges = challengeData?.challenges ?? []
  const student = profileData?.student ?? null
  const submissions = profileData?.submissions ?? []
  const [selectedId, setSelectedId] = useState<number | null>(null)
  const [query, setQuery] = useState(starterQuery)
  const [result, setResult] = useState<Result | null>(null)
  const [message, setMessage] = useState('')
  const [error, setError] = useState('')
  const [busy, setBusy] = useState<'test' | 'submit' | null>(null)
  const [showHint, setShowHint] = useState(false)
  const [hintUsed, setHintUsed] = useState(false)
  const [fullName, setFullName] = useState('')
  const [studentCode, setStudentCode] = useState('')
  const [section, setSection] = useState('ITP 113')
  const [checkingIn, setCheckingIn] = useState(false)
  const current = challenges.find((challenge) => challenge.id === selectedId) ?? challenges[0]
  const currentSubmission = submissions.find((submission) => submission.challenge_id === current?.id)
  const solved = submissions.filter((submission) => submission.is_correct).length
  const points = submissions.filter((submission) => submission.is_correct).reduce((sum, item) => sum + Number(item.points_earned), 0)
  const noHintSolves = submissions.filter((submission) => submission.is_correct && !submission.hint_used).length
  const badges = [
    ...(solved >= 1 ? ['First Query'] : []),
    ...(solved >= 3 ? ['Streak Solver'] : []),
    ...(noHintSolves >= 3 ? ['No-Hint Pro'] : []),
    ...(challenges.length > 0 && solved >= challenges.length ? ['SQL Champion'] : []),
  ]
  const progressPercent = challenges.length ? Math.round((solved / challenges.length) * 100) : 0

  function chooseChallenge(challenge: Challenge) {
    setSelectedId(challenge.id)
    setShowHint(false)
    setHintUsed(false)
    setResult(null)
    setError('')
    setMessage('')
  }

  async function run(mode: 'test' | 'submit') {
    if (mode === 'submit' && !student) { setError('Check in with your student details before submitting.'); return }
    if (!current) return
    setBusy(mode); setError(''); setMessage(''); setResult(null)
    try {
      const response = await fetch(mode === 'test' ? '/api/challenges/test' : '/api/challenges/submit', {
        method: 'POST', headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(mode === 'test' ? { query } : { query, challengeId: current.id, hintUsed }),
      })
      const data = await response.json()
      if (!response.ok) throw new Error(data.error ?? 'Could not run your query.')
      if (mode === 'test') { setResult(data); setMessage(`${data.rowCount} row${data.rowCount === 1 ? '' : 's'} returned in ${data.executionMs} ms.`) }
      else {
        await refreshProfile()
        setMessage(data.correct ? data.alreadySolved ? `Correct. Your saved score remains ${data.points_earned} points; retries do not add points.` : `Correct — +${data.pointsAwarded} points. ${data.attempts} attempt${data.attempts === 1 ? '' : 's'} recorded.` : data.solved ? `This attempt did not match, but your earlier solved status and ${data.points_earned} points are unchanged.` : data.truncated ? data.message : 'Not quite yet. Review the result and adjust your query.')
      }
    } catch (err) { setError(err instanceof Error ? err.message : 'Could not run your query.') }
    finally { setBusy(null) }
  }

  async function checkIn(event: React.FormEvent<HTMLFormElement>) {
    event.preventDefault(); setCheckingIn(true); setError('')
    try {
      const response = await fetch('/api/challenges/student', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ fullName, studentCode, section }) })
      const data = await response.json()
      if (!response.ok) throw new Error(data.error ?? 'Could not check in.')
      window.localStorage.setItem('sqlArenaStudent', JSON.stringify({ id: data.student.id }))
      await refreshProfile()
      setMessage(`Welcome, ${data.student.fullName}. Your progress is ready.`)
    } catch (err) { setError(err instanceof Error ? err.message : 'Could not check in.') }
    finally { setCheckingIn(false) }
  }

  async function signOut() {
    await fetch('/api/challenges/student', { method: 'DELETE' })
    window.localStorage.removeItem('sqlArenaStudent')
    await refreshProfile()
  }

  return (
    <main className="arena-page">
      <header className="arena-header">
        <Link className="arena-brand" href="/"><span className="arena-mark"><Database aria-hidden="true" /></span><span><strong>Northstar</strong><small>SQL learning lab</small></span></Link>
        <nav className="arena-nav" aria-label="SQL learning"><Link className="is-current" href="/challenges">Challenges</Link><Link href="/leaderboard">Leaderboard</Link><Link href="/challenges/instructor">Instructor</Link></nav>
        <div className="arena-header-student">{student ? <><span className="online-dot" />{student.fullName}<button className="icon-quiet" onClick={signOut} aria-label="Sign out" title="Sign out"><LogOut aria-hidden="true" /></button></> : <span className="guest-tag">Guest mode</span>}</div>
      </header>
      <div className="arena-shell">
        <section className="arena-intro">
          <div><span className="arena-eyebrow"><span /> ITP 113 · SQL PRACTICE</span><h1>Learn by querying.</h1><p>Turn real student preference data into SQL confidence, one challenge at a time.</p></div>
          <Link href="/leaderboard" className="arena-leader-link"><Trophy aria-hidden="true" /> Class leaderboard <ArrowRight aria-hidden="true" /></Link>
        </section>

        <section className="arena-stats" aria-label="Your progress">
          <div><span className="stat-icon"><CheckCircle2 aria-hidden="true" /></span><span><small>CHALLENGES SOLVED</small><strong>{student ? `${solved} / ${challenges.length}` : 'Check in to track'}</strong></span></div>
          <div><span className="stat-icon"><Sparkles aria-hidden="true" /></span><span><small>POINTS EARNED</small><strong>{student ? points.toLocaleString() : '—'}</strong></span></div>
          <div><span className="stat-icon"><Award aria-hidden="true" /></span><span><small>BADGES</small><strong>{badges.length ? `${badges.length} earned` : 'Ready to earn'}</strong></span></div>
        </section>

        <section className="arena-progress" aria-label="Challenge progress">
          <div className="arena-progress-heading"><strong>{student ? `${solved} of ${challenges.length} challenges solved` : 'Check in to track your progress'}</strong><span>{student ? `${progressPercent}% complete · ${points.toLocaleString()} points` : `${challenges.length} challenges in this practice path`}</span></div>
          <div className="arena-progress-track" role="progressbar" aria-label="Challenges solved" aria-valuemin={0} aria-valuemax={Math.max(challenges.length, 1)} aria-valuenow={student ? solved : 0}><span style={{ width: `${student ? progressPercent : 0}%` }} /></div>
          {student && <div className="arena-achievement-list" aria-label="Earned badges">{badges.length ? badges.map((badge) => <span className="achievement-badge" key={badge}><Award aria-hidden="true" />{badge}</span>) : <span>Earn a badge by solving your first challenge.</span>}</div>}
        </section>

        {!student && <section className="checkin-panel" aria-labelledby="checkin-title">
          <div className="checkin-copy"><span className="checkin-icon"><GraduationCap aria-hidden="true" /></span><div><h2 id="checkin-title">Check in to save your progress</h2><p>Your student code links attempts to your leaderboard entry. Already registered? Use the same code and name.</p></div></div>
          <form className="checkin-form" onSubmit={checkIn}>
            <label>Full name<input required autoComplete="name" maxLength={100} value={fullName} onChange={(event) => setFullName(event.target.value)} placeholder="Your name" /></label>
            <label>Student code<input required autoComplete="off" maxLength={50} value={studentCode} onChange={(event) => setStudentCode(event.target.value)} placeholder="e.g. ITP113-042" /></label>
            <label>Section <span>(optional)</span><input maxLength={50} value={section} onChange={(event) => setSection(event.target.value)} /></label>
            <button className="action-primary" disabled={checkingIn}>{checkingIn ? <LoaderCircle className="spin" aria-hidden="true" /> : <ArrowRight aria-hidden="true" />} {checkingIn ? 'Checking in…' : 'Check in'}</button>
          </form>
        </section>}

        <section className="arena-workspace" aria-label="SQL challenge workspace">
          <aside className="challenge-rail">
            <div className="rail-heading"><div><span className="arena-eyebrow">PRACTICE PATH</span><h2>Challenges</h2></div><span className="rail-count">{challenges.length}</span></div>
            {loadingChallenges ? <p className="quiet-message">Loading challenges…</p> : challenges.map((challenge, index) => {
              const progress = submissions.find((submission) => submission.challenge_id === challenge.id)
              const isSolved = progress?.is_correct
              const active = current?.id === challenge.id
              return <button className={`challenge-row ${active ? 'active' : ''}`} key={challenge.id} onClick={() => chooseChallenge(challenge)} aria-current={active ? 'step' : undefined}>
                <span className={`challenge-number ${isSolved ? 'complete' : ''}`}>{isSolved ? <Check aria-hidden="true" /> : String(index + 1).padStart(2, '0')}</span>
                <span className="challenge-row-copy"><strong>{challenge.title}</strong><small>{challenge.topic} · {challenge.points} pts</small></span>
                <span className={`status-dot ${isSolved ? 'solved' : progress ? 'attempted' : ''}`} aria-label={isSolved ? 'Solved' : progress ? 'Attempted' : 'Unsolved'} />
              </button>
            })}
            <div className="rail-legend"><span><i className="status-dot" /> Unsolved</span><span><i className="status-dot attempted" /> Attempted</span><span><i className="status-dot solved" /> Solved</span></div>
          </aside>

          <div className="arena-main">
            {current ? <>
              <article className="challenge-prompt">
                <div className="prompt-top"><div className="prompt-tags"><span className={`difficulty-pill ${current.difficulty.toLowerCase()}`}>{current.difficulty}</span><span>{current.topic}</span><span className="points-pill"><Sparkles aria-hidden="true" /> {current.points} pts</span></div><span className="attempt-label"><Clock3 aria-hidden="true" /> {currentSubmission ? `${currentSubmission.attempts} attempt${currentSubmission.attempts === 1 ? '' : 's'}` : 'Not started'}</span></div>
                <h2>{current.title}</h2><p>{current.prompt}</p>
                <div className="prompt-tools"><button className="hint-button" onClick={() => { setShowHint((value) => !value); setHintUsed(true) }} aria-expanded={showHint}><Lightbulb aria-hidden="true" /> {showHint ? 'Hide hint' : 'Reveal hint'} <ChevronRight aria-hidden="true" /></button>{showHint && <p className="hint-copy"><CircleHelp aria-hidden="true" /> {current.hint}</p>}</div>
              </article>

              <section className="query-panel" aria-labelledby="query-label">
                <div className="query-panel-head"><div><span className="query-symbol"><Code2 aria-hidden="true" /></span><div><h3 id="query-label">Your query</h3><p>PostgreSQL · SELECT only</p></div></div><span className="safe-query"><ShieldCheck aria-hidden="true" /> Read-only sandbox</span></div>
                <label className="sr-only" htmlFor="challenge-query">Write your SQL query</label>
                <textarea id="challenge-query" spellCheck={false} value={query} onChange={(event) => setQuery(event.target.value)} onKeyDown={(event) => { if ((event.metaKey || event.ctrlKey) && event.key === 'Enter' && !event.nativeEvent.isComposing && event.keyCode !== 229) { event.preventDefault(); void run('test') } }} />
                <div className="query-actions"><span className="query-key">⌘ / Ctrl + Enter to test</span><div><button className="action-secondary" disabled={!!busy || !query.trim()} onClick={() => void run('test')}><Play aria-hidden="true" /> {busy === 'test' ? 'Testing…' : 'Test query'}</button><button className="action-primary" disabled={!!busy || !query.trim() || !student} onClick={() => void run('submit')}><Send aria-hidden="true" /> {busy === 'submit' ? 'Submitting…' : 'Submit answer'}</button></div></div>
              </section>

              {(message || error) && <div className={`arena-feedback ${error ? 'error' : 'success'}`} role={error ? 'alert' : 'status'}>{error ? <CircleHelp aria-hidden="true" /> : <CheckCircle2 aria-hidden="true" />}<span>{error || message}</span></div>}
              <section className="output-panel" aria-labelledby="output-title"><div className="output-head"><div><span className="output-icon"><Eye aria-hidden="true" /></span><div><h3 id="output-title">Query results</h3><p>{result ? `${result.rowCount} rows returned` : 'Test your query to preview results'}</p></div></div>{result && <span className="result-time">{result.executionMs} ms</span>}</div>
                {result ? <div className="table-scroll"><table className="arena-result-table"><thead><tr><th scope="col">#</th>{result.columns.map((column) => <th key={column} scope="col">{column}</th>)}</tr></thead><tbody>{result.rows.length ? result.rows.map((row, index) => <tr key={index}><td>{index + 1}</td>{result.columns.map((column) => <td key={column}>{display(row[column])}</td>)}</tr>) : <tr><td colSpan={result.columns.length + 1} className="table-empty">The query returned no rows.</td></tr>}</tbody></table>{result.truncated && <p className="table-note">Showing the first 500 rows.</p>}</div> : <div className="output-empty"><Database aria-hidden="true" /><span>Results from your read-only query will appear here.</span></div>}
              </section>
            </> : <div className="arena-loading">{loadingChallenges ? 'Preparing your challenges…' : 'No challenges are available yet.'}</div>}
          </div>
        </section>
        <footer className="arena-footer"><span><ShieldCheck aria-hidden="true" /> Student queries run in a read-only, time-limited session.</span><Link href="/">Return to SQL Studio <ChevronRight aria-hidden="true" /></Link></footer>
      </div>
    </main>
  )
}
