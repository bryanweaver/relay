import { test, expect } from '@playwright/test'
test('desktop dashboard fits supported viewports and preserves replay when inspecting', async ({
  page,
}, info) => {
  await page.goto('/?t=40')
  await expect(page.locator('.globe-label .gateway')).toBeVisible()
  for (const [width, height] of [
    [1280, 684],
    [1024, 640],
    [960, 540],
    [1440, 900],
    [1366, 768],
    [1920, 1080],
    [360, 800],
  ]) {
    await page.setViewportSize({ width, height })
    await page.waitForTimeout(250)
    await page.screenshot({
      path: info.outputPath('ops-' + width + '.png'),
      fullPage: true,
    })
    const dims = await page.evaluate(() => [
      document.documentElement.scrollWidth,
      document.documentElement.scrollHeight,
      ...Array.from(document.querySelectorAll('.module:not(.slot4)')).map(
        (el) => el.scrollHeight - el.clientHeight,
      ),
    ])
    console.log(width, dims)
    expect.soft(dims[0]).toBe(width)
    if (width >= 960) {
      expect.soft(dims[1]).toBe(height)
      expect.soft(Math.max(...dims.slice(2))).toBeLessThan(3)
    }
  }
  await page.setViewportSize({ width: 1366, height: 768 })
  for (const name of [
    'Compute',
    'Orbital network',
    'Connectivity',
    'Workload',
    'Events',
  ]) {
    await page
      .getByRole('button', { name: 'Expand ' + name, exact: true })
      .click()
    await expect(page.locator('.module:visible')).toHaveCount(1)
    await page.keyboard.press('Escape')
    await expect(page.locator('.module:visible')).toHaveCount(5)
    await expect(page.getByRole('slider')).toHaveValue('40')
  }
})
test('compact panels fit at every phase of the incident, even in wide fonts', async ({
  page,
}) => {
  await page.goto('/?t=8')
  const range = page.getByRole('slider', { name: 'Simulation time' })
  for (const wide of [false, true]) {
    // Verdana and DejaVu share metrics, so this covers Linux and Windows.
    if (wide)
      await page.addStyleTag({
        content:
          ':root { font-family: Verdana, "DejaVu Sans" !important; --mono: Menlo, "DejaVu Sans Mono" !important }',
      })
    for (const [width, height] of [
      [960, 540],
      [1024, 640],
      [1280, 684],
    ]) {
      await page.setViewportSize({ width, height })
      for (const t of [8, 30, 40, 44, 51]) {
        await range.fill(String(t))
        await expect(range).toHaveValue(String(t))
        const overflow = await page.evaluate(() =>
          Array.from(document.querySelectorAll('.module:not(.slot4)')).flatMap(
            (el) => [
              el.scrollHeight - el.clientHeight,
              el.scrollWidth - el.clientWidth,
            ],
          ),
        )
        expect
          .soft(Math.max(...overflow), `${width}×${height} T+${t} wide=${wide}`)
          .toBeLessThan(3)
      }
    }
  }
})
test('dashboard shortcuts, search, preferences and presentation', async ({
  page,
}) => {
  await page.goto('/?t=40')
  await page.getByRole('button', { name: 'Display settings' }).click()
  await page.getByRole('button', { name: 'Swap side panels' }).click()
  await page.reload()
  await expect(page.locator('.console')).toHaveClass(/flipped/)
  await page.keyboard.press('5')
  await page.getByRole('searchbox').fill('checkpoint staged')
  await expect(page.locator('.event-list details')).toHaveCount(1)
  await page.keyboard.press('Escape')
  await page.getByRole('button', { name: 'Display settings' }).click()
  await page.getByRole('button', { name: 'Presentation mode' }).click()
  await expect(
    page.getByRole('button', { name: 'Exit presentation' }),
  ).toBeVisible()
  await page.getByRole('button', { name: 'Exit presentation' }).click()
  await expect(page.locator('.module:visible')).toHaveCount(5)
  await page.getByRole('button', { name: 'Expand Compute' }).click()
  await expect(
    page.getByRole('heading', { name: 'Node inspector' }),
  ).toBeVisible()
  await page.getByRole('link', { name: 'Cluster' }).click()
  await page.getByRole('link', { name: 'Operations' }).click()
  await expect(page.locator('.module:visible')).toHaveCount(5)
})

