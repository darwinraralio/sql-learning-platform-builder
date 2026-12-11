import { quoteIdentifier } from '@/lib/db'
import { validateStudentSelect } from '@/lib/sql-security'

type DefaultValue = { kind: 'default' }
type SqlValue = string | boolean | null | DefaultValue

type CreateStatement = {
  action: 'create'
  table: string
  sql: string
  ifNotExists: boolean
}

type InsertStatement = {
  action: 'insert'
  table: string
  sql: string
  values: Array<string | boolean | null>
  rows: SqlValue[][]
  columns: string[] | null
  defaultValues: boolean
  rowCount: number
}

type SelectStatement = {
  action: 'select'
  sql: string
  params: Array<string | boolean | null>
}

type UpdateStatement = {
  action: 'update'
  table: string
  assignments: Array<{ column: string; value: string | boolean | null }>
  whereColumn: string
  whereValue: string | boolean | null
}

type DeleteStatement =
  | { action: 'delete'; table: string; unfiltered: true }
  | { action: 'delete'; table: string; unfiltered: false; whereColumn: string; whereValue: string | boolean }

export type ClassLabStatement = CreateStatement | InsertStatement | SelectStatement | UpdateStatement | DeleteStatement
export type ClassLabInsertValue = SqlValue

const identifierPattern = /^[a-z_][a-z0-9_]{0,62}$/i
const maxSqlLength = 10_000
const maxInsertRows = 200
const defaultValue: DefaultValue = { kind: 'default' }

export function isDefaultClassLabValue(value: SqlValue): value is DefaultValue {
  return typeof value === 'object' && value !== null && value.kind === 'default'
}

function invalid(message: string): never {
  throw new Error(message)
}

export function normalizeClassLabTableName(value: unknown) {
  if (typeof value !== 'string' || !identifierPattern.test(value)) {
    invalid('Choose a valid table inside the class_lab schema.')
  }
  return value.toLowerCase()
}

function normalizeTarget(value: string) {
  const parts = value.split(/\s*\.\s*/)
  if (parts.length > 2 || parts.some((part) => !identifierPattern.test(part))) {
    invalid('Use a simple table name, optionally qualified with class_lab.')
  }
  if (parts.length === 2 && parts[0].toLowerCase() !== 'class_lab') {
    invalid('Student-created tables and inserts must target class_lab, never public tables.')
  }
  return normalizeClassLabTableName(parts.at(-1))
}

function validateEnvelope(input: unknown) {
  if (typeof input !== 'string' || input.trim().length === 0) {
    invalid('Write one SQL statement before running it.')
  }
  const sql = input.trim()
  if (sql.length > maxSqlLength) invalid('SQL statements must be shorter than 10,000 characters.')
  if (/[;]|--|\/\*|\*\//.test(sql)) {
    invalid('Run one statement at a time, without semicolons or SQL comments.')
  }
  return sql
}

function readParenthesized(source: string, start: number) {
  if (source[start] !== '(') invalid('Check the parentheses in your SQL statement.')
  let depth = 0
  let inString = false

  for (let index = start; index < source.length; index += 1) {
    const character = source[index]
    if (inString) {
      if (character === "'" && source[index + 1] === "'") {
        index += 1
      } else if (character === "'") {
        inString = false
      }
      continue
    }

    if (character === "'") {
      inString = true
    } else if (character === '(') {
      depth += 1
    } else if (character === ')') {
      depth -= 1
      if (depth === 0) {
        return { body: source.slice(start + 1, index), end: index + 1 }
      }
    }
  }

  invalid('Check the parentheses and quoted strings in your SQL statement.')
}

