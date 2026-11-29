import type { Metadata } from 'next'
import { ClassLabPlayground } from '@/components/class-lab-playground'

export const metadata: Metadata = {
  title: 'Class Lab Playground | Northstar SQL Studio',
  description: 'A shared PostgreSQL classroom lab for building tables, adding rows, and exploring SQL together.',
}

export default function ClassLabPage() {
  return <ClassLabPlayground />
}
