import { expect, it } from 'vitest'
import { recording, project, integrity } from '../../../packages/domain/replay'
import { assess } from '../src/priorities'

const run = recording('042', { scenario: 'nominal', scratchGB: 3 })
const deferred = recording('042', { scenario: 'peer-down', scratchGB: 3 })
const corrupt = recording('042', { scenario: 'corrupt', scratchGB: 3 })
it('forecasts from five samples, then suppresses the forecast on stale reports', () => {
  expect(assess(project(run, 3, null))).toEqual([])
  expect(assess(project(run, 8, null))[0]).toMatchObject({
    id: 'trend',
    label: 'Power risk in ~10 s',
    node: 'A',
  })
  for (let t = 13; t < 40; t++) {
    const findings = assess(project(run, t, null))
    expect(findings.map((x) => x.id)).toEqual(['contact'])
    expect(assess(project(deferred, t, null))).toEqual(findings)
    expect(assess(project(corrupt, t, null))).toEqual(findings)
  }
})
it('ranks delivery failure above standby capacity and never counts verification as a fault', async () => {
  const h = await integrity()
  expect(assess(project(corrupt, 51, h)).map((x) => x.id)).toEqual([
    'integrity',
    'reserve-A',
  ])
  expect(assess(project(run, 51, h)).at(-1)?.label).toBe('Verified in 51 s')
  expect(assess(project(run, 51, null))[0].level).toBe('Warning')
})
it('handles recovery, historical deferral and negative contact budget', () => {
  const snapshot = project(run, 40, null)
  expect(assess(project(deferred, 40, null))[0].id).toBe('deferred')
  expect(assess(project(run, 43, null))[0].label).toContain('32 MB')
  expect(assess(project(run, 46, null)).some((x) => x.id === 'contact')).toBe(
    false,
  )
  expect(
    assess({
      ...snapshot,
      contact: { ...snapshot.contact, seconds: 5, margin: -8e6 },
    })[0],
  ).toMatchObject({ id: 'window', level: 'Critical' })
  expect(
    assess({
      ...snapshot,
      contact: { ...snapshot.contact, seconds: 6, margin: 0 },
    })[0].level,
  ).toBe('Warning')
})