test('instruments hold during an outage and reconcile on receipt', async ({
  page,
}, info) => {
  await page.emulateMedia({ reducedMotion: 'reduce' })
  await page.setViewportSize({ width: 1280, height: 684 })
  await page.goto('/?t=39')
  const power = page.locator('.node-stack .gauge b').nth(1)
  const route = page.locator('.relay-path')
  await expect(power).toHaveText('31%')
  await expect(page.locator('.slot0 h2')).toContainText('Last known')
  await expect(route).toHaveAccessibleName(/Predicted peer route/)
  await expect(page.locator('.node-lamp[data-mode="active"]')).toHaveCount(0)
  await page.getByRole('slider').press('ArrowRight')
  await expect(power).toHaveText('12%')
  await expect(page.locator('.slot0 h2')).not.toContainText('Last known')
  await expect(route).toHaveAccessibleName(
    'Available peer route AETHER-3 to AETHER-4 to AETHER-10 to AETHER-11',
  )
  const nodeB = page.locator('.node-stack button').last()
  await nodeB.click()
  await expect(nodeB).toHaveAttribute('aria-pressed', 'true')
  await page.getByRole('button', { name: 'Expand Connectivity' }).click()
  await expect(page.locator('.link-details li')).toHaveCount(4)
  await page.keyboard.press('Escape')
  await page.getByRole('slider').press('ArrowLeft')
  await expect(route).toHaveAttribute('data-confirmed', 'false')
  await page.screenshot({ path: info.outputPath('held.png') })
  for (const height of [616, 685, 731, 801]) {
    await page.setViewportSize({ width: 1120, height })
    const overflow = await page
      .locator('.slot0,.slot2,.slot3')
      .evaluateAll((els) => els.map((el) => el.scrollHeight - el.clientHeight))
    expect.soft(overflow, String(height)).toEqual([0, 0, 0])
  }
})

test('operator instruments expose history only after receipt', async ({
  page,
}, info) => {
  await page.setViewportSize({ width: 1280, height: 684 })
  await page.goto('/?t=39')
  await page.getByRole('button', { name: /Stale · inspect/ }).click()
  await expect(page.locator('.link-details')).toContainText(
    'peer status unknown',
  )
  await expect(page.locator('.link-details')).not.toContainText('48 MB')
  await page.keyboard.press('Escape')
  await page.getByRole('button', { name: 'Expand Compute' }).click()
  await expect(page.locator('.telemetry-strip')).toContainText('Missing')
  const cursor = page.getByRole('slider', { name: 'Inspect telemetry sample' })
  await cursor.press('Home')
  await expect(page.locator('.telemetry-strip')).toContainText('55%')
  await expect(
    page.getByRole('slider', { name: 'Simulation time' }),
  ).toHaveValue('39')
  await page.getByRole('button', { name: 'Follow replay' }).click()
  await page
    .getByRole('slider', { name: 'Simulation time' })
    .press('ArrowRight')
  await expect(page.locator('.telemetry-strip')).toContainText('-8 pp')
  await page.screenshot({ path: info.outputPath('compute.png') })
  await page.keyboard.press('Escape')
  await page.getByRole('button', { name: /48 MB left/ }).click()
  await page.locator('.link-details li button').nth(1).click()
  await expect(page.locator('.node-probe b')).toHaveText('AETHER-4')
  await expect(page.locator('.link-details')).toContainText('24 s')
  const panel = page.locator('.maximized')
  expect(await panel.evaluate((el) => el.scrollWidth - el.clientWidth)).toBe(0)
  await page.screenshot({ path: info.outputPath('circuit.png') })
  await page.setViewportSize({ width: 360, height: 800 })
  expect(
    await page
      .locator('.maximized')
      .evaluate((el) => el.scrollWidth - el.clientWidth),
  ).toBe(0)
  await page.goto('/?t=51&scenario=corrupt')
  await page.getByRole('button', { name: /Block release/ }).click()
  await expect(page.locator('.slot3')).toBeVisible()
})

