'use client'

import { useEffect, useMemo, useState } from 'react'
import useSWR from 'swr'
import {
  AlertCircle,
  Check,
  CheckCircle2,
  Clipboard,
  Code2,
  Database,
  FilePlus2,
  LoaderCircle,
  Play,
  RefreshCw,
  RotateCcw,
  ShieldCheck,
  Table2,
  Terminal,
} from 'lucide-react'

type LabColumn = {
  name: string
  type: string
  nullable: boolean
  hasDefault: boolean
}

type LabTable = {
  name: string
  columns: LabColumn[]
}

type LabSnapshot = {
  schema: string
  tables: LabTable[]
  selectedTable: string | null
  rows: Record<string, unknown>[]
  rowCount: number
  truncated: boolean
}

type QueryOutput = {
  ok: boolean
  action?: 'create' | 'insert' | 'select'
  message?: string
  error?: string
  groupLabel?: string | null
  executionMs?: number
  rowCount?: number
  columns?: string[]
  rows?: Record<string, unknown>[]
  truncated?: boolean
}

const fetcher = async (url: string): Promise<LabSnapshot> => {
  const response = await fetch(url, { cache: 'no-store' })
  const data = await response.json()
  if (!response.ok) throw new Error(data.error ?? 'Could not load the class_lab schema.')
  return data
}

function formatCell(value: unknown) {
  if (value === null || value === undefined) return null
  if (typeof value === 'object') return JSON.stringify(value)
  return String(value)
}

function sqlString(value: string) {
  return `'${value.replaceAll("'", "''")}'`
}

function DataTable({ columns, rows }: { columns: string[]; rows: Record<string, unknown>[] }) {
  if (!columns.length) return null
  return (
    <table className="class-lab-data-table">
      <thead>
        <tr>{columns.map((column) => <th key={column} scope="col">{column}</th>)}</tr>
      </thead>
      <tbody>
        {rows.map((row, index) => (
          <tr key={index}>
            {columns.map((column) => {
              const value = formatCell(row[column])
              return <td key={column}>{value === null ? <span className="class-lab-null">NULL</span> : value}</td>
            })}
          </tr>
        ))}
      </tbody>
    </table>
  )
}

