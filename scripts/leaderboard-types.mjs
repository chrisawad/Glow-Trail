import { readFileSync } from 'node:fs'
import { registerHooks, stripTypeScriptTypes } from 'node:module'

// The shared package exports .ts files. Node skips type stripping for
// dependencies, so handle only this package in the two Node test suites.
registerHooks({
  load(url, context, nextLoad) {
    if (!url.includes('/node_modules/@chrisawad/leaderboard/') || !url.endsWith('.ts')) {
      return nextLoad(url, context)
    }
    const source = stripTypeScriptTypes(readFileSync(new URL(url), 'utf8'))
    return { format: 'module', source, shortCircuit: true }
  },
})
