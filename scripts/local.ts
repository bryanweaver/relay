/** Run the whole system as local processes. No containers needed. */
import { spawn, spawnSync, type ChildProcess } from 'node:child_process'
import { existsSync, mkdtempSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join, resolve } from 'node:path'
import { parseArgs } from 'node:util'
import { isProfile, profiles } from '../packages/contracts/cluster'

const { values } = parseArgs({
  options: {
    conditions: { type: 'string', default: 'clear' },
    port: { type: 'string', default: '8080' },
    'tile-ms': { type: 'string', default: '250' },
    help: { type: 'boolean', short: 'h' },
  },
})
if (values.help || !isProfile(values.conditions)) {
  console.log(`npm run cluster -- [options]
  --conditions NAME  ${Object.keys(profiles).join(', ')}
  --port NUMBER      gateway and web page, 8080 by default
  --tile-ms NUMBER   time between tiles, 250 by default
Set DATABASE_URL to keep runs in PostgreSQL instead of memory.`)
  process.exit(values.help ? 0 : 1)
}

function build(command: string, args: string[], hint: string) {
  const result = spawnSync(command, args, { stdio: 'inherit' })
  if (result.status === 0) return
  console.error(result.error ? hint : `${command} failed.`)
  process.exit(1)
}
build(
  'cargo',
  ['build', '--release', '--manifest-path', 'services/odc/Cargo.toml'],
  'Rust is needed for the ODC nodes: https://rustup.rs. Or use Docker: npm run cluster:docker',
)
if (!existsSync('apps/web/dist/index.html'))
  // Run Vite through Node. On Windows, npm is a script that cannot be spawned.
  build(
    process.execPath,
    ['node_modules/vite/bin/vite.js', 'build', 'apps/web'],
    'Run npm ci first.',
  )

const target = process.env.CARGO_TARGET_DIR ?? 'services/odc/target'
const windows = process.platform === 'win32'
const odc = resolve(target, windows ? 'release/odc.exe' : 'release/odc')
const data = mkdtempSync(join(tmpdir(), 'relay-'))
const gateway = `http://127.0.0.1:${values.port}`
const children = new Set<ChildProcess>()
let stopping = false

function start(
  name: string,
  command: string,
  args: string[],
  env: Record<string, string>,
) {
  const child = spawn(command, args, {
    env: { ...process.env, HOST: '127.0.0.1', ...env },
    stdio: ['ignore', 'inherit', 'inherit'],
  })
  children.add(child)
  child.on('exit', (code) => {
    children.delete(child)
    if (stopping) return
    // Nodes restart as a kubelet would restart them. Their disk survives.
    if (name.startsWith('ODC')) {
      console.log(`${name} exited with ${code}. Restarting.`)
      setTimeout(() => !stopping && start(name, command, args, env), 3000)
    } else {
      console.error(`${name} exited with ${code}.`)
      stop(1)
    }
  })
}
function stop(code: number) {
  if (stopping) return
  stopping = true
  children.forEach((child) => child.kill('SIGTERM'))
  setTimeout(() => {
    children.forEach((child) => child.kill('SIGKILL'))
    try {
      rmSync(data, { recursive: true, force: true, maxRetries: 5 })
    } catch {
      console.error(`Could not remove ${data}`)
    }
    process.exit(code)
  }, 700)
}
process.on('SIGINT', () => stop(0))
process.on('SIGTERM', () => stop(0))

const node = (id: string, port: number, peer: number, ground: number) =>
  start(`ODC-${id}`, odc, [], {
    NODE_ID: id,
    PORT: String(port),
    PEER_URL: `http://127.0.0.1:${peer}`,
    GROUND_URL: `http://127.0.0.1:${ground}`,
    DATA_DIR: data,
    TILE_MS: values['tile-ms'],
    LAB: '1',
  })
const script = (name: string, file: string, env: Record<string, string>) =>
  start(name, process.execPath, ['--import', 'tsx', file], env)
script('Gateway', 'apps/gateway/main.ts', {
  PORT: values.port,
  LAB_URL: 'http://127.0.0.1:7400',
  SITE_DIR: 'apps/web/dist',
})
script('Link emulator', 'apps/link/main.ts', {
  PORT: '7400',
  GATEWAY_URL: gateway,
  PROFILE: values.conditions,
})
node('A', 9101, 7301, 7201)
node('B', 9102, 7302, 7202)

for (;;) {
  const up = await fetch(`${gateway}/lab/conditions`).catch(() => null)
  if (up?.ok) break
  await new Promise((done) => setTimeout(done, 200))
}
console.log(`\nReady: ${gateway}/?view=cluster  (Ctrl+C stops everything)\n`)