function splitTopLevel(source: string) {
  const values: string[] = []
  let start = 0
  let depth = 0
  let inString = false

  for (let index = 0; index < source.length; index += 1) {
    const character = source[index]
    if (inString) {
      if (character === "'" && source[index + 1] === "'") {
        index += 1
      } else if (character === "'") {
        inString = false
      }
      continue
    }

    if (character === "'") {
      inString = true
    } else if (character === '(') {
      depth += 1
    } else if (character === ')') {
      depth -= 1
      if (depth < 0) invalid('Check the parentheses in your SQL statement.')
    } else if (character === ',' && depth === 0) {
      values.push(source.slice(start, index).trim())
      start = index + 1
    }
  }

  if (inString || depth !== 0) invalid('Check the parentheses and quoted strings in your SQL statement.')
  values.push(source.slice(start).trim())
  return values
}

function readLiteral(source: string, allowDefault: boolean): { value: SqlValue; sql: string; remainder: string } {
  const text = source.trimStart()
  const leadingLength = source.length - text.length
  const stringMatch = text.match(/^'(?:''|[^'])*'/)
  if (stringMatch) {
    const value = stringMatch[0].slice(1, -1).replaceAll("''", "'")
    return {
      value,
      sql: `'${value.replaceAll("'", "''")}'`,
      remainder: source.slice(leadingLength + stringMatch[0].length),
    }
  }

  const keywordMatch = text.match(/^(TRUE|FALSE|NULL|DEFAULT)\b/i)
  if (keywordMatch) {
    const keyword = keywordMatch[1].toUpperCase()
    if (keyword === 'DEFAULT' && !allowDefault) invalid('DEFAULT is only valid as a value inside an INSERT statement.')
    const value: SqlValue = keyword === 'DEFAULT'
      ? defaultValue
      : keyword === 'NULL'
        ? null
        : keyword === 'TRUE'
          ? true
          : false
    return { value, sql: keyword, remainder: source.slice(leadingLength + keywordMatch[0].length) }
  }

  const numberMatch = text.match(/^[+-]?(?:\d+(?:\.\d*)?|\.\d+)(?:[eE][+-]?\d+)?/)
  if (numberMatch) {
    return {
      value: numberMatch[0],
      sql: numberMatch[0],
      remainder: source.slice(leadingLength + numberMatch[0].length),
    }
  }

  invalid('Use quoted text, numbers, TRUE, FALSE, NULL, or DEFAULT values only.')
}

function canonicalType(rawType: string, first: string, precision?: string, scale?: string) {
  const compact = first.replace(/\s+/g, ' ').toUpperCase()
  const aliases: Record<string, string> = {
    INT: 'INTEGER',
    INT2: 'SMALLINT',
    INT4: 'INTEGER',
    INT8: 'BIGINT',
    BOOL: 'BOOLEAN',
    VARCHAR: 'CHARACTER VARYING',
    CHAR: 'CHARACTER',
    DECIMAL: 'NUMERIC',
    FLOAT4: 'REAL',
    FLOAT8: 'DOUBLE PRECISION',
  }
  const base = aliases[compact] ?? compact
  const size = precision ? Number(precision) : undefined
  const places = scale ? Number(scale) : undefined
  const supportsLength = ['CHARACTER VARYING', 'CHARACTER'].includes(base)
  const supportsPrecision = ['NUMERIC'].includes(base)

  if ((size !== undefined || places !== undefined) && !supportsLength && !supportsPrecision) {
    invalid(`The ${compact} type does not accept a length or precision.`)
  }
  if (size !== undefined && supportsLength && (size < 1 || size > 10_000)) {
    invalid('Character lengths must be between 1 and 10,000.')
  }
  if (size !== undefined && supportsPrecision && (size < 1 || size > 1_000)) {
    invalid('Numeric precision must be between 1 and 1,000.')
  }
  if (places !== undefined && supportsPrecision && (places > 1_000 || places < -1_000)) {
    invalid('Numeric scale must be between -1,000 and 1,000.')
  }

  if (supportsLength && size !== undefined) return `${base}(${size})`
  if (supportsPrecision && size !== undefined) return `${base}(${size}${places === undefined ? '' : `, ${places}`})`
  if (rawType.includes('(')) invalid(`Check the type declaration for ${compact}.`)
  return base
}

