import assert from 'node:assert/strict'

export default async function code({ page, baseURL, capture }) {
  await page.context().grantPermissions(['clipboard-read', 'clipboard-write'], { origin: new URL(baseURL).origin })
  await page.goto(baseURL + '?path=/story/file-preview--default&addonPanel=storybook/docs/panel')
  const controls = page.getByRole('tab', { name: /Controls/ })
  const tab = page.getByRole('tab', { name: 'Code', exact: true })
  const panel = page.getByRole('tabpanel')
  const copy = panel.getByRole('button', { name: /^Cop(y|ied!)/ })
  const title = page.getByRole('row', { name: /^title/ }).getByRole('textbox')
  const heading = page.frameLocator('#storybook-preview-iframe').locator('.pg-example h1')
  const reset = page.getByRole('button', { name: 'Reset controls' })
  let copies = 0

  // Read the first visible snippet and click once. Do not wait for a particular
  // title, preview render or clipboard value before either operation.
  async function check(expected, width, action = 'click') {
    if (action !== 'open') await tab.click()
    const first = await panel.locator('pre:visible').first().innerText()
    if (action === 'keyboard') await copy.press('Enter')
    else await copy.click()
    const text = await page.evaluate(() => navigator.clipboard.readText())
    const line = first.split('\n').find(row => row.includes('<h1>'))
    assert.equal(line?.trim(), '<h1>{' + JSON.stringify(expected) + '}</h1>')
    assert(first.includes('"maxWidth": "' + width + 'rem"'))
    assert(text.replaceAll('\r\n', '\n') === first, '첫 Code와 실제 Copy가 다릅니다.')
    assert.equal(await tab.count(), 1)
    copies++
  }

  const cdp = await page.context().newCDPSession(page)
  try {
    for (const [mode, initial, width] of [
      ['default', '여름호 표지와 부록', 48],
      ['custom', '발행 전 교정실', 62],
    ]) {
      if (mode === 'custom') await page.getByText('맞춤 · 교정용 자료실', { exact: true }).click()
      // The original direct link and subsequent navigation keep Code selected.
      await check(initial, width, 'open')
      for (let i = 1; i <= 3; i++) {
        await controls.click()
        await title.click()
        await page.keyboard.press('ControlOrMeta+a')
        for (const parts of [['ㅎ', '하', '한'], ['ㄱ', '그', '글']]) {
          for (const text of parts) {
            await cdp.send('Input.imeSetComposition', { text, selectionStart: 1, selectionEnd: 1 })
          }
          await cdp.send('Input.insertText', { text: parts.at(-1) })
        }
        const suffix = ' 연속 ' + i + ' 📗'
        await page.keyboard.insertText(suffix)
        const expected = '한글' + suffix
        await check(expected, width)
        if (i === 1) await capture('code-ime-' + mode)
        assert.equal(await heading.innerText(), expected)
        await controls.click()
        assert.equal(await title.inputValue(), expected)
      }
      await title.fill('교정')
      await page.keyboard.insertText('본')
      await page.keyboard.press('Backspace')
      await check('교정', width, 'keyboard')
      await controls.click()
      await page.getByRole('slider', { name: 'width', exact: true }).press('End')
      await check('교정', 70)
      await controls.click()
      await title.fill('초기화 전')
      await reset.press('Enter')
      await check(initial, width)
    }
  } finally {
    await cdp.detach()
  }
  console.log('  File Preview 첫 Code와 실제 Copy 일치 · 초기·전환, 연속 조합, 재편집, 폭, Reset', copies, '건')

  await page.goto(baseURL + '?path=/story/app-layout--default')
  await controls.click()
  await page.getByRole('row', { name: /^publication/ }).getByRole('textbox').fill('다시 보이는 이름')
  for (const visible of [false, true]) {
    await page.getByRole('switch', { name: 'header' }).press('Space')
    await tab.click()
    const first = await panel.locator('pre:visible').first().innerText()
    await copy.click()
    const copied = await page.evaluate(() => navigator.clipboard.readText())
    assert(first.includes('<AppLayout'))
    assert.equal(first.includes('다시 보이는 이름'), visible)
    assert.equal(copied.replaceAll('\r\n', '\n'), first)
    await controls.click()
  }
  console.log('  Application Layout 조건부 입력 숨김·복원 직후 첫 Code와 실제 Copy 일치')
}
