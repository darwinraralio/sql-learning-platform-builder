'use client'

import Link from 'next/link'
import { useState } from 'react'
import useSWR, { mutate } from 'swr'
import { ArrowLeft, Download, FilePlus2, LockKeyhole, RefreshCw, Save, ShieldCheck, Users } from 'lucide-react'

type Challenge = { id: number; title: string; topic: string; difficulty: string; points: number; prompt: string; hint: string; order_index: number }
type Student = { id: number; student_code: string; full_name: string; section: string; totalPoints: number; progress: Array<{ challengeId: number; status: string; attempts: number; points: number }> }
type Data = { challenges: Challenge[]; students: Student[] }
const fetcher = async (url: string) => { const response = await fetch(url); const data = await response.json(); if (!response.ok) throw new Error(data.error ?? 'Request failed'); return data }
const emptyForm = { title: '', topic: '', difficulty: 'Easy', points: '100', prompt: '', hint: '', referenceQuery: '' }

export function InstructorDashboard() {
  const { data: auth, mutate: refreshAuth } = useSWR<{ authenticated: boolean }>('/api/admin/session', fetcher)
  const { data, error, isLoading, mutate: refreshData } = useSWR<Data>(auth?.authenticated ? '/api/challenges/instructor' : null, fetcher)
  const [password, setPassword] = useState('')
  const [loginError, setLoginError] = useState('')
  const [form, setForm] = useState(emptyForm)
  const [editing, setEditing] = useState<number | null>(null)
  const [saving, setSaving] = useState(false)
  const [status, setStatus] = useState('')
  const [saveError, setSaveError] = useState('')

  async function signIn(event: React.FormEvent<HTMLFormElement>) {
    event.preventDefault(); setLoginError('')
    try {
      const response = await fetch('/api/admin/session', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ password }) })
      const result = await response.json()
      if (!response.ok) throw new Error(result.error ?? 'Could not sign in.')
      await refreshAuth()
    } catch (err) { setLoginError(err instanceof Error ? err.message : 'Could not sign in.') }
  }

  async function signOut() {
    await fetch('/api/admin/session', { method: 'DELETE' })
    setEditing(null); setForm(emptyForm); await refreshAuth()
  }

  function editChallenge(challenge: Challenge) {
    setEditing(challenge.id)
    setForm({ title: challenge.title, topic: challenge.topic, difficulty: challenge.difficulty, points: String(challenge.points), prompt: challenge.prompt, hint: challenge.hint, referenceQuery: '' })
    setStatus(''); setSaveError('')
  }

  async function saveChallenge(event: React.FormEvent<HTMLFormElement>) {
    event.preventDefault(); setSaving(true); setStatus(''); setSaveError('')
    try {
      const response = await fetch('/api/challenges/instructor', { method: editing ? 'PUT' : 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ ...form, points: Number(form.points), ...(editing ? { id: editing } : {}) }) })
      const result = await response.json()
      if (!response.ok) throw new Error(result.error ?? 'Could not save the challenge.')
      setStatus(editing ? 'Challenge updated.' : 'Challenge added.')
      setEditing(null); setForm(emptyForm)
      await Promise.all([refreshData(), mutate('/api/arena/challenges')])
    } catch (err) { setSaveError(err instanceof Error ? err.message : 'Could not save the challenge.') }
    finally { setSaving(false) }
  }

  if (!auth?.authenticated) return <main className="arena-page"><header className="arena-header"><Link className="arena-brand" href="/"><span className="arena-mark"><LockKeyhole aria-hidden="true" /></span><span><strong>Northstar</strong><small>Instructor access</small></span></Link><nav className="arena-nav" aria-label="SQL learning"><Link href="/challenges">Challenges</Link><Link href="/leaderboard">Leaderboard</Link><Link className="is-current" href="/challenges/instructor">Instructor</Link></nav><Link className="header-back" href="/challenges"><ArrowLeft aria-hidden="true" /> Challenges</Link></header><div className="instructor-login-wrap"><section className="instructor-login"><span className="checkin-icon"><LockKeyhole aria-hidden="true" /></span><span className="arena-eyebrow">INSTRUCTOR ACCESS</span><h1>Manage the class lab.</h1><p>Sign in to add challenges, review attempts, and export class scores.</p><form onSubmit={signIn}><label htmlFor="instructor-password">Instructor password</label><input id="instructor-password" type="password" autoComplete="current-password" required value={password} onChange={(event) => setPassword(event.target.value)} /><button className="action-primary">Sign in</button>{loginError && <p className="form-error" role="alert">{loginError}</p>}</form><div className="login-security"><ShieldCheck aria-hidden="true" /> Challenge answers and student records are only available to instructors.</div></section></div></main>

  return <main className="arena-page"><header className="arena-header"><Link className="arena-brand" href="/"><span className="arena-mark"><LockKeyhole aria-hidden="true" /></span><span><strong>Northstar</strong><small>Instructor dashboard</small></span></Link><nav className="arena-nav" aria-label="SQL learning"><Link href="/challenges">Challenges</Link><Link href="/leaderboard">Leaderboard</Link><Link className="is-current" href="/challenges/instructor">Instructor</Link></nav><div className="instructor-header-actions"><span className="admin-tag"><ShieldCheck aria-hidden="true" /> Instructor session</span><button className="header-back" onClick={signOut}>Sign out</button></div></header>
    <div className="instructor-shell"><section className="instructor-title-row"><div><span className="arena-eyebrow"><span /> CLASS MANAGEMENT</span><h1>Instructor dashboard</h1><p>Build a practice path and review every student&apos;s verified progress.</p></div><a className="export-button" href="/api/challenges/instructor/export"><Download aria-hidden="true" /> Export scores CSV</a></section>
      {(error || saveError) && <p className="form-error" role="alert">{saveError || error?.message}</p>}{status && <p className="form-success" role="status">{status}</p>}
      <div className="instructor-layout">
        <section className="instructor-card challenge-editor-card"><div className="instructor-card-heading"><div><span className="arena-eyebrow">CHALLENGE AUTHORING</span><h2>{editing ? 'Edit challenge' : 'Add a challenge'}</h2></div>{editing && <button className="cancel-edit" onClick={() => { setEditing(null); setForm(emptyForm) }}>Cancel edit</button>}</div>
          <form className="challenge-form" onSubmit={saveChallenge}>
            <div className="form-two"><label>Challenge title<input required maxLength={150} value={form.title} onChange={(event) => setForm({ ...form, title: event.target.value })} /></label><label>Topic<input required maxLength={80} value={form.topic} onChange={(event) => setForm({ ...form, topic: event.target.value })} /></label></div>
            <div className="form-two"><label>Difficulty<select value={form.difficulty} onChange={(event) => setForm({ ...form, difficulty: event.target.value })}><option>Easy</option><option>Medium</option><option>Hard</option></select></label><label>Points<input type="number" min="20" max="1000" step="1" required value={form.points} onChange={(event) => setForm({ ...form, points: event.target.value })} /></label></div>
            <label>Challenge prompt<textarea required maxLength={4000} rows={4} value={form.prompt} onChange={(event) => setForm({ ...form, prompt: event.target.value })} /></label>
            <label>Hint<textarea maxLength={1000} rows={2} value={form.hint} onChange={(event) => setForm({ ...form, hint: event.target.value })} /></label>
            <label>Reference query <span className="field-note">Required for new challenges. Leave blank when editing to keep the saved answer.</span><textarea required={!editing} className="reference-editor" rows={4} spellCheck={false} value={form.referenceQuery} onChange={(event) => setForm({ ...form, referenceQuery: event.target.value })} /></label>
            <button className="action-primary" disabled={saving}>{saving ? <RefreshCw className="spin" aria-hidden="true" /> : <Save aria-hidden="true" />}{saving ? 'Saving…' : editing ? 'Save changes' : 'Add challenge'}</button>
          </form>
        </section>
        <section className="instructor-card challenge-list-card"><div className="instructor-card-heading"><div><span className="arena-eyebrow">PRACTICE PATH</span><h2>Current challenges</h2></div><button className="refresh-small" onClick={() => refreshData()} aria-label="Refresh challenges"><RefreshCw aria-hidden="true" /></button></div>{isLoading ? <p className="quiet-message">Loading challenges…</p> : <div className="authored-list">{data?.challenges.map((challenge, index) => <article className="authored-challenge" key={challenge.id}><span className="challenge-number">{String(index + 1).padStart(2, '0')}</span><span><strong>{challenge.title}</strong><small>{challenge.topic} · {challenge.points} pts · {challenge.difficulty}</small></span><button className="edit-challenge" onClick={() => editChallenge(challenge)}>Edit</button></article>)}</div>}
          <button className="new-challenge-button" onClick={() => { setEditing(null); setForm(emptyForm); setStatus(''); setSaveError('') }}><FilePlus2 aria-hidden="true" /> New challenge</button>
        </section>
      </div>
      <section className="instructor-card progress-card-panel"><div className="instructor-card-heading"><div><span className="arena-eyebrow">LIVE CLASS PROGRESS</span><h2><Users aria-hidden="true" /> Student progress matrix</h2></div><span className="student-count">{data?.students.length ?? 0} students</span></div><p className="matrix-note">Shows each student&apos;s status, attempt count, and points by challenge.</p>
        {isLoading ? <p className="quiet-message">Loading class progress…</p> : data?.students.length ? <div className="matrix-scroll"><table className="progress-matrix"><thead><tr><th scope="col">Student</th><th scope="col">Section</th>{data.challenges.map((challenge) => <th scope="col" key={challenge.id}>{challenge.title}</th>)}<th scope="col">Total</th></tr></thead><tbody>{data.students.map((student) => <tr key={student.id}><th scope="row"><strong>{student.full_name}</strong><small>{student.student_code}</small></th><td>{student.section}</td>{student.progress.map((item) => <td key={item.challengeId}><span className={`matrix-status ${item.status.toLowerCase().replace(' ', '-')}`}>{item.status}</span><small>{item.attempts} attempts · {item.points} pts</small></td>)}<td><strong>{student.totalPoints.toLocaleString()} pts</strong></td></tr>)}</tbody></table></div> : <div className="matrix-empty">Student check-ins will appear here. Share the <Link href="/challenges">challenge page</Link> with your class.</div>}
      </section>
      <footer className="arena-footer"><span><ShieldCheck aria-hidden="true" /> Student codes and query answers are never included in public leaderboards.</span><Link href="/">Return to SQL Studio <ArrowLeft aria-hidden="true" /></Link></footer>
    </div>
  </main>
}
