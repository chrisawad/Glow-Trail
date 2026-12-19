import { createLeaderboardWorker, InvalidSolution } from '@chrisawad/leaderboard/worker'
import { attemptMove, finished, fresh } from '../src/game/engine.ts'
import { trailRules } from '../src/leaderboard/rules.ts'
import { puzzleById } from '../src/puzzleBook.ts'

export default createLeaderboardWorker<string>({
  ...trailRules,
  validateSolution(seed, { path }) {
    const puzzle = puzzleById(seed)
    let trail = fresh(puzzle).path
    if (!Array.isArray(path) || path.length !== puzzle.size ** 2 || path[0] !== trail[0]) {
      throw new InvalidSolution('Invalid trail.')
    }
    for (const cell of path.slice(1)) {
      const move = attemptMove(puzzle, trail, cell)
      // The player may retrace a step during play, but the final proof cannot.
      if (move.kind === 'rejected' || move.path.length !== trail.length + 1) {
        throw new InvalidSolution('Invalid trail.')
      }
      trail = move.path
    }
    if (!finished(puzzle, trail)) throw new InvalidSolution('Incomplete trail.')
    return trail
  },
}) satisfies ExportedHandler<Env>
