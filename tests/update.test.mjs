import assert from 'node:assert/strict'
import { execFileSync } from 'node:child_process'
import { cp, mkdtemp, readFile, rename, rm, writeFile } from 'node:fs/promises'
import { createServer } from 'node:http'
import { tmpdir } from 'node:os'
import { extname, join, resolve, sep } from 'node:path'
import { after, before, test } from 'node:test'
import { chromium } from 'playwright-core'

const current = resolve('dist/client')
let temp, next, base, browser, currentRevision, nextRevision
const revision = async root => (await readFile(join(root, 'version.txt'), 'utf8')).trim()

before(async () => {
  // Build a second real precache list and shell marker without changing the production output.
  const manifest = JSON.parse(await readFile(join(current, 'manifest.webmanifest'), 'utf8'))
  base = new URL(manifest.id, 'http://localhost/').pathname
  temp = await mkdtemp(join(tmpdir(), 'glow-trail-update-'))
  next = join(temp, 'dist/client')
  await cp(current, next, { recursive: true })
  const index = join(next, 'index.html')
  let html = await readFile(index, 'utf8')
  const assets = new Set(html.match(/assets\/index-[\w-]+\.(?:js|css)/g))
  assert.deepEqual(new Set([...assets].map(asset => extname(asset))), new Set(['.js', '.css']))
  for (const asset of assets) {
    const replacement = asset.replace('index-', 'index-next-')
    await rename(join(next, asset), join(next, replacement))
    html = html.replaceAll(asset, replacement)
  }
  await writeFile(index, html)
  execFileSync(process.execPath, [resolve('scripts/build-worker.mjs')], {
    cwd: temp, env: { ...process.env, VITE_BASE_PATH: base },
  })
  currentRevision = await revision(current)
  nextRevision = await revision(next)
  assert.notEqual(nextRevision, currentRevision)
  browser = await chromium.launch({
    executablePath: process.env.CHROMIUM_PATH,
    headless: true,
    args: ['--no-sandbox', '--disable-dev-shm-usage'],
  })
})

after(async () => {
  await browser?.close()
  if (temp) await rm(temp, { recursive: true, force: true })
})

async function openSettings(t, { denyRegistration = false } = {}) {
  const mime = {
    '.html': 'text/html', '.js': 'application/javascript', '.css': 'text/css',
    '.webmanifest': 'application/manifest+json', '.png': 'image/png', '.woff2': 'font/woff2',
    '.wav': 'audio/wav', '.txt': 'text/plain',
  }
  // Serve real worker fetches from a disposable origin. Hold the rollout until Settings reports progress.
  let rollout = 'current'
  let holdRollout
  const server = createServer(async (request, response) => {
    const pathname = new URL(request.url, 'http://localhost').pathname
    const asset = pathname.slice(base.length) || 'index.html'
    const shell = asset === 'index.html'
    const root = rollout === 'current' || (shell && rollout === 'stale shell') ? current : next
    const file = resolve(root, asset)
    const missing = rollout === 'missing bundle' && asset.startsWith('assets/index-next-') && asset.endsWith('.js')
    if (shell || missing) await holdRollout
    if (!pathname.startsWith(base) || !file.startsWith(root + sep) || missing) {
      response.writeHead(404).end()
      return
    }
    try {
      const bytes = await readFile(file)
      response.writeHead(200, { 'content-type': mime[extname(file)] || 'application/octet-stream', 'cache-control': 'no-store' }).end(bytes)
    } catch { response.writeHead(404).end() }
  })
  await new Promise(ready => server.listen(0, '127.0.0.1', ready))
  t.after(() => {
    server.closeAllConnections()
    server.close()
  })
  const context = await browser.newContext()
  t.after(() => context.close())
  await context.addInitScript(deny => {
    Object.defineProperty(navigator, 'standalone', { value: true })
    if (deny) Object.defineProperty(navigator.serviceWorker, 'register', {
      value: async () => { throw new DOMException('Registration denied', 'SecurityError') },
    })
  }, denyRegistration)
  const page = await context.newPage()
  page.setDefaultTimeout(10000)
  await page.goto('http://127.0.0.1:' + server.address().port + base)
  await page.locator('.trail-board').waitFor()
  if (!denyRegistration) await page.waitForFunction(() => !!navigator.serviceWorker.controller)
  const marker = page.locator('meta[name="glow-trail-build"]')
  assert.equal(await marker.getAttribute('content'), currentRevision)
  await page.getByRole('button', { name: 'Settings', exact: true }).click()
  const settings = page.getByRole('dialog', { name: 'Settings' })
  const check = settings.getByRole('button', { name: 'Check now' })
  const status = text => settings.getByText(text, { exact: true }).waitFor()
  await check.click()
  await status('You have the latest version.')

  async function checkRollout(mode) {
    rollout = mode
    if (denyRegistration) return check.click()
    const gate = Promise.withResolvers()
    holdRollout = gate.promise
    try {
      await check.click()
      await status('Downloading the update…')
    } finally { gate.resolve() }
  }

  async function applyUpdate() {
    await settings.getByRole('button', { name: 'Update available' }).click()
    await Promise.all([page.waitForEvent('load'), page.getByRole('button', { name: 'Update now' }).click()])
    await page.locator('.trail-board').waitFor()
    assert.equal(await marker.getAttribute('content'), nextRevision)
    await page.locator('script[type="module"][src*="assets/index-next-"]').waitFor({ state: 'attached' })
    assert.ok(await page.evaluate(() => [...document.styleSheets].some(sheet => sheet.href?.includes('assets/index-next-'))))
  }
  return { page, context, checkRollout, status, applyUpdate }
}

for (const fault of ['stale shell', 'missing bundle']) {
  test('rejects a ' + fault + ', then applies a complete update offline', async t => {
    const { page, context, checkRollout, status, applyUpdate } = await openSettings(t)
    await checkRollout(fault)
    await status('The update could not be downloaded. Try again.')
    assert.equal(await page.evaluate(async () => !!(await navigator.serviceWorker.ready).waiting), false)
    assert.deepEqual(await page.evaluate(() => caches.keys()), ['glow-trail:' + page.url() + ':' + currentRevision])

    await checkRollout('complete')
    await status('An update is ready.')
    await context.setOffline(true)
    await applyUpdate()
    assert.deepEqual(await page.evaluate(() => caches.keys()), ['glow-trail:' + page.url() + ':' + nextRevision])
  })
}

test('denied service worker registration still allows checking and applying an online update', async t => {
  const { page, checkRollout, status, applyUpdate } = await openSettings(t, { denyRegistration: true })
  await checkRollout('complete')
  await status('An update is ready.')
  await applyUpdate()
  assert.equal(await page.evaluate(() => navigator.serviceWorker.controller), null)
})