function parseColumnDefinition(definition: string) {
  const nameMatch = definition.match(/^([a-z_][a-z0-9_]{0,62})\s+([\s\S]+)$/i)
  if (!nameMatch) invalid('Each column needs a simple name and a supported PostgreSQL type.')
  const name = normalizeClassLabTableName(nameMatch[1])
  if (name === 'group_label') invalid('group_label is managed by the lab; use the Group label field instead.')
  const typeMatch = nameMatch[2].match(/^(SMALLSERIAL|SERIAL|BIGSERIAL|SMALLINT|INT2|INTEGER|INT|INT4|BIGINT|INT8|TEXT|BOOLEAN|BOOL|DATE|TIMESTAMP(?:\s+(?:WITHOUT|WITH)\s+TIME\s+ZONE)?|TIMESTAMPTZ|CHARACTER\s+VARYING|VARCHAR|CHARACTER|CHAR|NUMERIC|DECIMAL|REAL|FLOAT4|DOUBLE\s+PRECISION|FLOAT8)(?:\s*\(\s*(\d{1,5})(?:\s*,\s*(-?\d{1,5}))?\s*\))?(?:\s+|$)/i)
  if (!typeMatch) invalid('Use a supported column type such as INTEGER, TEXT, BOOLEAN, DATE, NUMERIC, or SERIAL.')

  const rawType = typeMatch[0].trim()
  const type = canonicalType(rawType, typeMatch[1], typeMatch[2], typeMatch[3])
  let clauses = nameMatch[2].slice(typeMatch[0].length).trim()
  let notNull = false
  let primaryKey = false
  let unique = false
  let defaultSql: string | null = null

  while (clauses) {
    const defaultMatch = clauses.match(/^DEFAULT\s+/i)
    if (defaultMatch) {
      if (defaultSql !== null) invalid(`Column ${name} has more than one DEFAULT clause.`)
      const parsed = readLiteral(clauses.slice(defaultMatch[0].length), false)
      if (parsed.value === defaultValue) invalid('DEFAULT cannot be used as a column default.')
      defaultSql = parsed.sql
      clauses = parsed.remainder.trim()
      continue
    }

    const constraint = clauses.match(/^(NOT\s+NULL|NULL|PRIMARY\s+KEY|UNIQUE)\b/i)
    if (!constraint) invalid('Column constraints are limited to NOT NULL, PRIMARY KEY, UNIQUE, and literal DEFAULT values.')
    const kind = constraint[1].toUpperCase().replace(/\s+/g, ' ')
    if (kind === 'NOT NULL' || kind === 'NULL') {
      if (notNull) invalid(`Column ${name} has conflicting nullability declarations.`)
      notNull = kind === 'NOT NULL'
    } else if (kind === 'PRIMARY KEY') {
      if (primaryKey) invalid(`Column ${name} repeats its PRIMARY KEY constraint.`)
      primaryKey = true
      notNull = true
    } else {
      if (unique) invalid(`Column ${name} repeats its UNIQUE constraint.`)
      unique = true
    }
    clauses = clauses.slice(constraint[0].length).trim()
  }

  const sql = `${quoteIdentifier(name)} ${type}${defaultSql === null ? '' : ` DEFAULT ${defaultSql}`}${primaryKey ? ' PRIMARY KEY' : ''}${unique ? ' UNIQUE' : ''}${notNull && !primaryKey ? ' NOT NULL' : ''}`
  return { name, sql, primaryKey }
}

function parseColumnList(source: string) {
  const names = splitTopLevel(source).map((part) => part.trim())
  if (!names.length || names.some((name) => !identifierPattern.test(name))) {
    invalid('Use simple column names separated by commas.')
  }
  const normalized = names.map((name) => name.toLowerCase())
  if (normalized.includes('group_label')) invalid('group_label is managed by the lab; use the Group label field instead.')
  if (new Set(normalized).size !== normalized.length) invalid('Column names must be unique.')
  return normalized
}

