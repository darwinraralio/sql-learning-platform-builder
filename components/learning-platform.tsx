'use client'

import { useEffect, useMemo, useState } from 'react'
import useSWR, { mutate as mutateSWR } from 'swr'
import type { ModuleKey, ModuleVisibility } from '@/lib/module-visibility'
import {
  BookOpen, Check, ChevronDown, ChevronRight, CircleHelp, Code2, Database, DatabaseZap, Eye,
  GraduationCap, LayoutTemplate, Lightbulb, ListFilter, LoaderCircle, LockKeyhole, Play, Plus, RefreshCw,
  Search, ShieldCheck, Sparkles, Table2, TerminalSquare, X,
} from 'lucide-react'

type Column = { name: string; type: string; nullable: boolean }
type SchemaTable = { name: string; columns: Column[] }
type Challenge = { id: number; title: string; topic: string; difficulty: string; prompt: string; hint: string }
type QueryResult = { columns: string[]; rows: Record<string, unknown>[]; rowCount: number; executionMs: number; truncated?: boolean }
type FetchError = Error & { info?: { error?: string } }

const fetcher = async (url: string) => {
  const response = await fetch(url)
  const data = await response.json()
  if (!response.ok) throw Object.assign(new Error(data.error ?? 'Request failed'), { info: data })
  return data
}
const sampleSQL = 'SELECT s.first_name, s.last_name, c.title, e.grade\nFROM students s\nJOIN enrollments e ON e.student_id = s.student_id\nJOIN courses c ON c.course_id = e.course_id\nWHERE e.grade IS NOT NULL\nORDER BY s.last_name, c.title\nLIMIT 10'
const moduleLabels: Record<ModuleKey, string> = {
  sqlWorkspace: 'SQL learning workspace',
  guidedLessons: 'Guided lessons',
  challengeArena: 'Challenge Arena',
  classLab: 'Class Lab',
  formDesigner: 'Form Designer',
  leaderboard: 'Leaderboard',
}
const moduleItems = Object.entries(moduleLabels) as Array<[ModuleKey, string]>

function displayValue(value: unknown) {
  if (value === null || value === undefined) return 'NULL'
  if (value instanceof Date) return value.toLocaleDateString()
  if (typeof value === 'object') return JSON.stringify(value)
  return String(value)
}

