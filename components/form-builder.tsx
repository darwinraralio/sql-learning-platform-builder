'use client'

import { useEffect, useMemo, useState } from 'react'
import useSWR from 'swr'
import {
  ArrowDown,
  ArrowLeft,
  ArrowUp,
  Check,
  ChevronDown,
  CircleHelp,
  Code2,
  Database,
  Eye,
  FilePlus2,
  GripVertical,
  LayoutTemplate,
  LoaderCircle,
  LockKeyhole,
  PanelLeft,
  Plus,
  Save,
  ShieldCheck,
  Trash2,
  Type,
  X,
} from 'lucide-react'

type FieldType = 'text' | 'email' | 'password' | 'number' | 'textarea' | 'heading' | 'list' | 'action'
type FormEventName = 'onChange' | 'onClick' | 'onBlur'
type FormField = { id: string; type: FieldType; label: string; name?: string; placeholder: string; required: boolean; column: string; sql?: string; events?: Partial<Record<FormEventName, string>> }
type FormDefinition = { id: string; name: string; mode: 'data' | 'login'; table: string; fields: FormField[] }
type Column = { name: string; type: string; nullable: boolean; hasDefault: boolean; primaryKey: boolean }
type Table = { name: string; columns: Column[] }
type Schema = { tables: Table[] }
type SavedProject = { id: string; name: string; definition: FormDefinition; updated_at: string }
const fetcher = async <T,>(url: string): Promise<T> => {
  const response = await fetch(url, { cache: 'no-store' })
  const data = await response.json()
  if (!response.ok) throw new Error(data.error ?? 'Could not load this data.')
  return data
}

const palette: Array<{ type: FieldType; label: string; icon: typeof Type }> = [
  { type: 'text', label: 'Text input', icon: Type },
  { type: 'email', label: 'Email input', icon: Type },
  { type: 'password', label: 'Password', icon: LockKeyhole },
  { type: 'number', label: 'Number input', icon: Code2 },
  { type: 'textarea', label: 'Text area', icon: PanelLeft },
  { type: 'heading', label: 'Section heading', icon: LayoutTemplate },
  { type: 'list', label: 'List view', icon: Database },
  { type: 'action', label: 'SQL action button', icon: Code2 },
]

function makeField(type: FieldType): FormField {
  const labels: Record<FieldType, string> = {
    text: 'Text field', email: 'Email address', password: 'Password', number: 'Number', textarea: 'Notes', heading: 'Section title', list: 'Users list', action: 'Run SQL',
  }
  return { id: crypto.randomUUID(), type, label: labels[type], name: labels[type].toLowerCase().replace(/\s+/g, '_'), placeholder: type === 'password' ? 'Enter password' : `Enter ${labels[type].toLowerCase()}`, required: type !== 'heading' && type !== 'list' && type !== 'action', column: '', sql: '', events: {} }
}

function initialForm(): FormDefinition {
  return {
    id: 'draft-form', name: 'Untitled form', mode: 'data', table: '',
    fields: [
{ id: 'draft-full-name', type: 'text', label: 'Full name', name: 'full_name', placeholder: 'Enter your name', required: true, column: '', events: {} },
        { id: 'draft-email', type: 'email', label: 'Email address', name: 'email', placeholder: 'name@example.com', required: true, column: '', events: {} },
    ],
  }
}

function createFreshForm(): FormDefinition {
  const form = initialForm()
  return { ...form, id: crypto.randomUUID(), fields: form.fields.map((field) => ({ ...field, id: crypto.randomUUID() })) }
}

