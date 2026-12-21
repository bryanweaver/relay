import { copyFile, mkdir } from 'node:fs/promises'
import { join } from 'node:path'
import { defineConfig, type Plugin } from 'vite'

const base = process.env.BASE_PATH ?? '/'

// main.tsx splits the globe and dashboard so Earth can draw first. Preload
// both chunks from the HTML to avoid discovering them one round trip later.
const preloadChunks: Plugin = {
  name: 'relay-preload-chunks',
  enforce: 'post',
  transformIndexHtml: {
    order: 'post',
    handler(_, { bundle }) {
      return Object.values(bundle ?? {}).flatMap((file) => {
        const style = file.type === 'asset' && file.fileName.endsWith('.css')
        const chunk = file.type === 'chunk' && !file.isEntry
        // The cluster page loads only when someone opens it.
        if (/\bCluster-/.test(file.fileName)) return []
        if (!style && !chunk) return []
        return [
          {
            tag: 'link',
            attrs: {
              ...(style
                ? { rel: 'preload', as: 'style' }
                : { rel: 'modulepreload' }),
              crossorigin: true,
              href: base + file.fileName,
            },
            injectTo: 'head' as const,
          },
        ]
      })
    },
  },
}
// Static hosts have no route fallback. Give each shareable page a real file,
// and let the 404 page load the app for locally created runs.
const staticRoutes: Plugin = {
  name: 'relay-static-routes',
  apply: 'build',
  async writeBundle({ dir }) {
    const page = join(dir!, 'index.html')
    await mkdir(join(dir!, 'runs'), { recursive: true })
    for (const file of ['runs/042.html', 'evidence.html', '404.html'])
      await copyFile(page, join(dir!, file))
  },
}
// GATEWAY=http://127.0.0.1:8080 npm run dev edits the page against a live cluster.
const gateway = process.env.GATEWAY
const liveMarker: Plugin = {
  name: 'relay-live-marker',
  apply: () => !!gateway,
  transformIndexHtml: () => [
    { tag: 'meta', attrs: { name: 'relay-live', content: '1' } },
  ],
}
export default defineConfig({
  base,
  plugins: [preloadChunks, staticRoutes, liveMarker],
  server: gateway
    ? { proxy: { '/v1': { target: gateway, ws: true }, '/lab': gateway } }
    : undefined,
})
