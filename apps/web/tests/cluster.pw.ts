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

test('the cluster page fits a phone', async ({ page }) => {
  await page.setViewportSize({ width: 360, height: 780 })
  await page.goto('/?view=cluster')
  await expect(page.getByLabel('Recording time')).toBeVisible()
  expect(
    await page.evaluate(
      () => document.documentElement.scrollWidth <= innerWidth,
    ),
  ).toBe(true)
})
