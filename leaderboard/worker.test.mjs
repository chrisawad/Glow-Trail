import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import { DatabaseSync } from 'node:sqlite'
import test from 'node:test'
import { createLeaderboardClient } from '@chrisawad/leaderboard'
import { trailRules } from '../src/leaderboard/rules.ts'
import { fixedIds, puzzleById } from '../src/puzzleBook.ts'
import { generatedId } from '../src/randomPuzzle.ts'
import worker from './worker.ts'

// Exercise the actual Worker and client using a fresh SQLite database per test.
// No score requests leave this process or touch the Docker preview.
function fixture(t, seed = false) {
  const db = new DatabaseSync(':memory:')
  t.after(() => db.close())
  const migrate = name => db.exec(readFileSync(new URL('migrations/' + name, import.meta.url), 'utf8'))
  migrate('0001_leaderboard.sql')
  if (seed) migrate('0002_starter_puzzles.sql')
  const env = {
    GAME_ORIGINS: '',
    DB: {
      prepare(sql) {
        const statement = db.prepare(sql)
        return { bind: (...args) => ({
          run: () => statement.run(...args),
          first: () => statement.get(...args),
          all: () => ({ results: statement.all(...args) }),
        }) }
      },
      batch(queries) {
        db.exec('BEGIN')
        try {
          const results = queries.map(query => query.all())
          db.exec('COMMIT')
          return results
        } catch (error) {
          db.exec('ROLLBACK')
          throw error
        }
      },
    },
  }
  return key => createLeaderboardClient({
    ...trailRules,
    baseUrl: 'https://glow-trail.test',
    token: async () => key.repeat(64),
    fetch: (url, init) => worker.fetch(new Request(url, init), env),
  })
}

const key = n => n.toString(16).padStart(64, '0')
const opening = path => ({ elapsedMs: 60000, firstRun: true, hintsUsed: false, proof: { path } })

test('starter boards are playable and a retried request recovers the same attempt', async t => {
  const client = fixture(t, true)('a')
  const expected = ['firefly-run', generatedId(0xc0ffee), 'violet-vale', generatedId(0)]
  for (const [i, id] of expected.entries()) {
    const { seed, attempt } = await client.startRanked(key(i), 'Rae')
    assert.equal(seed, id)
    const retry = await client.startRanked(key(i), 'Rae')
    assert.equal(retry.attempt.id, attempt.id)
    assert.equal(retry.attempt.board, attempt.board)
    const proof = { path: puzzleById(seed).solution }
    assert.equal((await client.submit(attempt, seed, proof, 1)).total, 1)
    assert.equal((await client.submit(attempt, seed, proof, 1)).total, 1)
  }
  assert.equal(await client.available(key(5)), false)
  assert.equal(await client.startRanked(key(5), 'Rae'), null)
})

test('opening scores and ranked solves use all fixed boards and generated string IDs', async t => {
  const player = fixture(t)
  const creator = player('a')
  const challenger = player('b')
  const ids = [...fixedIds, ...[0, 0xc0ffee, 0xffffffff].map(generatedId)]
  await assert.rejects(creator.promote('invalid'), /Invalid board seed/)
  await assert.rejects(creator.promote(ids[0], opening([0]), 'Ruby'), /Invalid trail/)
  for (const [i, id] of ids.entries()) {
    const path = puzzleById(id).solution
    const board = await creator.promote(id, opening(path), 'Ruby')
    assert.equal(board.openingPosted, true)
    const { seed, attempt } = await challenger.startRanked(key(i), 'Sage')
    assert.equal(attempt.board, board.id)
    assert.equal(seed, id)
    for (const invalid of [path.with(2, path[0]), path.with(1, '1'), path.slice(1)]) {
      await assert.rejects(challenger.submit(attempt, seed, { path: invalid }, 1), /Invalid trail/)
    }
    const scores = await challenger.submit(attempt, seed, { path }, 1)
    assert.deepEqual(scores.entries.map(row => [row.name, row.rank, row.opening]), [
      ['Sage', 1, 0], ['Ruby', 2, 1],
    ])
  }
  const query = { filter: 'ranked', sort: 'oldest' }
  const first = await challenger.leaderboardHistory(query)
  assert.ok(first.next)
  const second = await challenger.leaderboardHistory(query, undefined, first.next)
  assert.equal(second.next, null)
  assert.deepEqual([...first.boards, ...second.boards].map(entry => entry.seed), ids)
  assert.equal(await creator.available(key(40)), false)
})
