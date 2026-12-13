import assert from 'node:assert/strict'

// Measure real document subscriptions across the manager's same-frame history.
export default async function navigation({ page, baseURL }) {
  const cdp = await page.context().newCDPSession(page)
  const frame = page.frameLocator('#storybook-preview-iframe')
  const shortcut = frame.getByRole('button', { name: '명령 열기' })
  const guide = frame.getByRole('button', { name: '사용 문서' })
  const dialog = frame.getByRole('dialog')
  await page.goto(baseURL + '?path=/story/command-palette--custom')
  await shortcut.waitFor()
  const { frameTree } = await cdp.send('Page.getFrameTree')
  const preview = frameTree.childFrames.find(child => child.frame.name === 'storybook-preview-iframe')
  let contextId
  cdp.on('Runtime.executionContextCreated', ({ context }) => {
    if (context.auxData?.isDefault && context.auxData.frameId === preview.frame.id) contextId = context.id
  })
  await cdp.send('Runtime.enable')
  assert(contextId)
  const { result } = await cdp.send('Runtime.evaluate', { expression: 'document', contextId })
  const { objectId } = result
  async function keyListeners() {
    const { listeners } = await cdp.send('DOMDebugger.getEventListeners', { objectId })
    return listeners.filter(event => event.type === 'keydown').length
  }

  const active = await keyListeners()
  for (let round = 0; round < 2; round++) {
    await shortcut.press('Alt+j')
    await dialog.getByRole('combobox').waitFor()
    await page.keyboard.press('Escape')
    await dialog.waitFor({ state: 'hidden' })
    assert.equal(await keyListeners(), active)
    const tree = page.getByRole('treegrid')
    const layout = tree.getByText('기본 · 원고 관리', { exact: true })
    if (!await layout.isVisible()) await tree.getByText('Application Layout', { exact: true }).click()
    await layout.click()
    await frame.locator('.pg-frame[data-component="app_layout"]').waitFor()
    await guide.press('Alt+j')
    assert.equal(await dialog.count(), 0)
    const away = await keyListeners()
    assert.equal(away, active - 1)
    await page.goBack()
    await shortcut.waitFor()
    assert.equal(await keyListeners(), active)
    console.log('  미리보기 keydown 구독', active, '→', away, '→', active)
  }
}
