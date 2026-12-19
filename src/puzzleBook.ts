import { PUZZLES, type Puzzle } from './puzzles.ts'
import { generatePuzzle, generatedId } from './randomPuzzle.ts'

const fixed = new Map(PUZZLES.map(puzzle => [puzzle.id, puzzle]))
const generated = new Map<string, Puzzle>()
const generatedLimit = 32
export const fixedIds = PUZZLES.map(puzzle => puzzle.id)
export const isGeneratedId = (id: unknown): id is string =>
  typeof id === 'string' && /^random-v1-[0-9a-f]{8}$/.test(id)

export function cachedPuzzle(id: string): Puzzle | undefined {
  return fixed.get(id) ?? generated.get(id)
}

export function puzzleById(id: string): Puzzle {
  const original = fixed.get(id)
  if (original) return original
  if (!isGeneratedId(id)) throw new Error('Unknown puzzle')

  // Keep the most recently used boards without retaining the entire book.
  const puzzle = generated.get(id) ?? generatePuzzle(parseInt(id.slice(-8), 16))
  generated.delete(id)
  generated.set(id, puzzle)
  if (generated.size > generatedLimit) generated.delete(generated.keys().next().value!)
  return puzzle
}

export function nextPuzzle(book: string[], index: number): Puzzle {
  if (index + 1 < book.length) return puzzleById(book[index + 1])
  return newRandomPuzzle(book)
}

export function newRandomPuzzle(exclude: readonly string[]): Puzzle {
  let seed = crypto.getRandomValues(new Uint32Array(1))[0]
  const used = new Set(exclude)
  while (used.has(generatedId(seed))) seed = (seed + 1) >>> 0
  return puzzleById(generatedId(seed))
}
