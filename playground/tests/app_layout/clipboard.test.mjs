import assert from 'node:assert/strict'

export default async function clipboard({ page, baseURL }) {
  // Only the local manager in this isolated headless Chromium context may read the copy.
  await page.context().grantPermissions(['clipboard-read', 'clipboard-write'], { origin: new URL(baseURL).origin })
  await page.goto(baseURL + '?path=/story/app-layout--custom')
  const frame = page.frameLocator('#storybook-preview-iframe')
  const controls = page.getByRole('tab', { name: /Controls/ })
  const code = page.getByRole('tab', { name: 'Code' })
  const copy = page.getByRole('tabpanel').getByRole('button', { name: /^Cop(y|ied!)/ })
  const failures = []
  let attempt = 0

  // Wait for the Canvas change only. Waiting for the snippet would mask stale copies.
  async function copyImmediately(expected) {
    await code.click()
    await copy.click()
    const text = await page.evaluate(() => navigator.clipboard.readText())
    attempt++
    if (!text.includes(expected)) failures.push({ attempt, expected, code: text.slice(0, 100) })
    await controls.click()
  }

  await frame.locator('.desk-edition').waitFor()
  await controls.click()
  await copyImmediately('panelPlacement="top"')
  for (let i = 0; i < 8; i++) {
    const placement = i % 2 ? 'top' : 'side'
    await page.getByRole('radio', { name: placement }).check()
    const selector = placement === 'top' ? '[data-panel-placement="top"]' : ':not([data-panel-placement])'
    await frame.locator('.desk-edition' + selector).waitFor()
    await copyImmediately(`panelPlacement="${placement}"`)
  }

  await page.getByRole('radio', { name: 'side' }).check()
  const slider = page.getByRole('slider', { name: 'sidebarWidth' })
  for (let i = 0; i < 8; i++) {
    const width = i % 2 ? 10 : 24
    await slider.press(i % 2 ? 'Home' : 'End')
    await page.waitForFunction(px => {
      const doc = document.querySelector('#storybook-preview-iframe').contentDocument
      return doc.querySelector('aside')?.getBoundingClientRect().width === px
    }, width * 16)
    await copyImmediately(`"--sc-app-layout-sidebar-width": "${width}rem"`)
  }
  await page.getByRole('button', { name: 'Reset controls' }).click()
  await frame.locator('.desk-edition[data-panel-placement="top"]').waitFor()
  await copyImmediately('panelPlacement="top"')
  await frame.getByRole('link', { name: '발행 예약 2' }).click()
  await frame.getByText('주말의 섬 여행').waitFor()
  await copyImmediately('useState("scheduled")')
  assert.deepEqual(failures, [], 'Code copied a previous Controls value')
  console.log('  Code → Copy · 첫 화면, 배치 8회, 폭 8회, 초기화, 메뉴 이동 일치')
}