export function ClassLabPlayground() {
  const [selectedTable, setSelectedTable] = useState('')
  const [autoSync, setAutoSync] = useState(true)
  const [sql, setSql] = useState('')
  const [groupLabel, setGroupLabel] = useState('')
  const [isRunning, setIsRunning] = useState(false)
  const [output, setOutput] = useState<QueryOutput | null>(null)
  const [templateInsert, setTemplateInsert] = useState<string | null>(null)
  const [insertValues, setInsertValues] = useState<Record<string, string>>({})
  const [resetOpen, setResetOpen] = useState(false)
  const [resetPassword, setResetPassword] = useState('')
  const [isResetting, setIsResetting] = useState(false)
  const [shareNotice, setShareNotice] = useState('')

  const dataUrl = selectedTable
    ? `/api/class-lab/tables?table=${encodeURIComponent(selectedTable)}`
    : '/api/class-lab/tables'
  const { data, error, isLoading, isValidating, mutate } = useSWR<LabSnapshot>(dataUrl, fetcher, {
    refreshInterval: autoSync ? 5_000 : 0,
    revalidateOnFocus: true,
    keepPreviousData: true,
  })

  useEffect(() => {
    if (!data?.tables) return
    if (!selectedTable && data.tables.length) setSelectedTable(data.tables[0].name)
    if (selectedTable && !data.tables.some((table) => table.name === selectedTable)) {
      setSelectedTable(data.tables[0]?.name ?? '')
    }
  }, [data?.tables, selectedTable])

  useEffect(() => {
    setInsertValues({})
  }, [selectedTable])

  const activeTable = useMemo(
    () => data?.tables.find((table) => table.name === selectedTable) ?? null,
    [data?.tables, selectedTable],
  )

  async function executeSql(statement = sql) {
    if (!statement.trim() || isRunning) return false
    setIsRunning(true)
    setOutput(null)
    try {
      const response = await fetch('/api/class-lab/execute', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ sql: statement, label: groupLabel }),
      })
      const result = await response.json()
      if (!response.ok) {
        setOutput({ ok: false, error: result.error ?? 'The statement could not be run.' })
        return false
      }

      setOutput({ ok: true, ...result })
      await mutate()
      if (result.action === 'create' && templateInsert) {
        setSql(templateInsert)
        setTemplateInsert(null)
        setOutput({ ok: true, ...result, message: `${result.message} A matching sample INSERT is ready in the editor.` })
      }
      return true
    } catch {
      setOutput({ ok: false, error: 'The class lab could not be reached. Check your connection and try again.' })
      return false
    } finally {
      setIsRunning(false)
    }
  }

  async function handleInsert(event: React.FormEvent<HTMLFormElement>) {
    event.preventDefault()
    if (!activeTable) return

    const entries: Array<{ column: LabColumn; value: string }> = []
    for (const column of activeTable.columns) {
      const value = insertValues[column.name] ?? ''
      if (value === '' && column.hasDefault) continue
      if (value === '' && !column.nullable) {
        setOutput({ ok: false, error: `${column.name} needs a value.` })
        return
      }
      entries.push({ column, value })
    }

    const columns = entries.map(({ column }) => column.name)
    const values = entries.map(({ column, value }) => value === '' && column.nullable ? 'NULL' : sqlString(value))
    const tableName = `class_lab.${activeTable.name}`
    const statement = columns.length
      ? `INSERT INTO ${tableName} (${columns.join(', ')}) VALUES (${values.join(', ')})`
      : `INSERT INTO ${tableName} DEFAULT VALUES`
    const success = await executeSql(statement)
    if (success) setInsertValues({})
  }

  function loadSampleTemplate() {
    setTemplateInsert("INSERT INTO class_lab.class_notes (note, author) VALUES ('Share one SQL question', 'Group 1')")
    setSql(`CREATE TABLE IF NOT EXISTS class_lab.class_notes (\n  id SERIAL PRIMARY KEY,\n  note TEXT NOT NULL,\n  author TEXT\n)`)
    setOutput(null)
  }

  async function copyShareLink() {
    try {
      await navigator.clipboard.writeText(window.location.href)
      setShareNotice('Class link copied.')
    } catch {
      setShareNotice('Share the /class-lab page URL with your class.')
    }
  }

  async function resetLab(event: React.FormEvent<HTMLFormElement>) {
    event.preventDefault()
    if (!resetPassword || isResetting) return
    setIsResetting(true)
    setOutput(null)

    try {
      const loginResponse = await fetch('/api/admin/session', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ password: resetPassword }),
      })
      const loginResult = await loginResponse.json()
      if (!loginResponse.ok) throw new Error(loginResult.error ?? 'Instructor sign-in failed.')

      const resetResponse = await fetch('/api/class-lab/reset', { method: 'POST' })
      const resetResult = await resetResponse.json()
      if (!resetResponse.ok) throw new Error(resetResult.error ?? 'The class lab could not be reset.')

      setOutput({ ok: true, message: resetResult.message })
      setResetPassword('')
      setResetOpen(false)
      setSelectedTable('')
      setSql('')
      setTemplateInsert(null)
      await mutate()
    } catch (resetError) {
      setOutput({ ok: false, error: resetError instanceof Error ? resetError.message : 'The class lab could not be reset.' })
    } finally {
      setIsResetting(false)
    }
  }

  function handleEditorKeyDown(event: React.KeyboardEvent<HTMLTextAreaElement>) {
    if (event.key !== 'Enter' || (!event.metaKey && !event.ctrlKey)) return
    if (event.nativeEvent.isComposing || event.keyCode === 229) return
    event.preventDefault()
    void executeSql()
  }

  const outputColumns = output?.columns ?? []
  const outputRows = output?.rows ?? []

  return (
    <div className="class-lab">
      <header className="class-lab-header">
        <a className="class-lab-brand" href="/" aria-label="Northstar SQL Studio home">
          <span className="class-lab-brand-mark"><Database aria-hidden="true" /></span>
          <span className="class-lab-brand-copy">
            <strong>Northstar</strong>
            <span>SQL learning studio</span>
          </span>
        </a>
        <div className="class-lab-header-right">
          <a className="class-lab-back" href="/">Back to lessons</a>
          <span className="class-lab-schema-badge"><span aria-hidden="true" />class_lab</span>
          <button className="class-lab-reset-toggle" type="button" aria-expanded={resetOpen} onClick={() => setResetOpen((open) => !open)}>
            <ShieldCheck aria-hidden="true" /> Instructor reset
          </button>
        </div>
      </header>

      <main className="class-lab-main">
        <section className="class-lab-intro" aria-labelledby="class-lab-title">
          <div>
            <p className="class-lab-eyebrow">SHARED CLASSROOM WORKSPACE</p>
            <h1 id="class-lab-title">Class lab</h1>
            <p>Build tables, add rows, and explore SQL together. Everyone in the class sees the same schema and data.</p>
          </div>
          <div className="class-lab-controls">
            <span className="class-lab-auto-sync">Live sync
              <button className="class-lab-switch" type="button" role="switch" aria-label="Automatically sync classroom data" aria-checked={autoSync} onClick={() => setAutoSync((enabled) => !enabled)}>
                <span />
              </button>
            </span>
            <button className="class-lab-refresh" type="button" onClick={() => void mutate()} disabled={isValidating}>
              <RefreshCw className={isValidating ? 'class-lab-spinner' : ''} aria-hidden="true" /> Refresh
            </button>
          </div>
        </section>

        <div className="class-lab-share-note">
          <span><CheckCircle2 aria-hidden="true" /> Share this page link with students to work in one shared lab.</span>
          <button className="class-lab-copy-link" type="button" onClick={() => void copyShareLink()}>
            <Clipboard aria-hidden="true" /> {shareNotice || 'Copy class link'}
          </button>
        </div>

        <div className="class-lab-grid">
          <section className="class-lab-card" aria-labelledby="class-lab-schema-heading">
            <div className="class-lab-card-head">
              <div className="class-lab-card-title">
                <span><Database aria-hidden="true" /></span>
                <div><h2 id="class-lab-schema-heading">Schema explorer</h2><p>Tables in class_lab</p></div>
              </div>
              <span className="class-lab-schema-badge">{data?.tables.length ?? 0} tables</span>
            </div>

            {isLoading && !data ? (
              <div className="class-lab-empty" role="status"><span><LoaderCircle className="class-lab-spinner" aria-hidden="true" /></span><strong>Loading the class schema</strong><p>Connecting to the shared PostgreSQL workspace.</p></div>
            ) : error ? (
              <div className="class-lab-empty" role="alert"><span><AlertCircle aria-hidden="true" /></span><strong>Schema unavailable</strong><p>{error.message}</p></div>
            ) : data?.tables.length ? (
              <>
                <ul className="class-lab-table-list" aria-label="Tables in class_lab">
                  {data.tables.map((table) => (
                    <li key={table.name}>
                      <button className="class-lab-table-option" type="button" aria-pressed={selectedTable === table.name} onClick={() => setSelectedTable(table.name)}>
                        <Table2 aria-hidden="true" /><strong>{table.name}</strong><small>{table.columns.length} cols</small>
                      </button>
                    </li>
                  ))}
                </ul>
                {activeTable ? (
                  <>
                    <div className="class-lab-columns" aria-label={`Columns in ${activeTable.name}`}>
                      {activeTable.columns.map((column) => (
                        <span className="class-lab-column-chip" key={column.name}>{column.name}<small>{column.type}</small></span>
                      ))}
                    </div>
                    <div className="class-lab-data-wrap">
                      <DataTable columns={activeTable.columns.map((column) => column.name)} rows={data.rows} />
                      {!data.rows.length && <div className="class-lab-empty"><span><Table2 aria-hidden="true" /></span><strong>No rows yet</strong><p>Add the first record with the form below or the SQL editor.</p></div>}
                    </div>
                    <div className="class-lab-row-note">Showing {data.rowCount} {data.rowCount === 1 ? 'row' : 'rows'}{data.truncated ? ' · first 200 shown' : ''} · {autoSync ? 'syncs every 5 seconds' : 'manual sync'}</div>
                    <form className="class-lab-insert" onSubmit={handleInsert}>
                      <div className="class-lab-insert-head"><strong>Add a row</strong><span>Group label is saved on each row</span></div>
                      <div className="class-lab-input-grid">
                        {activeTable.columns.filter((column) => column.name !== 'group_label').map((column) => (
                          <div className="class-lab-field" key={column.name}>
                            <label htmlFor={`class-lab-${column.name}`}>{column.name}{!column.nullable && !column.hasDefault && <small>required</small>}</label>
                            <input id={`class-lab-${column.name}`} type="text" value={insertValues[column.name] ?? ''} placeholder={column.hasDefault ? 'database default' : column.nullable ? 'optional' : 'Enter a value'} required={!column.nullable && !column.hasDefault} onChange={(event) => setInsertValues((values) => ({ ...values, [column.name]: event.target.value }))} />
                          </div>
                        ))}
                      </div>
                      <button className="class-lab-insert-button" type="submit" disabled={isRunning}>
                        {isRunning ? <LoaderCircle className="class-lab-spinner" aria-hidden="true" /> : <FilePlus2 aria-hidden="true" />}
                        Add row
                      </button>
                    </form>
                  </>
                ) : null}
              </>
            ) : (
              <div className="class-lab-empty"><span><Table2 aria-hidden="true" /></span><strong>No tables yet</strong><p>Create your first table in the SQL editor. It will appear here for everyone.</p></div>
            )}
          </section>

          <section className="class-lab-card class-lab-editor-card" aria-labelledby="class-lab-editor-heading">
            <div className="class-lab-editor-toolbar">
              <div className="class-lab-editor-meta">
                <span><Code2 aria-hidden="true" /></span>
                <div><strong id="class-lab-editor-heading">SQL workspace</strong><small>CREATE TABLE · INSERT · SELECT</small></div>
              </div>
              <div className="class-lab-editor-actions">
                <button className="class-lab-subtle-button" type="button" onClick={loadSampleTemplate}><FilePlus2 aria-hidden="true" /> Sample CREATE + INSERT</button>
                <button className="class-lab-subtle-button" type="button" onClick={() => { setSql(''); setTemplateInsert(null); setOutput(null) }}><RotateCcw aria-hidden="true" /> Clear</button>
              </div>
            </div>
            <div className="class-lab-label-row">
              <label htmlFor="class-lab-group-label">Group / author label</label>
              <input className="class-lab-label-input" id="class-lab-group-label" maxLength={48} placeholder="e.g. Table 4, Alex" value={groupLabel} onChange={(event) => setGroupLabel(event.target.value)} />
            </div>
            <label className="sr-only" htmlFor="class-lab-sql-editor">SQL statement</label>
            <textarea className="class-lab-editor" id="class-lab-sql-editor" spellCheck={false} value={sql} onChange={(event) => { setSql(event.target.value); setTemplateInsert(null) }} onKeyDown={handleEditorKeyDown} placeholder={'CREATE TABLE class_lab.notes (\n  id SERIAL PRIMARY KEY,\n  note TEXT NOT NULL\n)'} />
            <div className="class-lab-editor-footer">
              <span className="class-lab-shortcut">One statement at a time · Ctrl/⌘ + Enter to run</span>
              <button className="class-lab-run" type="button" onClick={() => void executeSql()} disabled={isRunning || !sql.trim()}>
                {isRunning ? <LoaderCircle className="class-lab-spinner" aria-hidden="true" /> : <Play aria-hidden="true" />}
                {isRunning ? 'Running' : 'Run statement'}
              </button>
            </div>

            <div className="class-lab-output" aria-live="polite">
              <div className="class-lab-output-head"><strong>Output</strong><span>{output?.executionMs !== undefined ? `${output.executionMs} ms` : 'Results and execution status'}</span></div>
              {output ? (
                <>
                  <div className={`class-lab-output-message${output.ok ? '' : ' is-error'}`} role={output.ok ? 'status' : 'alert'}>
                    {output.ok ? <Check aria-hidden="true" /> : <AlertCircle aria-hidden="true" />}
                    <span>{output.ok ? output.message : output.error}{output.ok && output.groupLabel ? ` · ${output.groupLabel}` : ''}</span>
                  </div>
                  {outputRows.length ? (
                    <div className="class-lab-output-table"><DataTable columns={outputColumns} rows={outputRows} /></div>
                  ) : output.ok && output.action === 'select' ? (
                    <div className="class-lab-output-empty"><Terminal aria-hidden="true" />No rows returned.</div>
                  ) : null}
                  {output.ok && output.truncated && <div className="class-lab-row-note">Showing the first 200 rows.</div>}
                </>
              ) : (
                <div className="class-lab-output-empty"><Terminal aria-hidden="true" />Run a statement to see results here.</div>
              )}
            </div>
          </section>
        </div>

        {resetOpen && (
          <section className="class-lab-reset-panel" aria-labelledby="class-lab-reset-heading">
            <h2 id="class-lab-reset-heading">Instructor reset</h2>
            <p>This permanently drops every table and row in <strong>class_lab</strong>. It does not change the course data in <strong>public</strong>. Enter the instructor password to confirm.</p>
            <form className="class-lab-reset-form" onSubmit={resetLab}>
              <label className="sr-only" htmlFor="class-lab-reset-password">Instructor password</label>
              <input id="class-lab-reset-password" type="password" autoComplete="current-password" value={resetPassword} onChange={(event) => setResetPassword(event.target.value)} placeholder="Instructor password" required />
              <button className="class-lab-reset-submit" type="submit" disabled={isResetting || !resetPassword}>
                {isResetting ? 'Resetting…' : 'Confirm reset'}
              </button>
            </form>
          </section>
        )}

        <div className="class-lab-footer">
          <span><strong>Shared workspace</strong> · updates appear across open class tabs.</span>
          <span>CREATE / INSERT are limited to class_lab; SELECT results are capped at 200.</span>
        </div>
      </main>
    </div>
  )
}