export function LearningPlatform({ initialModuleVisibility }: { initialModuleVisibility: ModuleVisibility }) {
  const { data: moduleData } = useSWR<{ modules: ModuleVisibility }>('/api/module-settings', fetcher, {
    fallbackData: { modules: initialModuleVisibility },
    refreshInterval: 5_000,
  })
  const sqlWorkspaceEnabled = moduleData?.modules.sqlWorkspace !== false
  const { data: schemaData, isLoading: schemaLoading, mutate: refreshSchema } = useSWR<{ tables: SchemaTable[] }>(sqlWorkspaceEnabled ? '/api/schema' : null, fetcher)
  const guidedLessonsEnabled = moduleData?.modules.guidedLessons !== false
  const { data: challengeData, isLoading: challengesLoading, mutate: refreshChallenges } = useSWR<{ challenges: Challenge[] }>(guidedLessonsEnabled ? '/api/challenges' : null, fetcher)
  const tables = schemaData?.tables ?? []
  const challenges = guidedLessonsEnabled ? challengeData?.challenges ?? [] : []
  const [sql, setSql] = useState(sampleSQL)
  const [mode, setMode] = useState<'sandbox' | 'guided'>('sandbox')
  const [sideTab, setSideTab] = useState<'schema' | 'challenges'>('schema')
  const [expandedTables, setExpandedTables] = useState<string[]>(['students'])
  const [activeChallengeId, setActiveChallengeId] = useState<number | null>(null)
  const [result, setResult] = useState<QueryResult | null>(null)
  const [previewTable, setPreviewTable] = useState<string | null>(null)
  const [feedback, setFeedback] = useState<{ passed: boolean; text: string; hint?: string | null } | null>(null)
  const [error, setError] = useState('')
  const [isRunning, setIsRunning] = useState(false)
  const [isPreviewing, setIsPreviewing] = useState(false)
  const [showAdmin, setShowAdmin] = useState(false)
  const [filter, setFilter] = useState('')

  useEffect(() => {
    if (!guidedLessonsEnabled) {
      setMode('sandbox')
      setSideTab('schema')
    }
  }, [guidedLessonsEnabled])

  const activeChallenge = challenges.find((challenge) => challenge.id === activeChallengeId) ?? challenges[0]
  const filteredTables = useMemo(() => tables.filter((table) => table.name.toLowerCase().includes(filter.toLowerCase())), [tables, filter])

  async function runQuery() {
    setIsRunning(true)
    setError('')
    setFeedback(null)
    setPreviewTable(null)
    try {
      const response = await fetch(mode === 'guided' && activeChallenge ? '/api/grade' : '/api/query', {
        method: 'POST', headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(mode === 'guided' && activeChallenge ? { query: sql, challengeId: activeChallenge.id } : { query: sql }),
      })
      const data = await response.json()
      if (!response.ok) throw new Error(data.error ?? 'Could not run the query.')
      if (mode === 'guided' && activeChallenge) {
        setResult(data.result)
        setFeedback({ passed: data.passed, text: data.feedback, hint: data.hint })
      } else setResult(data)
    } catch (requestError) {
      setResult(null)
      setError(requestError instanceof Error ? requestError.message : 'Could not run the query.')
    } finally {
      setIsRunning(false)
    }
  }

  async function previewRows(table: string) {
    setIsPreviewing(true)
    setError('')
    setFeedback(null)
    try {
      const response = await fetch('/api/preview', {
        method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ table }),
      })
      const data = await response.json()
      if (!response.ok) throw new Error(data.error ?? 'Could not preview this table.')
      setResult({ ...data, rowCount: data.rows.length, executionMs: 0 })
      setPreviewTable(table)
    } catch (requestError) {
      setError(requestError instanceof Error ? requestError.message : 'Could not preview this table.')
    } finally {
      setIsPreviewing(false)
    }
  }

  function chooseChallenge(challenge: Challenge) {
    setActiveChallengeId(challenge.id)
    setMode('guided')
    setSideTab('challenges')
    setSql('SELECT\n  \nFROM\n')
    setFeedback(null)
    setResult(null)
    setError('')
  }

  function toggleTable(name: string) {
    setExpandedTables((current) => current.includes(name) ? current.filter((item) => item !== name) : [...current, name])
  }

  return (
    <main className="min-h-screen bg-[#f5f6f4] text-[#182b35]">
      <header className="app-header">
        <a className="brand-lockup" href="#workspace" aria-label="DGR SQLStudio home">
          <span className="brand-mark"><DatabaseZap aria-hidden="true" /></span>
          <span className="brand-copy"><strong>DGR</strong><span>SQLStudio</span></span>
        </a>
        <div className="header-course"><span className="course-breadcrumb">COURSE / DATABASE SYSTEMS</span><span className="header-divider" /><span className="header-module">Interactive lab</span></div>
  <div className="header-actions">
  <span className="saved-indicator"><span /> Live database</span>
  {moduleData?.modules.challengeArena !== false && <a className="instructor-entry" href="/challenges" aria-label="Open the challenge arena" title="Challenge Arena"><Sparkles aria-hidden="true" /> Challenge Arena</a>}
  {moduleData?.modules.leaderboard !== false && <a className="instructor-entry" href="/leaderboard" aria-label="Open the class leaderboard" title="Leaderboard"><GraduationCap aria-hidden="true" /> Leaderboard</a>}
  {moduleData?.modules.classLab !== false && <a className="instructor-entry class-lab-entry" href="/class-lab" aria-label="Open the shared class lab" title="Class lab"><Table2 aria-hidden="true" /> Class lab</a>}
          {moduleData?.modules.formDesigner !== false && <a className="instructor-entry" href="/form-builder" aria-label="Open the visual form designer" title="Visual form designer"><LayoutTemplate aria-hidden="true" /> Form designer</a>}
          <button className="instructor-entry" onClick={() => setShowAdmin(true)}><LockKeyhole aria-hidden="true" /> Instructor mode</button>
          <span className="student-avatar" aria-label="Student profile">S</span>
        </div>
      </header>

      {sqlWorkspaceEnabled ? <div className="page-wrap" id="workspace">
        <section className="welcome-row">
          <div>
            <div className="eyebrow"><span className="eyebrow-line" /> FUNDAMENTALS OF DATABASE SYSTEMS <span className="eyebrow-dot">·</span> WEEK 04</div>
            <h1>Think in queries.</h1>
            <p className="welcome-copy">Explore relational data, write SQL, and build confidence one result at a time.</p>
          </div>
          {guidedLessonsEnabled && <div className="progress-card"><div className="progress-icon"><GraduationCap aria-hidden="true" /></div><div><span className="progress-label">GUIDED PRACTICE</span><strong>Query fundamentals <span>{challenges.length} lessons</span></strong><div className="progress-track"><span style={{ width: `${Math.min(challenges.length * 12.5, 100)}%` }} /></div></div><ChevronRight className="progress-arrow" aria-hidden="true" /></div>}
        </section>

        <div className="mode-bar">
          <div className="mode-switch" role="tablist" aria-label="Learning mode">
            <button className={mode === 'sandbox' ? 'mode-option active' : 'mode-option'} onClick={() => { setMode('sandbox'); setFeedback(null) }} role="tab" aria-selected={mode === 'sandbox'}><TerminalSquare aria-hidden="true" /> Open sandbox</button>
            {guidedLessonsEnabled && <button className={mode === 'guided' ? 'mode-option active' : 'mode-option'} onClick={() => { setMode('guided'); setSideTab('challenges'); if (activeChallenge) setActiveChallengeId(activeChallenge.id) }} role="tab" aria-selected={mode === 'guided'}><BookOpen aria-hidden="true" /> Guided challenges <span className="mode-count">{challenges.length || '—'}</span></button>}
          </div>
          <div className="workspace-hint"><span className="shortcut-key">⌘</span><span className="shortcut-key">↵</span><span>to run your query</span></div>
        </div>

        <section className="workbench-grid" aria-label="SQL learning workspace">
          <aside className="schema-panel panel-card">
            <div className="side-tabs" role="tablist" aria-label="Workspace sidebar">
              <button className={sideTab === 'schema' ? 'side-tab selected' : 'side-tab'} onClick={() => setSideTab('schema')} role="tab" aria-selected={sideTab === 'schema'}><Database aria-hidden="true" /> Explorer</button>
              {guidedLessonsEnabled && <button className={sideTab === 'challenges' ? 'side-tab selected' : 'side-tab'} onClick={() => setSideTab('challenges')} role="tab" aria-selected={sideTab === 'challenges'}><BookOpen aria-hidden="true" /> Lessons</button>}
            </div>
            {sideTab === 'schema' ? (
              <div className="sidebar-content">
                <div className="sidebar-heading"><div><h2>Schema explorer</h2><span>{tables.length} public tables</span></div><button className="icon-button" onClick={() => refreshSchema()} title="Refresh schema" aria-label="Refresh schema"><RefreshCw aria-hidden="true" /></button></div>
                <label className="schema-search"><Search aria-hidden="true" /><input aria-label="Filter tables" placeholder="Find a table..." value={filter} onChange={(event) => setFilter(event.target.value)} /><span>⌘ K</span></label>
                {schemaLoading ? <div className="quiet-state"><LoaderCircle className="spin" aria-hidden="true" /> Loading schema...</div> : tables.length === 0 ? (
                  <div className="empty-schema"><span className="empty-icon"><Database aria-hidden="true" /></span><strong>No tables yet</strong><p>Ask your instructor to load the starter database to begin exploring.</p><button onClick={() => setShowAdmin(true)}>Instructor sign in <ChevronRight aria-hidden="true" /></button></div>
                ) : filteredTables.length === 0 ? <div className="quiet-state">No tables match &ldquo;{filter}&rdquo;.</div> : (
                  <div className="schema-list">{filteredTables.map((table) => {
                    const expanded = expandedTables.includes(table.name)
                    return <div className="schema-table" key={table.name}>
                      <button className="table-toggle" onClick={() => toggleTable(table.name)} aria-expanded={expanded}>
                        {expanded ? <ChevronDown aria-hidden="true" /> : <ChevronRight aria-hidden="true" />}<Table2 aria-hidden="true" /><span>{table.name}</span><span className="column-count">{table.columns.length}</span>
                      </button>
                      {expanded && <div className="column-list">{table.columns.map((column) => <div className="column-item" key={column.name}><span className="column-name">{column.name}</span><span className="column-type">{column.type}</span></div>)}<button className="preview-table" onClick={() => previewRows(table.name)} disabled={isPreviewing}><span><Search aria-hidden="true" /> Preview top 5 rows</span><ChevronRight aria-hidden="true" /></button></div>}
                    </div>
                  })}</div>
                )}
                <div className="sidebar-note"><span><Lightbulb aria-hidden="true" /></span><p><strong>Tip</strong> Click a table to see its columns. Use JOIN to connect related tables.</p></div>
              </div>
            ) : (
              <div className="sidebar-content lessons-content">
                <div className="sidebar-heading"><div><h2>Guided lessons</h2><span>Practice by topic</span></div><span className="lesson-spark"><Sparkles aria-hidden="true" /></span></div>
                {challengesLoading ? <div className="quiet-state"><LoaderCircle className="spin" aria-hidden="true" /> Loading lessons...</div> : challenges.length === 0 ? <div className="empty-schema"><span className="empty-icon"><BookOpen aria-hidden="true" /></span><strong>Lessons are on the way</strong><p>Sign in to instructor mode and seed the starter challenges.</p></div> : (
                  <div className="lesson-list">{challenges.map((challenge, index) => <button key={challenge.id} className={`lesson-card ${activeChallenge?.id === challenge.id ? 'lesson-active' : ''}`} onClick={() => chooseChallenge(challenge)}><span className="lesson-number">{String(index + 1).padStart(2, '0')}</span><span className="lesson-info"><strong>{challenge.title}</strong><span>{challenge.topic}</span></span><ChevronRight aria-hidden="true" /></button>)}</div>
                )}
                <div className="sidebar-note lesson-note"><span><CircleHelp aria-hidden="true" /></span><p><strong>How grading works</strong> Your results are compared with the expected columns and rows.</p></div>
              </div>
            )}
          </aside>

          <div className="editor-column">
            {mode === 'guided' && activeChallenge && <section className="challenge-banner"><span className="challenge-icon"><BookOpen aria-hidden="true" /></span><div className="challenge-text"><div><span className="challenge-label">CHALLENGE</span><span className={`difficulty-tag ${activeChallenge.difficulty.toLowerCase()}`}>{activeChallenge.difficulty}</span></div><h2>{activeChallenge.title}</h2><p>{activeChallenge.prompt}</p></div><span className="topic-pill"><ListFilter aria-hidden="true" /> {activeChallenge.topic.split(' · ')[0]}</span></section>}
            {mode === 'guided' && challenges.length === 0 && <section className="challenge-banner"><span className="challenge-icon"><BookOpen aria-hidden="true" /></span><div className="challenge-text"><span className="challenge-label">GUIDED LEARNING</span><h2>Start with a challenge</h2><p>Lessons will appear here once your instructor has seeded the course database.</p></div></section>}

            <section className="editor-card panel-card">
              <div className="card-topline"><div className="editor-title"><span className="terminal-mark"><Code2 aria-hidden="true" /></span><div><h2>Query editor</h2><span>PostgreSQL <i /> Connected</span></div></div><div className="editor-actions"><button className="text-button" onClick={() => { setSql(''); setError(''); setFeedback(null) }}><X aria-hidden="true" /> Clear</button><button className="text-button sample-button" onClick={() => { setSql(sampleSQL); setError(''); setFeedback(null) }}><Sparkles aria-hidden="true" /> Sample query</button></div></div>
              <div className="code-editor"><div className="line-numbers" aria-hidden="true">{Array.from({ length: Math.max(8, sql.split('\n').length) }, (_, index) => <span key={index}>{index + 1}</span>)}</div><textarea aria-label="SQL query editor" spellCheck={false} value={sql} onChange={(event) => setSql(event.target.value)} onKeyDown={(event) => { if (event.nativeEvent.isComposing || event.keyCode === 229) return; if ((event.metaKey || event.ctrlKey) && event.key === 'Enter') { event.preventDefault(); void runQuery() } }} placeholder="SELECT column_name\nFROM table_name\nWHERE condition;" /></div>
              <div className="editor-footer"><span><span className="editor-status-dot" /> Ready to query <span className="footer-separator">·</span> {tables.length} tables available</span><button className="run-button" onClick={() => void runQuery()} disabled={isRunning || (mode === 'guided' && !activeChallenge)}>{isRunning ? <LoaderCircle className="spin" aria-hidden="true" /> : mode === 'guided' ? <Check aria-hidden="true" /> : <Play aria-hidden="true" />}{isRunning ? 'Running...' : mode === 'guided' ? 'Run & check' : 'Run query'}<span className="run-shortcut">⌘ ↵</span></button></div>
            </section>

            <section className="results-card panel-card" aria-live="polite">
              <div className="results-heading"><div className="results-title"><span className="results-icon"><Table2 aria-hidden="true" /></span><div><h2>{previewTable ? `${previewTable} preview` : 'Query results'}</h2><span>{result ? `${result.rowCount} ${result.rowCount === 1 ? 'row' : 'rows'}${result.truncated ? ' · showing first 500' : ''} · ${result.executionMs} ms` : 'Your results will appear here'}</span></div></div><div className="results-meta">{result && <><span className="result-count">{result.rowCount} rows</span><span className="result-timing">◷ {result.executionMs} ms</span></>}</div></div>
              {feedback && <div className={`grade-feedback ${feedback.passed ? 'grade-pass' : 'grade-try'}`}><span className="feedback-icon">{feedback.passed ? <Check aria-hidden="true" /> : <Lightbulb aria-hidden="true" />}</span><div><strong>{feedback.passed ? 'Nicely done!' : 'Keep going'}</strong><p>{feedback.text}</p>{feedback.hint && <span className="hint-line"><Lightbulb aria-hidden="true" /> Hint: {feedback.hint}</span>}</div><span className="grade-badge">{feedback.passed ? 'PASS' : 'TRY AGAIN'}</span></div>}
              {error && <div className="query-error" role="alert"><span className="error-mark">!</span><div><strong>Let&apos;s check that query</strong><p>{error}</p></div></div>}
              {!result && !error && !feedback && <div className="results-empty"><div className="results-empty-icon"><TerminalSquare aria-hidden="true" /></div><div><strong>Nothing here just yet</strong><p>Run a query to see your rows, columns, and execution time.</p></div><span className="empty-enter">⌘ ↵</span></div>}
              {result && <div className="results-table-wrap"><table className="results-table"><thead><tr><th className="row-index-head">#</th>{result.columns.map((column) => <th key={column}>{column}</th>)}</tr></thead><tbody>{result.rows.length === 0 ? <tr><td className="no-results" colSpan={result.columns.length + 1}>Your query ran successfully, but returned no rows.</td></tr> : result.rows.map((row, index) => <tr key={index}><td className="row-index">{String(index + 1).padStart(2, '0')}</td>{result.columns.map((column) => <td key={column}>{row[column] === null ? <span className="null-value">NULL</span> : displayValue(row[column])}</td>)}</tr>)}</tbody></table></div>}
              {result?.truncated && <div className="results-truncated">Only the first 500 rows are shown. Narrow your query to see a smaller result.</div>}
              <div className="results-bottom"><span><ShieldCheck aria-hidden="true" /> Read-only student session</span><span>PostgreSQL</span></div>
            </section>
          </div>
        </section>
        <footer className="app-footer"><span>DGR SQLStudio <span>·</span> Learn by exploring</span><span><span className="footer-dot" /> Database connected</span></footer>
      </div> : <section className="module-unavailable" id="workspace" aria-labelledby="workspace-hidden-title"><p>Module unavailable</p><h1 id="workspace-hidden-title">SQL learning workspace is currently hidden</h1><p>Your instructor has hidden the SQL workspace. Use another visible module in the navigation above.</p></section>}
      {showAdmin && <InstructorPanel onClose={() => setShowAdmin(false)} onSchemaChanged={() => refreshSchema()} onChallengesChanged={() => refreshChallenges()} />}
    </main>
  )
}