function compileCreate(sql: string): CreateStatement {
  const match = sql.match(/^CREATE\s+TABLE\s+(IF\s+NOT\s+EXISTS\s+)?([a-z_][a-z0-9_]{0,62}(?:\s*\.\s*[a-z_][a-z0-9_]{0,62})?)\s*\(/i)
  if (!match) invalid('Use CREATE TABLE with a simple table name and column definitions.')
  const table = normalizeTarget(match[2])
  const openParen = match[0].lastIndexOf('(')
  const group = readParenthesized(sql, openParen)
  if (sql.slice(group.end).trim()) invalid('CREATE TABLE cannot include trailing SQL or additional clauses.')

  const definitions = splitTopLevel(group.body)
  if (definitions.length < 1 || definitions.length > 40 || definitions.some((definition) => !definition)) {
    invalid('A table must include between 1 and 40 column or key definitions.')
  }

  const columns: Array<{ name: string; sql: string; primaryKey: boolean }> = []
  const tableConstraints: string[] = []
  let primaryKeyCount = 0

  for (const definition of definitions) {
    const tableConstraintMatch = definition.match(/^(PRIMARY\s+KEY|UNIQUE)\s*\(/i)
    if (!tableConstraintMatch) {
      const column = parseColumnDefinition(definition)
      if (columns.some((existing) => existing.name === column.name)) invalid('Column names must be unique.')
      columns.push(column)
      if (column.primaryKey) primaryKeyCount += 1
      continue
    }

    const open = definition.indexOf('(')
    const groupConstraint = readParenthesized(definition, open)
    if (definition.slice(groupConstraint.end).trim()) invalid('Key constraints cannot include additional clauses.')
    const names = parseColumnList(groupConstraint.body)
    const kind = tableConstraintMatch[1].toUpperCase().replace(/\s+/g, ' ')
    tableConstraints.push(`${kind} (${names.map(quoteIdentifier).join(', ')})`)
    if (kind === 'PRIMARY KEY') primaryKeyCount += 1
  }

  if (primaryKeyCount > 1) invalid('A table can have only one PRIMARY KEY.')
  const columnNames = new Set(columns.map((column) => column.name))
  for (const constraint of tableConstraints) {
    const names = constraint.slice(constraint.indexOf('(') + 1, -1).split(',').map((name) => name.trim().slice(1, -1))
    if (names.some((name) => !columnNames.has(name))) invalid('Key constraints must reference columns declared in this table.')
  }

  const ifNotExists = Boolean(match[1])
  const allDefinitions = [...columns.map((column) => column.sql), `${quoteIdentifier('group_label')} TEXT`, ...tableConstraints]
  return {
    action: 'create',
    table,
    ifNotExists,
    sql: `CREATE TABLE ${ifNotExists ? 'IF NOT EXISTS ' : ''}class_lab.${quoteIdentifier(table)} (${allDefinitions.join(', ')})`,
  }
}

function parseValuesRows(source: string, params: Array<string | boolean | null> = []) {
  const rows: SqlValue[][] = []
  let offset = 0

  while (offset < source.length) {
    while (/\s/.test(source[offset] ?? '')) offset += 1
    if (source[offset] !== '(') invalid('INSERT values must use parenthesized rows.')
    const group = readParenthesized(source, offset)
    const values = splitTopLevel(group.body).map((entry) => readInsertValue(entry, params))
    if (values.length < 1 || values.length > 40) invalid('Each INSERT row must contain between 1 and 40 values.')
    rows.push(values)
    offset = group.end

    while (/\s/.test(source[offset] ?? '')) offset += 1
    if (offset >= source.length) break
    if (source[offset] !== ',') invalid('INSERT can contain VALUES rows only.')
    offset += 1
  }

  if (!rows.length) invalid('Add at least one row to the INSERT statement.')
  if (rows.length > maxInsertRows) invalid('A single INSERT can add at most 200 rows.')
  if (rows.some((row) => row.length !== rows[0].length)) invalid('Every INSERT row must contain the same number of values.')
  return rows
}

function readInsertValue(source: string, params: Array<string | boolean | null>): SqlValue {
  const parameter = source.trim().match(/^\$(\d+)$/)
  if (parameter) {
    const index = Number(parameter[1]) - 1
    if (index < 0 || index >= params.length) invalid('A SQL parameter is missing for this control reference.')
    return params[index]
  }
  const parsed = readLiteral(source, true)
  if (parsed.remainder.trim()) invalid('INSERT values can contain literals or control parameters only.')
  return parsed.value
}

function compileInsert(sql: string, params: Array<string | boolean | null> = []): InsertStatement {
  const match = sql.match(/^INSERT\s+INTO\s+([a-z_][a-z0-9_]{0,62}(?:\s*\.\s*[a-z_][a-z0-9_]{0,62})?)([\s\S]*)$/i)
  if (!match) invalid('Use INSERT INTO a table inside class_lab with VALUES.')
  const table = normalizeTarget(match[1])
  let remainder = match[2].trim()
  let columns: string[] = []

  if (remainder.startsWith('(')) {
    const group = readParenthesized(remainder, 0)
    columns = parseColumnList(group.body)
    remainder = remainder.slice(group.end).trim()
  }

  if (/^DEFAULT\s+VALUES$/i.test(remainder)) {
    if (columns.length) invalid('INSERT DEFAULT VALUES cannot include a column list.')
    return {
      action: 'insert',
      table,
      rowCount: 1,
      values: [],
      rows: [[]],
      columns: null,
      defaultValues: true,
      sql: `INSERT INTO class_lab.${quoteIdentifier(table)} DEFAULT VALUES`,
    }
  }

  const valuesMatch = remainder.match(/^VALUES\b([\s\S]*)$/i)
  if (!valuesMatch) invalid('Use INSERT INTO ... VALUES with quoted text, numbers, NULL, TRUE, FALSE, DEFAULT, or control parameters.')
  const rows = parseValuesRows(valuesMatch[1].trim(), params)
  if (columns.length && rows.some((row) => row.length !== columns.length)) {
    invalid('The number of INSERT values must match the column list.')
  }

  const parameters: Array<string | boolean | null> = []
  const valuesSql = rows.map((row) => `(${row.map((value) => {
    if (isDefaultClassLabValue(value)) return 'DEFAULT'
    parameters.push(value)
    return `$${parameters.length}`
  }).join(', ')})`).join(', ')
  const columnSql = columns.length ? ` (${columns.map(quoteIdentifier).join(', ')})` : ''

  return {
    action: 'insert',
    table,
    values: parameters,
    rows,
    columns: columns.length ? columns : null,
    defaultValues: false,
    rowCount: rows.length,
    sql: `INSERT INTO class_lab.${quoteIdentifier(table)}${columnSql} VALUES ${valuesSql}`,
  }
}

function readMutationLiteral(source: string, params: Array<string | boolean | null> = []) {
  const parameter = source.trim().match(/^\$(\d+)$/)
  if (parameter) {
    const index = Number(parameter[1]) - 1
    if (index < 0 || index >= params.length) invalid('A SQL parameter is missing for this control reference.')
    return params[index]
  }
  const parsed = readLiteral(source, false)
  if (parsed.remainder.trim()) invalid('Use a literal value in UPDATE and DELETE statements.')
  if (parsed.value && typeof parsed.value === 'object') invalid('DEFAULT cannot be used in UPDATE or DELETE statements.')
  return parsed.value as string | boolean | null
}

function parseWhere(source: string, params: Array<string | boolean | null> = []) {
  const match = source.match(/^([a-z_][a-z0-9_]{0,62})\s*=\s*([\s\S]+)$/i)
  if (!match) invalid('UPDATE and DELETE need one equality condition on a primary-key column.')
  const whereValue = readMutationLiteral(match[2], params)
  if (whereValue === null) invalid('Primary-key comparisons cannot use NULL.')
  return { whereColumn: normalizeClassLabTableName(match[1]), whereValue }
}

function compileUpdate(sql: string, params: Array<string | boolean | null> = []): UpdateStatement {
  const match = sql.match(/^UPDATE\s+([a-z_][a-z0-9_]{0,62}(?:\s*\.\s*[a-z_][a-z0-9_]{0,62})?)\s+SET\s+([\s\S]+?)\s+WHERE\s+([\s\S]+)$/i)
  if (!match) invalid('Use UPDATE table SET column = value WHERE primary_key = value.')
  const table = normalizeTarget(match[1])
  const assignments = splitTopLevel(match[2]).map((part) => {
    const assignment = part.match(/^([a-z_][a-z0-9_]{0,62})\s*=\s*([\s\S]+)$/i)
    if (!assignment) invalid('Each UPDATE assignment must set one column to a literal value.')
    return { column: normalizeClassLabTableName(assignment[1]), value: readMutationLiteral(assignment[2], params) }
  })
  if (!assignments.length || assignments.length > 40 || new Set(assignments.map(({ column }) => column)).size !== assignments.length) {
    invalid('UPDATE must set between one and 40 unique columns.')
  }
  if (assignments.some(({ column }) => column === 'group_label')) invalid('group_label is managed by the lab.')
  return { action: 'update', table, assignments, ...parseWhere(match[3], params) }
}

function compileDelete(sql: string, params: Array<string | boolean | null> = [], allowUnfilteredDelete = false): DeleteStatement {
  const match = sql.match(/^DELETE\s+FROM\s+([a-z_][a-z0-9_]{0,62}(?:\s*\.\s*[a-z_][a-z0-9_]{0,62})?)(?:\s+WHERE\s+([\s\S]+))?$/i)
  if (!match) invalid('Use DELETE FROM table WHERE primary_key = value.')
  if (!match[2]) {
    if (!allowUnfilteredDelete) invalid('DELETE must include a WHERE clause. Confirm an unfiltered DELETE explicitly to remove every row.')
    return { action: 'delete', table: normalizeTarget(match[1]), unfiltered: true }
  }
  return { action: 'delete', table: normalizeTarget(match[1]), ...parseWhere(match[2], params), unfiltered: false }
}

export function parseClassLabStatement(input: unknown, suppliedParams: unknown = [], options: { allowUnfilteredDelete?: boolean } = {}): ClassLabStatement {

  if (!Array.isArray(suppliedParams) || suppliedParams.length > 100 || suppliedParams.some((value) => !['string', 'boolean'].includes(typeof value) && value !== null || typeof value === 'string' && value.length > 10_000)) {
    invalid('SQL parameters must be a list of at most 100 strings, booleans, or null values.')
  }
  const params = suppliedParams as Array<string | boolean | null>
  const sql = validateEnvelope(input)
  if (/^CREATE\b/i.test(sql)) return compileCreate(sql)
  if (/^INSERT\b/i.test(sql)) return compileInsert(sql, params)
  if (/^UPDATE\b/i.test(sql)) return compileUpdate(sql, params)
  if (/^DELETE\b/i.test(sql)) return compileDelete(sql, params, options.allowUnfilteredDelete === true)
  if (/^(?:SELECT|WITH)\b/i.test(sql)) {
    const query = validateStudentSelect(sql)
    const scan = query.replace(/'(?:''|[^'])*'/g, "''").replace(/"(?:""|[^"])*"/g, '""')
    if (/\b(?:pg_catalog|information_schema|pg_[a-z0-9_]*|current_setting|set_config)\b/i.test(scan)) {
      invalid('System catalogs and session settings are not available in the classroom SQL lab.')
    }
    return { action: 'select', sql: query, params }
  }
  invalid('The classroom editor supports CREATE TABLE, INSERT, SELECT, and primary-key UPDATE or DELETE statements only.')
}
