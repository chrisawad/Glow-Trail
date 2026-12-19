import { useEffect, useLayoutEffect, useMemo, useState } from 'react'
import { Icon } from '../Icons'
import { cachedPuzzle, puzzleById } from '../puzzleBook'
import type { Puzzle } from '../puzzles'
import { formatTime } from '../useGame'

type PuzzleRecord = { started: boolean; best: number | null }
type Props = {
  book: string[]
  active: string
  recordFor: (id: string) => PuzzleRecord
  select: (puzzle: Puzzle) => void
  close: () => void
}

const pageSize = 16

export function Miniature({ puzzle }: { puzzle?: Puzzle }) {
  if (!puzzle) return <svg className="miniature" viewBox="0 0 1 1" aria-hidden="true"/>
  return <svg className="miniature" viewBox={'0 0 ' + puzzle.size + ' ' + puzzle.size} aria-hidden="true">
    {puzzle.checkpoints.map((cell, index) => <circle key={cell} cx={cell % puzzle.size + .5} cy={Math.floor(cell / puzzle.size) + .5} r={index === 0 ? .47 : .28} fill={index === 0 ? '#F05C86' : '#534461'}/>)}
  </svg>
}

export function usePreviews(ids: string[]) {
  const [previews, setPreviews] = useState(new Map<string, Puzzle | undefined>())

  useLayoutEffect(() => {
    const cached = new Map(ids.map(id => [id, cachedPuzzle(id)]))
    setPreviews(cached)

    // Let input and painting run between generated boards. Leaving this page
    // cancels the remaining work, even when the book itself stays open.
    const missing = ids.filter(id => !cached.get(id))
    if (!missing.length) return
    let index = 0
    function fillNext() {
      const id = missing[index++]
      const puzzle = puzzleById(id)
      setPreviews(current => new Map(current).set(id, puzzle))
      if (index < missing.length) frame = requestAnimationFrame(fillNext)
    }
    let frame = requestAnimationFrame(fillNext)
    return () => cancelAnimationFrame(frame)
  }, [ids])

  return previews
}

export default function PuzzleBook({ book, active, recordFor, select, close }: Props) {
  const [page, setPage] = useState(() => Math.floor(Math.max(0, book.indexOf(active)) / pageSize))
  const start = page * pageSize
  const ids = useMemo(() => book.slice(start, start + pageSize), [book, start])
  const previews = usePreviews(ids)
  const [records, setRecords] = useState(new Map<string, PuzzleRecord>())

  useEffect(() => {
    setRecords(new Map(ids.map(id => [id, recordFor(id)])))
  }, [ids, recordFor])

  return <>
    <div className="dialog-head"><h1 id="dialog-title">Puzzle book</h1><button aria-label="Close puzzle book" className="close-button" onClick={close} autoFocus><Icon name="close"/></button></div>
    {book.length > pageSize && <nav className="book-pages" aria-label="Puzzle book pages">
      <button className="action" disabled={page === 0} onClick={() => setPage(page - 1)}>Previous</button>
      <span aria-live="polite">Page {page + 1} of {Math.ceil(book.length / pageSize)}</span>
      <button className="action" disabled={start + pageSize >= book.length} onClick={() => setPage(page + 1)}>Next</button>
    </nav>}
    <div className="puzzle-list">{ids.map((id, i) => {
      const puzzle = previews.get(id)
      const record = records.get(id)
      const state = !record ? '\u00a0' : record.best !== null ? 'Best ' + formatTime(record.best) : record.started ? 'In progress' : 'Ready to play'
      return <button key={id} className={'puzzle-choice' + (id === active ? ' chosen' : '')} onClick={() => select(puzzleById(id))}>
        <Miniature puzzle={puzzle}/>
        <span><small>Puzzle {String(start + i + 1).padStart(2, '0')}</small><strong>{puzzle?.name ?? '\u2026'}</strong><span>{state}</span></span>
        {id === active && <span className="current-tag">Current</span>}
      </button>
    })}</div>
  </>
}
