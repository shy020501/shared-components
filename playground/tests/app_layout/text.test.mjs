import assert from 'node:assert/strict'

export default async function textControls({ page, baseURL, capture }) {
  await page.context().grantPermissions(['clipboard-read', 'clipboard-write'], { origin: new URL(baseURL).origin })
  await page.goto(baseURL + '?path=/story/app-layout--default')
  const frame = page.frameLocator('#storybook-preview-iframe')
  const controls = page.getByRole('tab', { name: /Controls/ })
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

  await controls.click()
  await checkDisplay(initial)
  const original = await copy(initial)
  // Leave and return before waiting for the preview to acknowledge the first edit.
  for (const parts of [['한글0'], ['한', '글', '1']]) {
    await field.click()
    await page.keyboard.press('ControlOrMeta+a')
    for (const part of parts) await page.keyboard.insertText(part)
    await page.keyboard.press('Tab')
    await page.keyboard.press('Shift+Tab')
    await page.keyboard.press('End')
    await page.keyboard.insertText('호')
    await page.keyboard.press('Tab')
    const value = parts.join('') + '호'
    await checkDisplay(value)
    await capture('publication-reedit-' + parts.length)
    await copy(value)
    await page.getByRole('button', { name: 'Reset controls' }).click()
    await checkDisplay(initial)
  }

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
    await page.getByRole('button', { name: 'Reset controls' }).click()
    await checkDisplay(initial)
    await capture('publication-' + name + '-reset')
    await page.waitForURL(url => !url.searchParams.has('args'))
    assert.equal(await copy(initial), original)
  }
}
