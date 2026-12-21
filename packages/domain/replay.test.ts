import { describe, expect, it } from 'vitest'
import {
  acknowledge,
  createAdapter,
  feasibility,
  integrity,
  project,
  recording,
  continuity,
  transfer,
} from './replay'
describe('Milestone 1 reference fixture', () => {
  it('R1 validates quota and deduplicates submissions', () => {
    const a = createAdapter(null)
    for (const scratchGB of [0, 1.5, 5, NaN])
      expect(() =>
        a.createRun('invalid', { scratchGB, scenario: 'nominal' }),
      ).toThrow()
    const run = a.createRun('key', { scratchGB: 4, scenario: 'nominal' })
    expect(a.createRun('key', { scratchGB: 4, scenario: 'nominal' })).toBe(run)
    expect(() =>
      a.createRun('key', { scratchGB: 3, scenario: 'nominal' }),
    ).toThrow()
  })
  it('R2 models available capacity and unknown throughput', () => {
    expect(feasibility(40, 48e6, 8e6)).toEqual({
      seconds: 30,
      capacity: 240e6,
      margin: 192e6,
    })
    expect(feasibility(46, 32e6, 8e6)).toEqual({
      seconds: 24,
      capacity: 192e6,
      margin: 160e6,
    })
    expect(feasibility(70, 1, 8e6).capacity).toBe(0)
    expect(feasibility(69, 8e6, 8e6).margin).toBe(0)
    expect(feasibility(69, 8e6 + 1, 8e6).margin).toBe(-1)
    expect(feasibility(40, 48e6, null).capacity).toBeNull()
  })
  it('R3 withholds all orbital changes until reconnect', () => {
    const r = recording('042', { scenario: 'nominal', scratchGB: 3 })
    const stale = project(r, 39, null)
    expect([stale.age, stale.completed, stale.owner, stale.lastOwner]).toEqual([
      27,
      48,
      null,
      'A',
    ])
    expect(stale.events.some((e) => e.observed === 20)).toBe(false)
    expect(
      project(r, 40, null).events.find((e) => e.kind === 'owner.changed'),
    ).toMatchObject({ observed: 20, received: 40 })
    expect(project(r, 19, null).truth).toBeUndefined()
  })
  it('R4 resumes at acknowledged bytes and checks a real digest', async () => {
    const hashes = await integrity()
    expect(hashes?.expected).toBe(
      '1cf41dd92d21599bc98860c3132f37a300674b542d25d471d92f76d4d6daa069',
    )
    expect(acknowledge(16e6, 16e6)).toBe(16e6)
    expect(acknowledge(16e6, 8e6)).toBe(16e6)
    const r = recording('042', { scenario: 'nominal', scratchGB: 3 })
    expect(
      [42, 45, 46, 47, 50].map((t) => project(r, t, hashes).bytes),
    ).toEqual([16e6, 16e6, 16e6, 24e6, 48e6])
    expect(project(r, 50, hashes).receipt).toBeUndefined()
    expect(project(r, 51, hashes).receipt?.artifactBytes).toBe(22)
    expect(
      project(
        recording('042', { scenario: 'corrupt', scratchGB: 3 }),
        51,
        hashes,
      ).verification,
    ).toBe('failed')
    expect(project(r, 51, null).verification).toBe('unverified')
  })
  it('R5 deterministically reconstructs every time', () => {
    for (let t = 0; t <= 55; t++) {
      const spec = { scenario: 'nominal' as const, scratchGB: 3 }
      expect(project(recording('042', spec), t, null)).toEqual(
        project(recording('042', spec), t, null),
      )
    }
  })
  it('R6 checks authorized commits and rejects omissions and duplicate IDs', () => {
    const { commits, scenario } = recording('042', {
      scenario: 'nominal',
      scratchGB: 3,
    })
    expect(commits[75]).toMatchObject({ id: 76, owner: 'A', epoch: 1 })
    expect(commits[76]).toMatchObject({ id: 77, owner: 'B', epoch: 2 })
    expect(continuity(commits, scenario).valid).toBe(true)
    expect(continuity(commits.slice(1), scenario).valid).toBe(false)
    expect(continuity([...commits, commits[0]], scenario).valid).toBe(false)
    expect(
      continuity(
        commits.map((c) => (c.id === 77 ? { ...c, epoch: 1 } : c)),
        scenario,
      ).valid,
    ).toBe(false)
  })
  it('R7 keeps work on A when the peer is unavailable', async () => {
    const r = recording('042', { scenario: 'peer-down', scratchGB: 3 })
    expect(r.commits.every((c) => c.owner === 'A')).toBe(true)
    expect(
      project(r, 40, null).events.some((e) => e.kind === 'migration.deferred'),
    ).toBe(true)
    expect(project(r, 51, await integrity()).verification).toBe('verified')
  })
})

it('reports data movement only on ticks where Ground received evidence of it', () => {
  const moves = (scenario: 'nominal' | 'peer-down') => {
    const run = recording('x', { scenario, scratchGB: 3 })
    return Array.from({ length: 56 }, (_, t) =>
      transfer(project(run, t, null)),
    ).flatMap((move, t) =>
      move ? [[t, move.kind, move.from, move.observed]] : [],
    )
  }
  const downlinks = (from: string) =>
    [41, 42, 47, 48, 49, 50].map((t) => [t, 'downlink', from, t])
  expect(moves('nominal')).toEqual([
    [40, 'checkpoint', 'A', 19],
    ...downlinks('B'),
  ])
  expect(moves('peer-down')).toEqual(downlinks('A'))
})
