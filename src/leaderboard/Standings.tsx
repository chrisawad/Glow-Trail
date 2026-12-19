import { useEffect, useEffectEvent, useId, useLayoutEffect, useRef, useState } from 'react'
import {
  LeaderboardError, leaderboardLink, randomKey, standingsPageSize, type Standings as Scores,
} from '@chrisawad/leaderboard'
import { useLinkCopy } from '../GameDialogs'
import { Icon } from '../Icons'
import { formatTime } from '../useGame'
import { leaderboard } from './client'
import './scores.css'

type Props = {
  board: number
  personal?: boolean
  close: () => void
  showHistory: () => void
  onNextBoard?: () => void
  verify?: () => Promise<Scores>
  notice?: string
  fromHistory?: boolean
}

export function scoreTime(ms: number) {
  return formatTime(ms) + '.' + String(ms % 1000).padStart(3, '0')
}

function Challenge({ board, back }: { board: number; back: () => void }) {
  const link = new URL(leaderboardLink(board))
  // The local preview's scores exist only on the preview server.
  const url = link.hostname === 'chrisawad.github.io' ? 'https://glowtrail.chrisawad.com/' + link.hash : link.href
  const { input, message, setMessage, copy } = useLinkCopy(url)
  const linkId = useId()
  const cancel = useEffectEvent(back)
  useLayoutEffect(() => {
    const dialog = input.current?.closest('dialog')
    function returnToScores(event: Event) {
      event.preventDefault()
      event.stopImmediatePropagation()
      cancel()
    }
    // Escape inside this panel returns to the standings in the same dialog.
    dialog?.addEventListener('cancel', returnToScores, true)
    return () => dialog?.removeEventListener('cancel', returnToScores, true)
  }, [input])

  async function share() {
    try {
      await navigator.share({ title: 'Glow Trail challenge', url })
      setMessage('')
    } catch (error) {
      if (!(error instanceof DOMException && error.name === 'AbortError')) setMessage('Use Copy link to send this challenge.')
    }
  }

  return <>
    <div className="dialog-head">
      <h1 id="dialog-title">Challenge a friend</h1>
      <button className="close-button" aria-label="Close challenge" onClick={back}><Icon name="close"/></button>
    </div>
    <div className="score-challenge">
      <label className="field-label" htmlFor={linkId}>Board leaderboard link</label>
      <input ref={input} id={linkId} className="share-input" readOnly value={url} onFocus={event => event.currentTarget.select()}/>
      <div className="dialog-actions">
        <button className="action main-action" autoFocus onClick={share}><Icon name="share"/>Share</button>
        <button className="action" onClick={copy}>Copy link</button>
      </div>
      <p className="dialog-status" role="status">{message}</p>
    </div>
  </>
}

function ScoreTable({ scores }: { scores: Scores }) {
  const caption = useId()
  const mine = scores.entries.find(entry => entry.mine)
  return <>
    {mine && <p className="score-place">
      You placed <strong>#{mine.rank}</strong> of {scores.total} in <strong>{scoreTime(mine.elapsedMs)}</strong>.
    </p>}
    <div className="score-table" tabIndex={0} role="region" aria-labelledby={caption}>
      <table>
        <caption id={caption}>Standings for board {scores.board}</caption>
        <thead><tr><th scope="col">Rank</th><th scope="col">Player</th><th scope="col">Time</th></tr></thead>
        <tbody>{scores.entries.map((row, i) => <tr key={i} className={row.mine ? 'your-entry' : undefined}>
          <td data-rank={row.rank}>#{row.rank}</td>
          <th scope="row"><bdi>{row.name}</bdi>{row.mine ? ' (you)' : ''}{Boolean(row.opening) && <small>Opening time</small>}</th>
          <td>{scoreTime(row.elapsedMs)}</td>
        </tr>)}</tbody>
      </table>
    </div>
  </>
}

export default function Standings(props: Props) {
  return <BoardScores key={props.board} {...props}/>
}

