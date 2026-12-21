import { test, expect } from '@playwright/test'
test('startup and node selection timings', async ({ page }) => {
  await page.addInitScript(() => {
    const metrics = { ui: 0, globe: 0 }
    Object.assign(window, { metrics })
    new MutationObserver((_, observer) => {
      if (!metrics.ui && document.querySelector('.node-stack button'))
        metrics.ui = performance.now()
      if (document.querySelector('.scene-stage[data-phase=ready]')) {
        metrics.globe = performance.now()
        observer.disconnect()
      }
    }).observe(document, { attributes: true, childList: true, subtree: true })
  })
  await page.goto('/')
  await page.locator('.scene-stage[data-phase=ready]').waitFor()
  const result = await page.evaluate(async () => {
    const times: number[] = []
    const buttons =
      document.querySelectorAll<HTMLButtonElement>('.node-stack button')
    for (let i = 0; i < 30; i++) {
      await new Promise(requestAnimationFrame)
      const button = buttons[(i + 1) % 2]
      const start = performance.now()
      button.click()
      await Promise.resolve()
      if (button.getAttribute('aria-pressed') !== 'true')
        throw Error('Selection did not update')
      times.push(performance.now() - start)
    }
    return {
      ...Reflect.get(window, 'metrics'),
      selection: times.sort((a, b) => a - b)[15],
    }
  })
  console.log(result)
  expect(result.ui).toBeGreaterThan(0)
})
