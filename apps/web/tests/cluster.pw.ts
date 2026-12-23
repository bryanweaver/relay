import { expect, test } from '@playwright/test'

test('the cluster page replays a recording of a verified recovery', async ({
  page,
}) => {
  const problems: string[] = []
  page.on('pageerror', (error) => problems.push(error.message))
  page.on('console', (message) => {
    if (message.type() === 'error') problems.push(message.text())
  })
  await page.goto('/')
  await page.getByRole('link', { name: 'Cluster' }).click()
  await expect(
    page.getByRole('heading', { name: 'Recorded cluster test' }),
  ).toBeVisible()
  await page.getByRole('button', { name: 'Pause' }).click()
  const time = page.getByLabel('Recording time')

  // Mid-outage, ground has only its last report to go on.
  await time.fill('30000')
  await expect(page.getByText('No contact', { exact: true })).toBeVisible()
  await expect(page.getByText('Last known owner')).toBeVisible()
  await expect(page.getByText(/took ownership/)).toHaveCount(0)
  await expect(
    page.locator('.cluster-node[data-disconnected="true"] h2'),
  ).toHaveText(['Ground'])

  await time.focus()
  await page.keyboard.press('End')
  await expect(page.getByText(/SHA-256 matches/)).toBeVisible()
  await expect(page.getByText(/ODC-B took ownership/)).toBeVisible()
  await expect(page.getByText(/ODC-B restarted/)).toBeVisible()
  await expect(
    page.getByRole('img', { name: '120 of 120 tiles confirmed' }),
  ).toBeVisible()
  await expect(page.getByRole('button', { name: 'Replay' })).toBeVisible()
  await page.reload()
  await expect(
    page.getByRole('heading', { name: 'Recorded cluster test' }),
  ).toBeVisible()
  expect(problems).toEqual([])
})

test('the receipt starts wider and the sections can be resized', async ({
  page,
}) => {
  await page.goto('/?view=cluster')
  await expect(
    page.getByRole('heading', { name: 'Recorded cluster test' }),
  ).toBeVisible()
  await page.getByRole('button', { name: 'Pause' }).click()
  const time = page.getByLabel('Recording time')
  await time.focus()
  await page.keyboard.press('End')
  await expect(page.getByText(/SHA-256 matches/)).toBeVisible()

  const log = page.locator('.cluster-log')
  const receipt = page.locator('.cluster-receipt')
  const hash = page.locator('.cluster-receipt .hash')
  const splitter = page.getByRole('separator', {
    name: 'Resize events and receipt sections',
  })

  const initialLog = (await log.boundingBox())!
  const initialReceipt = (await receipt.boundingBox())!
  const hashBox = (await hash.boundingBox())!
  expect(initialReceipt.width).toBeGreaterThan(initialLog.width)
  expect(hashBox.height).toBeLessThan(26)

  await splitter.scrollIntoViewIfNeeded()
  const splitterBox = (await splitter.boundingBox())!
  const startX = splitterBox.x + splitterBox.width / 2
  const startY = splitterBox.y + splitterBox.height / 2

  await page.mouse.move(startX, startY)
  await page.mouse.down()
  await page.mouse.move(startX - 140, startY, { steps: 5 })
  await page.mouse.up()

  const narrowerLog = (await log.boundingBox())!
  const widerReceipt = (await receipt.boundingBox())!
  expect(narrowerLog.width).toBeLessThan(initialLog.width - 100)
  expect(widerReceipt.width).toBeGreaterThan(initialReceipt.width + 100)
  expect(
    await page.evaluate(
      () => document.documentElement.scrollWidth <= innerWidth,
    ),
  ).toBe(true)

  await splitter.scrollIntoViewIfNeeded()
  const movedSplitterBox = (await splitter.boundingBox())!
  const movedX = movedSplitterBox.x + movedSplitterBox.width / 2
  const movedY = movedSplitterBox.y + movedSplitterBox.height / 2
  await page.mouse.move(movedX, movedY)
  await page.mouse.down()
  await page.mouse.move(movedX + 300, movedY, { steps: 5 })
  await page.mouse.up()

  const widerLog = (await log.boundingBox())!
  const narrowerReceipt = (await receipt.boundingBox())!
  expect(widerLog.width).toBeGreaterThan(narrowerReceipt.width)

  await page.reload()
  await expect(
    page.getByRole('heading', { name: 'Recorded cluster test' }),
  ).toBeVisible()
  const reloadedLog = (await log.boundingBox())!
  const reloadedReceipt = (await receipt.boundingBox())!
  expect(reloadedLog.width).toBeGreaterThan(reloadedReceipt.width)

  const beforeKey = Number(await splitter.getAttribute('aria-valuenow'))
  await splitter.focus()
  await page.keyboard.press('ArrowLeft')
  const afterKey = Number(await splitter.getAttribute('aria-valuenow'))
  expect(afterKey).toBeLessThan(beforeKey)

  await splitter.dblclick()
  await expect(splitter).toHaveAttribute('aria-valuenow', '44')
  const resetLog = (await log.boundingBox())!
  const resetReceipt = (await receipt.boundingBox())!
  expect(resetReceipt.width).toBeGreaterThan(resetLog.width)
})

test('the cluster page fits a phone', async ({ page }) => {
  await page.setViewportSize({ width: 360, height: 780 })
  await page.goto('/?view=cluster')
  await expect(page.getByLabel('Recording time')).toBeVisible()
  await expect(page.getByRole('separator')).toBeHidden()
  expect(
    await page.evaluate(
      () => document.documentElement.scrollWidth <= innerWidth,
    ),
  ).toBe(true)
})
