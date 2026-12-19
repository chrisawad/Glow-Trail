import { validLeaderboardRun, type LeaderboardRun } from '@chrisawad/leaderboard'
import { trailRules } from '../leaderboard/rules.ts'
import type { Puzzle } from '../puzzles.ts'
import { attemptMove, finished, fresh, type Run } from '../game/engine.ts'
import { fixedIds, isGeneratedId, puzzleById } from '../puzzleBook.ts'

export type TrailRun = Run & { score?: LeaderboardRun<string> }
export type Game = { puzzle: Puzzle; run: TrailRun; book: string[] }
type Index = { active?: string; runs?: Record<string, Run> }
type Store = Pick<Storage, 'getItem' | 'setItem'>
const key = 'glow-trail.games.v1'
const bookKey = key + '.book'
const runKey = (id: string) => key + '.' + id

const duration = (value: unknown): value is number => typeof value === 'number' && Number.isFinite(value) && value >= 0

export function restore(puzzle: Puzzle, saved?: Partial<TrailRun> | null): TrailRun {
  const run = fresh(puzzle, duration(saved?.best) ? saved.best : null)
  if (!Array.isArray(saved?.path) || saved.path[0] !== run.path[0] || saved.path.length > puzzle.size ** 2) return run
  let path = run.path
  for (const cell of saved.path.slice(1)) {
    const next = attemptMove(puzzle, path, cell)
    if (next.kind === 'rejected' || next.path.length !== path.length + 1) return run
    path = next.path
  }
  const restored: TrailRun = { ...run, path, elapsed: duration(saved.elapsed) ? saved.elapsed : 0, started: path.length > 1 || saved.started === true }
  const score = saved.score
  if (validLeaderboardRun(score, trailRules) && !score.ranked && !score.choosing &&
      score.seed === puzzle.id && score.finished === finished(puzzle, path)) {
    restored.score = { ...score, elapsedMs: restored.elapsed }
  }
  return restored
}

function browserStorage() {
  try { return localStorage } catch { return null }
}

// Keep the v1 keys readable by both the old and new clients. Only the active
// run and failed writes need to stay in memory between puzzle selections.
export class GameRepository {
  private pending = new Map<string, Run>()
  private versions = new Map<string, string | undefined>()
  private readFailed = false
  private selection: Game | null = null
  private store: Store | null

  constructor(store: Store | null = browserStorage()) {
    this.store = store
  }

  private read<T>(name: string): T | undefined {
    let raw
    try { raw = this.store?.getItem(name) } catch { this.readFailed = true }
    if (!raw) return undefined
    try { return JSON.parse(raw) ?? undefined }
    catch { return undefined }
  }

  private write(name: string, value: unknown) {
    if (!this.store || this.readFailed) return false
    try {
      this.store.setItem(name, JSON.stringify(value))
      return true
    } catch { return false }
  }

  private storedIds(): string[] {
    const ids = this.read<unknown>(bookKey)
    return Array.isArray(ids) ? ids.filter(isGeneratedId) : []
  }

  private storedRun(id: string) {
    return isGeneratedId(id) ? this.read<Run>(runKey(id)) : this.read<Index>(key)?.runs?.[id]
  }

  recordFor(id: string) {
    const record = this.pending.get(id) ?? this.storedRun(id)
    return { started: record?.started === true, best: duration(record?.best) ? record.best : null }
  }

  load(shared: string | null): Game {
    const last = this.read<Index>(key)?.active
    const book = [...new Set([...fixedIds, ...this.storedIds()])]
    if (isGeneratedId(shared) && !book.includes(shared)) book.push(shared)
    const id = shared && book.includes(shared) ? shared : last && book.includes(last) ? last : book[0]
    return this.open(puzzleById(id), book)
  }

  open(puzzle: Puzzle, book: string[]): Game {
    const id = puzzle.id
    const saved = this.storedRun(id)
    for (const other of this.versions.keys()) if (!this.pending.has(other)) this.versions.delete(other)
    if (!this.pending.has(id)) this.versions.set(id, JSON.stringify(saved))
    return {
      puzzle, run: this.pending.get(id) ?? restore(puzzle, saved),
      book: book.includes(id) ? book : [...book, id],
    }
  }

  select(game: Game) {
    this.selection = game
  }

  stage(game: Game) {
    this.pending.set(game.puzzle.id, game.run)
  }

  get saved() {
    return !this.selection && !this.pending.size
  }

  flush(active: Puzzle): TrailRun | undefined {
    this.readFailed = false
    // Publish the generated ID before pointing the active selection at it.
    // On failure retain both operations and retry on the next checkpoint.
    if (this.selection) {
      const { puzzle, book } = this.selection
      const stored = this.storedIds()
      const ids = [...new Set([...stored, ...book.filter(isGeneratedId)])]
      if (ids.length === stored.length || this.write(bookKey, ids)) {
        const index = this.read<Index>(key)
        if (index?.active === puzzle.id || this.write(key, { active: puzzle.id, runs: index?.runs ?? {} })) this.selection = null
      }
    }

    let newer: TrailRun | undefined
    for (const [id, run] of this.pending) {
      const generated = isGeneratedId(id)
      const index = generated ? undefined : this.read<Index>(key)
      const current = generated ? this.storedRun(id) : index?.runs?.[id]
      // Never let a stale move or pagehide clock checkpoint replace another
      // tab's progress. Intentional replay/undo uses the same comparison.
      if (this.readFailed) continue
      if (JSON.stringify(current) !== this.versions.get(id)) {
        if (active.id === id) newer = restore(active, current)
      } else {
        const ok = generated
          ? this.write(runKey(id), run)
          : this.write(key, { active: index?.active ?? id, runs: { ...index?.runs, [id]: run } })
        if (!ok) continue
      }
      this.pending.delete(id)
      if (id === active.id) this.versions.set(id, JSON.stringify(newer ? current : run))
      else this.versions.delete(id)
    }
    return newer
  }
}
