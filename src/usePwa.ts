import { useGameUpdates } from './pwa/useGameUpdates'
import { useEffect, useRef, useState } from 'react'
import { embeddedLaunch } from './launchContext'

interface InstallPrompt extends Event {
  prompt(): Promise<void>
  userChoice: Promise<{ outcome: 'accepted' | 'dismissed' }>
}
const nav = navigator as Navigator & {
  standalone?: boolean
  install?: () => Promise<unknown>
  getInstalledRelatedApps?: () => Promise<{platform: string; id?: string; url?: string}[]>
}
const appMode = matchMedia('(display-mode: standalone), (display-mode: minimal-ui), (display-mode: window-controls-overlay)')
const ownsAppWindow = () => !embeddedLaunch && (appMode.matches || nav.standalone === true)
export function usePwa() {
  const [visit, setVisit] = useState(0)
  const [installVisit, setInstallVisit] = useState(0)
  const [installCheck, setInstallCheck] = useState({visit: -1, listed: false})
  const [installedHere, setInstalledHere] = useState(false)
  const [graceExpiredVisit, setGraceExpiredVisit] = useState(-1)
  const updates = useGameUpdates(visit)
  const installRevision = useRef(0)
  const [installPrompt, setInstallPrompt] = useState<InstallPrompt | null>(null)
  const [busy, setBusy] = useState(false)
  const [installMessage, setInstallMessage] = useState('')
  const installed = ownsAppWindow() || installedHere || (installCheck.visit === visit && installCheck.listed)

  // Give quick browser checks priority. Webviews sometimes leave them pending forever.
  useEffect(() => {
    const timer = window.setTimeout(() => setGraceExpiredVisit(visit), 1000)
    return () => clearTimeout(timer)
  }, [visit])

  useEffect(() => {
    let away = document.hidden
    function leave() { away = true }
    function resume() {
      if (!away || document.hidden) return
      away = false
      setVisit(previous => previous + 1)
    }
    function visibilityChanged() {
      if (document.hidden) leave()
      else resume()
    }
    function pageShown(event: PageTransitionEvent) {
      // Fresh navigations mount a new game. Back/Forward can restore this same document.
      // A share sheet or a switch between tabs only changes visibility.
      if (event.persisted) setInstallVisit(previous => previous + 1)
      resume()
    }
    document.addEventListener('visibilitychange', visibilityChanged)
    window.addEventListener('pagehide', leave)
    window.addEventListener('pageshow', pageShown)
    return () => {
      document.removeEventListener('visibilitychange', visibilityChanged)
      window.removeEventListener('pagehide', leave)
      window.removeEventListener('pageshow', pageShown)
    }
  }, [])

  useEffect(() => {
    let active = true
    async function checkInstall() {
      const current = ++installRevision.current
      if (document.readyState !== 'complete') return
      let listed: boolean | undefined
      if (!ownsAppWindow() && window.isSecureContext) {
        try {
          const manifest = document.querySelector<HTMLLinkElement>('link[rel=manifest]')!.href
          const id = new URL('./', manifest).href
          const apps = await nav.getInstalledRelatedApps?.()
          listed = apps?.some(app => app.platform === 'webapp' && (app.url === manifest || app.id === id))
        } catch { /* Missing confirmation leaves installation help available. */ }
      }
      if (!active || current !== installRevision.current) return
      if (listed) {
        setInstalledHere(false)
        setInstallPrompt(null)
      }
      setInstallCheck(previous => ({visit, listed: listed ?? (previous.visit === visit && previous.listed)}))
    }
    function capture(event: Event) {
      event.preventDefault()
      if (ownsAppWindow()) return
      setInstalledHere(false)
      setInstallCheck({visit, listed: false})
      setInstallPrompt(event as InstallPrompt)
      void checkInstall()
    }
    function installedNow() {
      installRevision.current++
      setInstalledHere(true)
      setInstallPrompt(null)
    }
    void checkInstall()
    appMode.addEventListener('change', checkInstall)
    window.addEventListener('load', checkInstall)
    window.addEventListener('focus', checkInstall)
    window.addEventListener('beforeinstallprompt', capture)
    window.addEventListener('appinstalled', installedNow)
    return () => {
      active = false
      appMode.removeEventListener('change', checkInstall)
      window.removeEventListener('load', checkInstall)
      window.removeEventListener('focus', checkInstall)
      window.removeEventListener('beforeinstallprompt', capture)
      window.removeEventListener('appinstalled', installedNow)
    }
  }, [visit])

  async function install() {
    setInstallMessage('')
    if (busy || installed || !window.isSecureContext || (!installPrompt && !nav.install)) return
    setBusy(true)
    try {
      let accepted = false
      if (nav.install) {
        await nav.install()
        accepted = true
      } else if (installPrompt) {
        setInstallPrompt(null)
        await installPrompt.prompt()
        accepted = (await installPrompt.userChoice).outcome === 'accepted'
      }
      if (accepted) {
        installRevision.current++
        setInstalledHere(true)
      } else setInstallMessage('Installation canceled. You can keep playing here.')
    } catch (error) {
      setInstallMessage(error instanceof DOMException && error.name === 'AbortError'
        ? 'Installation canceled. You can keep playing here.'
        : 'The installer could not open. Try again or use your browser’s install menu.')
    }
    finally { setBusy(false) }
  }
  return {
    installed, offerInstall: !installed && (installCheck.visit === visit || graceExpiredVisit === visit),
    ...updates, checkedForUpdate: updates.checkedForUpdate || graceExpiredVisit === visit,
    install, busy, canInstall: !installed && isSecureContext && !!(installPrompt || nav.install), installMessage,
    visit, installVisit,
  }
}