function InstructorPanel({ onClose, onSchemaChanged, onChallengesChanged }: { onClose: () => void; onSchemaChanged: () => void; onChallengesChanged: () => void }) {
  const { data: session, mutate: refreshSession } = useSWR<{ authenticated: boolean }>('/api/admin/session', fetcher)
  const authenticated = session?.authenticated === true
  const { data: schemaData } = useSWR<{ tables: SchemaTable[] }>(authenticated ? '/api/schema' : null, fetcher)
  const { data: challengeData, mutate: refreshAdminChallenges } = useSWR<{ challenges: Challenge[] }>(authenticated ? '/api/admin/challenges' : null, fetcher)
  const { data: moduleSettings, mutate: refreshModuleSettings } = useSWR<{ modules: ModuleVisibility }>(authenticated ? '/api/module-settings' : null, fetcher)
  const [password, setPassword] = useState('')
  const [tab, setTab] = useState<'sql' | 'tables' | 'challenges' | 'modules'>('sql')
  const [notice, setNotice] = useState('')
  const [error, setError] = useState('')
  const [busy, setBusy] = useState(false)
  const [consoleSql, setConsoleSql] = useState('SELECT table_name FROM information_schema.tables WHERE table_schema = \'public\' ORDER BY table_name')
  const [consoleRows, setConsoleRows] = useState<Record<string, unknown>[] | null>(null)
  const [consoleColumns, setConsoleColumns] = useState<string[]>([])
  const [tableName, setTableName] = useState('')
  const [columns, setColumns] = useState([{ name: 'id', type: 'SERIAL', primaryKey: true, notNull: false }, { name: 'name', type: 'TEXT', primaryKey: false, notNull: true }])
  const [recordTable, setRecordTable] = useState('')
  const [recordValues, setRecordValues] = useState<Record<string, string>>({})
  const [editingChallenge, setEditingChallenge] = useState<number | null>(null)
  const [challengeForm, setChallengeForm] = useState({ title: '', topic: 'Basic SELECT', difficulty: 'Beginner', prompt: '', referenceQuery: 'SELECT ', hint: '' })

  async function adminRequest(url: string, method: string, body?: unknown) {
    setBusy(true)
    setNotice('')
    setError('')
    try {
      const response = await fetch(url, { method, headers: { 'Content-Type': 'application/json' }, ...(body === undefined ? {} : { body: JSON.stringify(body) }) })
      const data = await response.json()
      if (!response.ok) throw new Error(data.error ?? 'The request did not complete.')
      return data
    } catch (requestError) {
      setError(requestError instanceof Error ? requestError.message : 'The request did not complete.')
      throw requestError
    } finally {
      setBusy(false)
    }
  }

  async function login(event: React.FormEvent<HTMLFormElement>) {
    event.preventDefault()
    try {
      await adminRequest('/api/admin/session', 'POST', { password })
      setPassword('')
      await refreshSession()
      setNotice('Instructor session started. It expires in eight hours.')
    } catch { /* error is shown inline */ }
  }

  async function seedDatabase() {
    try {
      const data = await adminRequest('/api/admin/seed', 'POST')
      setNotice(data.message)
      await Promise.all([mutateSWR('/api/schema'), mutateSWR('/api/challenges'), refreshAdminChallenges()])
      onSchemaChanged()
      onChallengesChanged()
    } catch { /* error is shown inline */ }
  }

  async function runInstructorSQL() {
    try {
      const data = await adminRequest('/api/admin/sql', 'POST', { sql: consoleSql })
      setConsoleColumns(data.columns)
      setConsoleRows(data.rows)
      setNotice(`${data.command} complete · ${data.rowCount} row${data.rowCount === 1 ? '' : 's'}${data.truncated ? ' · first 200 shown' : ''}`)
      await mutateSWR('/api/schema')
      onSchemaChanged()
    } catch { setConsoleRows(null) }
  }

  async function createTable(event: React.FormEvent<HTMLFormElement>) {
    event.preventDefault()
    try {
      const data = await adminRequest('/api/admin/tables', 'POST', { table: tableName, columns })
      setNotice(data.message)
      setTableName('')
      await mutateSWR('/api/schema')
      onSchemaChanged()
    } catch { /* error is shown inline */ }
  }

  async function addRecord(event: React.FormEvent<HTMLFormElement>) {
    event.preventDefault()
    try {
      const data = await adminRequest('/api/admin/records', 'POST', { table: recordTable, values: recordValues })
      setNotice(data.message)
      setRecordValues({})
      await mutateSWR('/api/schema')
      onSchemaChanged()
    } catch { /* error is shown inline */ }
  }

  async function saveChallenge(event: React.FormEvent<HTMLFormElement>) {
    event.preventDefault()
    try {
      const data = await adminRequest('/api/admin/challenges', editingChallenge ? 'PUT' : 'POST', { ...challengeForm, id: editingChallenge })
      setNotice(data.message)
      setEditingChallenge(null)
      setChallengeForm({ title: '', topic: 'Basic SELECT', difficulty: 'Beginner', prompt: '', referenceQuery: 'SELECT ', hint: '' })
      await Promise.all([refreshAdminChallenges(), mutateSWR('/api/challenges')])
      onChallengesChanged()
    } catch { /* error is shown inline */ }
  }

  async function logout() {
    await fetch('/api/admin/session', { method: 'DELETE' })
    await refreshSession()
    setNotice('Instructor session ended.')
  }

  async function changeModuleVisibility(module: ModuleKey, enabled: boolean) {
    try {
      const data = await adminRequest('/api/module-settings', 'PATCH', { module, enabled })
      await refreshModuleSettings(data, false)
      setNotice(`${moduleLabels[module]} is now ${enabled ? 'visible' : 'hidden'} to students.`)
      await mutateSWR('/api/module-settings', data, false)
    } catch { /* error is shown inline */ }
  }

  const selectedTable = schemaData?.tables.find((table) => table.name === recordTable)

  return <div className="admin-backdrop" role="presentation" onMouseDown={(event) => { if (event.target === event.currentTarget) onClose() }}>
    <section className="admin-drawer" role="dialog" aria-modal="true" aria-labelledby="admin-title" onKeyDown={(event) => { if (event.key === 'Escape') { event.stopPropagation(); onClose(); return } if (event.key !== 'Tab') return; const focusable = Array.from(event.currentTarget.querySelectorAll<HTMLElement>('button:not([disabled]), input:not([disabled]), textarea:not([disabled]), select:not([disabled]), [tabindex]:not([tabindex="-1"])')); const first = focusable[0]; const last = focusable[focusable.length - 1]; if (event.shiftKey && document.activeElement === first) { event.preventDefault(); last?.focus() } else if (!event.shiftKey && document.activeElement === last) { event.preventDefault(); first?.focus() } }}>
      <div className="admin-header"><div className="admin-brand"><span className="admin-brand-icon"><LockKeyhole aria-hidden="true" /></span><div><span>COURSE ADMINISTRATION</span><h2 id="admin-title">Instructor mode</h2></div></div><button className="admin-close" onClick={onClose} aria-label="Close instructor mode"><X aria-hidden="true" /></button></div>
      {!authenticated ? <div className="admin-login-wrap"><div className="login-illustration"><ShieldCheck aria-hidden="true" /></div><span className="admin-kicker">RESTRICTED ACCESS</span><h3>Welcome, instructor.</h3><p>Sign in with the administrator password to manage your course database, tables, and challenges.</p><form onSubmit={login} className="admin-login-form"><label htmlFor="admin-password">Instructor password</label><input id="admin-password" type="password" autoComplete="current-password" autoFocus value={password} onChange={(event) => setPassword(event.target.value)} placeholder="Enter your password" required /><button className="admin-primary" type="submit" disabled={busy}>{busy ? <LoaderCircle className="spin" aria-hidden="true" /> : <LockKeyhole aria-hidden="true" />} Sign in securely</button></form>{error && <div className="admin-inline-error" role="alert">{error}</div>}<div className="secure-note"><ShieldCheck aria-hidden="true" /> Protected by a signed, HTTP-only session cookie</div></div> : <>
        <div className="admin-session-bar"><span><span className="session-dot" /> Secure instructor session</span><button onClick={() => void logout()}>Sign out</button></div>
        <div className="admin-tabs" role="tablist" aria-label="Instructor tools"><button onClick={() => setTab('sql')} className={tab === 'sql' ? 'admin-tab active' : 'admin-tab'} role="tab" aria-selected={tab === 'sql'}><TerminalSquare aria-hidden="true" /> SQL console</button><button onClick={() => setTab('tables')} className={tab === 'tables' ? 'admin-tab active' : 'admin-tab'} role="tab" aria-selected={tab === 'tables'}><Table2 aria-hidden="true" /> Tables & rows</button><button onClick={() => setTab('challenges')} className={tab === 'challenges' ? 'admin-tab active' : 'admin-tab'} role="tab" aria-selected={tab === 'challenges'}><BookOpen aria-hidden="true" /> Challenges</button><button onClick={() => setTab('modules')} className={tab === 'modules' ? 'admin-tab active' : 'admin-tab'} role="tab" aria-selected={tab === 'modules'}><Eye aria-hidden="true" /> Modules</button></div>
        <div className="admin-content">
          {notice && <div className="admin-notice"><Check aria-hidden="true" /> {notice}<button onClick={() => setNotice('')} aria-label="Dismiss message"><X aria-hidden="true" /></button></div>}
          {error && <div className="admin-inline-error" role="alert">{error}<button onClick={() => setError('')} aria-label="Dismiss error"><X aria-hidden="true" /></button></div>}
          {tab === 'sql' && <div className="admin-section"><div className="admin-section-heading"><div><span className="admin-kicker">DIRECT DATABASE ACCESS</span><h3>SQL console</h3><p>Run one instructor statement at a time. Changes take effect immediately.</p></div><span className="admin-pill"><ShieldCheck aria-hidden="true" /> Admin access</span></div><div className="admin-warning"><CircleHelp aria-hidden="true" /><span>Use with care. Instructor SQL can change or remove database records. Student queries remain read-only.</span></div><textarea className="admin-sql-area" value={consoleSql} onChange={(event) => setConsoleSql(event.target.value)} spellCheck={false} aria-label="Instructor SQL statement" /><div className="admin-form-footer"><span>PostgreSQL · one statement · 10s timeout</span><button className="admin-primary compact" disabled={busy} onClick={() => void runInstructorSQL()}>{busy ? <LoaderCircle className="spin" aria-hidden="true" /> : <Play aria-hidden="true" />} Run statement</button></div>{consoleRows && <div className="admin-output"><strong>Statement output</strong>{consoleColumns.length > 0 ? <pre>{JSON.stringify(consoleRows, null, 2)}</pre> : <p>Statement completed. No rows returned.</p>}</div>}<div className="seed-card"><div><span className="seed-icon"><DatabaseZap aria-hidden="true" /></span><div><strong>Starter course dataset</strong><p>Create or refresh the four sample tables and eight guided challenges.</p></div></div><button className="admin-secondary" onClick={() => void seedDatabase()} disabled={busy}><RefreshCw aria-hidden="true" /> Seed database</button></div></div>}
          {tab === 'tables' && <div className="admin-section"><div className="admin-section-heading"><div><span className="admin-kicker">SCHEMA & CONTENT</span><h3>Tables & records</h3><p>Build a table visually, or insert a record into an existing table.</p></div></div><form className="admin-form" onSubmit={createTable}><h4><Plus aria-hidden="true" /> Create a table</h4><label>Table name<input value={tableName} onChange={(event) => setTableName(event.target.value.toLowerCase().replace(/[^a-z0-9_]/g, ''))} placeholder="e.g. textbooks" pattern="[a-z_][a-z0-9_]{0,62}" required /></label><div className="column-builder-head"><span>Columns</span><button type="button" className="admin-link-button" onClick={() => setColumns((current) => [...current, { name: '', type: 'TEXT', primaryKey: false, notNull: false }])}><Plus aria-hidden="true" /> Add column</button></div>{columns.map((column, index) => <div className="column-builder-row" key={index}><input aria-label={`Column ${index + 1} name`} value={column.name} onChange={(event) => setColumns((current) => current.map((item, itemIndex) => itemIndex === index ? { ...item, name: event.target.value.toLowerCase().replace(/[^a-z0-9_]/g, '') } : item))} placeholder="column_name" required /><select aria-label={`Column ${index + 1} type`} value={column.type} onChange={(event) => setColumns((current) => current.map((item, itemIndex) => itemIndex === index ? { ...item, type: event.target.value } : item))}>{['TEXT', 'INTEGER', 'NUMERIC', 'BOOLEAN', 'DATE', 'TIMESTAMP', 'SERIAL'].map((type) => <option key={type}>{type}</option>)}</select><label className="check-label"><input type="checkbox" checked={column.primaryKey} onChange={(event) => setColumns((current) => current.map((item, itemIndex) => itemIndex === index ? { ...item, primaryKey: event.target.checked, notNull: event.target.checked || item.notNull } : { ...item, primaryKey: false }))} /> PK</label><button type="button" className="remove-column" onClick={() => setColumns((current) => current.length > 1 ? current.filter((_, itemIndex) => itemIndex !== index) : current)} aria-label={`Remove column ${index + 1}`}><X aria-hidden="true" /></button></div>)}<button className="admin-primary compact" type="submit" disabled={busy}><Plus aria-hidden="true" /> Create table</button></form>
            <form className="admin-form record-form" onSubmit={addRecord}><h4><Plus aria-hidden="true" /> Add a record</h4><label>Choose table<select value={recordTable} onChange={(event) => { setRecordTable(event.target.value); setRecordValues({}) }} required><option value="">Select a table...</option>{(schemaData?.tables ?? []).map((table) => <option key={table.name} value={table.name}>{table.name}</option>)}</select></label>{selectedTable?.columns.map((column) => <label key={column.name}>{column.name} <span className="field-type">{column.type}</span><input value={recordValues[column.name] ?? ''} onChange={(event) => setRecordValues((current) => ({ ...current, [column.name]: event.target.value }))} placeholder={column.nullable ? 'Leave blank to use default' : `Enter ${column.type}`} /></label>)}<button className="admin-primary compact" type="submit" disabled={busy || !recordTable}><Plus aria-hidden="true" /> Insert record</button></form>
          </div>}
          {tab === 'challenges' && <div className="admin-section"><div className="admin-section-heading"><div><span className="admin-kicker">GUIDED LEARNING</span><h3>{editingChallenge ? 'Edit challenge' : 'Challenge manager'}</h3><p>Create a challenge with its reference query and a student-facing hint.</p></div></div><form className="admin-form challenge-form" onSubmit={saveChallenge}><label>Challenge title<input value={challengeForm.title} onChange={(event) => setChallengeForm((current) => ({ ...current, title: event.target.value }))} placeholder="e.g. Students per department" required /></label><div className="form-split"><label>Topic<select value={challengeForm.topic} onChange={(event) => setChallengeForm((current) => ({ ...current, topic: event.target.value }))}>{['Basic SELECT', 'WHERE · ORDER BY · LIMIT', 'Aggregate functions', 'GROUP BY · HAVING', 'INNER JOIN', 'LEFT JOIN', 'NULL handling', 'Subqueries'].map((topic) => <option key={topic}>{topic}</option>)}</select></label><label>Difficulty<select value={challengeForm.difficulty} onChange={(event) => setChallengeForm((current) => ({ ...current, difficulty: event.target.value }))}>{['Beginner', 'Intermediate', 'Advanced'].map((difficulty) => <option key={difficulty}>{difficulty}</option>)}</select></label></div><label>Student prompt<textarea rows={3} value={challengeForm.prompt} onChange={(event) => setChallengeForm((current) => ({ ...current, prompt: event.target.value }))} placeholder="Describe the result students should produce..." required /></label><label>Reference SELECT query <span className="field-type">Required when adding. Leave blank while editing to keep the saved answer.</span><textarea className="reference-area" rows={5} value={challengeForm.referenceQuery} onChange={(event) => setChallengeForm((current) => ({ ...current, referenceQuery: event.target.value }))} spellCheck={false} required={!editingChallenge} /></label><label>Hint<textarea rows={2} value={challengeForm.hint} onChange={(event) => setChallengeForm((current) => ({ ...current, hint: event.target.value }))} placeholder="A nudge in the right direction..." required /></label><div className="challenge-form-actions"><button className="admin-primary compact" type="submit" disabled={busy}>{busy ? <LoaderCircle className="spin" aria-hidden="true" /> : <Check aria-hidden="true" />}{editingChallenge ? 'Save changes' : 'Add challenge'}</button>{editingChallenge && <button className="admin-secondary" type="button" onClick={() => { setEditingChallenge(null); setChallengeForm({ title: '', topic: 'Basic SELECT', difficulty: 'Beginner', prompt: '', referenceQuery: 'SELECT ', hint: '' }) }}>Cancel</button>}</div></form><div className="admin-challenge-list"><h4>Existing challenges <span>{challengeData?.challenges.length ?? 0}</span></h4>{(challengeData?.challenges ?? []).map((challenge) => <button className="admin-challenge-row" key={challenge.id} onClick={() => { setEditingChallenge(challenge.id); setChallengeForm({ title: challenge.title, topic: challenge.topic, difficulty: challenge.difficulty, prompt: challenge.prompt, referenceQuery: '', hint: challenge.hint }); window.scrollTo({ top: 0, behavior: 'smooth' }) }}><span><strong>{challenge.title}</strong><small>{challenge.topic} · {challenge.difficulty}</small></span><span>Edit <ChevronRight aria-hidden="true" /></span></button>)}</div></div>}
          {tab === 'modules' && (
            <div className="admin-section">
              <div className="admin-section-heading">
                <div>
                  <span className="admin-kicker">STUDENT ACCESS</span>
                  <h3>Module visibility</h3>
                  <p>Choose which parts of the course students can open. Changes apply to everyone using the shared link.</p>
                </div>
                <span className="admin-pill"><Eye aria-hidden="true" /> Shared settings</span>
              </div>
              <div className="admin-module-list">
                {moduleItems.map(([module, label]) => {
                  const enabled = moduleSettings?.modules[module] ?? true
                  return (
                    <div className="admin-module-row" key={module}>
                      <div>
                        <strong>{label}</strong>
                        <p>{enabled ? 'Students can see and open this module.' : 'Hidden from student navigation and direct access.'}</p>
                      </div>
                      <span className="admin-module-toggle">
                        <span>{enabled ? 'Visible' : 'Hidden'}</span>
                        <button type="button" className="class-lab-switch" role="switch" aria-label={`${enabled ? 'Hide' : 'Show'} ${label} for students`} aria-checked={enabled} disabled={busy || !moduleSettings} onClick={() => void changeModuleVisibility(module, !enabled)}>
                          <span />
                        </button>
                      </span>
                    </div>
                  )
                })}
                {!moduleSettings && <p className="admin-module-loading">Loading shared module settings…</p>}
              </div>
            </div>
          )}
        </div>
      </>}
    </section>
  </div>
}
