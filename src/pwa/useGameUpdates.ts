import { useEffect, useRef, useState } from 'react'

const messages = {
  idle: '',
  checking: 'Checking for updates…',
  current: 'You have the latest version.',
  downloading: 'Downloading the update…',
  ready: 'An update is ready.',
  failed: 'The update could not be downloaded. Try again.',
  offline: 'Connect to the internet to check for updates.',
  applying: '',
  delayed: 'The update is taking longer than expected. Try again or keep playing.',
}
type Phase = keyof typeof messages

function getWorkers() {
  if (!import.meta.env.PROD || !window.isSecureContext) return
  try { return navigator.serviceWorker } catch { /* A webview can deny access. */ }
}
const workers = getWorkers()
const previewBuild = import.meta.env.PROD
  ? document.querySelector<HTMLMetaElement>('meta[name="glow-trail-build"]')?.content : undefined
let previewRequest: Promise<boolean> | undefined
function checkPreviewVersion() {
  previewRequest ??= fetch(import.meta.env.BASE_URL + 'version.txt', { cache: 'no-store' })
    .then(async response => {
      const revision = (await response.text()).trim()
      if (!response.ok || !/^[0-9a-f]{16}$/.test(revision)) throw new Error('Version unavailable')
      return revision !== previewBuild
    })
    .finally(() => { previewRequest = undefined })
  return previewRequest
}

async function register() {
  if (!workers) return
  try {
    return await workers.register(import.meta.env.BASE_URL + 'sw.js', { updateViaCache: 'none' })
  } catch {
    // Registration can be blocked even if the container is present.
    // An existing offline worker can still have an update waiting.
    try { if (workers.controller) return await workers.getRegistration() } catch { /* Use version.txt. */ }
  }
}
const registration = register()

export function useGameUpdates(visit: number) {
  const [phase, setPhase] = useState<Phase>('idle')
  const [checked, setChecked] = useState(-1)
  const checkNow = useRef<() => void>(() => {})
  const applying = useRef(false)
  const timeout = useRef<number | undefined>(undefined)
  const currentRegistration = useRef<ServiceWorkerRegistration | undefined>(undefined)
  const changed = useRef(false)

  useEffect(() => {
    let live = true
    let reg: ServiceWorkerRegistration | undefined
    let controller = workers?.controller
    let observed: ServiceWorker | null = null
    let request = 0
    const settle = (state: Phase) => {
      if (!live || applying.current) return
      setPhase(state)
      if (state !== 'downloading' && state !== 'checking') setChecked(visit)
    }
    function switched() {
      const next = workers?.controller
      if (applying.current) { window.location.reload(); return }
      if (controller && next && next !== controller) {
        changed.current = true
        settle('ready')
      }
      controller = next
    }
    function observe() {
      if (!reg?.active) return false
      const candidate = reg.installing
      if (candidate && observed !== candidate) {
        observed?.removeEventListener('statechange', onState)
        observed = candidate
        candidate.addEventListener('statechange', onState)
      }
      if (changed.current || reg.waiting) settle('ready')
      else if (candidate) settle('downloading')
      else return false
      return true
    }
    function onState() {
      if (observed?.state === 'redundant') {
        request++
        settle(reg?.waiting || changed.current ? 'ready' : 'failed')
      } else observe()
    }
    async function check(manual = false) {
      if (!live || document.hidden || applying.current) return
      if (observe()) return
      const id = ++request
      if (manual) settle('checking')
      try {
        if (reg?.active) {
          await reg.update()
          if (id !== request || !live || observe()) return
        } else if (previewBuild) {
          const available = await checkPreviewVersion()
          if (id !== request || !live) return
          if (available) { settle('ready'); return }
        }
        settle(manual ? 'current' : 'idle')
      } catch {
        if (live && id === request && !observe()) settle(manual ? 'offline' : 'idle')
      }
    }
    const automatic = () => { void check() }
    checkNow.current = () => { void check(true) }
    let interval: number | undefined
    workers?.addEventListener('controllerchange', switched)
    void registration.then(result => {
      if (!live) return
      currentRegistration.current = reg = result
      if (reg) {
        reg.addEventListener('updatefound', observe)
        window.addEventListener('focus', automatic)
        interval = window.setInterval(automatic, 60000)
        // The first service worker installation is not an update.
        if (!reg.active) { settle('idle'); return }
      }
      automatic()
    })
    return () => {
      live = false
      clearInterval(interval)
      window.removeEventListener('focus', automatic)
      workers?.removeEventListener('controllerchange', switched)
      reg?.removeEventListener('updatefound', observe)
      observed?.removeEventListener('statechange', onState)
    }
  }, [visit])

  useEffect(() => () => clearTimeout(timeout.current), [])
  function applyUpdate() {
    if (applying.current) return
    const waiting = currentRegistration.current?.waiting
    if (!waiting) { window.location.reload(); return }
    applying.current = true
    setPhase('applying')
    function recover() {
      applying.current = false
      setPhase('delayed')
    }
    try {
      waiting.postMessage({ type: 'SKIP_WAITING' })
      timeout.current = window.setTimeout(recover, 10000)
    } catch {
      // A second tab may have replaced the worker since the dialog opened.
      recover()
    }
  }
  return {
    update: phase === 'ready' || phase === 'applying' || phase === 'delayed',
    applying: phase === 'applying', updateMessage: messages[phase],
    applyError: phase === 'delayed' ? messages.delayed : '',
    checkedForUpdate: checked === visit, applyUpdate, checkForUpdates: () => checkNow.current(),
  }
}
