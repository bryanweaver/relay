import { test, expect } from '@playwright/test'

test('R3/R5 ground outage does not reveal the handoff until receipt', async ({
  page,
}) => {
  await page.emulateMedia({ reducedMotion: 'reduce' })
  await page.goto('/?t=39')
  await expect(
    page.getByText('Current owner unknown', { exact: true }),
  ).toBeVisible()
  await expect(page.getByText('27 s', { exact: true }).first()).toBeVisible()
  await expect(page.getByText('Workload handed to ODC-B')).toHaveCount(0)
  const range = page.getByRole('slider', { name: 'Simulation time' })
  await page
    .getByRole('button', { name: 'Skip to next ground report' })
    .press('Enter')
  await expect(range).toHaveValue('40')
  await expect(page.getByText('Workload handed to ODC-B')).toBeVisible()
  await page.getByRole('button', { name: 'Continuity evidence' }).click()
  await expect(page.getByText('Missing tile IDs: None')).toBeVisible()
  await range.press('ArrowLeft')
  await expect(page.getByText('Workload handed to ODC-B')).toHaveCount(0)
  await page.reload()
  await expect(range).toHaveValue('39')
  await page.goto('/?t=51')
  await expect(
    page.getByRole('button', { name: 'Skip to next ground report' }),
  ).toBeDisabled()
  await expect(
    page.getByRole('button', { name: 'Play incident' }),
  ).toBeEnabled()
})
test('R1 quota rejects invalid submissions, cancels and restores a created run', async ({
  page,
}) => {
  await page.goto('/runs/042?t=21')
  await page.getByRole('button', { name: 'New run' }).click()
  await page.getByRole('button', { name: 'Cancel' }).click()
  await expect(page.getByRole('slider')).toHaveValue('21')
  await page.getByRole('button', { name: 'New run' }).click()
  const quota = page.getByRole('spinbutton', { name: 'Requested scratch (GB)' })
  for (const value of ['', '-1', '1.5', '5']) {
    await quota.fill(value)
    await page.getByRole('button', { name: 'Confirm run' }).click()
    await expect(page.getByRole('alert')).toBeVisible()
  }
  await quota.fill('4')
  await page.getByRole('button', { name: 'Confirm run' }).dblclick()
  await expect(page.getByRole('slider')).toHaveValue('0')
  await page.reload()
  await expect(page.getByText('4 GB', { exact: true })).toBeVisible()
})
test('R4 digest-gated receipt and R7 deferred handoff', async ({ page }) => {
  await page.goto('/runs/042?t=50')
  await expect(
    page.getByText('Verification pending', { exact: true }),
  ).toBeVisible()
  await expect(
    page.getByRole('button', { name: 'Download synthetic receipt' }),
  ).toHaveCount(0)
  await page.getByRole('slider').press('ArrowRight')
  const downloadPromise = page.waitForEvent('download')
  await page.getByRole('button', { name: 'Download synthetic receipt' }).click()
  expect((await downloadPromise).suggestedFilename()).toBe(
    'relay-042-receipt.json',
  )
  await page.getByLabel('Scenario').selectOption('corrupt')
  await expect(
    page.getByRole('button', { name: 'Download synthetic receipt' }),
  ).toHaveCount(0)
  await page.getByLabel('Scenario').selectOption('peer-down')
  await expect(
    page.getByText('Handoff deferred', { exact: true }),
  ).toBeVisible()
  await expect(
    page.getByRole('button', { name: 'Download synthetic receipt' }),
  ).toBeVisible()
})
test('R9 reference view is keyboard accessible with 360 px fallback layout', async ({
  page,
}) => {
  await page.emulateMedia({ reducedMotion: 'reduce' })
  await page.setViewportSize({ width: 360, height: 800 })
  await page.goto('/?t=bad&scenario=bad&node=bad')
  await expect(page.getByRole('slider')).toHaveValue('8')
  expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBe(
    360,
  )
  await page.getByRole('button', { name: 'ODC-B', exact: true }).click()
  await expect(
    page.getByRole('heading', { name: 'ODC-B', exact: true }),
  ).toBeVisible()
  await page.getByRole('button', { name: 'Play incident' }).press('Enter')
  await expect(
    page.getByRole('slider', { name: 'Simulation time' }),
  ).not.toHaveValue('8')
  await page.getByRole('button', { name: 'Pause', exact: true }).press('Enter')
})
test('R5 WebGL context loss preserves ground projection and selection', async ({
  page,
}) => {
  await page.goto('/?t=39&node=B')
  const canvas = page.locator('.webgl-layer canvas')
  await expect(canvas).toBeVisible()
  await canvas.evaluate((node) =>
    node.dispatchEvent(new Event('webglcontextlost', { cancelable: true })),
  )
  await expect(page.getByText('2D topology')).toBeVisible()
  await expect(
    page.getByRole('button', { name: 'ODC-B', exact: true }),
  ).toHaveAttribute('aria-pressed', 'true')
  await expect(
    page.getByText('Current owner unknown', { exact: true }),
  ).toBeVisible()
  await expect(page.getByText('Workload handed to ODC-B')).toHaveCount(0)
})

