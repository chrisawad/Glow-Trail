import { useEffect, useLayoutEffect, useRef, useState } from 'react'
import Board from './Board'
import { Icon, Mark } from './Icons'
import type { Puzzle } from './puzzles'
import { newRandomPuzzle, nextPuzzle } from './puzzleBook'
import PuzzleBook from './components/PuzzleBook'
import GameTimer from './components/GameTimer'
import { formatTime, useGame } from './useGame'
import { useCelebration } from './useCelebration'
import { usePwa } from './usePwa'
import { embeddedLaunch, launchPuzzle, replaceGameUrl } from './launchContext'
import { linkedLeaderboard } from '@chrisawad/leaderboard'
import { enabled, scoring } from './leaderboard/client'
import { hintRisksScore, keys, read, write } from './leaderboard/session'
import ModePicker, { preference } from './leaderboard/ModePicker'
import Standings from './leaderboard/Standings'
import History from './leaderboard/History'
import { Opening, HintWarning, unscoredReason, useVerification } from './leaderboard/Results'
import './leaderboard/play.css'
import { Install, Settings, Share, Update, trailColors, type BoardSide, type TrailColor, type Panel } from './GameDialogs'

function NightSky() {
  return <svg className="sky" viewBox="0 0 1440 900" preserveAspectRatio="xMidYMin slice" aria-hidden="true">
    <defs><pattern id="sky-dust" width="113" height="105" patternUnits="userSpaceOnUse">
      <circle cx="27" cy="29" r="1" fill="#c3a7dc" opacity=".3"/><circle cx="88" cy="76" r=".8" fill="#d7c5e3" opacity=".22"/>
    </pattern></defs>
    <rect width="1440" height="900" fill="url(#sky-dust)"/>
    <g fill="none" strokeWidth="2" strokeDasharray="3 9" strokeLinecap="round" opacity=".48">
      <path stroke="#72588b" d="M-35 244h91q26 0 26 26v106q0 26 24 26h34"/>
      <path stroke="#836588" d="M1460 100h-111q-30 0-30 30v77q0 30-30 30h-38"/>
      <path stroke="#705a85" d="M-24 766h116q22 0 22-22v-67q0-22 22-22h34"/>
      <path stroke="#80618e" d="M1472 697h-114q-24 0-24-24v-70q0-24-24-24h-27"/>
    </g>
    <g fill="#977eac" opacity=".5"><circle cx="140" cy="402" r="4"/><circle cx="1250" cy="237" r="4"/><circle cx="170" cy="655" r="3.5"/><circle cx="1283" cy="579" r="3.5"/></g>
    <g fill="#cfab92" opacity=".6"><path d="m175 171 2 5 5 2-5 2-2 5-2-5-5-2 5-2z"/><path d="m1265 398 1.6 4 4 1.6-4 1.6-1.6 4-1.6-4-4-1.6 4-1.6z"/></g>
  </svg>
}

function LessonArt({ fill = false }: {fill?: boolean}) {
  return <svg className={'lesson-art ' + (fill ? 'mint-art' : 'peach-art')} viewBox="0 0 90 62" aria-hidden="true">
    {fill ? <>
      <rect x="23" y="9" width="44" height="44" rx="5" fill="#E2F1CE" stroke="#6D9B86" strokeWidth="2"/>
      <path d="M38 10v42m14-42v42M24 24h42M24 38h42" fill="none" stroke="#9EBBA0"/>
      <path d="M31 17h28v14H31v14h28" fill="none" stroke="#286F62" strokeWidth="7.5" strokeLinecap="round" strokeLinejoin="round"/>
      <circle cx="31" cy="17" r="2.1" fill="#F4F8DD"/><circle cx="59" cy="45" r="2.1" fill="#F4F8DD"/>
    </> : <>
      <path d="M15 40h19q5 0 5-5v-9q0-5 5-5h30" fill="none" stroke="#D26D74" strokeWidth="7" strokeLinecap="round"/>
      {[[15,40],[43,22],[74,21]].map(([x,y],i) => <g key={x}><circle cx={x} cy={y} r="9.2" fill="#47344A"/><text x={x} y={y+.4} textAnchor="middle" dominantBaseline="central" fill="#FFF8EF" fontFamily="Fredoka, sans-serif" fontWeight="600" fontSize="12">{i+1}</text></g>)}
    </>}
  </svg>
}

