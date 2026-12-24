import assert from 'node:assert/strict'
import { resolve, sep } from 'node:path'
import { test } from 'node:test'
import { chromium } from 'playwright-core'

// Exercise the exact Pages artifact at its real origin without sending
// requests to a deployed service or adding test records to the leaderboard.
test('Pages offers ranked play and opens a public challenge on the configured Worker', async t => {
  const api = new URL(process.env.VITE_LEADERBOARD_API.replace(/\/?$/, '/'))
  assert.equal(api.protocol, 'https:')
  const pages = new URL('https://chrisawad.github.io/Glow-Trail/')
  const board = new URL('boards/1?offset=0', api)
  const available = new URL('available', api)
  const root = resolve('dist/client')
  const browser = await chromium.launch({ executablePath: process.env.CHROMIUM_PATH })
  t.after(() => browser.close())
  const context = await browser.newContext({ serviceWorkers: 'block', viewport: { width: 390, height: 844 } })
  await context.route('**/*', route => {
    const request = route.request()
    const url = new URL(request.url())
    if (request.method() === 'POST' && url.href === available.href) {
      return route.fulfill({
        headers: { 'access-control-allow-origin': pages.origin },
        json: { available: true },
      })
    }
    if (request.method() !== 'GET') return route.abort()
    if (url.href === board.href && !request.headers().authorization) {
      return route.fulfill({
        headers: { 'access-control-allow-origin': pages.origin },
        json: { board: 1, total: 0, entries: [] },
      })
    }
    if (url.origin !== pages.origin || !url.pathname.startsWith(pages.pathname)) return route.abort()
    const path = resolve(root, url.pathname.slice(pages.pathname.length) || 'index.html')
    return path.startsWith(root + sep) ? route.fulfill({ path }) : route.abort()
  })
  const home = await context.newPage()
  await home.goto(pages.href)
  await home.getByLabel('Public name').waitFor()
  assert.equal(await home.getByRole('dialog', { name: 'Choose your game' }).count(), 0)
  await home.getByRole('button', { name: 'Standard', exact: true }).click()
  await home.getByRole('button', { name: 'Game modes' }).click()
  await home.getByRole('button', { name: 'Leaderboard', exact: true }).click()
  await home.getByRole('button', { name: 'Back', exact: true }).click()
  const standard = home.getByRole('button', { name: 'Standard', exact: true })
  assert.equal(await standard.getAttribute('aria-describedby'), 'standard-help')
  await standard.click()
  const install = home.getByRole('button', { name: 'Install Glow Trail' })
  await install.waitFor()
  await home.evaluate(() => document.fonts.ready)
  for (const [width, height] of [[320, 568], [568, 320], [1366, 768], [390, 844]]) {
    await home.setViewportSize({ width, height })
    const controls = await home.locator('.nav-tools button:visible').evaluateAll(buttons =>
      buttons.map(button => {
        const { left, right } = button.getBoundingClientRect()
        return { left, right }
      }),
    )
    assert.equal(controls.length, width > height ? 6 : 5)
    for (const [index, control] of controls.entries()) {
      assert.ok(control.left >= (controls[index - 1]?.right ?? 0), 'Toolbar buttons overlap at ' + width)
      assert.ok(control.right <= width)
    }
  }
  await install.click()
  await home.getByRole('button', { name: 'Not now' }).click()
  await home.getByRole('button', { name: 'Hint', exact: true }).click()
  const warning = home.getByRole('dialog', { name: 'Use a hint?' })
  await warning.getByText(/score won’t be saved to the leaderboard/).waitFor()
  await warning.getByRole('button', { name: 'Keep playing' }).click()
  await warning.waitFor({ state: 'hidden' })
  const guest = await context.newPage()
  await guest.addInitScript(() => Object.defineProperty(navigator, 'standalone', { value: true }))
  await guest.goto(pages.href + '#leaderboard=1')
  await guest.getByText('No times posted yet for board 1.').waitFor()
  await guest.getByRole('button', { name: 'Challenge', exact: true }).click()
  assert.equal(await guest.getByLabel('Board leaderboard link').inputValue(),
    'https://glowtrail.chrisawad.com/#leaderboard=1')
})
