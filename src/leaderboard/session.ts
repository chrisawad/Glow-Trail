import { randomKey, skipOpening, usedHint, validLeaderboardRun, type LeaderboardRun } from '@chrisawad/leaderboard'
import { finished, fresh } from '../game/engine'
import { puzzleById } from '../puzzleBook'
import { restore, type Game, type TrailRun } from '../storage/gameRepository'
import { enabled, leaderboard, scoring } from './client'
import { trailRules } from './rules'

export type RankedStart = NonNullable<Awaited<ReturnType<typeof leaderboard.startRanked>>>
export const keys = {
  mode: 'glow-trail.leaderboard.mode',
  first: 'glow-trail.leaderboard.first',
  attempt: 'glow-trail.leaderboard.attempt',
  request: 'glow-trail.leaderboard.request',
}

export function read(key: string) {
  try { return localStorage.getItem(key) } catch { return null }
}
export function write(key: string, value: string | null) {
  try {
    if (value === null) localStorage.removeItem(key)
    else localStorage.setItem(key, value)
    return true
  } catch { return false }
}

// Ignore the stored board layout, clock and completion flag until verified
// against the seed. A ranked path never goes into the Standard repository.
export function readAttempt(): TrailRun | undefined {
  if (!enabled) return
  try {
    const stored = JSON.parse(read(keys.attempt) || 'null')
    const score = stored?.score
    if (!validLeaderboardRun(score, trailRules) || !score.ranked || score.choosing) return
    const puzzle = puzzleById(score.seed)
    const restored = restore(puzzle, stored)
    if (score.finished !== finished(puzzle, restored.path) || score.rankedVerified && !score.finished) return
    if (JSON.stringify(stored.path) !== JSON.stringify(restored.path)) return
    return { ...restored, score, best: null, started: true, elapsed: score.elapsedMs }
  } catch { return }
}

export function newAttempt({ seed, attempt }: RankedStart): TrailRun {
  const elapsedMs = Math.max(0, Date.now() - attempt.localStart)
  return { ...fresh(puzzleById(seed)), started: true, elapsed: elapsedMs,
    score: { seed, finished: false, elapsedMs, ranked: attempt } }
}

export function hintRisksScore(run: TrailRun): boolean {
  if (!enabled) return false
  const { score } = run
  if (score?.ranked) return !score.rankedForfeit
  // A fresh Standard trail has no scoring record until the first move.
  if (!score) return !run.started && run.best === null
  // Would finishing this trail without a hint qualify for an opening time?
  return scoring.eligibleOpening({ ...score, finished: true })
}

export function progressScore(game: Game, run: TrailRun, hinted: boolean) {
  if (!enabled) return
  const { puzzle, run: before } = game
  let score: LeaderboardRun<string> = before.score ?? { seed: puzzle.id, elapsedMs: 0, finished: false }
  if (!before.score) {
    // Old saves have no trustworthy first-run or hint information.
    if (before.started || before.best !== null) score = skipOpening(score, 'replay')
    else scoring.startStandard(score, randomKey())
  }
  if (hinted) score = usedHint(score, false)
  scoring.saveSkippedOpening(score)
  return { ...score, elapsedMs: run.elapsed, finished: finished(puzzle, run.path) }
}

export function replayScore(seed: string) {
  if (!enabled) return
  const score = skipOpening({ seed, finished: false, elapsedMs: 0 }, 'replay')
  scoring.saveSkippedOpening(score)
  return score
}
