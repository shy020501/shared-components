import assert from 'node:assert/strict'
import { renderConsumer } from '../shared/consumer.mjs'

async function paste(field, value) {
  await field.click()
  await field.press('ControlOrMeta+a')
  await field.page().evaluate(text => navigator.clipboard.writeText(text), value)
  await field.press('ControlOrMeta+v')
  await field.press('Tab')
}

export default async function controls({ page, baseURL, capture }) {
  await page.context().grantPermissions(['clipboard-read', 'clipboard-write'], { origin: new URL(baseURL).origin })
  await page.goto(baseURL + '?path=/story/tree-view--default')
  const frame = page.frameLocator('#storybook-preview-iframe')
  const tab = page.getByRole('tab', { name: /Controls/ })
  const reset = page.getByRole('button', { name: 'Reset controls' })
  const item = name => frame.getByRole('treeitem', { name: new RegExp('^' + name + '( |$)') })
  const toggle = name => page.getByRole('switch', { name }).press('Space')
  const choose = name => page.getByRole('radio', { name }).check()
  const branch = name => page.getByRole('checkbox', { name, exact: true })
  const selected = frame.locator('aside li')
  const search = frame.getByRole('searchbox')
  const slider = name => page.getByRole('slider', { name })
  async function copy(match, check) {
    await page.getByRole('tab', { name: 'Code' }).click()
    const panel = page.getByRole('tabpanel')
    const first = await panel.locator('pre:visible').first().innerText()
    await panel.getByRole('button', { name: /^Cop(y|ied!)/ }).click()
    const text = await page.evaluate(() => navigator.clipboard.readText())
    assert.equal(text.replaceAll('\r\n', '\n'), first)
    assert(text.includes(match), match)
    assert.match(text, /from '@shared-components\/tree-view'/)
    await tab.click()
    if (!check) return
    await renderConsumer(page, baseURL, text + `
      import { createRoot } from 'react-dom/client'
      createRoot(document.getElementById('root')).render(<ShelfExample />)
    `, check)
  }

  async function checkQuery() {
    const control = page.getByRole('row', { name: /^query/ }).getByRole('textbox')
    const exact = [
      '가'.repeat(58) + '👍🏽끝', '가'.repeat(58) + '👩‍💻끝',
      '가'.repeat(59) + '한', '😀'.repeat(45),
    ]
    const prefix = '가'.repeat(59) + '👩‍💻'
    const overflow = prefix + '초과'
    const edited = '가'.repeat(59) + '한'
    async function synced(value, raw = value) {
      await page.waitForFunction(([query, input]) =>
        document.getElementById('control-query')?.value === input &&
        document.querySelector('#storybook-preview-iframe').contentDocument
          .querySelector('input[type=search]')?.value === query, [value, raw])
    }

    async function edit(field, check) {
      for (const value of exact) {
        await paste(field, value)
        await check(value)
      }
      await paste(field, overflow)
      await check(prefix)
      await field.press('End')
      await field.press('Backspace')
      await field.page().keyboard.insertText('한')
      await check(edited)
    }

    // Controls keeps the original text for editing. Canvas sends the applied query back.
    await paste(control, overflow)
    await synced(prefix, overflow)
    await copy(`useState("${prefix}")`)
    await edit(search, synced)
    await copy(`useState("${edited}")`, async consumer => {
      const field = consumer.getByRole('searchbox')
      assert.equal(await field.inputValue(), edited)
      await edit(field, async value => assert.equal(await field.inputValue(), value))
    })
    await reset.click()
    await synced('')
    await item('바다 우체국').waitFor()
    await copy('useState("")')
  }

  await item('바다 우체국').waitFor()
  await tab.click()
  await checkQuery()
  const trip = frame.getByRole('tree').getByText('여행', { exact: true })
  await trip.click()
  await selected.filter({ hasText: '여행' }).waitFor()
  assert.equal(await item('여행').getAttribute('aria-expanded'), 'false')
  await toggle('expandOnClick')
  await copy('expandOnClick={true}', async consumer => {
    await consumer.getByRole('tree').getByText('생활', { exact: true }).click()
    await consumer.getByRole('treeitem', { name: '요리' }).waitFor()
    assert.equal(await consumer.locator('aside li').innerText(), '여행')
  })
  const life = frame.getByRole('tree').getByText('생활', { exact: true })
  await life.click()
  await item('요리').waitFor()
  assert.equal(await selected.innerText(), '여행')
  await life.click()
  await item('요리').waitFor({ state: 'detached' })
  await reset.click()
  await page.getByRole('switch', { name: 'expandOnClick', checked: false }).waitFor()
  await slider('depth').press('Home')
  await item('한국 소설').waitFor({ state: 'detached' })
  assert.equal(await item('소설').getAttribute('aria-expanded'), null)
  await branch('문학').uncheck()
  await item('소설').waitFor({ state: 'detached' })
  assert.equal(await frame.getByRole('treeitem').count(), 4)
  await page.getByRole('checkbox', { name: '문학', checked: false }).waitFor()
  await branch('여행').check()
  await item('국내 여행').waitFor()
  assert.equal(await item('문학').getAttribute('aria-expanded'), 'false')
  assert.equal(await frame.getByRole('treeitem').count(), 6)
  await toggle('disabled')
  await frame.locator('[aria-label="보존 서가"][aria-disabled="false"]').waitFor()
  await item('보존 서가').press('Space')
  await selected.filter({ hasText: '보존 서가' }).waitFor()
  await copy('useState<string[]>(["storage"])', async consumer => {
    await consumer.locator('[aria-label="보존 서가"][aria-selected="true"]').waitFor()
    assert.equal(await consumer.getByRole('treeitem').count(), 6)
    assert.equal(await consumer.locator('.shelf-node').count(), 0)
    assert.equal(await consumer.locator('[aria-label="여행"]').getAttribute('aria-expanded'), 'true')
  })
  await reset.click()
  await item('바다 우체국').waitFor()
  assert.equal(await item('보존 서가').getAttribute('aria-disabled'), 'true')
  assert.equal(await item('소설').getAttribute('aria-selected'), 'true')
  await page.getByText('맞춤 · 도서 경로 모으기', { exact: true }).click()
  await frame.locator('.shelf-paths').waitFor()
  await checkQuery()
  const customTrip = item('여행').locator('strong').filter({ hasText: /^여행$/ })
  await customTrip.click()
  await item('국내 여행').waitFor()
  assert.equal(await item('여행').getAttribute('aria-selected'), 'false')
  await customTrip.click()
  await item('국내 여행').waitFor({ state: 'detached' })
  // Consecutive key events must see the previous selection without waiting for Controls.
  await item('시집').focus()
  await page.keyboard.press('Space')
  await page.keyboard.press('ArrowDown')
  await page.keyboard.press('Space')
  await frame.getByText('다중 선택 · 3개').waitFor()
  assert.equal(await item('시집').getAttribute('aria-selected'), 'true')
  assert.equal(await item('에세이').getAttribute('aria-selected'), 'true')
  await item('바다 우체국').press('Enter')
  await frame.getByText('다중 선택 · 4개').waitFor()
  await slider('depth').press('Home')
  await item('한국 소설').waitFor({ state: 'detached' })
  await item('시집').press('Space')
  await frame.getByText('다중 선택 · 3개').waitFor()
  await selected.filter({ hasText: '바다 우체국' }).waitFor()
  await item('여행').press('ArrowRight')
  await item('국내 여행').waitFor()
  await page.getByRole('checkbox', { name: '여행', exact: true, checked: true }).waitFor()
  await slider('depth').press('End')
  await item('바다 우체국').waitFor()
  assert.equal(await item('바다 우체국').getAttribute('aria-selected'), 'true')
  assert.equal(await item('시집').getAttribute('aria-selected'), 'false')
  await reset.click()
  await frame.getByText('다중 선택 · 1개').waitFor()
  await choose('하위 항목 수')
  await frame.getByText('하위 항목 3개').first().waitFor()
  await choose('인디고')
  await slider('indent').press('End')
  await slider('padding').press('End')
  await frame.locator('[style*="16px"].shelf-browser').waitFor()
  await search.fill('바다')
  await item('여름 바다 일기').waitFor()
  await item('바다 우체국').press('Enter')
  await selected.nth(1).waitFor()
  await capture('shelves-controls')
  await copy('["novel","sea"]', async consumer => {
    await consumer.locator('[aria-label^="바다 우체국"][aria-selected="true"]').waitFor()
    assert.equal(await consumer.getByRole('searchbox').inputValue(), '바다')
    assert.equal(await consumer.locator('aside li').count(), 2)
    await consumer.getByText('하위 항목 0개').first().waitFor()
    const style = await consumer.locator('[aria-label^="소설"]').evaluate(el => {
      const row = el.firstElementChild
      return [getComputedStyle(row).paddingLeft, getComputedStyle(row.lastElementChild).padding,
        getComputedStyle(row).backgroundColor]
    })
    assert.deepEqual(style, ['32px', '16px', 'rgb(231, 234, 255)'])
    await consumer.getByRole('searchbox').clear()
    await consumer.getByRole('treeitem', { name: '시집' }).press('Enter')
    assert.equal(await consumer.locator('aside li').count(), 3)
  })
  await toggle('multiple')
  await frame.getByText('단일 선택 · 1개').waitFor()
  await reset.click()
  await item('시집').waitFor()
  await frame.getByText('다중 선택 · 1개').waitFor()
  assert.equal(await search.inputValue(), '')
  assert.equal(await frame.getByText('하위 항목 0개').count(), 0)
  await page.getByRole('radio', { name: '상위 경로', checked: true }).waitFor()
  assert(await page.getByRole('radio', { name: '솔잎' }).isChecked())
  assert.equal(await slider('indent').inputValue(), '20')
  await item('시집').focus()
  await page.getByText('기본 · 서가 분류 선택', { exact: true }).click()
  await frame.locator('.shelf-paths').waitFor({ state: 'detached' })
  await page.getByText('맞춤 · 도서 경로 모으기', { exact: true }).click()
  await frame.locator('.shelf-paths').waitFor()
  assert.equal(await item('소설').getAttribute('tabindex'), '0')
}