export function FormBuilder() {
  const [form, setForm] = useState<FormDefinition>(initialForm)
  const [selectedId, setSelectedId] = useState<string | null>(null)
  const [preview, setPreview] = useState(false)
  const [draggingType, setDraggingType] = useState<FieldType | null>(null)
  const [draggingId, setDraggingId] = useState<string | null>(null)
  const [values, setValues] = useState<Record<string, string>>({})
  const [notice, setNotice] = useState('')
  const [saving, setSaving] = useState(false)
  const [signInOpen, setSignInOpen] = useState(false)
  const [password, setPassword] = useState('')
  const [authenticated, setAuthenticated] = useState(false)
  const [submitting, setSubmitting] = useState(false)
  const [queryResult, setQueryResult] = useState<{ columns: string[]; rows: Record<string, unknown>[] }>({ columns: [], rows: [] })
  const [inspectorTab, setInspectorTab] = useState<'properties' | 'data' | 'events'>('properties')
  const [activeEvent, setActiveEvent] = useState<FormEventName>('onClick')

  useEffect(() => {
    setForm((current) => current.id === 'draft-form' ? { ...current, id: crypto.randomUUID() } : current)
  }, [])

  const { data: schema, error: schemaError, isLoading } = useSWR<Schema>('/api/class-lab/tables', fetcher)
  const { data: saved, mutate: refreshSaved } = useSWR<{ projects: SavedProject[] }>('/api/form-builder/projects', fetcher)
  const activeField = form.fields.find((field) => field.id === selectedId) ?? null
  const activeTable = schema?.tables.find((table) => table.name === form.table)
  const bindableColumns = useMemo(() => activeTable?.columns.filter((column) => !column.primaryKey && !column.hasDefault) ?? [], [activeTable])
  const mappedFields = form.fields.filter((field) => !['heading', 'list', 'action'].includes(field.type) && field.column)
  const canSubmit = form.mode === 'data' && Boolean(form.table) && mappedFields.length > 0

  function updateForm(patch: Partial<FormDefinition>) {
    setForm((current) => ({ ...current, ...patch }))
  }

  function addField(type: FieldType, position = form.fields.length) {
    const field = makeField(type)
    setForm((current) => {
      const existingNames = new Set(current.fields.map((item) => normalizeControlReference(item.name || item.id)))
      const baseName = field.name ?? 'control'
      let name = baseName
      let suffix = 2
      while (existingNames.has(normalizeControlReference(name))) name = `${baseName}_${suffix++}`
      const namedField = { ...field, name }
      return { ...current, fields: [...current.fields.slice(0, position), namedField, ...current.fields.slice(position)] }
    })
    setSelectedId(field.id)
    setNotice('')
  }

  function moveField(id: string, direction: -1 | 1) {
    const index = form.fields.findIndex((field) => field.id === id)
    const target = index + direction
    if (index < 0 || target < 0 || target >= form.fields.length) return
    const fields = [...form.fields]
    ;[fields[index], fields[target]] = [fields[target], fields[index]]
    updateForm({ fields })
  }

  function updateField(id: string, patch: Partial<FormField>) {
    setForm((current) => ({ ...current, fields: current.fields.map((field) => field.id === id ? { ...field, ...patch } : field) }))
  }

  function chooseTable(table: string) {
    updateForm({ table, fields: form.fields.map((field) => ({ ...field, column: '' })) })
    setValues({})
    setNotice('')
  }

  async function saveProject() {
    if (form.mode === 'login') {
      setNotice('Login templates are previews only. Connect a verified authentication provider before enabling sign-in.')
      return
    }
    if (!authenticated) {
      setSignInOpen(true)
      return
    }
    setSaving(true)
    setNotice('')
    try {
      const response = await fetch('/api/form-builder/projects', {
        method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ id: form.id, name: form.name, definition: form }),
      })
      const result = await response.json()
      if (!response.ok) throw new Error(result.error ?? 'The form could not be saved.')
      setNotice('Form saved to the database.')
      await refreshSaved()
    } catch (error) {
      setNotice(error instanceof Error ? error.message : 'The form could not be saved.')
    } finally {
      setSaving(false)
    }
  }

  async function signIn(event: React.FormEvent<HTMLFormElement>) {
    event.preventDefault()
    try {
      const response = await fetch('/api/admin/session', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ password }) })
      const result = await response.json()
      if (!response.ok) throw new Error(result.error ?? 'Instructor sign-in failed.')
      setAuthenticated(true)
      setSignInOpen(false)
      setPassword('')
      setNotice('Instructor session ready. Save the form to keep it in the database.')
    } catch (error) {
      setNotice(error instanceof Error ? error.message : 'Instructor sign-in failed.')
    }
  }

  function normalizeControlReference(reference: string) {
    return reference.trim().toLowerCase().replace(/[\s-]+/g, '_')
  }

  function getControlValues(currentValues = values) {
    const controlValues: Record<string, string> = {}
    for (const field of form.fields) {
      const value = currentValues[field.id] ?? ''
      for (const alias of [field.name, field.label, field.id, field.column]) {
        if (!alias?.trim()) continue
        const matches = form.fields.filter((item) => [item.name, item.label, item.id, item.column].some((candidate) => candidate && normalizeControlReference(candidate) === normalizeControlReference(alias)))
        if (matches.length !== 1) continue
        controlValues[alias] = value
        controlValues[normalizeControlReference(alias)] = value
      }
    }
    return controlValues
  }

  function findControl(reference: string) {
    const normalized = normalizeControlReference(reference)
    const matches = form.fields.filter((field) => [field.id, field.name, field.label, field.column].some((alias) => alias && normalizeControlReference(alias) === normalized))
    return matches.length === 1 ? matches[0] : undefined
  }

  function bindControlReferences(source: string, currentValues = values) {
    const params: string[] = []
    const chunks = source.split(/('(?:''|[^'])*'|"(?:""|[^"])*")/g)
    const sql = chunks.map((chunk, index) => {
      if (index % 2 === 1) return chunk
return chunk.replace(/(?<!:):([a-zA-Z0-9][a-zA-Z0-9_-]*)|\b([a-zA-Z0-9][a-zA-Z0-9_-]*)\.text\b/gi, (reference: string, colonName: string | undefined, textName: string | undefined) => {
          const name = colonName ?? textName
          if (!name) return reference
          const control = findControl(name)
          if (!control && textName) return reference
          if (!control) throw new Error(`No form control matches “${name}”.`)
          params.push(currentValues[control.id] ?? '')
          return `$${params.length}`
        })
    }).join('')
    return { sql, params }
  }

  async function runSql(source: string, currentValues = values, suppliedParams?: Array<string | boolean | null>) {
    if (!preview) {
      setNotice('SQL actions run only in Preview mode.')
      return
    }
    if (!source.trim()) {
      setNotice('Add one SQL statement to this control before running it.')
      return
    }
    setSubmitting(true)
    setNotice('')
    try {
      const { sql, params: referenceParams } = bindControlReferences(source, currentValues)
      if (suppliedParams && referenceParams.length) throw new Error('Use SQL control references or an explicit parameter list, not both.')
      const params = suppliedParams ?? referenceParams
      const allowUnfilteredDelete = /^DELETE\s+FROM\s+[a-z_][a-z0-9_]{0,62}(?:\s*\.\s*[a-z_][a-z0-9_]{0,62})?\s*$/i.test(sql.trim())
        && window.confirm('This DELETE has no WHERE clause and will remove every row in the selected class_lab table. Continue?')
      if (/^DELETE\b/i.test(sql.trim()) && !/\bWHERE\b/i.test(sql) && !allowUnfilteredDelete) {
        setNotice('Unfiltered DELETE cancelled. Add a WHERE clause or confirm the full-table deletion.')
        return
      }
      const response = await fetch('/api/class-lab/execute', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ sql, params, allowUnfilteredDelete }) })
      const result = await response.json()
      if (!response.ok) throw new Error(result.error ?? 'SQL statement could not be run.')
      if (Array.isArray(result.columns)) setQueryResult({ columns: result.columns, rows: result.rows ?? [] })
      else if (form.table && form.fields.some((field) => field.type === 'list')) {
        const listControl = form.fields.find((field) => field.type === 'list')
        const refreshSql = listControl?.sql?.trim() || `SELECT * FROM ${form.table}`
        if (!/^(?:SELECT|WITH)\b/i.test(refreshSql)) throw new Error('A list refresh must use a read-only SELECT query.')
        const boundRefresh = bindControlReferences(refreshSql, currentValues)
        const listResponse = await fetch('/api/class-lab/execute', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(boundRefresh) })
        const listResult = await listResponse.json()
        if (listResponse.ok && Array.isArray(listResult.columns)) setQueryResult({ columns: listResult.columns, rows: listResult.rows ?? [] })
      }
      setNotice(result.message ?? 'SQL statement completed.')
    } catch (error) {
      setNotice(error instanceof Error ? error.message : 'SQL statement could not be run.')
    } finally {
      setSubmitting(false)
    }
  }

  function getControlValue(reference: string, currentValues = values) {
    const control = findControl(reference)
    return control ? currentValues[control.id] ?? '' : ''
  }

  async function refreshList(currentValues = values) {
    const listControl = form.fields.find((field) => field.type === 'list')
    const sql = listControl?.sql?.trim() || (form.table ? `SELECT * FROM ${form.table}` : '')
    if (!sql) return
    if (!/^(?:SELECT|WITH)\b/i.test(sql)) {
      setNotice('A list refresh must use a read-only SELECT query.')
      return
    }
    await runSql(sql, currentValues)
  }

  async function executeFieldClick(field: FormField) {
    if (field.events?.onClick?.trim()) await executeFieldEvent(field, 'onClick')
    else if (field.type === 'list') await refreshList()
    else if (field.type === 'action') await runSql(field.sql ?? '')
  }

  async function executeFieldEvent(field: FormField, eventName: FormEventName, currentValue?: string) {
    const handler = field.events?.[eventName]?.trim()
    if (!handler || !preview) return
    const nextValues = currentValue === undefined ? values : { ...values, [field.id]: currentValue }
    const getValue = (name: string) => getControlValue(name, nextValues)
    const context = {
      controlId: field.id,
      value: currentValue ?? nextValues[field.id] ?? '',
      control: field,
      values: getControlValues(nextValues),
      controls: Object.fromEntries(form.fields.map((item) => [item.id, { id: item.id, name: item.name || item.id, label: item.label, column: item.column, value: getValue(item.id) }])),
      getValue,
      setValue: async (name: string, value: string) => {
        const targetField = findControl(name)
        if (!targetField) { setNotice('setValue references an unknown field.'); return }
        const updated = { ...nextValues, [targetField.id]: value }
        setValues(updated)
      },
      refreshList: () => refreshList(nextValues),
      runSql: (sql: string, params?: Array<string | boolean | null>) => runSql(sql, nextValues, params),
    }
    if (handler === 'refreshList()') {
      await context.refreshList()
      return
    }
    const setValueMatch = handler.match(/^setValue\(("(?:[^"\\]|\\.)*"),\s*("(?:[^"\\]|\\.)*")\)$/)
    if (setValueMatch) {
      try {
        const name: unknown = JSON.parse(setValueMatch[1])
        const value: unknown = JSON.parse(setValueMatch[2])
        if (typeof name !== 'string' || typeof value !== 'string' || value.length > 10_000) throw new Error()
        await context.setValue(name, value)
      } catch {
        setNotice('Use JSON double-quoted strings in setValue("controlName", "value").')
      }
      return
    }
    const runSqlMatch = handler.match(/^runSql\(\s*("(?:[^"\\]|\\.)*")\s*(?:,\s*(\[[\s\S]*\]))?\s*\)$/)
    if (runSqlMatch) {
      try {
        const sql = JSON.parse(runSqlMatch[1])
        const rawParams: unknown = runSqlMatch[2] ? JSON.parse(runSqlMatch[2]) : undefined
        if (typeof sql !== 'string' || rawParams !== undefined && !Array.isArray(rawParams)) throw new Error()
        const params = rawParams?.map((value: unknown) => {
          if (value === null || typeof value === 'string' || typeof value === 'boolean') return value
          if (typeof value === 'object' && value !== null && !Array.isArray(value) && Object.keys(value).length === 1 && typeof (value as { control?: unknown }).control === 'string') return getValue((value as { control: string }).control)
          throw new Error()
        })
        if (!/^(?:SELECT|INSERT|UPDATE|DELETE)\b/i.test(sql)) throw new Error()
        if (eventName === 'onChange' && /^(?:INSERT|UPDATE|DELETE)\b/i.test(sql)) {
          setNotice('Use onClick or onBlur for INSERT, UPDATE, and DELETE handlers so writes are not repeated for each keystroke.')
          return
        }
        await context.runSql(sql, params)
      } catch {
        setNotice('Use runSql("SELECT ...", ["value", {"control":"controlName"}]) with valid JSON parameters.')
      }
      return
    }
    if (!/^(?:SELECT|INSERT|UPDATE|DELETE)\b/i.test(handler)) {
      setNotice('Use one validated SELECT, INSERT, UPDATE, or DELETE, runSql(...), refreshList(), or setValue(). JavaScript is not evaluated.')
      return
    }
    if (eventName === 'onChange' && /^(?:INSERT|UPDATE|DELETE)\b/i.test(handler)) {
      setNotice('Use onClick or onBlur for INSERT, UPDATE, and DELETE handlers so writes are not repeated for each keystroke.')
      return
    }
    await context.runSql(handler)
  }

  async function submitForm(event: React.FormEvent<HTMLFormElement>) {
    event.preventDefault()
    if (!canSubmit || submitting) return
    setSubmitting(true)
    setNotice('')
    try {
      const fields = Object.fromEntries(mappedFields.map((field) => [field.column, values[field.id] ?? '']))
      const response = await fetch('/api/form-builder/submit', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ table: form.table, values: fields }) })
      const result = await response.json()
      if (!response.ok) throw new Error(result.error ?? 'The record could not be added.')
      if (form.fields.some((field) => field.type === 'list') && form.table) {
        const listResponse = await fetch('/api/class-lab/execute', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ sql: `SELECT * FROM ${form.table}` }) })
        const listResult = await listResponse.json()
        if (listResponse.ok && Array.isArray(listResult.columns)) setQueryResult({ columns: listResult.columns, rows: listResult.rows ?? [] })
      }
      setNotice(result.message ?? 'Record added to the selected table.')
      setValues({})
    } catch (error) {
      setNotice(error instanceof Error ? error.message : 'The record could not be added.')
    } finally {
      setSubmitting(false)
    }
  }

  function loadProject(project: SavedProject) {
    setForm({ ...project.definition, fields: project.definition.fields.map((field) => ({ ...field, name: field.name ?? `field_${field.id}`, events: field.events ?? {} })) })
    setSelectedId(null)
    setValues({})
    setPreview(false)
    setNotice(`Loaded ${project.name}.`)
  }

  function startLoginTemplate() {
    setForm({
      id: crypto.randomUUID(), name: 'Login form', mode: 'login', table: '', fields: [
        { id: crypto.randomUUID(), type: 'email', label: 'Email address', name: 'email', placeholder: 'you@example.com', required: true, column: '', events: {} },
        { id: crypto.randomUUID(), type: 'password', label: 'Password', name: 'password', placeholder: 'Enter your password', required: true, column: '', events: {} },
      ],
    })
    setSelectedId(null)
    setPreview(false)
    setValues({})
    setNotice('Login form is a visual template only; it does not authenticate or store passwords.')
  }

  return (
    <main className="form-builder-page">
      <header className="fb-topbar">
        <a className="fb-brand" href="/" aria-label="Return to SQLStudio"><span className="fb-brand-mark"><Database aria-hidden="true" /></span><span><strong>SQLStudio</strong><small>FORM DESIGNER</small></span></a>
        <div className="fb-breadcrumb"><span>Workspace</span><span aria-hidden="true">/</span><strong>{form.name || 'Untitled form'}</strong></div>
        <div className="fb-top-actions"><span className="fb-save-state"><i aria-hidden="true" />{notice || 'Draft'}</span><button className="fb-button fb-button-quiet" type="button" onClick={() => { setPreview((value) => !value); setNotice('') }}><Eye aria-hidden="true" />{preview ? 'Design' : 'Preview'}</button><button className="fb-button fb-button-primary" type="button" onClick={() => void saveProject()} disabled={saving}><Save aria-hidden="true" />{saving ? 'Saving…' : 'Save form'}</button></div>
      </header>

      <div className="fb-workspace">
        <aside className="fb-sidebar">
          <div className="fb-side-heading"><span>TOOLBOX</span><span className="fb-count">{palette.length}</span></div>
          <p className="fb-side-caption">Drag a control to the form, or select it to add.</p>
          <div className="fb-palette" aria-label="Form controls">
            {palette.map(({ type, label, icon: Icon }) => <button key={type} className="fb-palette-item" type="button" draggable onDragStart={(event) => { setDraggingType(type); event.dataTransfer.effectAllowed = 'copy' }} onDragEnd={() => setDraggingType(null)} onClick={() => addField(type)}><span><Icon aria-hidden="true" /></span><span>{label}</span><Plus aria-hidden="true" /></button>)}
          </div>
          <div className="fb-side-divider" />
          <div className="fb-side-heading"><span>STARTER FORMS</span></div>
          <button className="fb-template" type="button" onClick={startLoginTemplate}><span className="fb-template-icon"><LockKeyhole aria-hidden="true" /></span><span><strong>Login form</strong><small>Email + password preview</small></span><ArrowLeft aria-hidden="true" /></button>
          <div className="fb-side-divider" />
          <div className="fb-side-heading"><span>SAVED FORMS</span><span className="fb-count">{saved?.projects.length ?? 0}</span></div>
          <div className="fb-saved-list">{saved?.projects.map((project) => <button className="fb-saved-item" type="button" key={project.id} onClick={() => loadProject(project)}><LayoutTemplate aria-hidden="true" /><span>{project.name}</span></button>)}{!saved?.projects.length && <p className="fb-saved-empty">Saved forms will appear here.</p>}</div>
          <div className="fb-sidebar-foot"><ShieldCheck aria-hidden="true" /><span>Database writes stay inside <strong>class_lab</strong>.</span></div>
        </aside>

        <section className="fb-main" aria-label="Form designer">
          <div className="fb-toolbar"><div className="fb-document"><span className="fb-file-icon"><LayoutTemplate aria-hidden="true" /></span><input aria-label="Form name" value={form.name} maxLength={80} onChange={(event) => updateForm({ name: event.target.value })} /><ChevronDown aria-hidden="true" /></div><div className="fb-toolbar-right"><span className="fb-breakpoint"><span aria-hidden="true" /> Desktop</span><button className="fb-button fb-button-quiet" type="button" onClick={() => { setForm(createFreshForm()); setSelectedId(null); setPreview(false); setValues({}); setNotice('New blank form created.') }}><FilePlus2 aria-hidden="true" />New form</button></div></div>
          <div className="fb-canvas-wrap" onDragOver={(event) => { event.preventDefault(); event.dataTransfer.dropEffect = draggingType ? 'copy' : 'move' }} onDrop={(event) => { event.preventDefault(); if (draggingType) addField(draggingType); else if (draggingId) { const before = (event.target as HTMLElement).closest('[data-field-id]')?.getAttribute('data-field-id'); const fields = [...form.fields]; const from = fields.findIndex((field) => field.id === draggingId); const to = fields.findIndex((field) => field.id === before); if (from >= 0 && to >= 0) { const [item] = fields.splice(from, 1); fields.splice(to, 0, item); updateForm({ fields }) } } setDraggingType(null); setDraggingId(null) }}>
            <div className="fb-canvas-meta"><span>FORM CANVAS</span><span>{preview ? 'LIVE PREVIEW' : '100%'}</span></div>
            <div className={`fb-form-sheet${preview ? ' is-preview' : ''}`}>
              <div className="fb-form-sheet-head"><span className="fb-form-mark"><LayoutTemplate aria-hidden="true" /></span><span>{form.mode === 'login' ? 'SIGN IN' : 'DATA ENTRY FORM'}</span></div>
              <h1>{form.mode === 'login' ? 'Welcome back' : form.name || 'Untitled form'}</h1>
              <p className="fb-form-subtitle">{form.mode === 'login' ? 'Enter your details to continue.' : form.table ? `Add a record to ${form.table}.` : 'Add fields, then connect them to a table.'}</p>
              {form.mode === 'login' && <div className="fb-login-notice"><LockKeyhole aria-hidden="true" /><span>Preview only. Authentication requires a verified auth provider.</span></div>}
              <form className="fb-form-fields" onSubmit={(event) => void submitForm(event)} onDragOver={(event) => event.preventDefault()}>
                {form.fields.map((field) => <div key={field.id} data-field-id={field.id} draggable={!preview} onDragStart={() => setDraggingId(field.id)} onDragEnd={() => setDraggingId(null)} className={`fb-field${selectedId === field.id && !preview ? ' is-selected' : ''}${field.type === 'heading' ? ' is-heading' : ''}`} onClick={() => preview ? void executeFieldClick(field) : setSelectedId(field.id) }>
                  {!preview && <span className="fb-field-grip" aria-hidden="true"><GripVertical /></span>}
                  {field.type === 'heading' ? <h2>{field.label}</h2> : field.type === 'action' ? <button className="fb-submit" type="button" disabled={!preview || submitting} onClick={(event) => { event.stopPropagation(); void executeFieldClick(field) }}>{field.label}</button> : field.type === 'list' ? <section className="fb-record-list" aria-label={field.label}><div className="fb-record-list-head"><strong>{field.label}</strong><button className="fb-button fb-button-quiet" type="button" disabled={!preview || submitting || (!field.sql?.trim() && (!form.table || form.mode !== 'data'))} onClick={(event) => { event.stopPropagation(); void executeFieldClick(field) }}><Database aria-hidden="true" />Refresh list</button></div>{preview && queryResult.columns.length > 0 ? <div className="fb-record-scroll"><table><thead><tr>{queryResult.columns.map((column) => <th key={column}>{column}</th>)}</tr></thead><tbody>{queryResult.rows.map((row, index) => <tr key={index}>{queryResult.columns.map((column) => <td key={column}>{String(row[column] ?? '—')}</td>)}</tr>)}</tbody></table></div> : <p>{preview ? 'Press Refresh list to load records.' : 'Choose a table, then preview and refresh to display its records.'}</p>}</section> : <label htmlFor={`control-${field.id}`}><span className="fb-label-copy">{field.label}{field.required && <span className="fb-required">*</span>}</span>{!preview && field.column && <small className="fb-bound-label">{field.column}</small>}{field.type === 'textarea' ? <textarea id={`control-${field.id}`} name={field.name || field.id} placeholder={field.placeholder} required={preview && field.required} value={values[field.id] ?? ''} onChange={(event) => { const nextValue = event.target.value; setValues((current) => ({ ...current, [field.id]: nextValue })); void executeFieldEvent(field, 'onChange', nextValue) }} onBlur={(event) => void executeFieldEvent(field, 'onBlur', event.currentTarget.value)} disabled={!preview} /> : <input id={`control-${field.id}`} name={field.name || field.id} type={field.type} placeholder={field.placeholder} required={preview && field.required} value={values[field.id] ?? ''} onChange={(event) => { const nextValue = event.target.value; setValues((current) => ({ ...current, [field.id]: nextValue })); void executeFieldEvent(field, 'onChange', nextValue) }} onBlur={(event) => void executeFieldEvent(field, 'onBlur', event.currentTarget.value)} disabled={!preview} />}</label>}
                  {!preview && <div className="fb-field-actions"><button type="button" aria-label={`Move ${field.label} up`} onClick={(event) => { event.stopPropagation(); moveField(field.id, -1) }}><ArrowUp aria-hidden="true" /></button><button type="button" aria-label={`Move ${field.label} down`} onClick={(event) => { event.stopPropagation(); moveField(field.id, 1) }}><ArrowDown aria-hidden="true" /></button><button type="button" aria-label={`Delete ${field.label}`} onClick={(event) => { event.stopPropagation(); setForm((current) => ({ ...current, fields: current.fields.filter((item) => item.id !== field.id) })); if (selectedId === field.id) setSelectedId(null) }}><Trash2 aria-hidden="true" /></button></div>}
                </div>)}
                {!form.fields.length && !preview && <div className="fb-empty-canvas"><span><Plus aria-hidden="true" /></span><strong>Drop controls here</strong><p>Choose a field from the toolbox to start building.</p></div>}
                <button className="fb-submit" type="submit" disabled={!preview || !canSubmit || submitting}>{submitting ? <LoaderCircle className="fb-spinner" aria-hidden="true" /> : <Check aria-hidden="true" />}{form.mode === 'login' ? 'Sign in (preview only)' : 'Submit form'}</button>
                {form.mode === 'login' && preview && <p className="fb-preview-footnote">This sample does not check credentials or save passwords.</p>}
              </form>
            </div>
            {!preview && <p className="fb-canvas-hint"><CircleHelp aria-hidden="true" /> Select a field to edit its properties. Drag it to reorder.</p>}
          </div>
        </section>

        <aside className="fb-inspector">
          <div className="fb-inspector-tabs"><button type="button" aria-pressed={inspectorTab === 'properties'} className={inspectorTab === 'properties' ? 'is-active' : ''} onClick={() => setInspectorTab('properties')}>PROPERTIES</button><button type="button" aria-pressed={inspectorTab === 'data'} className={inspectorTab === 'data' ? 'is-active' : ''} onClick={() => { setSelectedId(null); setInspectorTab('data') }}>DATA</button><button type="button" aria-pressed={inspectorTab === 'events'} className={inspectorTab === 'events' ? 'is-active' : ''} onClick={() => setInspectorTab('events')}>EVENTS</button></div>
          {activeField && !preview ? <div className="fb-inspector-content"><div className="fb-inspector-title"><div><span>SELECTED CONTROL</span><h2>{activeField.type === 'heading' ? 'Section heading' : palette.find((item) => item.type === activeField.type)?.label}</h2></div><button type="button" aria-label="Deselect control" onClick={() => setSelectedId(null)}><X aria-hidden="true" /></button></div>
            {inspectorTab !== 'events' ? <><label className="fb-property">Control name<input value={activeField.name ?? `field_${activeField.id}`} maxLength={80} pattern="[A-Za-z][A-Za-z0-9_-]{0,79}" title="Start with a letter; use only letters, numbers, underscores, or hyphens." required onChange={(event) => updateField(activeField.id, { name: event.target.value })} /><small className="fb-name-hint">Use this name in SQL as <code>:{activeField.name || `field_${activeField.id}`}</code>.</small></label><label className="fb-property">Label<input value={activeField.label} maxLength={80} onChange={(event) => updateField(activeField.id, { label: event.target.value })} /></label>
            {!['heading', 'list', 'action'].includes(activeField.type) && <><label className="fb-property">Placeholder<input value={activeField.placeholder} maxLength={100} onChange={(event) => updateField(activeField.id, { placeholder: event.target.value })} /></label><label className="fb-property">Database column<select value={activeField.column} onChange={(event) => updateField(activeField.id, { column: event.target.value })}><option value="">Not connected</option>{bindableColumns.map((column) => <option key={column.name} value={column.name}>{column.name} · {column.type}</option>)}</select></label><label className="fb-check-property"><input type="checkbox" checked={activeField.required} onChange={(event) => updateField(activeField.id, { required: event.target.checked })} />Required field</label></>}
            {(activeField.type === 'list' || activeField.type === 'action') && <><label className="fb-property">SQL statement<textarea className="fb-sql-editor" aria-label="SQL statement for this control" value={activeField.sql ?? ''} maxLength={10_000} placeholder={activeField.type === 'list' ? `SELECT * FROM ${form.table || 'your_table'}` : 'SELECT * FROM your_table'} onChange={(event) => updateField(activeField.id, { sql: event.target.value })} spellCheck={false} /></label><p className="fb-sql-hint">One statement at a time. The classroom SQL lab restricts queries to the isolated class_lab schema.</p></>}
            <div className="fb-property-help"><ShieldCheck aria-hidden="true" /><span>SQL runs through the classroom query validator. Database writes remain subject to instructor permissions.</span></div></> : <div className="fb-event-editor"><p>Control name: <code>{activeField.name || activeField.id}</code> · ID: <code>{activeField.id}</code></p><p>Reference controls with <code>:control_id</code> or <code>control_id.text</code>. Values are sent as SQL parameters.</p><label className="fb-property">Event<select value={activeEvent} onChange={(event) => setActiveEvent(event.target.value as FormEventName)}><option value="onChange">onChange (TextChanged)</option><option value="onClick">onClick</option><option value="onBlur">onBlur</option></select></label><label className="fb-property">Handler<textarea className="fb-sql-editor" aria-label={`${activeEvent} handler`} value={activeField.events?.[activeEvent] ?? ''} maxLength={10_000} placeholder={'SELECT * FROM roster WHERE email = :email_input'} onChange={(event) => updateField(activeField.id, { events: { ...activeField.events, [activeEvent]: event.target.value } })} spellCheck={false} /></label><p className="fb-sql-hint">{"Use SELECT or UPDATE, runSql(\"SELECT ... WHERE id = $1\", [{\"control\":\"controlName\"}]), refreshList(), or setValue(\"controlName\", \"value\"). UPDATE runs on click or blur, not every keystroke. JavaScript is never evaluated."}</p><div className="fb-property-help"><ShieldCheck aria-hidden="true" /><span>Handlers run only in Preview and never submit a form record automatically.</span></div></div>}
          </div> : <div className="fb-inspector-content"><div className="fb-inspector-title"><div><span>FORM SETTINGS</span><h2>Data connection</h2></div><Database aria-hidden="true" /></div>
            <label className="fb-property">Form type<select value={form.mode} onChange={(event) => { const mode = event.target.value as FormDefinition['mode']; updateForm({ mode, table: '' }); setNotice(mode === 'login' ? 'Login is a visual preview only; authentication is not enabled.' : '') }}><option value="data">Database form</option><option value="login">Login preview</option></select></label>
            <label className="fb-property">Target table<select value={form.table} disabled={form.mode === 'login' || isLoading || !!schemaError} onChange={(event) => chooseTable(event.target.value)}><option value="">{isLoading ? 'Loading tables…' : schemaError ? 'Schema unavailable' : 'Choose a class_lab table'}</option>{schema?.tables.map((table) => <option key={table.name} value={table.name}>{table.name}</option>)}</select></label>
            {schemaError && <p className="fb-inline-error">Could not load tables. Open Class Lab to check its schema and write setting.</p>}
            {form.mode === 'login' && <div className="fb-login-caution"><LockKeyhole aria-hidden="true" /><div><strong>Authentication isn&apos;t connected</strong><p>Use the template to design the screen only. It will not store passwords or sign anyone in.</p></div></div>}
            {form.mode === 'data' && <div className="fb-binding-summary"><span>BOUND FIELDS</span><strong>{mappedFields.length} / {form.fields.filter((field) => field.type !== 'heading').length}</strong><p>{activeTable ? `${activeTable.name} · ${activeTable.columns.length} columns` : 'Select a table, then map each field to a column.'}</p></div>}
            <div className="fb-property-help"><ShieldCheck aria-hidden="true" /><span>Student inserts follow the instructor&apos;s class-lab record-change setting.</span></div>
          </div>}
          {signInOpen && <div className="fb-auth-card"><div><strong>Instructor sign-in</strong><button type="button" aria-label="Close sign in" onClick={() => setSignInOpen(false)}><X aria-hidden="true" /></button></div><p>Sign in to save this form to the shared database.</p><form onSubmit={(event) => void signIn(event)}><label htmlFor="fb-admin-password">Instructor password</label><input id="fb-admin-password" type="password" autoComplete="current-password" value={password} onChange={(event) => setPassword(event.target.value)} required /><button className="fb-button fb-button-primary" type="submit"><LockKeyhole aria-hidden="true" />Sign in</button></form></div>}
        </aside>
      </div>
      <footer className="fb-footer"><span><i aria-hidden="true" />Connected to shared PostgreSQL</span><a href="/class-lab">Open Class Lab <ArrowLeft aria-hidden="true" /></a><span>FORM DESIGNER · DGR SQLSTUDIO</span></footer>
    </main>
  )
}
