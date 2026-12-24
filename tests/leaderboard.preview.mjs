// Run explicitly against a disposable Glow Trail Compose project. These tests
// publish real local scores and opening times, never production data.
// GLOW_TRAIL_PORT=4197 node --experimental-strip-types --test tests/leaderboard.preview.mjs
import assert from 'node:assert/strict'
import { randomBytes } from 'node:crypto'
import { after, before, test } from 'node:test'
import { chromium } from 'playwright-core'
import { puzzleById } from '../src/puzzleBook.ts'

const port = process.env.GLOW_TRAIL_PORT || '4197'
assert.match(port, /^\d{1,5}$/)
const origin = 'http://localhost:' + port
const api = origin + '/api/leaderboard/'
const preference = 'Always play leaderboard games first'
const button = (view, name) => view.getByRole('button', { name, exact: true })
const dialog = (page, name) => page.getByRole('dialog', { name, exact: true })
const savedName = page => page.evaluate(() => localStorage.getItem('glow-trail.leaderboard.name'))
const name = prefix => prefix + ' ' + randomBytes(4).toString('hex')

let browser
before(async () => {
  browser = await chromium.launch({
    executablePath: process.env.CHROMIUM_PATH,
    args: ['--disable-dev-shm-usage'],
  })
})
after(async () => { await browser?.close() })

async function newPlayerPage(t, viewport = { width: 390, height: 844 }) {
  const context = await browser.newContext({ reducedMotion: 'reduce', viewport, serviceWorkers: 'block' })
  const errors = []
  t.after(async () => {
    await context.close()
    assert.deepEqual(errors, [])
  })
  await context.addInitScript(() => Object.defineProperty(navigator, 'standalone', { value: true }))
  await context.route('**/*', route => {
    const url = new URL(route.request().url())
    if (url.origin === origin) return route.continue()
    errors.push('Unexpected remote request to ' + url.origin)
    return route.abort()
  })
  const page = await context.newPage()
  page.on('pageerror', error => errors.push(error.message))
  page.setDefaultTimeout(15000)
  return page
}

async function player(t, hash = '', viewport) {
  const page = await newPlayerPage(t, viewport)
  await page.goto(origin + '/' + hash)
  return page
}

async function play(page, path) {
  const arrows = { '-7': 'ArrowUp', 7: 'ArrowDown', '-1': 'ArrowLeft', 1: 'ArrowRight' }
  await page.locator('.trail-board').focus()
  for (let i = 1; i < path.length; i++) await page.keyboard.press(arrows[path[i] - path[i - 1]])
}

const count = (page, value) => page.locator('progress[aria-label="Cells filled"][value="' + value + '"]').waitFor()
const ranked = (page, attempt) => page.locator('.game-page[data-ranked][data-board-id="' + attempt.board +
  '"][data-puzzle-id="' + attempt.seed + '"] .game-heading').filter({ hasText: /Leaderboard/i }).waitFor()
const standings = page => dialog(page, 'Leaderboard')

async function personalResult(page, publicName) {
  const scores = standings(page)
  const row = scores.locator('tr.your-entry').filter({ hasText: publicName })
  await row.waitFor()
  assert.doesNotMatch(await scores.innerText(), /You placed|Opening time posted\./i)
  return row
}

async function hintWarning(page, cells) {
  await button(page, 'Hint').click()
  const warning = dialog(page, 'Use a hint?')
  await warning.getByText('Using a hint means your score won’t be saved to the leaderboard for this game.', { exact: true }).waitFor()
  assert.ok(await button(warning, 'Keep playing').evaluate(control => control === document.activeElement))
  assert.ok(await button(warning, 'Use hint').isEnabled())
  await count(page, cells)
  return warning
}

async function standardFallback(page) {
  await page.waitForFunction(() => localStorage.getItem('glow-trail.leaderboard.mode') === 'standard')
  await page.getByRole('dialog').waitFor({ state: 'hidden' })
  await count(page, 1)
  assert.equal(await page.evaluate(() => localStorage.getItem('glow-trail.leaderboard.request')), null)
  const game = page.locator('.game-page:not([data-ranked])')
  return puzzleById(await game.getAttribute('data-puzzle-id'))
}

