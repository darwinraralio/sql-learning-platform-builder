import { LearningPlatform } from '@/components/learning-platform'
import { getModuleVisibility } from '@/lib/module-visibility'

export const dynamic = 'force-dynamic'

export default async function HomePage() {
  const initialModuleVisibility = await getModuleVisibility()
  return <LearningPlatform initialModuleVisibility={initialModuleVisibility} />
}