function Instructions() {
  return <>
    <div className="lesson"><LessonArt/><div><h3>Connect in order</h3><p>Start at 1 and visit each numbered dot in sequence.</p></div></div>
    <div className="lesson"><LessonArt fill/><div><h3>Fill every cell</h3><p>Go up, down, left or right. Use each cell exactly once.</p></div></div>
    <p className="guide-tip">Drag to draw, tap a neighboring cell, or use the arrow keys.</p>
  </>
}

function Progress({ label, shortLabel, value, total, variant }: {label: string; shortLabel: string; value: number; total: number; variant: string}) {
  return <div className={'progress-line ' + variant}>
    <div className="progress-info"><span className="progress-label">{label}</span><span className="progress-short">{shortLabel}</span><span className="fraction"><strong>{value}</strong><span> / {total}</span></span></div>
    <progress value={value} max={total} aria-label={label}/>
  </div>
}

export default function App() {
  const [shared, setShared] = useState(() => enabled ? linkedLeaderboard() : null)
  const [modal, setModal] = useState<Panel>(shared ? 'standings' : null)
  const [historyBoard, setHistoryBoard] = useState<number>()
  const [first, setFirst] = useState(() => read(keys.first) === 'true')
  const [modeEntry, setModeEntry] = useState<'initial' | 'manual' | 'next'>('initial')
  const [notice, setNotice] = useState('')
  const [message, setMessage] = useState('')
  const [color, setTrailColor] = useState<TrailColor>(() => {
    try { return trailColors.find(name => name === localStorage.getItem('glow-trail.color')) ?? 'Sunset' }
    catch { return 'Sunset' }
  })
  const [boardSide, setBoardSide] = useState<BoardSide>(() => {
    try { return localStorage.getItem('glow-trail.board-side') === 'left' ? 'left' : 'right' }
    catch { return 'right' }
  })
  const dialog = useRef<HTMLDialogElement>(null)
  const celebration = useCelebration()
  const pwa = usePwa()
  const offeredUpdateVisit = useRef<number | null>(null)
  const offeredInstallVisit = useRef<number | null>(null)
  const automaticInstall = useRef(false)
  const game = useGame(modal !== null, () => {
    celebration.play()
    if (enabled) setPendingResult(true)
  })
  const { puzzle, run, won, ranked } = game
  const score = run.score
  const verify = useVerification(game)
  // A reload can interrupt the final request after the path is safely saved.
  const [pendingResult, setPendingResult] = useState(() =>
    enabled && !shared && !launchPuzzle && won && navigator.onLine &&
    (!!verify || !!score && !ranked && !score.promoted && !score.dismissedPromotion))
  const boardId = shared ?? historyBoard ?? ranked?.board ?? score?.promoted
  const [initialChoice, setInitialChoice] = useState(() =>
    enabled && !launchPuzzle && !shared && (!ranked || won) && navigator.onLine &&
    ((!run.started && !read(keys.mode)) || !!read(keys.request)))
  const activeRank = Boolean(ranked && !won)
  const forfeited = !!score?.rankedForfeit
  const board = useRef<SVGSVGElement>(null)
  const previous = useRef({ id: puzzle.id, won, started: run.started })
  useLayoutEffect(() => {
    const before = previous.current
    if (before.id !== puzzle.id || before.won !== won || (before.started && !run.started)) {
      board.current?.focus({ preventScroll: true })
    }
    previous.current = { id: puzzle.id, won, started: run.started }
  }, [puzzle.id, won, run.started])
  const index = game.book.indexOf(puzzle.id)
  const number = String(index + 1).padStart(2, '0')
  const visited = puzzle.checkpoints.filter(cell => run.path.includes(cell)).length
  const last = visited === puzzle.checkpoints.length
  useEffect(() => {
    const panel = dialog.current
    if (!modal || !panel) return
    if (!panel.open) panel.showModal()
    panel.scrollTop = 0
  }, [modal])
  useEffect(() => {
    if (document.hidden) return
    if (modal !== 'install') automaticInstall.current = false
    if (modal === 'update') {
      offeredUpdateVisit.current = pwa.visit
      return
    }
    if (modal === 'install') {
      if (automaticInstall.current && pwa.installed) {
        dialog.current?.close()
        setModal(null)
        return
      }
      offeredInstallVisit.current = pwa.installVisit
    }
    if (!modal && (pendingResult || activeRank)) return
    if (modal && !(modal === 'install' && automaticInstall.current && !pwa.busy && !embeddedLaunch)) return
    const offerHelp = !modal && pwa.offerInstall && offeredInstallVisit.current !== pwa.installVisit
    const offerUpdate = pwa.update && offeredUpdateVisit.current !== pwa.visit
    if (offerHelp && (embeddedLaunch || (pwa.checkedForUpdate && !offerUpdate))) {
      automaticInstall.current = true
      setModal('install')
    } else if (offerUpdate) {
      // For embedded players, let their installation check finish (or time out) first.
      if (!embeddedLaunch || pwa.offerInstall || pwa.installed) setModal('update')
    } else if (!modal && initialChoice && pwa.checkedForUpdate && (pwa.installed || pwa.offerInstall)) {
      setInitialChoice(false)
      setModal('modes')
    }
  }, [pwa.update, pwa.checkedForUpdate, pwa.offerInstall, pwa.installed, pwa.busy, pwa.visit, pwa.installVisit, modal, initialChoice, pendingResult, activeRank])

  useEffect(() => {
    if (!pendingResult || modal || !won) return
    setPendingResult(false)
    setHistoryBoard(undefined)
    setNotice('')
    setModal(ranked ? 'standings' : 'opening')
  }, [pendingResult, modal, won, ranked])
  const close = () => {
    if (shared) {
      const url = new URL(location.href)
      url.hash = ''
      replaceGameUrl(url)
      setShared(null)
    }
    if (modal === 'opening' && score && scoring.eligibleOpening(score)) {
      game.scoreAction({ type: 'dismissOpening', dismissed: true })
    }
    setHistoryBoard(undefined)
    dialog.current?.close()
    setModal(null)
  }
  function chooseColor(next: TrailColor) {
    setTrailColor(next)
    try { localStorage.setItem('glow-trail.color', next) } catch { /* Storage is optional. */ }
  }
  function chooseBoardSide(next: BoardSide) {
    setBoardSide(next)
    try { localStorage.setItem('glow-trail.board-side', next) } catch { /* Storage is optional. */ }
  }
  function select(p: Puzzle) {
    celebration.stop()
    game.choose(p)
    setMessage('')
    close()
  }
  function changeFirst(value: boolean) {
    setFirst(value)
    write(keys.first, String(value))
  }
  function modes(entry: 'manual' | 'next') {
    setInitialChoice(false)
    setModeEntry(entry)
    setHistoryBoard(undefined)
    setModal('modes')
  }
  function standard() {
    const saved = game.standard.current
    const advance = modeEntry === 'next' && saved.run.path.length === saved.puzzle.size ** 2
    select(advance ? nextPuzzle(saved.book, saved.book.indexOf(saved.puzzle.id)) : saved.puzzle)
  }
  function playNext() {
    if (enabled) modes('next')
    else select(nextPuzzle(game.book, index))
  }
  function showScores(text = '') {
    setNotice(text)
    setHistoryBoard(undefined)
    setModal('standings')
  }
  function showHistory() {
    setHistoryBoard(undefined)
    setModal('history')
  }
  function result() {
    if (score && !ranked && (!score.promoted || scoring.eligibleOpening(score))) setModal('opening')
    else showScores()
  }
  function hint() {
    const divergent = run.path.some((cell, i) => cell !== puzzle.solution[i])
    if (game.takeHint()) setMessage(divergent ? 'Hint retraced one step toward the solution.' : 'Hint added one step to your trail.')
  }
  return <>
    <NightSky/>
    <header className={enabled ? 'topbar with-modes' : 'topbar'}>
      <div className="nav-inner">
        <div className="brand"><Mark/><span>Glow <b>Trail</b></span></div>
        <nav className="nav-tools" aria-label="Game controls">
          {enabled && <button className="nav-icon mode-button" aria-label="Game modes" title="Game modes" onClick={() => modes('manual')}><Icon name="trophy" size={22}/><span>Game modes</span></button>}
          <button className="book-button" aria-label="Puzzle book" title="Puzzle book" onClick={() => setModal('book')}><span className="landscape-book-mark"><Mark/></span><Icon name="book"/><span>Puzzle book</span></button>
          <button className="nav-icon landscape-help" aria-label="How to play" title="How to play" onClick={() => setModal('help')}><Icon name="help"/></button>
          {pwa.offerInstall && <button className="nav-icon nav-install" aria-label="Install Glow Trail" title="Install Glow Trail" onClick={() => setModal('install')}><Icon name="install"/></button>}
          <button className="nav-icon" aria-label="Share puzzle" title="Share puzzle" onClick={() => setModal('share')}><Icon name="share"/></button>
          <button className={'nav-icon' + (pwa.update ? ' has-update' : '')} aria-label="Settings" title="Settings" onClick={() => setModal('settings')}><Icon name="settings"/></button>
        </nav>
      </div>
    </header>
    <main className="game-page" data-board-side={boardSide} data-ranked={ranked ? 'true' : undefined}
      data-puzzle-id={puzzle.id} data-board-id={ranked?.board}>
      <div className="game-heading">
        <div>
          <div className="puzzle-meta"><span className="puzzle-id"><span className="little-dash"/>{ranked ? (forfeited ? 'Unranked' : 'Leaderboard') + ' · ' + ranked.board : 'Puzzle ' + number}</span>
            {!ranked && <span className="size-tag"><Icon name="grid" size={13}/>{puzzle.size} × {puzzle.size}</span>}</div>
          <h1>{puzzle.name}</h1>
        </div>
        <GameTimer elapsed={run.elapsed} since={game.runningSince} rankedStart={!won ? ranked?.localStart : undefined} forfeited={forfeited}/>
      </div>
      <div className="workspace">
        <section className="play-area" aria-label="Play puzzle">
          <div className={'board-frame' + (won ? ' is-won' : '')} data-trail={color}>
            <Board ref={board} key={puzzle.id} puzzle={puzzle} path={run.path} won={won} onMove={cell => {
              const result = game.step(cell)
              setMessage(result.message)
              return result.moved
            }}/>
          </div>
          <div className="actions" key={won ? 'result' : 'play'}>
            {won ? <>
              {!ranked && <button className="action" onClick={() => setModal('reset')}><Icon name="reset"/>Replay</button>}
              {enabled && score && <button className="action" onClick={result}><Icon name="trophy"/>Scores</button>}
              <button className="action main-action next" onClick={playNext}><Icon name="flag"/>{enabled ? 'Next' : 'Next puzzle'}</button>
            </> : <>
              <button className="action" disabled={run.path.length < 2} onClick={() => {
                if (game.undo()) {
                  setMessage('Last step undone.')
                  if (run.path.length === 2) board.current?.focus({ preventScroll: true })
                }
              }}><Icon name="undo"/>Undo</button>
              <button className="action main-action" onClick={() => hintRisksScore(run) ? setModal('hint') : hint()}><Icon name="hint"/>Hint</button>
              <button className="action" disabled={!run.started} onClick={() => {
                if (!enabled) return setModal('reset')
                game.reset()
                setMessage('Trail cleared. The clock is still running.')
                board.current?.focus({ preventScroll: true })
              }}><Icon name="reset"/>Reset</button>
            </>}
          </div>
          <p className="action-feedback" role="status">
            <span className="landscape-tip-icon"><Icon name={won ? 'flag' : 'hint'}/></span>
            {(message || forfeited) && !won ? <span>{message || 'Hint used. This time won’t count.'}</span> : <span className="landscape-tip-default">
              {won ? 'Trail complete. Play again or try the next puzzle.' : visited + 1 === puzzle.checkpoints.length
                ? 'Fill every remaining cell before reaching the last dot.' : 'Connect the dots in order and fill every cell.'}
            </span>}
          </p>
        </section>
        <aside className="sidebar" aria-label="Puzzle information">
          <section className={'panel tracker' + (won ? ' success' : '')}>
            <div className="panel-title"><span className="panel-icon tracker-icon"><Icon name={won ? 'flag' : 'route'} size={22}/></span><h2>{won ? 'Trail complete!' : 'Trail tracker'}</h2></div>
            <Progress label="Dots connected" shortLabel="Dots" value={visited} total={puzzle.checkpoints.length} variant="coral"/>
            <Progress label="Cells filled" shortLabel="Cells" value={run.path.length} total={puzzle.size ** 2} variant="mint"/>
            <div className="next-dot" aria-live="polite" aria-atomic="true">{last ? <><span className="next-marker"><Icon name="check" size={16}/></span><span>Finished in <strong>{formatTime(run.elapsed)}</strong></span></> : <><span className="next-marker">{visited + 1}</span><span>Next dot <strong>{visited + 1}</strong></span></>}</div>
          </section>
          <section className="panel guide">
            <div className="panel-title"><span className="panel-icon guide-icon"><Icon name="book" size={21}/></span><h2>How to play</h2></div>
            <Instructions/>
          </section>
        </aside>
      </div>
    </main>
    <canvas ref={celebration.canvas} className="win-confetti" aria-hidden="true"/>
    <dialog ref={dialog} className={modal ? modal + '-dialog' : undefined} aria-labelledby="dialog-title"
      aria-describedby={modal === 'hint' ? 'hint-warning' : modal === 'reset' ? 'reset-description' : modal === 'install' ? 'install-description' : undefined}
      onCancel={event => { event.preventDefault(); if (!pwa.applying) close() }}>
      {modal === 'help' && <>
        <div className="dialog-head"><h1 id="dialog-title">How to play</h1><button className="close-button" aria-label="Close How to play" onClick={close} autoFocus><Icon name="close"/></button></div>
        <div className="help-instructions"><Instructions/></div>
      </>}
      {modal === 'share' && <Share puzzle={puzzle} close={close}/>}
      {modal === 'modes' && <ModePicker first={first} changeFirst={changeFirst} automatic={modeEntry !== 'manual'}
        resume={game.canResume} standard={standard} close={close} history={showHistory}
        caughtUp={() => select(newRandomPuzzle([...game.book, puzzle.id]))}
        start={start => { celebration.stop(); game.playRanked(start); setMessage(''); close() }}/>}
      {modal === 'hint' && <HintWarning cancel={close} confirm={() => { close(); hint() }}/>}
      {modal === 'opening' && score && <Opening game={game} showScores={showScores} close={close}/>}
      {modal === 'standings' && boardId && <Standings board={boardId} personal={!shared} close={close}
        fromHistory={!!historyBoard} showHistory={showHistory}
        onNextBoard={!historyBoard && !shared ? playNext : undefined}
        verify={!historyBoard && !shared ? verify : undefined}
        notice={!historyBoard && !shared ? notice || unscoredReason(game) : undefined}/>}
      {modal === 'history' && <History close={close} selectBoard={entry => { setHistoryBoard(entry.board); setModal('standings') }}/>}
      {modal === 'settings' && <Settings pwa={pwa} ranking={enabled && <>
        <div className="setting-row"><span>{preference}</span><button type="button" className="switch" role="switch"
          aria-label={preference} aria-checked={first} onClick={() => changeFirst(!first)}><span/></button></div>
        <div className="setting-row"><span>Leaderboard</span><button className="setting-button" onClick={showHistory}>History</button></div>
      </>} muted={celebration.muted} toggle={celebration.toggleSound}
        color={color} setColor={chooseColor} boardSide={boardSide} setBoardSide={chooseBoardSide} open={setModal} close={close}/>}
      {modal === 'update' && <Update pwa={pwa} saved={game.saved} flush={game.flush} playing={run.started && !won} close={close}/>}
      {modal === 'install' && <Install pwa={{...pwa, install: () => {
        automaticInstall.current = false
        return pwa.install()
      }}} close={close}/>}
      {modal === 'book' && <PuzzleBook book={game.book} active={puzzle.id} recordFor={game.recordFor}
        select={select} close={close}/>}
      {modal === 'reset' && <div className="reset-card">
        <div className="dialog-head">
          <span className="reset-symbol"><Icon name="reset" size={23}/></span>
          <h1 id="dialog-title">{won ? 'Play again?' : 'Reset this trail?'}</h1>
        </div>
        <p className="reset-copy" id="reset-description">
          {won ? <>Start <strong>{puzzle.name}</strong> again at dot 1. Your best time is saved.</>
            : <>Resetting <strong>{puzzle.name}</strong> clears your trail and restarts the timer at 0:00.</>}
        </p>
        <div className="reset-actions">
          <button className={'action' + (won ? '' : ' main-action')} autoFocus onClick={close}>{won ? 'Keep result' : 'Keep playing'}</button>
          <button className={'action ' + (won ? 'main-action' : 'reset-confirm')} onClick={() => { celebration.stop(); game.reset(); setMessage(''); close() }}>{won ? 'Play again' : 'Reset trail'}</button>
        </div>
      </div>}
    </dialog>
  </>
}
