import { useEffect, useEffectEvent, useRef, useState } from 'react'
import type { Standings as Scores } from '@chrisawad/leaderboard'
import type { useGame } from '../useGame'
import { Icon } from '../Icons'
import { leaderboard, scoring } from './client'
import { PublicName } from './ModePicker'
import { scoreTime } from './Standings'

type Session = ReturnType<typeof useGame>

export function useVerification({ run, live, scoreAction }: Session) {
  const pending = useRef<{ id: string; request: Promise<Scores> } | null>(null)
  const score = run.score
  const attempt = score?.ranked
  if (!score?.finished || !attempt || score.rankedVerified || score.rankedForfeit) return
  return () => {
    if (pending.current?.id === attempt.id) return pending.current.request
    const request = leaderboard.submit(attempt, score.seed, { path: run.path }, score.elapsedMs)
      .then(scores => {
        if (live.current.run.score?.ranked?.id === attempt.id) scoreAction({ type: 'verified', attempt: attempt.id })
        return scores
      }).finally(() => {
        if (pending.current?.id === attempt.id) pending.current = null
      })
    pending.current = { id: attempt.id, request }
    return request
  }
}

export function unscoredReason(game: Session) {
  const score = game.run.score
  if (!score) return ''
  if (score.rankedForfeit === 'hint') return 'Your time wasn’t posted because you used a hint.'
  if (score.ranked || score.openingHandled || scoring.eligibleOpening(score)) return ''
  const reason = {
    hint: 'you used a hint', replay: 'this was a replay', reset: 'the timer was restarted',
    untracked: 'this save has no record of an eligible first run',
  }[scoring.openingSkipReason(score)]
  return 'Your time wasn’t posted because ' + reason + '.'
}

export function Opening({ game, showScores, close }: {
  game: Session
  showScores: (notice?: string) => void
  close: () => void
}) {
  const { run, live, scoreAction } = game
  const score = run.score!
  const status = scoring.scoreStatus(score, false, leaderboard.savedName)
  const [name, setName] = useState(leaderboard.savedName)
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState('')
  const mounted = useRef(false)
  const pending = useRef(false)
  const [attemptedName, setAttemptedName] = useState('')
  async function post(publicName = '') {
    if (pending.current) return
    pending.current = true
    setBusy(true)
    setError('')
    setAttemptedName(publicName)
    try {
      const solve = publicName ? scoring.openingSolve(score, () => ({ path: run.path })) : undefined
      const result = await leaderboard.promote(score.seed, solve, solve ? publicName : undefined)
      if (live.current.run.score !== score) return
      scoreAction({ type: 'promoted', board: result.id, opening: !!solve, elapsedMs: score.elapsedMs })
      if (mounted.current && (solve || !status.canPostOpening)) {
        showScores(solve ? result.openingPosted
          ? 'Opening time posted.'
          : 'Another player added this puzzle first. Your time wasn’t posted.'
          : unscoredReason(game))
      }
    } catch (cause) {
      if (mounted.current) setError(cause instanceof Error ? cause.message : 'Couldn’t add this board. Try again.')
    } finally {
      pending.current = false
      if (mounted.current) setBusy(false)
    }
  }

  const start = useEffectEvent(() => {
    if (status.autoPromote || status.openingName) void post(status.openingName)
  })
  useEffect(() => {
    mounted.current = true
    start()
    return () => { mounted.current = false }
  }, [])

  const askName = status.canPostOpening && Boolean(score.promoted || attemptedName && error)
  return <>
    <div className="dialog-head">
      <h1 id="dialog-title">{askName ? 'Post your opening time?' : 'Trail complete!'}</h1>
      <button className="close-button" aria-label="Close result" onClick={close}><Icon name="close"/></button>
    </div>
    <p className="opening-time"><Icon name="clock"/>{game.puzzle.name}<strong>{scoreTime(Math.round(run.elapsed))}</strong></p>
    {error && <p className="mode-error" role="alert">{error}</p>}
    {askName ? <form className="name-form" onSubmit={e => { e.preventDefault(); void post(name.trim()) }}>
      <p>You solved this trail on your first try without hints. Only the first player to add the board can post an opening time.</p>
      <PublicName value={name} change={setName}/>
      <button className="action main-action" disabled={busy || !name.trim()}>{busy ? 'Posting…' : 'Post opening time'}</button>
      <button className="action" type="button" disabled={busy} onClick={() => {
        scoreAction({ type: 'dismissOpening', dismissed: true })
        if (score.promoted) showScores('Your time wasn’t posted.')
        else close()
      }}>Skip for now</button>
    </form> : error ? <div className="dialog-actions">
      <button className="action" onClick={close}>Later</button>
      <button className="action main-action" onClick={() => void post(attemptedName)}>Retry</button>
    </div> : <p className="dialog-copy" role="status">Adding this puzzle to the leaderboard…</p>}
  </>
}

export function HintWarning({ cancel, confirm }: { cancel: () => void; confirm: () => void }) {
  return <>
    <div className="dialog-head"><span className="reset-symbol"><Icon name="hint"/></span><h1 id="dialog-title">Use a hint?</h1></div>
    <p className="dialog-copy" id="hint-warning">If you use a hint, your time won’t be recorded on the leaderboard for this game.</p>
    <div className="dialog-actions">
      <button className="action main-action" autoFocus onClick={cancel}>Keep playing</button>
      <button className="action" onClick={confirm}>Use hint</button>
    </div>
  </>
}
