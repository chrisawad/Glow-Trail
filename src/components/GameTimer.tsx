import { useEffect, useState } from 'react'
import { Icon } from '../Icons'
import { formatTime } from '../useGame'

// Standard pauses with the game. Ranked time includes background time and reloads.
export default function GameTimer({ elapsed, since, rankedStart, forfeited }: {
  elapsed: number; since: number | null; rankedStart?: number; forfeited?: boolean
}) {
  const [label, setLabel] = useState(() => formatTime(elapsed))
  useEffect(() => {
    if (since === null && !rankedStart) return
    let timeout: number
    function refresh(start: number) {
      const time = rankedStart ? Math.max(0, Date.now() - rankedStart) : elapsed + performance.now() - start
      setLabel(formatTime(time))
      timeout = window.setTimeout(() => refresh(start), Math.ceil(1000 - time % 1000))
    }
    refresh(since ?? 0)
    return () => clearTimeout(timeout)
  }, [elapsed, since, rankedStart])
  const value = since === null && !rankedStart ? formatTime(elapsed) : label
  return <div className="timer">
    <span className="timer-icon"><Icon name="clock" size={24}/></span>
    <div><span className="timer-label">{rankedStart && !forfeited ? 'Ranked time' : 'Time'}</span><strong aria-label={'Elapsed time ' + value}>{value}</strong></div>
  </div>
}