async function responseFor(page, endpoint, trigger, matches = () => true) {
  const [response] = await Promise.all([
    page.waitForResponse(r => r.url().split('?')[0] === api + endpoint && matches(r.request())),
    trigger(),
  ])
  assert.equal(response.ok(), true, endpoint + ' returned ' + response.status())
  return { result: await response.json(), body: response.request().postDataJSON() }
}

async function enterName(page, publicName) {
  const entry = dialog(page, 'Your leaderboard name')
  await entry.getByLabel('Public name').fill(publicName)
  await button(entry, 'Start leaderboard game').click()
}

test('ranked and Standard trails survive switching and reload, with one verified score and a working challenge', async t => {
  const page = await player(t)
  const chooser = dialog(page, 'Choose your game')
  const prefer = chooser.getByRole('checkbox', { name: preference })
  await button(dialog(page, 'Your leaderboard name'), 'Standard').click()
  assert.equal(await page.evaluate(() => localStorage.getItem('glow-trail.leaderboard.request')), null)
  await button(page, 'Settings').click()
  const toggle = page.getByRole('switch', { name: /leaderboard.*first/i })
  assert.equal(await toggle.isChecked(), true)
  await toggle.click()
  await button(page, 'Close Settings').click()
  await button(page, 'Game modes').click()
  assert.equal(await prefer.isChecked(), false)
  await prefer.check()
  await button(chooser, 'Standard').click()

  // The first seeded leaderboard board is also playable from the Standard book.
  const puzzle = puzzleById('firefly-run')
  const path = puzzle.solution
  await button(page, 'Puzzle book').click()
  await page.getByRole('button', { name: /Firefly Run/ }).click()
  await play(page, path.slice(0, 4))
  await count(page, 4)
  await button(page, 'Game modes').click()
  await button(chooser, 'Leaderboard').click()
  const publicName = name('Local')
  const { result: start } = await responseFor(page, 'start', () => enterName(page, publicName))
  assert.equal(start.seed, puzzle.id)
  await ranked(page, start)
  assert.equal(await savedName(page), publicName)
  const standard = () => page.evaluate(() => JSON.parse(localStorage.getItem('glow-trail.games.v1')).runs['firefly-run'])
  const original = await standard()
  assert.deepEqual(original.path, path.slice(0, 4))
  await count(page, 1)
  await play(page, path.slice(0, 3))
  await count(page, 3)
  await page.reload()
  await ranked(page, start)
  await count(page, 3)
  await button(page, 'Game modes').click()
  await button(chooser, 'Standard').click()
  await count(page, 4)
  await button(page, 'Game modes').click()
  await button(chooser, 'Leaderboard').click()
  await ranked(page, start)
  await count(page, 3)

  const warning = await hintWarning(page, 3)
  await button(warning, 'Keep playing').click()
  await count(page, 3)
  const clock = page.locator('.timer strong')
  await clock.waitFor()
  await page.waitForFunction(() => document.querySelector('.timer strong').textContent !== '0:00')
  const seconds = async () => {
    const [m, s] = (await clock.innerText()).split(':').map(Number)
    return m * 60 + s
  }
  const beforeReset = await seconds()
  assert.ok(beforeReset >= 1)
  await button(page, 'Reset').click()
  await count(page, 1)
  assert.equal(await page.getByRole('dialog').count(), 0)
  assert.ok(await seconds() >= beforeReset)
  await page.waitForFunction(previous => document.querySelector('.timer strong').textContent !== previous, await clock.innerText())
  assert.ok(await seconds() > beforeReset)

  const { result, body } = await responseFor(page, 'finish', () => play(page, path))
  assert.equal(body.id, start.id)
  assert.equal(body.seed, start.seed)
  assert.deepEqual(body.path, path)
  assert.ok(body.elapsedMs >= 1000)
  const mine = result.entries.find(entry => entry.mine)
  assert.equal(mine.name, publicName)
  assert.ok(mine.rank >= 1 && mine.elapsedMs >= 1000)
  const scores = standings(page)
  const row = await personalResult(page, publicName)
  assert.equal(await row.getByRole('cell').first().innerText(), '#' + mine.rank)
  assert.match(await row.getByRole('cell').last().innerText(), /^\d+:\d{2}\.\d{3}$/)
  assert.deepEqual((await standard()).path, original.path)
  assert.equal((await standard()).best, original.best)
  await button(scores, 'Challenge').click()
  const url = new URL(await page.getByLabel('Board leaderboard link').inputValue())
  assert.equal(url.href, origin + '/#leaderboard=' + start.board)
  const guest = await player(t, url.hash)
  await standings(guest).getByRole('table', { name: 'Standings for board ' + start.board }).waitFor()
  assert.equal(await savedName(guest), null)
  assert.equal(await button(standings(guest), 'History').count(), 0)
  await page.bringToFront()
  await button(page, 'Close challenge').click()

  await button(scores, 'History').click()
  const history = dialog(page, 'Leaderboard history')
  await history.getByLabel('Show').selectOption('ranked')
  const { result: past } = await responseFor(page, 'history',
    () => history.getByLabel('Sort by').selectOption('oldest'),
    request => new URL(request.url()).searchParams.get('sort') === 'oldest')
  assert.deepEqual(past.boards.map(row => [row.board, row.seed, row.elapsedMs]), [[start.board, start.seed, mine.elapsedMs]])
  await history.getByRole('button', { name: /Board \d+/i }).first().waitFor()
})

