import { useEffect, useState, useMemo } from 'react'

export function useClock(t: number, seek: (time: number) => void) {
  const [playing, setPlaying] = useState(false)
  const [speed, setSpeed] = useState(1)
  useEffect(() => {
    if (!playing || t === 55) return
    const timer = window.setTimeout(() => seek(t + 1), 1000 / speed)
    return () => window.clearTimeout(timer)
  }, [playing, t, speed, seek])
  useEffect(() => {
    const pause = () => {
      if (document.hidden) setPlaying(false)
    }
    document.addEventListener('visibilitychange', pause)
    return () => document.removeEventListener('visibilitychange', pause)
  }, [])
  return useMemo(
    () => ({ playing: playing && t < 55, setPlaying, speed, setSpeed }),
    [playing, t, speed],
  )
}
