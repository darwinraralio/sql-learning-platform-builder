import type { Metadata } from 'next'
import { ClassLabPlayground } from '@/components/class-lab-playground'
import { ModuleUnavailable } from '@/components/module-unavailable'
import { isModuleEnabled } from '@/lib/module-visibility'

export const metadata: Metadata = {
  title: 'Class Lab Playground | DGR SQLStudio',
  description: 'A shared PostgreSQL classroom lab for building tables, adding rows, and exploring SQL together.',
}

export const dynamic = 'force-dynamic'

export default async function ClassLabPage() {
  if (!await isModuleEnabled('classLab')) return <ModuleUnavailable name="Class Lab" />
  return <ClassLabPlayground />
}