test('a saved name starts ranked by default and opting out in Settings skips the queue on Next and reload', async t => {
  const page = await newPlayerPage(t)
  const publicName = name('Auto')
  await page.addInitScript(value => localStorage.setItem('glow-trail.leaderboard.name', value), publicName)
  let showedChooser
  await page.route(api + 'start', async route => {
    showedChooser = await dialog(page, 'Choose your game').isVisible()
    await route.continue()
  }, { times: 1 })
  const queue = []
  page.on('request', request => {
    if ([api + 'available', api + 'start'].includes(request.url())) queue.push(request.url())
  })
  const { body, result } = await responseFor(page, 'start', () => page.goto(origin + '/'))
  assert.equal(showedChooser, false)
  assert.equal(body.name, publicName)
  await ranked(page, result)
  await button(page, 'Settings').click()
  const toggle = page.getByRole('switch', { name: preference })
  assert.ok(await toggle.isChecked())
  await toggle.click()
  await button(page, 'Close Settings').click()
  await play(page, puzzleById(result.seed).solution)
  await button(standings(page), 'Next').click()
  const standard = page.locator('.game-page:not([data-ranked])')
  await standard.waitFor()
  await page.reload()
  await standard.waitFor()
  await button(page, 'Settings').click()
  assert.equal(await toggle.isChecked(), false)
  assert.deepEqual(queue, [api + 'start'])
})

test('a saved opt-out starts Standard without a queue check and can be switched back on', async t => {
  const page = await newPlayerPage(t)
  await page.addInitScript(() => {
    if (!localStorage.getItem('glow-trail.leaderboard.first')) {
      localStorage.setItem('glow-trail.leaderboard.first', 'false')
    }
  })
  const queue = []
  page.on('request', request => {
    if ([api + 'available', api + 'start'].includes(request.url())) queue.push(request.url())
  })
  await page.goto(origin + '/')
  await button(page, 'Settings').click()
  const toggle = page.getByRole('switch', { name: preference })
  assert.equal(await toggle.isChecked(), false)
  assert.deepEqual(queue, [])
  await toggle.click()
  await button(page, 'Close Settings').click()
  await page.reload()
  await dialog(page, 'Your leaderboard name').waitFor()
  assert.deepEqual(queue, [api + 'available'])
})