test('attention ranks evidence and opens the affected node without changing time', async ({
  page,
}, info) => {
  await page.setViewportSize({ width: 1280, height: 684 })
  await page.goto('/?t=8&node=B')
  const trigger = page.getByRole('button', { name: /Operator attention/ })
  const list = page.locator('#operator-attention')
  await trigger.click()
  await expect(list).toContainText('around T+00:18')
  await list.getByRole('button', { name: 'Inspect Compute' }).click()
  await expect(page.locator('.maximized .inspector h3')).toHaveText('ODC-A')
  await expect(
    page.getByRole('slider', { name: 'Simulation time' }),
  ).toHaveValue('8')
  await trigger.click()
  await page.keyboard.press('Escape')
  await expect(list).toBeHidden()
  await expect(page.locator('.maximized')).toHaveCount(1)
  await page.goto('/?t=51&scenario=corrupt')
  await trigger.click()
  await expect(list.locator('article').first()).toHaveAttribute(
    'data-level',
    'Critical',
  )
  await expect(list.locator('article')).toHaveCount(2)
  await page.screenshot({ path: info.outputPath('attention.png') })
  await page.setViewportSize({ width: 360, height: 800 })
  await expect(list).toBeInViewport()
  expect(await list.evaluate((el) => el.scrollWidth - el.clientWidth)).toBe(0)
})

test('links to retired pages open the matching panel at the same time', async ({
  page,
}) => {
  await page.goto('/?view=fleet&t=40&node=B')
  await expect(page.getByRole('navigation').getByRole('link')).toHaveText([
    'Operations',
    'Cluster',
  ])
  await expect(
    page.getByRole('heading', { name: 'Node inspector' }),
  ).toBeVisible()
  await page.getByRole('button', { name: 'Focus node' }).click()
  await expect(
    page.getByRole('button', { name: 'Restore Orbital network' }),
  ).toBeVisible()
  await page.getByRole('button', { name: 'About this simulation' }).click()
  await expect(
    page.getByRole('dialog').getByText('Simulation evidence'),
  ).toBeVisible()
  await page.keyboard.press('Escape')
  await expect(
    page.getByRole('button', { name: 'Restore Orbital network' }),
  ).toBeVisible()
  await page.goto('/runs/042?view=workload&t=40')
  await expect(
    page.getByRole('heading', { name: 'Artifact delivery' }),
  ).toBeVisible()
  await page.getByRole('link', { name: 'Operations' }).click()
  await expect(page.locator('.module:visible')).toHaveCount(5)
  await page.goto('/?view=analysis&t=40')
  await page.getByRole('searchbox').fill('checkpoint staged')
  await expect(page.locator('.event-list details')).toHaveCount(1)
  await expect(page.getByRole('slider')).toHaveValue('40')
})

test('ground contact loss and problematic events shift visual state cleanly', async ({
  page,
}) => {
  await page.goto('/?t=8')
  const consoleEl = page.locator('.console')
  const gateway = page.locator('.globe-label .gateway')
  const range = page.getByRole('slider', { name: 'Simulation time' })
  await expect(consoleEl).toHaveAttribute('data-ground', 'online')
  await expect(gateway).toHaveAttribute('data-online', 'true')
  await expect(page.locator('.scene-outage')).toHaveCount(0)

  await range.fill('30')
  await expect(consoleEl).toHaveAttribute('data-ground', 'offline')
  await expect(gateway).toHaveAttribute('data-online', 'false')
  await expect(gateway).toHaveCSS('color', 'rgb(255, 137, 144)')
  await expect(
    page.locator('.satellite-label[data-disconnected="true"]'),
  ).toHaveCount(0)
  await expect(page.locator('.slot2 .readouts b.danger')).toHaveText('Offline')
  await expect(page.locator('.scene-outage')).toContainText(
    'Ground contact lost',
  )
  await expect(page.locator('.strip')).toHaveCSS(
    'background-color',
    'rgba(0, 0, 0, 0)',
  )
  await expect(
    page.locator('.event-list details', { hasText: 'Ground contact lost' }),
  ).toHaveAttribute('data-tone', 'danger')

  await range.fill('40')
  await expect(consoleEl).toHaveAttribute('data-ground', 'online')
  await expect(gateway).toHaveAttribute('data-online', 'true')
  await expect(page.locator('.scene-outage')).toHaveCount(0)
  await expect(
    page.locator('.event-list details', { hasText: 'Power policy triggered' }),
  ).toHaveAttribute('data-tone', 'warning')
  await expect(
    page.locator('.event-list details', { hasText: 'Ground contact restored' }),
  ).toHaveAttribute('data-tone', 'ok')

  await page.goto('/?t=51&scenario=corrupt')
  await expect(
    page.locator('.event-list details', { hasText: 'Integrity check failed' }),
  ).toHaveAttribute('data-tone', 'danger')
})
