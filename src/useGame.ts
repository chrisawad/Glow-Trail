import { useCallback, useEffect, useRef, useState } from 'react'
import { launchPuzzle, replaceGameUrl } from './launchContext'
import { applyLeaderboardAction, type LeaderboardAction } from '@chrisawad/leaderboard'
import { enabled } from './leaderboard/client'
import { keys, newAttempt, progressScore, read, readAttempt, replayScore, write, type RankedStart } from './leaderboard/session'
import { puzzleById } from './puzzleBook'
import type { Puzzle } from './puzzles'
import { advanceRun, attemptMove, finished, fresh, hint, nextCheckpoint, type Rejection } from './game/engine'
import { GameRepository, type Game, type TrailRun } from './storage/gameRepository'

const messages: Record<Exclude<Rejection, 'order'>, string> = {
  edge: 'You’re at the edge of the board.',
  distance: 'Move one cell up, down, left, or right.',
  revisit: 'Retrace from the end to change your path.',
  'early-finish': 'Fill the remaining cells before the last dot.',
  complete: '',
}

export function formatTime(ms: number) {
  const seconds = Math.floor(ms / 1000)
  return Math.floor(seconds / 60) + ':' + String(seconds % 60).padStart(2, '0')
}

export function useGame(paused: boolean, onWin: () => void) {
  const [repo] = useState(() => new GameRepository())
  const [initial] = useState(() => ({ standard: repo.load(launchPuzzle), attempt: readAttempt() }))
  const standard = useRef(initial.standard)
  const [attempt, setAttempt] = useState(initial.attempt)
  const [game, setGame] = useState(() => {
    if (!launchPuzzle && read(keys.mode) === 'ranked' && attempt?.score?.ranked) {
      return { ...initial.standard, puzzle: puzzleById(attempt.score.seed), run: attempt }
    }
    return initial.standard
  })
  const [saved, setSaved] = useState(true)
  const live = useRef(game)
  const since = useRef<number | null>(null)
  const [runningSince, setRunningSince] = useState<number | null>(null)
  const setClock = useCallback((start: number | null) => {
    since.current = start
    setRunningSince(start)
  }, [])
  const { puzzle, run } = game
  const won = finished(puzzle, run.path)
  const ranked = run.score?.ranked

  const show = useCallback((next: Game) => {
    if (next.run.score?.ranked) setAttempt(next.run)
    else standard.current = next
    live.current = next
    setGame(next)
  }, [])

  const flush = useCallback(() => {
    const active = live.current.run
    if (active.score?.ranked) {
      // Only an explicit launch may replace a different attempt.
      const stored = readAttempt()
      const ok = (!stored || (stored.score?.ranked?.id === active.score.ranked.id &&
        (!stored.score?.finished || active.score.finished) && (!stored.score?.rankedForfeit || active.score.rankedForfeit))) &&
        write(keys.attempt, JSON.stringify(active))
      setSaved(Boolean(ok))
      return Boolean(ok)
    }
    const newer = repo.flush(live.current.puzzle)
    if (newer) {
      setClock(since.current !== null && newer.started && !finished(live.current.puzzle, newer.path) && !document.hidden ? performance.now() : null)
      show({ ...live.current, run: newer })
    }
    setSaved(repo.saved)
    return repo.saved
  }, [repo, show, setClock])

  const queued = useRef(false)
  const commit = useCallback((next: Game) => {
    show(next)
    if (!next.run.score?.ranked) repo.stage(next)
    // One pointer event can cross many cells. Persist its final path once.
    if (queued.current) return
    queued.current = true
    queueMicrotask(() => {
      queued.current = false
      flush()
    })
  }, [repo, show, flush])

  useEffect(() => {
    if (!live.current.run.score?.ranked && launchPuzzle === live.current.puzzle.id) {
      repo.select(live.current)
      flush()
    }
  }, [repo, flush])

  const stopClock = useCallback(() => {
    if (since.current !== null) {
      const current = live.current
      const elapsed = current.run.elapsed + performance.now() - since.current
      setClock(null)
      commit({ ...current, run: { ...current.run, elapsed } })
    }
    flush()
  }, [commit, flush, setClock])

  useEffect(() => {
    if (ranked) return
    const sync = () => {
      if (paused || document.hidden || !run.started || won) stopClock()
      else if (since.current === null) setClock(performance.now())
    }
    sync()
    document.addEventListener('visibilitychange', sync)
    window.addEventListener('pagehide', stopClock)
    window.addEventListener('pageshow', sync)
    return () => {
      document.removeEventListener('visibilitychange', sync)
      window.removeEventListener('pagehide', stopClock)
      window.removeEventListener('pageshow', sync)
    }
  }, [ranked, puzzle.id, run.started, won, paused, stopClock, setClock])

  function changePath(path: number[], hinted = false) {
    const current = live.current
    const active = current.run
    if ((paused && !hinted) || current.puzzle.id !== puzzle.id || finished(puzzle, active.path)) return false
    if (path === active.path) return false
    const now = performance.now()
    const elapsed = ranked ? Math.max(0, Date.now() - ranked.localStart)
      : active.elapsed + (since.current === null ? 0 : now - since.current)
    const done = finished(puzzle, path)
    setClock(done || ranked || document.hidden ? null : now)
    const next: TrailRun = advanceRun(puzzle, active, path, elapsed)
    if (ranked) next.best = null
    if (enabled) next.score = progressScore(current, next, hinted)
    commit({ ...current, run: next })
    if (done) onWin()
    return true
  }

  function choose(next: Puzzle) {
    stopClock()
    const url = new URL(location.href)
    if (url.searchParams.has('puzzle')) {
      url.searchParams.set('puzzle', next.id)
      replaceGameUrl(url)
    }
    if (enabled) write(keys.mode, 'standard')
    const selected = repo.open(next, standard.current.book)
    show(selected)
    repo.select(selected)
    flush()
  }

  function playRanked(start?: RankedStart) {
    const next = start ? newAttempt(start) : attempt
    if (!next?.score?.ranked) return
    stopClock()
    const url = new URL(location.href)
    url.searchParams.delete('puzzle')
    replaceGameUrl(url)
    const persisted = write(keys.attempt, JSON.stringify(next)) && write(keys.mode, 'ranked')
    setSaved(persisted)
    show({ ...standard.current, puzzle: puzzleById(next.score.seed), run: next })
  }

  const scoreAction = useCallback((action: LeaderboardAction) => {
    const current = live.current
    const score = current.run.score
    if (score) commit({ ...current, run: { ...current.run, score: applyLeaderboardAction(score, action, false) } })
  }, [commit])

  function reset() {
    if (enabled && !won) {
      if (run.path.length > 1) changePath(run.path.slice(0, 1))
      return
    }
    setClock(null)
    const next: TrailRun = fresh(puzzle, live.current.run.best)
    if (enabled) next.score = replayScore(puzzle.id)
    commit({ ...live.current, run: next })
  }

  function step(cell: number) {
    const path = live.current.run.path
    const result = attemptMove(puzzle, path, cell)
    if (result.kind !== 'rejected') return { moved: changePath(result.path), message: '' }
    const message = result.reason === 'order'
      ? 'Connect dot ' + (nextCheckpoint(puzzle, path) + 1) + ' next.'
      : messages[result.reason]
    return { moved: false, message }
  }

  const recordFor = useCallback((id: string) => repo.recordFor(id), [repo])
  return {
    puzzle, run, book: game.book, won, choose, reset, saved, flush, recordFor, runningSince, step,
    ranked, playRanked, scoreAction, live, standard, canResume: !!attempt && !attempt.score?.finished,
    undo: () => live.current.run.path.length > 1 && changePath(live.current.run.path.slice(0, -1)),
    takeHint: () => changePath(hint(puzzle, live.current.run.path), true),
  }
}