function BoardScores({ board, personal = true, close, showHistory, onNextBoard, verify, notice, fromHistory }: Props) {
  const [scores, setScores] = useState<Scores>()
  const [offset, setOffset] = useState(0)
  const [retry, setRetry] = useState(0)
  const [error, setError] = useState<{ message: string; missing: boolean }>()
  const [loading, setLoading] = useState(true)
  const [sharing, setSharing] = useState(false)
  const [entry] = useState(randomKey)
  const challengeButton = useRef<HTMLButtonElement>(null)
  const restoreFocus = useRef(false)

  // Verification is owned by the active game. Paging and reconnecting only
  // re-read standings after a successful submission.
  const load = useEffectEvent(async (signal: AbortSignal) =>
    !scores && verify ? verify() : leaderboard.boardStandings(board, offset, personal, signal))
  useEffect(() => {
    const controller = new AbortController()
    const { signal } = controller
    setLoading(true)
    setError(undefined)
    load(signal).then(result => {
      if (!signal.aborted) setScores(result)
    }).catch(cause => {
      if (signal.aborted) return
      const missing = cause instanceof LeaderboardError && cause.code === 'board_missing'
      setError({ missing, message: cause instanceof Error ? cause.message : 'Couldn’t load the standings.' })
      if (!missing) window.addEventListener('online', () => setRetry(n => n + 1), { once: true, signal })
    }).finally(() => { if (!signal.aborted) setLoading(false) })
    return () => controller.abort()
  }, [board, personal, offset, retry])

  useEffect(() => {
    function sync(event: PopStateEvent) { setSharing(event.state?.glowTrailChallenge === entry) }
    window.addEventListener('popstate', sync)
    return () => window.removeEventListener('popstate', sync)
  }, [entry])
  useLayoutEffect(() => {
    if (restoreFocus.current && !sharing) challengeButton.current?.focus()
    restoreFocus.current = sharing
  }, [sharing])
  function openChallenge() {
    try { history.pushState({ ...history.state, glowTrailChallenge: entry }, '') }
    catch { /* A restricted webview can still show the link. */ }
    setSharing(true)
  }
  function closeChallenge() {
    setSharing(false)
    if (history.state?.glowTrailChallenge === entry) history.back()
  }
  if (sharing) return <Challenge board={board} back={closeChallenge}/>

  return <>
    <div className="dialog-head">
      <h1 id="dialog-title">Leaderboard</h1>
      <button className="close-button" autoFocus aria-label="Close leaderboard" onClick={close}><Icon name="close"/></button>
    </div>
    {notice && <p className="score-note">{notice}</p>}
    {error ? <>
      <p role="alert">{error.message}</p>
      {!error.missing && <button className="action score-retry" onClick={() => setRetry(n => n + 1)}>Try again</button>}
    </> : !scores ? <p role="status">{verify ? 'Verifying your solve…' : 'Loading standings…'}</p>
      : scores.entries.length ? <ScoreTable key={offset} scores={scores}/>
        : <p>No times posted yet for board {board}.</p>}
    {scores && scores.total > standingsPageSize && !error && <nav className="score-pages" aria-label="Standings pages" aria-busy={loading}>
      <button className="action" aria-label="Previous page" disabled={loading || !offset}
        onClick={() => setOffset(offset - standingsPageSize)}>Previous</button>
      <span aria-live="polite">{offset / standingsPageSize + 1} / {Math.ceil(scores.total / standingsPageSize)}</span>
      <button className="action" aria-label="Next page" disabled={loading || offset + standingsPageSize >= scores.total}
        onClick={() => setOffset(offset + standingsPageSize)}>Next</button>
    </nav>}
    <div className="score-actions">
      {scores && <button ref={challengeButton} className="action" onClick={openChallenge}><Icon name="share" size={17}/>Challenge</button>}
      {personal && !fromHistory && <button className="action" onClick={showHistory}><Icon name="clock" size={17}/>History</button>}
      <button className="action main-action" disabled={!!verify && loading} onClick={onNextBoard ?? (fromHistory ? showHistory : close)}>
        {onNextBoard ? 'Next' : 'Back'}
      </button>
    </div>
  </>
}
