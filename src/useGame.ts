import { useCallback, useEffect, useRef, useState } from 'react'
import { launchPuzzle, replaceGameUrl } from './launchContext'
import type { Puzzle } from './puzzles'
import { advanceRun, attemptMove, finished, fresh, hint, nextCheckpoint, type Rejection } from './game/engine'
import { GameRepository, type Game } from './storage/gameRepository'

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
  const [game, setGame] = useState(() => repo.load(launchPuzzle))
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

  const show = useCallback((next: Game) => {
    live.current = next
    setGame(next)
  }, [])

  const flush = useCallback(() => {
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
    repo.stage(next)
    // One pointer event can cross many cells. Persist its final path once.
    if (queued.current) return
    queued.current = true
    queueMicrotask(() => {
      queued.current = false
      flush()
    })
  }, [repo, show, flush])

  useEffect(() => {
    if (launchPuzzle === live.current.puzzle.id) {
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
  }, [puzzle.id, run.started, won, paused, stopClock, setClock])

  function changePath(path: number[]) {
    const current = live.current
    const active = current.run
    if (paused || current.puzzle.id !== puzzle.id || finished(puzzle, active.path)) return false
    if (path === active.path) return false
    const now = performance.now()
    const elapsed = active.elapsed + (since.current === null ? 0 : now - since.current)
    const done = finished(puzzle, path)
    setClock(done || document.hidden ? null : now)
    commit({ ...current, run: advanceRun(puzzle, active, path, elapsed) })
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
    const selected = repo.open(next, live.current.book)
    show(selected)
    repo.select(selected)
    flush()
  }

  function reset() {
    setClock(null)
    commit({ ...live.current, run: fresh(puzzle, live.current.run.best) })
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
    undo: () => live.current.run.path.length > 1 && changePath(live.current.run.path.slice(0, -1)),
    takeHint: () => changePath(hint(puzzle, live.current.run.path)),
  }
}
