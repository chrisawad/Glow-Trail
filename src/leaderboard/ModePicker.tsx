import { useEffect, useEffectEvent, useRef, useState } from 'react'
import { randomKey } from '@chrisawad/leaderboard'
import { Icon } from '../Icons'
import { leaderboard } from './client'
import { keys, read, write, type RankedStart } from './session'

export const preference = 'Always play leaderboard games first'

export function PublicName({ value, change }: { value: string; change: (name: string) => void }) {
  return <>
    <label htmlFor="public-name" className="field-label">Public name</label>
    <input id="public-name" className="share-input" required maxLength={24} autoFocus autoComplete="nickname"
      value={value} onChange={e => change(e.target.value)} aria-describedby="name-help"/>
    <p id="name-help">Shown beside your time and remembered in this browser.</p>
  </>
}

type Props = {
  first: boolean
  changeFirst: (first: boolean) => void
  automatic: boolean
  prompt: () => void
  resume: boolean
  standard: () => void
  caughtUp: () => void
  start: (next?: RankedStart) => void
  close: () => void
  history: () => void
}

type View = 'checking' | 'choose' | 'name' | 'starting' | 'failed'

export default function ModePicker({ first, changeFirst, automatic, prompt, resume, standard, caughtUp, start, close, history }: Props) {
  const [name, setName] = useState(leaderboard.savedName)
  const [view, setView] = useState<View>(resume || !navigator.onLine ? 'choose' : 'checking')
  const [error, setError] = useState('')
  const [requestId] = useState(() => {
    const previous = read(keys.request)
    return previous && /^[a-f0-9]{64}$/.test(previous) ? previous : randomKey()
  })
  const sequence = useRef(0)
  const retryName = useRef<string | undefined>(undefined)

  async function request(publicName?: string) {
    const id = ++sequence.current
    retryName.current = publicName
    const startName = publicName || (automatic && leaderboard.savedName())
    setView(startName ? 'starting' : 'checking')
    setError('')
    try {
      // Only a start can allocate a board. Keep its ID if the response is lost.
      if (startName && !write(keys.request, requestId)) throw new Error('Enable browser storage to save leaderboard games.')
      const result = await checkQueue(requestId, automatic, publicName)
      if (sequence.current !== id) return
      if (result.kind === 'ranked') {
        start(result.start)
        write(keys.request, null)
      } else if (result.kind === 'caught_up') {
        write(keys.request, null)
        caughtUp()
      } else {
        setView(result.kind)
        if (automatic) prompt()
      }
    } catch (cause) {
      if (sequence.current !== id) return
      setError(cause instanceof Error ? cause.message : 'Couldn’t check the leaderboard.')
      setView('failed')
      if (automatic) prompt()
    }
  }

  const initialCheck = useEffectEvent(() => {
    if (resume && automatic) start()
    else if (automatic && !navigator.onLine) standard()
    else if (view === 'checking') void request()
  })
  useEffect(() => {
    initialCheck()
    return () => { sequence.current++ }
  }, [])

  function ranked() {
    if (resume) start()
    else if (name.trim()) void request(name.trim())
    else setView('name')
  }

  const waiting = view === 'checking' || view === 'starting'
  const heading = view === 'name' ? 'Your leaderboard name' : automatic ? 'Leaderboard' : 'Choose your game'
  return <>
    <div className="dialog-head">
      <h1 id="dialog-title">{heading}</h1>
      <button className="close-button" aria-label="Close game modes" onClick={close}><Icon name="close"/></button>
    </div>
    {waiting && <p className="dialog-copy" role="status">{view === 'starting' ? 'Starting your game…' : 'Checking for a leaderboard puzzle…'}</p>}
    {view === 'name' ? <form className="name-form" onSubmit={e => { e.preventDefault(); void request(name.trim()) }}>
      <PublicName value={name} change={setName}/>
      <button className="action main-action" disabled={!name.trim()}>Start leaderboard game</button>
      {automatic
        ? <button className="action" type="button" onClick={standard}>Standard</button>
        : <button className="action" type="button" onClick={() => setView('choose')}>Back</button>}
    </form> : (!automatic || !waiting) && <>
      {view === 'failed' && <div className="mode-error">
        <p role="alert">{error}</p>
        <button className="action main-action" onClick={() => void request(retryName.current)}>Retry</button>
        {retryName.current && <button className="action" onClick={() => setView('name')}>Edit name</button>}
      </div>}
      <div className="play-options">
        <div className="play-choice">
          <span><Icon name="grid" size={25}/></span>
          <span>
            <button aria-describedby="standard-help" onClick={standard} disabled={view === 'starting'}>Standard</button>
            <small id="standard-help">Play at your pace, with hints.</small>
          </span>
        </div>
        {view === 'choose' && <div className="play-choice play-ranked">
          <span><Icon name="trophy" size={26}/></span>
          <span>
            <button aria-describedby="ranked-help" onClick={ranked}>Leaderboard</button>
            <small id="ranked-help">{resume ? 'Resume your timed trail.' : 'Race the clock on the next puzzle.'}</small>
          </span>
        </div>}
      </div>
      <label className="mode-preference"><input type="checkbox" checked={first} onChange={e => changeFirst(e.target.checked)}/>{preference}</label>
      <div className="mode-links">
        <button onClick={history}><Icon name="clock" size={16}/>History</button>
        {name && !waiting && !resume && view === 'choose' && <button onClick={() => setView('name')}>Play as {name}</button>}
      </div>
    </>}
  </>
}

async function checkQueue(requestId: string, auto: boolean, publicName?: string) {
  if (publicName) {
    const start = await leaderboard.startRanked(requestId, publicName)
    return start ? { kind: 'ranked', start } as const : { kind: 'caught_up' } as const
  }
  // The shared chooser normally skips availability for unnamed players.
  // Check before asking for a name so an empty queue goes straight to play.
  if (!auto && !leaderboard.savedName()) {
    return await leaderboard.available(requestId) ? { kind: 'choose' } as const : { kind: 'caught_up' } as const
  }
  return leaderboard.checkQueue(requestId, auto)
}
