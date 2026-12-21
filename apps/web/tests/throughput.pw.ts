import { test, expect } from '@playwright/test'
test('replay buffer uploads', async ({ page }) => {
  await page.addInitScript(() => {
    const gl = WebGL2RenderingContext.prototype
    const stats = { bytes: 0, frames: 0 }
    Object.assign(window, { stats })
    for (const name of ['bufferData', 'bufferSubData'] as const) {
      const original = gl[name]
      Reflect.set(
        gl,
        name,
        function (this: WebGL2RenderingContext, ...args: unknown[]) {
          const data = args[name === 'bufferData' ? 1 : 2] as Float32Array
          stats.bytes +=
            typeof data === 'number'
              ? data
              : Number(args[4]) * data.BYTES_PER_ELEMENT || data.byteLength
          return Reflect.apply(original, this, args)
        },
      )
    }
    const clear = gl.clear
    gl.clear = function (mask) {
      stats.frames++
      return clear.call(this, mask)
    }
  })
  await page.goto('/')
  await page.locator('.scene-stage[data-phase=ready]').waitFor()
  const result = await page.evaluate(async () => {
    const stats = Reflect.get(window, 'stats')
    const input = document.querySelector<HTMLInputElement>('.track input')!
    const set = Object.getOwnPropertyDescriptor(
      HTMLInputElement.prototype,
      'value',
    )!.set!
    const frame = () => new Promise(requestAnimationFrame)
    await frame()
    await frame()
    const start = performance.now()
    stats.bytes = stats.frames = 0
    for (let i = 1; i <= 55; i++) {
      const prev = stats.frames
      set.call(input, String(i))
      input.dispatchEvent(new Event('input', { bubbles: true }))
      while (stats.frames === prev) await frame()
    }
    return { ...stats, elapsed: performance.now() - start }
  })
  console.log(result)
  // The original 55-step replay uploaded 6,426,736 bytes in Chromium.
  expect(result.bytes).toBeGreaterThan(0)
  expect(result.bytes).toBeLessThan(640_000)
  await expect(
    page.getByRole('slider', { name: 'Simulation time' }),
  ).toHaveValue('55')
  expect(result.frames).toBeGreaterThanOrEqual(55)
})
