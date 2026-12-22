import { test, expect } from '@playwright/test'
test('measure loading and idle frames', async ({ page }, info) => {
  await page.setViewportSize({ width: 1280, height: 684 })
  // Prevent the intentional minute-boundary daylight refresh during the idle check.
  await page.addInitScript(() => {
    const base = Date.UTC(2026, 11, 18, 18, 0, 5)
    Date.now = () => base + Math.floor(performance.now())
  })
  await page.addInitScript(() => {
    const state = { draws: 0, shifts: 0, started: 0 }
    Object.assign(window, { metrics: state })
    new PerformanceObserver((entries) => {
      for (const e of entries.getEntries())
        state.shifts += (e as PerformanceEntry & { value: number }).value
    }).observe({ type: 'layout-shift', buffered: true })
    const gl = WebGL2RenderingContext.prototype
    const draw = gl.drawElements
    gl.drawElements = function (...args) {
      if (!state.started) state.started = performance.now()
      state.draws++
      return draw.apply(this, args)
    }
  })
  await page.goto('/?t=8', { waitUntil: 'domcontentloaded' })
  const get = () =>
    page.evaluate(() => ({
      ...Reflect.get(window, 'metrics'),
      at: performance.now(),
    }))
  await expect(page.locator('.globe-label .gateway')).toBeVisible()
  // The one-time swap to detailed maps is the last startup frame.
  await page.locator('.scene-stage[data-phase=ready][data-detail]').waitFor()
  await page.waitForTimeout(350)
  const before = await get()
  await page.waitForTimeout(2200)
  const after = await get()
  console.log('render stats', before, after)
  expect(before.draws).toBeGreaterThan(0)
  expect(after.draws).toBe(before.draws)
  expect(after.shifts).toBeLessThan(0.01)
  await page.screenshot({ path: info.outputPath('overview.png') })
})

test('slow maps never replace the loading Earth with a blank canvas or a diagram', async ({
  page,
}, info) => {
  await page.setViewportSize({ width: 1280, height: 684 })
  const shaderErrors: string[] = []
  page.on('console', (message) => {
    if (
      /shader error|validate_status false|program not valid/i.test(
        message.text(),
      )
    )
      shaderErrors.push(message.text())
  })
  let resume!: () => void
  const waiting = new Promise<void>((resolve) => {
    resume = resolve
  })
  await page.route(/\/earth(-data)?\.(webp|avif)$/, async (route) => {
    await waiting
    await route.continue()
  })
  let releaseRenderer!: () => void
  const renderer = new Promise<void>((resolve) => {
    releaseRenderer = resolve
  })
  await page.route('**/Globe-*.js', async (route) => {
    await renderer
    await route.continue()
  })
  await page.goto('/?t=8', { waitUntil: 'domcontentloaded' })
  const stage = page.locator('.scene-stage')
  const preview = stage.locator('.startup-earth')
  try {
    await expect(preview).toHaveAttribute('data-painted', 'yes')

    await expect(stage.locator('.startup-orbits circle')).toHaveCount(10)
    await expect(stage.locator('.startup-orbits path').first()).toBeVisible()
    await expect(stage.locator('.diagram')).toHaveCount(0)
    const globe = await preview.boundingBox()
    const bounds = await stage.boundingBox()
    expect(Math.abs(globe!.width - globe!.height)).toBeLessThan(1)
    expect(
      Math.abs(globe!.x + globe!.width / 2 - bounds!.x - bounds!.width / 2),
    ).toBeLessThan(1)
    const nodeB = stage.getByRole('button', { name: 'ODC-B', exact: true })
    await expect(
      stage.getByRole('button', { name: 'ODC-A', exact: true }),
    ).toBeVisible()
    await expect(stage.locator('.gateway')).toBeVisible()

    const original = await nodeB.elementHandle()
    const before = await nodeB.boundingBox()
    await stage.screenshot({ path: info.outputPath('loading.png') })
    releaseRenderer()
    await expect(stage).toHaveAttribute('data-phase', 'ready')
    expect(await nodeB.evaluate((el, prev) => el === prev, original)).toBe(true)
    const after = await nodeB.boundingBox()
    expect(Math.hypot(after!.x - before!.x, after!.y - before!.y)).toBeLessThan(
      1,
    )
    await page.getByRole('button', { name: 'Zoom in' }).click()
    await page.getByRole('button', { name: 'Zoom out' }).click()
  } finally {
    releaseRenderer()
    resume()
  }
  await expect(stage).toHaveAttribute('data-phase', 'ready')
  await expect(preview).toHaveCount(0)
  const ground = stage.locator('.gateway')
  const start = await ground.boundingBox()
  await stage.screenshot({ path: info.outputPath('ready.png') })
  await page.waitForTimeout(500)
  expect(shaderErrors).toEqual([])
  expect(await ground.boundingBox()).toEqual(start)
})