test('a pending ranked request cannot displace a Standard trail after a failed start', async t => {
  const page = await newPlayerPage(t)
  await page.addInitScript(() => localStorage.setItem('glow-trail.leaderboard.name', 'River'))
  await page.route(api + 'start', route => route.abort(), { times: 1 })
  await page.goto(origin + '/')
  await button(page, 'Retry').waitFor()
  await button(page, 'Standard').click()
  await play(page, puzzleById('first-light').solution.slice(0, 3))
  await count(page, 3)
  const request = () => page.evaluate(() => localStorage.getItem('glow-trail.leaderboard.request'))
  const id = await request()
  assert.ok(id)
  await page.reload()
  await count(page, 3)
  await button(page, 'Game modes').click()
  const { body, result } = await responseFor(page, 'start', () => button(page, 'Leaderboard').click())
  assert.equal(body.requestId, id)
  await ranked(page, result)
})

test('a lost start retries the same attempt and an empty queue on Next starts Standard and promotes the solve', async t => {
  const page = await player(t, '', { width: 820, height: 1180 })
  const publicName = name('Retry')
  let lost
  // Let the real Worker allocate an attempt, then sever just the response.
  await page.route(api + 'start', async route => {
    const response = await route.fetch({ maxRedirects: 0 })
    lost = await response.json()
    await route.abort()
  }, { times: 1 })
  await enterName(page, publicName)
  await button(page, 'Retry').waitFor()
  assert.ok(await button(page, 'Standard').isEnabled())
  const { body, result: recovered } = await responseFor(page, 'start', () => button(page, 'Retry').click())
  assert.equal(body.requestId, lost.id)
  assert.equal(recovered.id, lost.id)
  assert.equal(recovered.board, lost.board)
  assert.ok(recovered.elapsedMs >= lost.elapsedMs)
  await ranked(page, recovered)
  await responseFor(page, 'finish', () => play(page, puzzleById(recovered.seed).solution))

  // The saved name should be enough to start the next board automatically.
  const { result: next, body: auto } = await responseFor(page, 'start', () => button(standings(page), 'Next').click())
  assert.equal(auto.name, publicName)
  assert.notEqual(next.board, recovered.board)
  await ranked(page, next)
  const finishes = []
  page.on('request', request => { if (request.url() === api + 'finish') finishes.push(request.postDataJSON()) })
  const warning = await hintWarning(page, 1)
  await button(warning, 'Use hint').click()
  await count(page, 2)
  await page.reload()
  await page.locator('.game-heading').filter({ hasText: /Unranked/i }).waitFor()
  await play(page, puzzleById(next.seed).solution.slice(1))
  await standings(page).getByText(/because you used a hint/i).waitFor()
  assert.deepEqual(finishes, [])

  await page.route(api + 'start', route => route.fulfill({
    status: 409, json: { error: 'Queue empty', code: 'caught_up' },
  }), { times: 1 })
  await button(standings(page), 'Next').click()
  const fallback = await standardFallback(page)
  assert.notEqual(fallback.id, next.seed)
  assert.notEqual(fallback.id, recovered.seed)
  const { body: promotion, result: board } = await responseFor(page, 'publish', () => play(page, fallback.solution))
  assert.equal(promotion.seed, fallback.id)
  assert.equal(promotion.name, publicName)
  assert.deepEqual(promotion.opening.path, fallback.solution)
  assert.equal(board.openingPosted, true)
  const table = standings(page).getByRole('table', { name: 'Standings for board ' + board.id })
  await table.getByRole('row').filter({ hasText: publicName }).getByText('Opening time').waitFor()
  assert.deepEqual(finishes, [])
})

