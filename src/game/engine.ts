import type { Puzzle } from '../puzzles.ts'

export type Run = { path: number[]; elapsed: number; started: boolean; best: number | null }
export type Rejection = 'edge' | 'distance' | 'revisit' | 'order' | 'early-finish' | 'complete'
export type MoveResult =
  | { kind: 'moved' | 'completed'; path: number[] }
  | { kind: 'rejected'; reason: Rejection }

export function fresh(puzzle: Puzzle, best: number | null = null): Run {
  return { path: [puzzle.checkpoints[0]], elapsed: 0, started: false, best }
}

export function finished(puzzle: Puzzle, path: number[]) {
  return path.length === puzzle.size ** 2 && path.at(-1) === puzzle.checkpoints.at(-1)
}

export function nextCheckpoint(puzzle: Puzzle, path: number[]) {
  return puzzle.checkpoints.findIndex(cell => !path.includes(cell))
}

export function attemptMove(puzzle: Puzzle, path: number[], target: number): MoveResult {
  const tip = path.at(-1)
  const { size, checkpoints } = puzzle
  if (finished(puzzle, path)) return { kind: 'rejected', reason: 'complete' }
  if (tip === undefined || !Number.isInteger(target) || target < 0 || target >= size ** 2) {
    return { kind: 'rejected', reason: 'edge' }
  }
  const distance = Math.abs(tip % size - target % size) + Math.abs(Math.floor(tip / size) - Math.floor(target / size))
  if (distance !== 1) return { kind: 'rejected', reason: 'distance' }
  if (path.at(-2) === target) return { kind: 'moved', path: path.slice(0, -1) }
  if (path.includes(target)) return { kind: 'rejected', reason: 'revisit' }
  if (checkpoints.includes(target) && target !== checkpoints[nextCheckpoint(puzzle, path)]) {
    return { kind: 'rejected', reason: 'order' }
  }
  if (target === checkpoints.at(-1) && path.length !== size ** 2 - 1) {
    return { kind: 'rejected', reason: 'early-finish' }
  }
  return { kind: target === checkpoints.at(-1) ? 'completed' : 'moved', path: [...path, target] }
}

export function hint(puzzle: Puzzle, path: number[]) {
  if (path.some((cell, i) => cell !== puzzle.solution[i])) return path.slice(0, -1)
  if (path.length === puzzle.solution.length) return path
  const result = attemptMove(puzzle, path, puzzle.solution[path.length])
  return result.kind === 'rejected' ? path : result.path
}

export function advanceRun(puzzle: Puzzle, run: Run, path: number[], elapsed: number): Run {
  const best = finished(puzzle, path) ? Math.min(run.best ?? Infinity, elapsed) : run.best
  return { path, elapsed, best, started: true }
}
