import assert from 'node:assert/strict'
import { test } from 'node:test'
import { PUZZLES } from '../src/puzzles.ts'
import { attemptMove, hint } from '../src/game/engine.ts'
import { cachedPuzzle, puzzleById } from '../src/puzzleBook.ts'
import { generatePuzzle } from '../src/randomPuzzle.ts'

const puzzle = Object.freeze({
  id: 'test', name: 'Test', size: 3,
  checkpoints: Object.freeze([0, 2, 4, 8]),
  solution: Object.freeze([0, 1, 2, 5, 4, 3, 6, 7, 8]),
})

test('a move extends the trail and retracing removes only its last cell without mutating input', () => {
  const path = Object.freeze([0, 1, 2])
  assert.deepEqual(attemptMove(puzzle, path, 5), { kind: 'moved', path: [0, 1, 2, 5] })
  assert.deepEqual(attemptMove(puzzle, path, 1), { kind: 'moved', path: [0, 1] })
  assert.deepEqual(attemptMove(puzzle, [0, 1], 2), { kind: 'moved', path: [0, 1, 2] })
})

test('the board rejects out-of-bounds cells, diagonals, jumps and horizontal row wrapping', () => {
  for (const cell of [-1, 9]) {
    assert.deepEqual(attemptMove(puzzle, [0], cell), { kind: 'rejected', reason: 'edge' })
  }
  for (const cell of [4, 6]) {
    assert.deepEqual(attemptMove(puzzle, [0], cell), { kind: 'rejected', reason: 'distance' })
  }
  assert.equal(attemptMove(puzzle, [0, 1, 2], 3).kind, 'rejected')
  assert.equal(attemptMove(puzzle, [0, 3], 2).kind, 'rejected')
})

test('rules distinguish a revisit, skipped checkpoint, premature finish and completed trail', () => {
  const cases = [
    { path: [0, 1, 2, 5, 4], cell: 1, reason: 'revisit' },
    { path: [0, 1], cell: 4, reason: 'order' },
    { path: [0, 1, 2, 5, 4, 7], cell: 8, reason: 'early-finish' },
    { path: puzzle.solution, cell: 7, reason: 'complete' },
  ]
  for (const { path, cell, reason } of cases) {
    assert.deepEqual(attemptMove(puzzle, Object.freeze(path), cell), { kind: 'rejected', reason })
  }
})

test('hints advance a correct prefix, rewind one divergent step and stop at completion', () => {
  assert.deepEqual(hint(puzzle, Object.freeze([0, 1])), [0, 1, 2])
  assert.deepEqual(hint(puzzle, Object.freeze([0, 3, 6])), [0, 3])
  assert.deepEqual(hint(puzzle, puzzle.solution), puzzle.solution)
})

function verifySolution(board) {
  const { size, checkpoints, solution, id } = board
  assert.deepEqual([...solution].sort((a, b) => a - b), Array.from({ length: size ** 2 }, (_, i) => i), id)
  assert.equal(solution[0], checkpoints[0], id)
  assert.equal(solution.at(-1), checkpoints.at(-1), id)
  assert.deepEqual(solution.filter(cell => checkpoints.includes(cell)), checkpoints, id)

  let path = [solution[0]]
  for (const [index, cell] of solution.entries()) {
    if (index === 0) continue
    const from = path.at(-1)
    const distance = Math.abs(from % size - cell % size) + Math.abs(Math.floor(from / size) - Math.floor(cell / size))
    assert.equal(distance, 1, id)
    const move = attemptMove(board, path, cell)
    assert.equal(move.kind, index === solution.length - 1 ? 'completed' : 'moved', id)
    assert.deepEqual(move.path, solution.slice(0, index + 1), id)
    path = move.path
  }
}

test('each fixed board has a playable solution that fills every cell in checkpoint order', () => {
  for (const board of PUZZLES) verifySolution(board)
})

test('generated boards have reproducible IDs, clues and playable solutions across unsigned seeds', () => {
  const seeds = [0, 0xffffffff, 0x80000000, 0x00c0ffee]
  for (let i = 1; i <= 46; i++) seeds.push(Math.imul(i, 0x9e3779b1) >>> 0)
  for (const seed of seeds) {
    const board = generatePuzzle(seed)
    assert.deepEqual(generatePuzzle(seed), board, board.id)
    verifySolution(board)
  }
})

test('the book evicts unused previews and regenerates the same board from its ID', () => {
  const ids = Array.from({ length: 33 }, (_, i) => 'random-v1-' + i.toString(16).padStart(8, '0'))
  const first = puzzleById(ids[0])
  const second = puzzleById(ids[1])
  for (const id of ids.slice(2, 32)) puzzleById(id)
  puzzleById(ids[0])
  puzzleById(ids[32])
  assert.equal(cachedPuzzle(ids[0]), first)
  assert.equal(cachedPuzzle(ids[1]), undefined)
  assert.deepEqual(puzzleById(ids[1]), second)
  assert.equal(cachedPuzzle(PUZZLES[0].id), PUZZLES[0])
})
