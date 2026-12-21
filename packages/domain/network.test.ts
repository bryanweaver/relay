import { it, expect } from 'vitest'
import {
  visible,
  route,
  aboveMask,
  replayNetwork,
  network,
  names,
  acquisition,
} from './network'
it('rejects occluded chords and disconnected or interrupted networks', () => {
  expect(visible([7000, 0, 0], [-7000, 0, 0])).toBe(false)
  expect(visible([6800, 500, 0], [6800, -500, 0])).toBe(true)
  expect(route([[2], [], []], 0, 1)).toEqual([])
})
it('keeps every hop and ground entry physically visible throughout the pass', () => {
  expect(names).toHaveLength(10)
  for (let i = 0; i <= 55; i++) {
    const n = replayNetwork(i)
    expect(n.peer.map((j) => names[j])).toEqual([
      'AETHER-3',
      'AETHER-4',
      'AETHER-10',
      'AETHER-11',
    ])
    expect(visible(n.points[0], n.points[1])).toBe(false)
    for (const path of n.down) {
      expect(path.length).toBeGreaterThan(1)
      expect(aboveMask(n.points[path[1]])).toBe(true)
    }
    for (const path of [n.peer, ...n.down.map((p) => p.slice(1))])
      for (let j = 1; j < path.length; j++)
        expect(visible(n.points[path[j - 1]], n.points[path[j]])).toBe(true)
  }
})
it('predicts a Houston contact from an actual coverage gap', () => {
  const t = Date.UTC(2026, 11, 16, 6)
  expect(network(t).contacts).toHaveLength(0)
  const next = acquisition(t)!
  expect(next).toBeGreaterThan(t)
  expect(network(next).contacts.length).toBeGreaterThan(0)
  expect(network(next - 1000).contacts.length).toBe(0)
})
