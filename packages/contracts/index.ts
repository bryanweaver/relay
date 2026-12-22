export const scenarios = ['nominal', 'peer-down', 'corrupt'] as const
export type Scenario = (typeof scenarios)[number]
export type NodeId = 'A' | 'B'
export type RunSpec = { scenario: Scenario; scratchGB: number }
export const scenarioNames: Record<Scenario, string> = {
  nominal: 'Nominal handoff',
  'peer-down': 'Peer unavailable',
  corrupt: 'Corrupt delivery',
}
export function isScenario(value: unknown): value is Scenario {
  return scenarios.some((s) => s === value)
}
export function validateSpec(spec: RunSpec) {
  if (
    !isScenario(spec.scenario) ||
    !Number.isInteger(spec.scratchGB) ||
    spec.scratchGB < 1 ||
    spec.scratchGB > 5
  )
    throw Error('Enter a whole number from 1 to 5 GB.')
  if (spec.scratchGB > 4)
    throw Error('Scratch request exceeds the 4 GB available.')
}
export const clampTime = (value: number) =>
  Number.isFinite(value) ? Math.max(0, Math.min(55, Math.trunc(value))) : 8
/** Time since the run started, as T+mm:ss. */
export const stamp = (t: number) =>
  'T+' +
  [Math.floor(t / 60), t % 60].map((v) => String(v).padStart(2, '0')).join(':')
