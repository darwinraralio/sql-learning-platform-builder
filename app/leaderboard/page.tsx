import { Leaderboard } from '@/components/leaderboard'
import { ModuleUnavailable } from '@/components/module-unavailable'
import { isModuleEnabled } from '@/lib/module-visibility'

export const metadata = { title: 'Class Leaderboard | DGR SQLStudio', description: 'See verified SQL challenge scores, student progress, and achievement badges.' }

export const dynamic = 'force-dynamic'

export default async function LeaderboardPage() {
  if (!await isModuleEnabled('leaderboard')) return <ModuleUnavailable name="Leaderboard" />
  return <Leaderboard />
}
