import { fixedIds, isGeneratedId } from '../puzzleBook.ts'

export const trailRules = {
  namespace: 'glow-trail',
  gameName: 'Glow Trail',
  version: 1,
  isSeed: (id: unknown): id is string =>
    typeof id === 'string' && (fixedIds.includes(id) || isGeneratedId(id)),
}
