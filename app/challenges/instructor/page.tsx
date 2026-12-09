import { InstructorDashboard } from '@/components/instructor-dashboard'

export const metadata = { title: 'Instructor Dashboard | DGR SQLStudio', description: 'Manage SQL challenges, monitor student progress, and export class scores.' }

export default function InstructorPage() {
  return <InstructorDashboard />
}