test('Both satellite callouts stay selectable through rotation and zoom', async ({
  page,
}) => {
  await page.setViewportSize({ width: 1280, height: 850 })
  await page.goto('/?t=39')
  const stage = page.locator('.scene-stage')
  const labels = stage.locator('.satellite-label')
  await expect(labels).toHaveCount(2)
  for (let i = 0; i < 3; i++)
    await page.getByRole('button', { name: 'Zoom in' }).click()
  const box = (await stage.boundingBox())!
  let docked = false
  for (let i = 0; i < 8; i++) {
    const x = box.x + box.width / 2,
      y = box.y + box.height / 2
    await page.mouse.move(x, y)
    await page.mouse.down()
    await page.mouse.move(x + box.height / 8, y, { steps: 5 })
    await page.mouse.up()
    await page.evaluate(
      () =>
        new Promise((resolve) =>
          requestAnimationFrame(() => requestAnimationFrame(resolve)),
        ),
    )
    for (const label of await labels.all()) {
      await label.click({ trial: true, timeout: 2500 })
      if (await label.getAttribute('data-location')) docked = true
    }
  }
  expect(docked).toBe(true)
})

test('Houston local clock and day/night globe stay independent of replay', async ({
  browser,
}) => {
  const page = await browser.newPage({
    timezoneId: 'America/Chicago',
    locale: 'en-US',
    viewport: { width: 1440, height: 900 },
  })
  await page.clock.setFixedTime(new Date('2026-06-21T18:00:00Z'))
  await page.goto('/?t=39')
  await expect(page.locator('.solar-time')).toContainText('01:00:00 PM')
  await expect(page.locator('.globe-label .gateway')).toContainText('Ground')
  const scene = page.locator('.scene')
  await scene.screenshot({ path: '/tmp/relay-day.png' })
  await page.clock.setFixedTime(new Date('2026-06-22T06:00:00Z'))
  await expect(page.locator('.solar-time')).toContainText('01:00:00 AM')
  await expect(page.getByRole('slider')).toHaveValue('39')
  await scene.screenshot({ path: '/tmp/relay-night.png' })
  await page.close()
})
test('network view distinguishes replay routes from current Houston coverage', async ({
  page,
}) => {
  await page.clock.setFixedTime(new Date('2026-12-16T06:00:00Z'))
  await page.goto('/?t=8')
  await expect(page.locator('.globe-label .gateway')).toBeVisible()
  await expect(page.locator('.scene-legend')).toContainText('3 hops')
  await page.locator('.scene').screenshot({ path: '/tmp/relay-route.png' })
  const mode = page.getByRole('button', {
    name: 'Use current orbital geometry',
  })
  await mode.click()
  await expect(page.locator('.scene-legend')).toContainText('Contact ~')
  await mode.click()
  await expect(page.locator('.scene-legend')).toContainText('Ground link')
})

test('Reset view centers Ground after changing the camera', async ({
  page,
}) => {
  await page.goto('/?t=39&node=B')
  const stage = page.locator('.scene-stage')
  const label = page.locator('.globe-label .gateway')
  await expect(label).toBeVisible()
  const offset = async () => {
    const box = (await stage.boundingBox())!
    const g = (await label.boundingBox())!
    return Math.hypot(
      g.x + g.width / 2 - box.x - box.width / 2,
      g.y + g.height / 2 - 24 - box.y - box.height / 2,
    )
  }
  await page.getByRole('button', { name: 'Fit pair' }).click()
  await expect.poll(offset).toBeGreaterThan(30)
  await page.getByRole('button', { name: 'Zoom in' }).click()
  await page.getByRole('button', { name: 'Reset view' }).click()
  await expect.poll(offset).toBeLessThan(2)
  await expect(page.getByRole('slider')).toHaveValue('39')
})
