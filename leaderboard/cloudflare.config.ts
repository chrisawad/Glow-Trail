import { bindings, defineConfig } from 'cf/config'
import * as entrypoint from './worker.ts' with { type: 'cf-worker' }

export default defineConfig({
  worker: {
    name: 'glow-trail-leaderboard',
    compatibilityDate: '2026-11-23',
    entrypoint,
    env: {
      DB: bindings.d1({ name: 'glow-trail-scores', id: process.env.GLOW_TRAIL_D1_ID }),
      GAME_ORIGINS: bindings.text(process.env.GLOW_TRAIL_GAME_ORIGINS || 'http://localhost:4187'),
    },
  },
})
