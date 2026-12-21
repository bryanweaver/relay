import {
  useState,
  useEffect,
  useCallback,
  useSyncExternalStore,
  type MouseEvent,
} from 'react'
import { createAdapter, type integrity } from '../../../packages/domain/replay'
import type { NodeId, Scenario } from '../../../packages/contracts'
import { route, target } from './navigation'
import { useClock } from './clock'
export function useReplay(hashes: Awaited<ReturnType<typeof integrity>>) {
  const [initial] = useState(route)
  const [adapter] = useState(() => {
    const store = createAdapter(hashes)
    store.load(initial.id, initial.scenario, initial.t)
    return store
  })
  const p = useSyncExternalStore(adapter.subscribe, adapter.snapshot)
  const [view, setView] = useState(initial.view)
  const [runId, setRunId] = useState(initial.id)
  const [node, setNode] = useState<NodeId>(initial.node)
  const [shareState, setShareState] = useState('')
  const [truth, setTruth] = useState(false)
  const seek = useCallback(
    (time: number) => {
      const current = route()
      history.replaceState(
        { id: current.id },
        '',
        target(current.view, current.id, current.scenario, time, current.node),
      )
      adapter.seek(time)
    },
    [adapter],
  )
  const clock = useClock(p.t, seek)
  const { setPlaying } = clock
  useEffect(() => {
    const restore = () => {
      const next = route()
      setPlaying(false)
      setView(next.view)
      setRunId(next.id)
      setNode(next.node)
      setTruth(false)
      adapter.load(next.id, next.scenario, next.t)
    }
    window.addEventListener('popstate', restore)
    return () => window.removeEventListener('popstate', restore)
  }, [adapter, setPlaying])
  const navigate = (
    event: MouseEvent<HTMLAnchorElement> | null,
    next: string,
    id = runId,
    t = p.t,
  ) => {
    if (
      event &&
      (event.metaKey || event.ctrlKey || event.shiftKey || event.altKey)
    )
      return
    event?.preventDefault()
    history.replaceState(
      { id: runId },
      '',
      target(view, runId, p.scenario, p.t, node),
    )
    history.pushState({ id }, '', target(next, id, p.scenario, t, node))
    if (id !== runId) adapter.load(id, p.scenario, t)
    setPlaying(false)
    setRunId(id)
    setView(next)
    setTruth(false)
  }
  const scrub = useCallback(
    (t: number) => {
      setPlaying(false)
      if (t < 40) setTruth(false)
      seek(t)
    },
    [seek, setPlaying],
  )
  const select = useCallback(
    (id: NodeId) => {
      history.replaceState(
        { id: runId },
        '',
        target(view, runId, p.scenario, p.t, id),
      )
      setNode(id)
    },
    [view, runId, p.scenario, p.t],
  )
  const setScenario = useCallback(
    (scenario: Scenario) => {
      setPlaying(false)
      setTruth(false)
      history.replaceState(
        { id: runId },
        '',
        target(view, runId, scenario, p.t, route().node),
      )
      adapter.load(runId, scenario, p.t)
    },
    [adapter, runId, p.t, setPlaying, view],
  )
  async function share() {
    const url = new URL(
      target(view, runId, p.scenario, p.t, node),
      location.origin,
    )
    try {
      await navigator.clipboard.writeText(url.href)
      setShareState('Link copied')
    } catch {
      setShareState(url.href)
    }
  }
  const href = (next: string, id = runId) =>
    target(next, id, p.scenario, p.t, node)
  return {
    adapter,
    p,
    view,
    runId,
    node,
    shareState,
    truth,
    setTruth,
    seek,
    clock,
    navigate,
    scrub,
    select,
    setScenario,
    share,
    href,
  }
}