test('an empty queue starts Standard immediately and confirmed hints allow promotion without a score', async t => {
  const page = await newPlayerPage(t)
  const starts = []
  page.on('request', request => { if (request.url() === api + 'start') starts.push(request.postDataJSON()) })
  await page.route(api + 'available', route => route.fulfill({ json: { available: false } }))
  await responseFor(page, 'available', () => page.goto(origin + '/'))
  const fallback = await standardFallback(page)
  await play(page, fallback.solution.slice(0, 2))
  await count(page, 2)
  const warning = await hintWarning(page, 2)
  await button(warning, 'Use hint').click()
  await count(page, 3)
  await button(page, 'Hint').click()
  await count(page, 4)
  await page.reload()
  await count(page, 4)
  await button(page, 'Hint').click()
  await count(page, 5)
  const { body, result } = await responseFor(page, 'publish', () => play(page, fallback.solution.slice(4)))
  assert.equal(body.seed, fallback.id)
  assert.equal(body.opening, undefined)
  await standings(page).getByText(/because you used a hint/i).waitFor()
  await standings(page).getByText('No times posted yet for board ' + result.id + '.').waitFor()
  assert.equal(await savedName(page), null)
  assert.deepEqual(starts, [])
})

test('canceling a hint on a fresh shared Standard puzzle preserves its trail and opening time eligibility', async t => {
  const id = 'random-v1-' + randomBytes(4).toString('hex')
  const page = await player(t, '#puzzle=' + id)
  const { solution, name: title } = puzzleById(id)
  await page.getByRole('heading', { name: title, exact: true }).waitFor()
  const warning = await hintWarning(page, 1)
  await button(warning, 'Keep playing').click()
  await count(page, 1)
  const { result: board } = await responseFor(page, 'publish', () => play(page, solution))
  const publicName = name('Opening')
  await page.getByLabel('Public name').fill(publicName)
  const { body, result } = await responseFor(page, 'publish', () => button(page, 'Post opening time').click())
  assert.equal(result.id, board.id)
  assert.equal(result.openingPosted, true)
  assert.equal(body.seed, id)
  assert.deepEqual(body.opening.path, solution)
  assert.equal(body.opening.firstRun, true)
  assert.equal(body.opening.hintsUsed, false)
  assert.ok(body.opening.elapsedMs > 0)
  const row = await personalResult(page, publicName)
  await row.getByText('Opening time', { exact: true }).waitFor()
  assert.equal(await savedName(page), publicName)
})

test('reloading after losing a finish response verifies the same score only once', async t => {
  const page = await player(t)
  const publicName = name('Finish')
  const { result: start } = await responseFor(page, 'start', () => enterName(page, publicName))
  await ranked(page, start)
  let posted
  await page.route(api + 'finish', async route => {
    const response = await route.fetch({ maxRedirects: 0 })
    posted = await response.json()
    await route.abort()
  }, { times: 1 })
  await play(page, puzzleById(start.seed).solution)
  await button(standings(page), 'Try again').waitFor()
  const { body, result } = await responseFor(page, 'finish', () => page.reload())
  assert.equal(body.id, start.id)
  assert.deepEqual(result.entries.filter(row => row.mine), posted.entries.filter(row => row.mine))
  await standings(page).getByText(publicName).first().waitFor()
  await button(standings(page), 'Close leaderboard').click()
  await button(page, 'Game modes').click()
  await button(page, 'Leaderboard').waitFor()
  assert.equal(await page.evaluate(() => localStorage.getItem('glow-trail.leaderboard.request')), null)
})

test('a failed availability check keeps Retry and Standard available', async t => {
  const page = await player(t)
  await button(dialog(page, 'Your leaderboard name'), 'Standard').click()
  await page.evaluate(() => localStorage.setItem('glow-trail.leaderboard.name', 'River'))
  await page.route(api + 'available*', route => route.fulfill({ status: 503, json: { error: 'Unavailable' } }), { times: 1 })
  await button(page, 'Game modes').click()
  await button(page, 'Retry').waitFor()
  assert.ok(await button(page, 'Standard').isEnabled())
  await button(page, 'Retry').click()
  await button(page, 'Leaderboard').waitFor()
  await button(page, 'Standard').click()
  await page.reload()
  await page.locator('.trail-board').waitFor()
  assert.equal(await page.getByRole('dialog').count(), 0)
})
