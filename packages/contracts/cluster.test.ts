import { expect, test } from 'vitest'
import { groundView, type StoredEvent } from './cluster'

const at = (second: number) => new Date(second * 1000).toISOString()
const event = (
  cursor: number,
  kind: string,
  source: 'A' | 'B',
  observed: number,
  received: number,
  payload: Record<string, unknown>,
): StoredEvent => ({
  v: 1,
  runId: 'r',
  eventId: String(cursor),
  cursor,
  kind,
  source,
  observedAt: at(observed),
  receivedAt: at(received),
  payload,
})
const events = [
  event(1, 'edge.ack', 'A', 0, 1, { epoch: 1 }),
  event(2, 'owner.changed', 'B', 20, 48, { epoch: 2 }),
  event(3, 'tiles.committed', 'B', 21, 48, { first: 2, last: 2, owner: 'B' }),
  event(4, 'tiles.committed', 'A', 2, 49, { first: 1, last: 1, owner: 'A' }),
]
test('ground does not know about a handoff until the report arrives', () => {
  expect(groundView(events, 47_000).owner).toBe('A')
  const view = groundView(events)
  expect(view.owner).toBe('B')
  expect(view.tileOwners).toEqual(['A', 'B'])
  expect(view.heard.B).toMatchObject({ heardAt: 48_000, observedAt: 21_000 })
})
test('a late report from the previous owner does not take ownership back', () => {
  const [ack, ...rest] = events
  expect(groundView([...rest, ack])).toMatchObject({ owner: 'B', epoch: 2 })
})
