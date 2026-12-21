import { it, expect } from 'vitest'
import { createAdapter } from '../../../packages/domain/replay'
it('measures repeated replay processing', () => {
  const a = createAdapter(null)
  a.load('r3-abc', 'nominal', 0)
  for (let i = 0; i < 56; i++) a.seek(i)
  const last = a.snapshot()
  const start = performance.now()
  for (let i = 0; i < 5600; i++) {
    a.seek(i % 56)
    a.hasRun('r3-abc')
  }
  console.log('replay ms', performance.now() - start)
  expect(a.snapshot()).toBe(last)
  a.load('r3-abc', 'peer-down', 55)
  expect(a.snapshot().scenario).toBe('peer-down')
  expect(a.snapshot().owner).toBe('A')
  a.load('042', 'nominal', 55)
  expect(a.snapshot().id).toBe('042')
  expect(a.snapshot().owner).toBe('B')
})
