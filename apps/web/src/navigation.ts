import {
  clampTime,
  isScenario,
  type NodeId,
  type Scenario,
} from '../../../packages/contracts'

// The site may live below a path, as on GitHub Pages. Routes exclude that base.
const base = import.meta.env.BASE_URL.replace(/\/$/, '')
const pathname = (view: string, id: string) =>
  base +
  (view === 'workload' || id !== '042'
    ? '/runs/' + id
    : view === 'evidence'
      ? '/evidence'
      : '/')
export function route() {
  const query = new URLSearchParams(location.search)
  const scenario = query.get('scenario')
  const queryView = query.get('view')
  const path =
    location.pathname.slice(base.length).replace(/(.)\/$/, '$1') || '/'
  const raw = query.get('t')
  return {
    view:
      queryView === 'analysis' ||
      queryView === 'cluster' ||
      queryView === 'fleet' ||
      queryView === 'operations' ||
      queryView === 'workload' ||
      queryView === 'evidence'
        ? queryView
        : path.startsWith('/runs/')
          ? 'workload'
          : path === '/evidence'
            ? 'evidence'
            : 'operations',
    id: path.startsWith('/runs/')
      ? path.slice(6)
      : ((history.state?.id as string | undefined) ?? '042'),
    scenario: isScenario(scenario) ? scenario : ('nominal' as Scenario),
    t: raw !== null && /^-?\d+$/.test(raw) ? clampTime(Number(raw)) : 8,
    node: query.get('node') === 'B' ? ('B' as const) : ('A' as const),
  }
}
export function target(
  view: string,
  id: string,
  scenario: Scenario,
  t: number,
  node: NodeId,
) {
  return (
    pathname(view, id) +
    '?' +
    new URLSearchParams({ scenario, t: String(t), view, node })
  )
}
