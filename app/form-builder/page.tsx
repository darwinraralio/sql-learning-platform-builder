import type { Metadata } from 'next'
import { FormBuilder } from '@/components/form-builder'

export const metadata: Metadata = {
  title: 'Visual Form Designer | DGR SQLStudio',
  description: 'Design basic forms visually, connect them to class_lab tables, and preview safe database inserts.',
}

export default function FormBuilderPage() {
  return <FormBuilder />
}
