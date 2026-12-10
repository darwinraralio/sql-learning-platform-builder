import { pool } from '@/lib/db'

export const moduleKeys = ['sqlWorkspace', 'guidedLessons', 'challengeArena', 'classLab', 'formDesigner', 'leaderboard'] as const
export type ModuleKey = (typeof moduleKeys)[number]
export type ModuleVisibility = Record<ModuleKey, boolean>

export const defaultModuleVisibility: ModuleVisibility = {
  sqlWorkspace: true,
  guidedLessons: true,
  challengeArena: true,
  classLab: true,
  formDesigner: true,
  leaderboard: true,
}

function normalizeVisibility(value: unknown): ModuleVisibility {
  let parsed = value
  if (typeof parsed === 'string') {
    try {
      parsed = JSON.parse(parsed)
    } catch {
      parsed = null
    }
  }
  if (!parsed || typeof parsed !== 'object' || Array.isArray(parsed)) return defaultModuleVisibility
  const settings = parsed as Record<string, unknown>
  return Object.fromEntries(moduleKeys.map((key) => [key, typeof settings[key] === 'boolean' ? settings[key] : true])) as ModuleVisibility
}

export async function getModuleVisibility(): Promise<ModuleVisibility> {
  try {
    const result = await pool.query('SELECT module_visibility FROM public.class_lab_settings WHERE id = 1')
    return normalizeVisibility(result.rows[0]?.module_visibility)
  } catch {
    return defaultModuleVisibility
  }
}

export async function isModuleEnabled(module: ModuleKey) {
  const visibility = await getModuleVisibility()
  return visibility[module]
}