test('wheel zoom and panel expansion preserve the active globe', async ({
  page,
}) => {
  await page.goto('/?t=8')
  const stage = page.locator('.scene-stage[data-phase=ready]')
  await stage.waitFor()
  const canvas = stage.locator('canvas')
  const original = await canvas.elementHandle()
  const distance = () =>
    stage.evaluate((el) => {
      const stage = el.getBoundingClientRect()
      const g = el.querySelector('.gateway')!.getBoundingClientRect()
      return (
        Math.abs(g.x + g.width / 2 - stage.x - stage.width / 2) / stage.height
      )
    })
  const initial = await distance()
  await stage.hover()
  await page.mouse.wheel(0, -110)
  await expect.poll(distance).toBeGreaterThan(initial + 0.005)
  const zoomed = await distance()
  const width = (await stage.boundingBox())!.width
  await page.getByRole('button', { name: 'Expand Orbital network' }).click()
  await expect
    .poll(() => stage.evaluate((el) => el.clientWidth))
    .toBeGreaterThan(width)
  await expect.poll(distance).toBeCloseTo(zoomed, 2)
  await page.keyboard.press('Escape')
  await expect
    .poll(async () => (await stage.boundingBox())!.width)
    .toBeCloseTo(width, 0)
  expect(await canvas.evaluate((el, old) => el === old, original)).toBe(true)
  await stage.hover()
  await page.mouse.wheel(0, 110)
  await expect.poll(distance).toBeCloseTo(initial, 2)
})

test('node focus stays in context and slides open the selected telemetry', async ({
  page,
}, info) => {
  await page.addInitScript(() => {
    const gl = WebGL2RenderingContext.prototype
    const clear = gl.clear
    const frames = { count: 0 }
    Object.assign(window, { framesRendered: frames })
    gl.clear = function (mask) {
      frames.count++
      return clear.call(this, mask)
    }
  })
  await page.clock.setFixedTime(new Date('2026-12-18T18:00:05Z'))
  await page.goto('/?t=39')
  const stage = page.locator('.scene-stage[data-phase=ready]')
  await stage.waitFor()
  const canvas = await stage.locator('canvas').elementHandle()
  await stage.getByRole('button', { name: 'ODC-B', exact: true }).click()
  const peek = page.getByRole('complementary', { name: 'Selected node' })
  await expect(peek).toContainText('Last known')
  await expect(page.locator('.module:visible')).toHaveCount(5)
  await expect
    .poll(() =>
      stage.evaluate((el) => {
        const b = el.getBoundingClientRect(),
          m = el.querySelectorAll('.orbit-hit')[1].getBoundingClientRect()
        const x = (m.x + m.width / 2 - b.x) / b.width,
          y = (m.y + m.height / 2 - b.y) / b.height
        // Foreground left, leaving the route room to recede to the right.
        return x > 0.12 && x < 0.45 && y > 0.3 && y < 0.7
      }),
    )
    .toBe(true)
  // Every relay on the route is named in the chase view.
  await expect(stage.locator('.hop-label[data-location=""]')).toHaveText([
    'R4',
    'R10',
  ])
  await expect(peek).toContainText('km/s')
  await page.waitForTimeout(1500)
  const frameCount = () =>
    page.evaluate(() => Reflect.get(window, 'framesRendered').count)
  const settled = await frameCount()
  expect(settled).toBeGreaterThan(1)
  await stage.screenshot({ path: info.outputPath('focused.png') })
  await peek.getByRole('button', { name: 'Details' }).click()
  const drawer = page.getByRole('dialog', { name: 'ODC-B details' })
  await expect(drawer.locator('.inspector h3')).toHaveText('ODC-B')
  await expect(drawer).toContainText('Stale')
  await drawer.screenshot({ path: info.outputPath('drawer.png') })
  expect(await frameCount()).toBe(settled)
  await page.keyboard.press('Escape')
  await expect(drawer).not.toBeVisible()
  expect(
    await stage.locator('canvas').evaluate((el, old) => el === old, canvas),
  ).toBe(true)
  await expect(
    page.getByRole('slider', { name: 'Simulation time' }),
  ).toHaveValue('39')
})

test('riding to the other ODC and dismissing returns to the same orbit view', async ({
  page,
}) => {
  await page.goto('/?t=8')
  const stage = page.locator('.scene-stage[data-phase=ready]')
  await stage.waitFor()
  const layer = stage.locator('.globe-label')
  const gateway = () =>
    stage.locator('.gateway').evaluate((el) => {
      const g = el.getBoundingClientRect(),
        s = el.closest('.scene-stage')!.getBoundingClientRect()
      return [Math.round(g.x - s.x), Math.round(g.y - s.y)]
    })
  await stage.hover()
  await page.mouse.wheel(0, -60)
  await page.waitForTimeout(150)
  const before = await gateway()
  await stage.getByRole('button', { name: 'ODC-A', exact: true }).click()
  await expect(layer).toHaveAttribute('data-view', 'focus')
  const peek = page.getByRole('complementary', { name: 'Selected node' })
  await peek.getByRole('button', { name: 'ODC-B' }).click()
  await expect(peek.locator('strong')).toHaveText('ODC-B')
  await expect(
    stage.getByRole('button', { name: 'ODC-B', exact: true }),
  ).toHaveAttribute('data-location', '')
  await peek.getByRole('button', { name: 'Dismiss node summary' }).click()
  await expect(peek).toHaveCount(0)
  await expect(layer).toHaveAttribute('data-view', 'orbit')
  await expect.poll(gateway).toEqual(before)
})

