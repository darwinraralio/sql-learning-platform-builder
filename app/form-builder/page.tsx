import type { Metadata } from 'next'
import { FormBuilder } from '@/components/form-builder'
import { ModuleUnavailable } from '@/components/module-unavailable'
import { isModuleEnabled } from '@/lib/module-visibility'

export const metadata: Metadata = {
  title: 'Visual Form Designer | DGR SQLStudio',
  description: 'Design basic forms visually, connect them to class_lab tables, and preview safe database inserts.',
}

export const dynamic = 'force-dynamic'

export default async function FormBuilderPage() {
  if (!await isModuleEnabled('formDesigner')) return <ModuleUnavailable name="Form Designer" />
  return <FormBuilder />
}
