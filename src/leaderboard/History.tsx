import { useCallback, useEffect, useId, useLayoutEffect, useMemo, useRef, useState } from 'react'
import type { HistoryCursor, HistoryEntry, HistoryQuery } from '@chrisawad/leaderboard'
import { Miniature, usePreviews } from '../components/PuzzleBook'
import { Icon } from '../Icons'
import { leaderboard } from './client'
import { scoreTime } from './Standings'
import './scores.css'

type Entry = HistoryEntry<string>
type Props = { close: () => void; selectBoard: (entry: Entry) => void }
const initialQuery: HistoryQuery = { filter: 'all', sort: 'newest' }
const date = new Intl.DateTimeFormat(undefined, { dateStyle: 'medium', timeStyle: 'short' })

function Publisher({ entry }: { entry: Entry }) {
  if (entry.promoted) return 'Promoted by you'
  if (entry.publisherName) return <>Promoted by <bdi>{entry.publisherName}</bdi></>
  return entry.hasPublisher ? 'Promoted by an unnamed player' : 'Ranked game'
}

export default function History({ close, selectBoard }: Props) {
  const filterId = useId()
  const sortId = useId()
  const [entries, setEntries] = useState<Entry[]>([])
  const [query, setQuery] = useState(initialQuery)
  const [next, setNext] = useState<HistoryCursor | null>(null)
  const [error, setError] = useState('')
  const [loading, setLoading] = useState(true)
  const pending = useRef<AbortController | null>(null)
  const list = useRef<HTMLUListElement>(null)
  const focusAfterPage = useRef<number | null>(null)
  const ids = useMemo(() => entries.map(entry => entry.seed), [entries])
  const previews = usePreviews(ids)

  const load = useCallback(async (options: HistoryQuery, cursor?: HistoryCursor) => {
    pending.current?.abort()
    const controller = new AbortController()
    pending.current = controller
    const { signal } = controller
    setError('')
    setLoading(true)
    try {
      const page = await leaderboard.leaderboardHistory(options, signal, cursor)
      if (signal.aborted) return
      setEntries(current => cursor ? [...current, ...page.boards] : page.boards)
      setNext(page.next)
    } catch (cause) {
      if (!signal.aborted) setError(cause instanceof Error ? cause.message : 'Couldn’t load your history.')
    } finally {
      if (!signal.aborted) setLoading(false)
    }
  }, [])
  useEffect(() => {
    void load(initialQuery)
    return () => pending.current?.abort()
  }, [load])
  useLayoutEffect(() => {
    const index = focusAfterPage.current
    if (index !== null && entries.length > index) {
      list.current?.children[index]?.querySelector('button')?.focus()
      focusAfterPage.current = null
    }
  }, [entries])
  function changeQuery(options: HistoryQuery) {
    focusAfterPage.current = null
    setQuery(options)
    setEntries([])
    setNext(null)
    void load(options)
  }
  function loadMore() {
    focusAfterPage.current = entries.length
    void load(query, next ?? undefined)
  }

  return <>
    <div className="dialog-head">
      <h1 id="dialog-title">Leaderboard history</h1>
      <button className="close-button" aria-label="Close history" onClick={close} autoFocus><Icon name="close"/></button>
    </div>
    <search className="history-filters" aria-label="Filter leaderboard history">
      <label htmlFor={filterId}>Show
        <select id={filterId} value={query.filter} onChange={e => changeQuery({ ...query, filter: e.target.value as HistoryQuery['filter'] })}>
          <option value="all">All boards</option>
          <option value="promoted">My promotions</option>
          <option value="ranked">Ranked games</option>
          <option value="unscored">Without my time</option>
        </select>
      </label>
      <label htmlFor={sortId}>Sort by
        <select id={sortId} value={query.sort} onChange={e => changeQuery({ ...query, sort: e.target.value as HistoryQuery['sort'] })}>
          <option value="newest">Newest first</option>
          <option value="oldest">Oldest first</option>
          <option value="shortest">Shortest time</option>
          <option value="longest">Longest time</option>
        </select>
      </label>
    </search>
    {!!entries.length && <ul className="history-list" ref={list} role="list">
      {entries.map(entry => <li key={entry.board}>
        <button className="puzzle-choice" onClick={() => selectBoard(entry)}>
          <Miniature puzzle={previews.get(entry.seed)}/>
          <span className="history-detail">
            <small>Board {entry.board}</small>
            <strong>{previews.get(entry.seed)?.name ?? '…'}</strong>
            <small><Publisher entry={entry}/></small>
            {entry.activity > 0 && <time dateTime={new Date(entry.activity).toISOString()}>{date.format(entry.activity)}</time>}
          </span>
          <span className="history-result">
            {entry.elapsedMs === null ? <>
              <b>No personal time</b>
              <small>{entry.total} {entry.total === 1 ? 'time' : 'times'} posted</small>
            </> : <>
              <b>{scoreTime(entry.elapsedMs)}</b>
              <small>#{entry.rank} of {entry.total}</small>
            </>}
          </span>
        </button>
      </li>)}
    </ul>}
    {loading && <p role="status">Loading history…</p>}
    {error && <p role="alert">{error}</p>}
    {!error && !loading && !entries.length && <p role="status">
      {query.filter === 'all' ? 'Play a leaderboard game or promote a board to see it here.' : 'No boards match this filter.'}
    </p>}
    {(next || error) && <button className="action history-more" disabled={loading} onClick={loadMore}>
      {error ? 'Try again' : 'Load more boards'}
    </button>}
  </>
}
