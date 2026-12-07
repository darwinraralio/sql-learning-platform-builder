'use client'

import Link from 'next/link'
import { useState } from 'react'
import useSWR from 'swr'
import { ArrowLeft, Award, ChevronDown, Medal, RefreshCw, Search, ShieldCheck, Sparkles, Trophy } from 'lucide-react'

type LeaderboardData = { students: Array<{ id: number; full_name: string; section: string; challenges_solved: number; challenges_attempted: number; total_attempts: number; total_points: number; last_solved_at: string | null; badges: string[] }>; sections: string[] }
const fetcher = async (url: string) => { const response = await fetch(url); const data = await response.json(); if (!response.ok) throw new Error(data.error ?? 'Could not load leaderboard'); return data }

export function Leaderboard() {
  const [section, setSection] = useState('')
  const [search, setSearch] = useState('')
  const key = `/api/leaderboard?section=${encodeURIComponent(section)}&search=${encodeURIComponent(search)}`
  const { data, error, isLoading, mutate } = useSWR<LeaderboardData>(key, fetcher, { refreshInterval: 15000, revalidateOnFocus: true })
  const students = data?.students ?? []
  const top = students.slice(0, 3)
  return <main className="arena-page">
    <header className="arena-header"><Link className="arena-brand" href="/"><span className="arena-mark"><Trophy aria-hidden="true" /></span><span><strong>Northstar</strong><small>SQL learning lab</small></span></Link><nav className="arena-nav" aria-label="SQL learning"><Link href="/challenges">Challenges</Link><Link className="is-current" href="/leaderboard">Leaderboard</Link><Link href="/challenges/instructor">Instructor</Link></nav><Link className="header-back" href="/challenges"><ArrowLeft aria-hidden="true" /> Challenges</Link></header>
    <div className="leaderboard-shell">
      <section className="leaderboard-hero"><span className="arena-eyebrow"><span /> ITP 113 · CLASS STANDINGS</span><h1>Every query counts.</h1><p>A live snapshot of the class&apos;s SQL practice and progress.</p><div className="leaderboard-refresh"><span className="online-dot" /> Updates automatically <button onClick={() => mutate()} aria-label="Refresh leaderboard"><RefreshCw aria-hidden="true" /></button></div></section>
      {top.length > 0 && <section className="podium" aria-label="Top three students">{[top[1], top[0], top[2]].filter(Boolean).map((student, index) => {
        const rank = student.id === top[0]?.id ? 1 : student.id === top[1]?.id ? 2 : 3
        return <article className={`podium-card rank-${rank}`} key={student.id}><span className="podium-medal"><Medal aria-hidden="true" /></span><small>{rank === 1 ? 'TOP QUERY WRITER' : `RANK ${rank}`}</small><h2>{student.full_name}</h2><p>{student.section}</p><strong>{Number(student.total_points).toLocaleString()} <span>pts</span></strong></article>
      })}</section>}
      <section className="leaderboard-list-panel">
        <div className="leaderboard-list-head"><div><span className="arena-eyebrow">CLASS LEADERBOARD</span><h2>Student progress</h2></div><div className="leader-filters"><label className="leader-search"><Search aria-hidden="true" /><input value={search} onChange={(event) => setSearch(event.target.value)} placeholder="Search names" aria-label="Search student names" /></label><label className="section-select"><span className="sr-only">Filter by section</span><select value={section} onChange={(event) => setSection(event.target.value)}><option value="">All sections</option>{data?.sections.map((item) => <option key={item} value={item}>{item}</option>)}</select><ChevronDown aria-hidden="true" /></label></div></div>
        {error && <p className="leader-error" role="alert">{error.message}</p>}
        <div className="leader-table-scroll"><table className="leader-table"><thead><tr><th scope="col">RANK</th><th scope="col">STUDENT</th><th scope="col">BADGES</th><th scope="col">SOLVED</th><th scope="col">TRIED / ATTEMPTS</th><th scope="col">POINTS</th><th scope="col">LAST SOLVED</th></tr></thead><tbody>{students.map((student, index) => <tr key={student.id}><td><span className={`rank-number ${index < 3 ? 'top-rank' : ''}`}>{String(index + 1).padStart(2, '0')}</span></td><td><div className="leader-student"><span className="leader-avatar">{student.full_name.trim().charAt(0).toUpperCase()}</span><span><strong>{student.full_name}</strong><small>{student.section}</small></span></div></td><td><div className="badge-list">{student.badges.length ? student.badges.map((badge) => <span className="achievement-badge" key={badge}><Award aria-hidden="true" />{badge}</span>) : <span className="no-badge">Keep going</span>}</div></td><td>{student.challenges_solved}<span className="solved-total"> solved</span></td><td>{student.challenges_attempted}<span className="solved-total"> challenges · {student.total_attempts} tries</span></td><td><strong className="points-value">{Number(student.total_points).toLocaleString()} <span>pts</span></strong></td><td>{student.last_solved_at ? <time dateTime={student.last_solved_at}>{new Date(student.last_solved_at).toLocaleString()}</time> : <span className="solved-total">—</span>}</td></tr>)}{!students.length && <tr><td colSpan={7} className="leader-empty">{isLoading ? 'Loading live standings…' : 'No students match this filter yet.'}</td></tr>}</tbody></table></div>
        <div className="leaderboard-foot"><span><ShieldCheck aria-hidden="true" /> Scores are based on server-verified challenge solutions.</span><span>{students.length} student{students.length === 1 ? '' : 's'}</span></div>
      </section>
      <Link className="back-to-practice" href="/challenges"><Sparkles aria-hidden="true" /> Back to practice <ArrowLeft aria-hidden="true" /></Link>
    </div>
  </main>
}
