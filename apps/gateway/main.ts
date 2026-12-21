import { createGateway } from './server'
import { MemoryStore, PostgresStore } from './store'

const env = process.env
const store = env.DATABASE_URL
  ? await PostgresStore.connect(env.DATABASE_URL)
  : new MemoryStore()
const gateway = createGateway({
  store,
  uplink: env.UPLINK_URL ?? 'http://127.0.0.1:7203',
  lab: env.LAB_URL,
  site: env.SITE_DIR,
})
await gateway.resume()
const port = Number(env.PORT ?? 8080)
gateway.server.listen(port, env.HOST ?? '0.0.0.0', () =>
  console.log(`Gateway listening on ${port}, ${store.constructor.name}`),
)
for (const signal of ['SIGTERM', 'SIGINT'] as const)
  process.once(signal, () => void gateway.close().then(() => process.exit(0)))
