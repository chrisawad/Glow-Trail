import { createLeaderboardClient, createScoring } from '@chrisawad/leaderboard'
import { trailRules } from './rules.ts'

const baseUrl = import.meta.env.VITE_LEADERBOARD_API || ''
export const enabled = Boolean(baseUrl)
export const scoring = createScoring<string>(trailRules)
export const leaderboard = createLeaderboardClient<string, { path: readonly number[] }>({
  ...trailRules, baseUrl,
})
