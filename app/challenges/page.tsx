import { ChallengeArena } from '@/components/challenge-arena'
import { ModuleUnavailable } from '@/components/module-unavailable'
import { isModuleEnabled } from '@/lib/module-visibility'

export const metadata = { title: 'SQL Challenges | DGR SQLStudio', description: 'Practice SQL against real student preference data, track your progress, and earn class leaderboard points.' }

export const dynamic = 'force-dynamic'

export default async function ChallengesPage() {
  if (!await isModuleEnabled('challengeArena')) return <ModuleUnavailable name="Challenge Arena" />
  return <ChallengeArena />
}
