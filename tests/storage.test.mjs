import assert from 'node:assert/strict'
import { test } from 'node:test'
import { GameRepository, restore } from '../src/storage/gameRepository.ts'
import { PUZZLES } from '../src/puzzles.ts'
import { puzzleById } from '../src/puzzleBook.ts'

function memoryStore() {
  const values = new Map()
  return {
    getItem: key => values.get(key) ?? null,
    setItem: (key, value) => values.set(key, value),
  }
}

test('bad saved paths are discarded without losing a valid best time', () => {
  const puzzle = PUZZLES[0]
  for (const path of [[34, 35], [34, 33, 34], [34, null], [32], [34, 32]]) {
    assert.deepEqual(restore(puzzle, { path, best: 3000, elapsed: -1 }), {
      path: [34], best: 3000, elapsed: 0, started: false,
    })
  }
})

test('two repositories selecting a generated puzzle cannot roll back a win', () => {
  const store = memoryStore()
  const a = new GameRepository(store)
  const b = new GameRepository(store)
  const id = 'random-v1-00000007'
  const game = a.load(id)
  const other = b.load(id)
  const win = { path: game.puzzle.solution, elapsed: 13500, best: 13500, started: true }
  b.select(other)
  b.stage({ ...other, run: win })
  b.flush(game.puzzle)
  a.select(game)
  a.stage(game)
  assert.deepEqual(a.flush(game.puzzle), win)
  assert.deepEqual(a.load(null).run, win)
})

test('interrupted book writes are retried and do not point at missing IDs', () => {
  const store = memoryStore()
  const repo = new GameRepository(store)
  const initial = repo.load(null)
  const game = repo.open(puzzleById('random-v1-00000007'), initial.book)
  const set = store.setItem
  store.setItem = (key, value) => {
    if (key.endsWith('.book')) throw new Error('full')
    set(key, value)
  }
  repo.select(game)
  repo.stage({ ...game, run: { ...game.run, path: game.puzzle.solution.slice(0, 3), started: true } })
  repo.flush(game.puzzle)
  assert.equal(repo.saved, false)
  assert.equal(new GameRepository(store).load(null).puzzle.id, initial.puzzle.id)
  store.setItem = set
  repo.flush(game.puzzle)
  assert.equal(repo.saved, true)
  const saved = new GameRepository(store).load(null)
  assert.equal(saved.puzzle.id, game.puzzle.id)
  assert.equal(saved.run.path.length, 3)
})

test('storage denial keeps in-memory progress across puzzle switches', () => {
  const repo = new GameRepository(null)
  const game = repo.load(null)
  repo.stage({ ...game, run: { ...game.run, path: [34, 33], started: true } })
  repo.flush(game.puzzle)
  assert.equal(repo.saved, false)
  repo.open(PUZZLES[1], game.book)
  assert.deepEqual(repo.open(game.puzzle, game.book).run.path, [34, 33])
})
