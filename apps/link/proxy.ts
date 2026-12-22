import { connect, createServer, type Socket } from 'node:net'
import type { LinkState } from '../../packages/contracts/cluster'

const segment = 1448
const highWater = 256 * 1024

/**
 * Delay one write the way a long TCP path would. The proxy works above TCP,
 * so a lost segment shows up as recovery time and never as missing bytes.
 */
export function delayFor(
  bytes: number,
  link: LinkState,
  random: () => number = Math.random,
) {
  const segments = Math.ceil(bytes / segment)
  const lost = random() < 1 - (1 - link.lossPct / 100) ** segments
  const roundTrip = 2 * link.latencyMs
  // Too few segments for duplicate ACKs means waiting out the full timer.
  const recovery = lost ? roundTrip + (segments < 4 ? 200 : 0) : 0
  return link.latencyMs + random() * link.jitterMs + recovery
}

/** A TCP proxy that behaves like one radio or laser path. */
export function createLink(targetUrl: string, state: () => LinkState) {
  const target = new URL(targetUrl)
  const connections = new Set<{ dead: boolean; close: () => void }>()

  function shape(from: Socket, to: Socket, connection: { dead: boolean }) {
    let free = 0 // when the transmitter finishes its current data
    let last = 0 // when the previous write arrives, to preserve order
    let queued = 0
    // Timers round to whole milliseconds, so two due together can fire out of
    // order. Whichever fires, run the queue in order up to its own step.
    const queue: (() => void)[] = []
    const at = (time: number, run: () => void) => {
      queue.push(run)
      setTimeout(() => {
        const due = queue.indexOf(run) + 1
        for (const step of queue.splice(0, due))
          if (!connection.dead && !to.destroyed) step()
      }, time - Date.now())
    }
    from.on('data', (chunk) => {
      if (connection.dead) return
      const link = state()
      free = Math.max(free, Date.now()) + (chunk.length * 8) / link.kbps
      last = Math.max(last, free + delayFor(chunk.length, link))
      queued += chunk.length
      if (queued > highWater) from.pause()
      at(last, () => {
        to.write(chunk)
        queued -= chunk.length
        if (queued <= highWater) from.resume()
      })
    })
    from.on('end', () => at(Math.max(last, Date.now()), () => to.end()))
  }

  const server = createServer({ allowHalfOpen: true }, (client) => {
    client.setNoDelay(true)
    let upstream: Socket | null = null
    const connection = {
      dead: !state().up,
      close: () => {
        connections.delete(connection)
        client.destroy()
        upstream?.destroy()
      },
    }
    connections.add(connection)
    client.on('error', connection.close)
    client.on('close', connection.close)
    // With no path the sender hears nothing at all, not even a refusal.
    if (connection.dead) return void client.resume()
    upstream = connect({
      host: target.hostname,
      port: Number(target.port || 80),
      allowHalfOpen: true,
      noDelay: true,
    })
    upstream.on('error', connection.close)
    upstream.on('close', () => {
      if (!connection.dead) connection.close()
    })
    shape(client, upstream, connection)
    shape(upstream, client, connection)
  })
  return {
    server,
    /** Cut live connections silently, or clear dead ones when contact returns. */
    changed(up: boolean) {
      for (const connection of connections)
        if (!up) connection.dead = true
        else if (connection.dead) connection.close()
    },
    close() {
      connections.forEach((connection) => connection.close())
      return new Promise((done) => server.close(done))
    },
  }
}
