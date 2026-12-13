import assert from 'node:assert/strict'

export default async function textControls({ page, baseURL, capture }) {
  await page.context().grantPermissions(['clipboard-read', 'clipboard-write'], { origin: new URL(baseURL).origin })
  await page.goto(baseURL + '?path=/story/app-layout--default')
  const frame = page.frameLocator('#storybook-preview-iframe')
  const controls = page.getByRole('tab', { name: /Controls/ })
  const reset = page.getByRole('button', { name: 'Reset controls' })
  const field = page.getByRole('row', { name: /^publication/ }).getByRole('textbox')
  const initial = '여백 매거진'

  async function checkDisplay(value) {
    await frame.getByText(value, { exact: true }).waitFor()
    await field.scrollIntoViewIfNeeded()
    await page.waitForFunction(expected => document.getElementById('control-publication')?.value === expected, value)
    assert.equal(await field.inputValue(), value)
  }

  async function copy(value) {
    await page.getByRole('tab', { name: 'Code', exact: true }).click()
    const panel = page.getByRole('tabpanel')
    await panel.getByRole('button', { name: /^Cop(y|ied!)/ }).click()
    const text = await page.evaluate(() => navigator.clipboard.readText())
    assert(text.includes(JSON.stringify(value)))
    assert.equal(text.trim(), (await panel.locator('pre').first().innerText()).trim())
    await controls.click()
    return text
  }

  // Leave and return before waiting for the preview to acknowledge the first edit.
  async function returnAndAppend(prefix, suffix, screenshot) {
    await page.keyboard.press('Tab')
    await page.keyboard.press('Shift+Tab')
    await page.keyboard.press('End')
    await page.keyboard.insertText(suffix)
    await page.keyboard.press('Tab')
    const value = prefix + suffix
    await checkDisplay(value)
    await capture(screenshot)
    await copy(value)
  }

  await controls.click()
  await checkDisplay(initial)
  const original = await copy(initial)
  for (const parts of [['한글0'], ['한', '글', '1']]) {
    await field.click()
    await page.keyboard.press('ControlOrMeta+a')
    for (const part of parts) await page.keyboard.insertText(part)
    await returnAndAppend(parts.join(''), '호', 'publication-reedit-' + parts.length)
    await reset.click()
    await checkDisplay(initial)
  }

  const cdp = await page.context().newCDPSession(page)
  try {
    for (let i = 0; i < 3; i++) {
      await field.click()
      await page.keyboard.press('ControlOrMeta+a')
      for (const text of ['교', '교정']) {
        await cdp.send('Input.imeSetComposition', { text, selectionStart: text.length, selectionEnd: text.length })
      }
      const text = '교정' + i + ' 📗'
      await cdp.send('Input.insertText', { text })
      await returnAndAppend(text, '완료', 'publication-ime-' + i)
      await reset.press('Enter')
      await checkDisplay(initial)
    }
  } finally {
    await cdp.detach()
  }

  // The first and last edits have the same value, with a different value in between.
  await field.fill('봄')
  await page.keyboard.insertText('날')
  await page.keyboard.press('Backspace')
  await returnAndAppend('봄', '호', 'publication-repeat')

  async function appendAfterReset(reenter, suffix) {
    await field.fill('초기화 전')
    await reset.press('Enter')
    // Do not wait for the preview or for the input to display its default.
    await reenter()
    await page.keyboard.press('End')
    await page.keyboard.insertText(suffix)
    await page.keyboard.press('Tab')
    assert.equal(await field.inputValue(), initial + suffix)
    await checkDisplay(initial + suffix)
    await copy(initial + suffix)
  }
  await appendAfterReset(() => field.focus(), ' 별책1')
  await appendAfterReset(() => field.click(), ' 별책2')

  await field.fill('이동 전')
  await page.getByText('맞춤 · 표지 편집', { exact: true }).click()
  await frame.locator('.desk-mast').waitFor()
  await field.fill('맞춤 표지')
  await page.getByText('기본 · 원고 관리', { exact: true }).click()
  await frame.locator('.desk-bar').waitFor()
  await field.fill('복귀')
  await returnAndAppend('복귀', ' 후', 'publication-return')
  await reset.click()
  await checkDisplay(initial)

  for (const [name, value] of [['korean', '아침 소식'], ['emoji', '서가 📚'], ['ascii', 'Studio81']]) {
    await field.click()
    await page.keyboard.press('ControlOrMeta+a')
    await page.keyboard.insertText(value)
    await frame.getByText(value, { exact: true }).waitFor()
    assert(await field.evaluate(el => el === document.activeElement))
    await page.keyboard.press('Tab')
    assert(await field.evaluate(el => el !== document.activeElement))
    // Switching panels can hide a stale input. Check before opening Code on both paths.
    await checkDisplay(value)
    await capture('publication-' + name + '-tab')
    await copy(value)
    await checkDisplay(value)
    if (name === 'ascii') {
      await page.waitForURL(url => url.searchParams.get('args') === 'publication:' + value)
      await page.reload()
      await controls.click()
      await checkDisplay(value)
    } else {
      assert(!new URL(page.url()).searchParams.has('args'))
    }
    await reset.click()
    await checkDisplay(initial)
    await capture('publication-' + name + '-reset')
    await page.waitForURL(url => !url.searchParams.has('args'))
    assert.equal(await copy(initial), original)
  }

  // Keep the field and Reset in view together and click without locator actionability waits.
  await page.setViewportSize({ width: 1500, height: 1600 })
  await page.goto(baseURL + '?path=/story/app-layout--default&panel=right')
  await controls.click()
  await checkDisplay(initial)
  await field.click()
  await reset.focus()
  const box = await field.boundingBox()
  assert(box)
  await reset.press('Enter')
  assert.deepEqual(await field.boundingBox(), box)
  assert.equal(await controls.getAttribute('aria-selected'), 'true')
  assert(await reset.evaluate(el => document.activeElement === el))
  await appendAfterReset(() => page.mouse.click(box.x + box.width / 2, box.y + box.height / 2), ' 별책3')
  await capture('publication-reset-pointer')
}
