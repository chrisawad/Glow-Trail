import { useEffect, useState } from 'react'
import { Icon } from '../Icons'
import { formatTime } from '../useGame'

// Only the clock subscribes to time. Recalculate from the monotonic start
// instead of adding a second on every tick, so delayed frames cannot drift.
export default function GameTimer({ elapsed, since }: { elapsed: number; since: number | null }) {
  const [label, setLabel] = useState(() => formatTime(elapsed))
  useEffect(() => {
    if (since === null) return
    let timeout: number
    function refresh(start: number) {
      const time = elapsed + performance.now() - start
      setLabel(formatTime(time))
      timeout = window.setTimeout(() => refresh(start), Math.ceil(1000 - time % 1000))
    }
    refresh(since)
    return () => clearTimeout(timeout)
  }, [elapsed, since])
  const value = since === null ? formatTime(elapsed) : label
  return <div className="timer">
    <span className="timer-icon"><Icon name="clock" size={24}/></span>
    <div><span className="timer-label">Time</span><strong aria-label={'Elapsed time ' + value}>{value}</strong></div>
  </div>
}