test('Earth is on screen before the 3D engine or detailed maps', async ({
  page,
}) => {
  await page.route('**/Globe-*.js', () => {})
  await page.route(/\/earth(-data)?\.(webp|avif)$/, () => {})
  await page.goto('/', { waitUntil: 'commit' })
  await expect(page.locator('.startup-earth[data-painted]')).toBeVisible()
  // Sample the drawn planet rather than trusting the attribute.
  const lit = await page.locator('.startup-earth canvas').evaluate((el) => {
    const source = el as HTMLCanvasElement
    const copy = document.createElement('canvas')
    copy.width = copy.height = 16
    const ctx = copy.getContext('2d')!
    ctx.drawImage(source, 0, 0, 16, 16)
    return [...ctx.getImageData(8, 8, 1, 1).data]
  })
  expect(lit[3]).toBe(255)
  expect(lit[2]).toBeGreaterThan(8)
})

test('dots move only while recorded data moves', async ({ page }) => {
  await page.clock.setFixedTime(new Date('2026-12-18T18:00:05Z'))
  await page.addInitScript(() => {
    const gl = WebGL2RenderingContext.prototype
    const clear = gl.clear
    Object.assign(window, { frameTotal: 0 })
    gl.clear = function (mask) {
      Reflect.set(window, 'frameTotal', Reflect.get(window, 'frameTotal') + 1)
      return clear.call(this, mask)
    }
  })
  await page.goto('/?t=39')
  await page.locator('.scene-stage[data-phase=ready][data-detail]').waitFor()
  await page.waitForTimeout(300)
  const total = () => page.evaluate(() => Reflect.get(window, 'frameTotal'))
  const flow = page.locator('.scene-flow')
  await expect(flow).toHaveCount(0)
  const range = page.getByRole('slider', { name: 'Simulation time' })
  const step = async () => {
    const before = await total()
    await range.press('ArrowRight')
    await page.waitForTimeout(1300)
    return (await total()) - before
  }
  expect(await step()).toBeGreaterThan(4)
  await expect(flow).toContainText('Checkpoint to ODC-B · occurred T+00:19')
  expect(await step()).toBeGreaterThan(4)
  await expect(flow).toContainText('Downlink · 8 / 48 MB')
  // The first hop, then the whole route once delivered.
  const route = page.locator('.flow-route li')
  await expect(route).toHaveText([
    'ODC-B',
    'R10',
    'R4',
    'ODC-A',
    'R6',
    'Ground',
  ])
  await expect(route.nth(5)).toHaveAttribute('data-data', 'here', {
    timeout: 8000,
  })
  await expect(page.locator('.flow-route li[data-data=passed]')).toHaveCount(5)
  await step()
  // Contact drops: the scene updates once and nothing keeps moving.
  expect(await step()).toBeLessThan(4)
  await expect(flow).toHaveText('Downlink paused · 16 / 48 MB')
})

test('a relay opens from the globe and leads to the craft it can see', async ({
  page,
}, info) => {
  await page.goto('/?t=8')
  const stage = page.locator('.scene-stage[data-phase=ready]')
  await stage.waitFor()
  const layer = stage.locator('.globe-label')
  await stage.getByRole('button', { name: 'Inspect relay R4' }).click()
  await expect(layer).toHaveAttribute('data-view', 'focus')
  const peek = page.getByRole('complementary', { name: 'Selected node' })
  await expect(peek).toContainText('Relay · AETHER-4')
  await expect(peek).toContainText('On route, idle')
  await expect(peek).toContainText('km/s')
  await expect(peek.getByRole('button', { name: 'Details' })).toHaveCount(0)
  await page.waitForTimeout(1500)
  await stage.screenshot({ path: info.outputPath('relay.png') })

  // The card follows the data, and claims nothing during the outage.
  const range = page.getByRole('slider', { name: 'Simulation time' })
  await range.fill('42')
  await expect(peek).toContainText('Downlink')
  await range.fill('30')
  await expect(peek).toContainText('Unknown')

  await peek.getByRole('button', { name: 'R10' }).click()
  await expect(peek.locator('strong')).toHaveText('R10')
  await page.locator('.node-stack button').first().click()
  await expect(peek.locator('strong')).toHaveText('ODC-A')
  await peek.getByRole('button', { name: 'Dismiss node summary' }).click()
  await expect(layer).toHaveAttribute('data-view', 'orbit')
})
