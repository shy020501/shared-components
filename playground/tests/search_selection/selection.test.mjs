import assert from 'node:assert/strict'

export async function choose(page, title, direction = 'ArrowDown') {
  const input = page.getByRole('combobox')
  await input.press(direction)
  const active = page.getByRole('option', { name: new RegExp('^' + title + '( |$)') })
  await active.waitFor()
  assert.equal(await input.getAttribute('aria-activedescendant'), await active.getAttribute('id'))
  await input.press('Enter')
  assert.equal(await input.inputValue(), '')
  assert.equal(await input.getAttribute('aria-expanded'), 'false')
  assert(await input.evaluate(el => el === document.activeElement))
}

export default async function selection({ page, openStory, capture }) {
  const input = page.getByRole('combobox', { name: '책 제목' })
  const list = page.getByRole('listbox', { name: '책 제목' })
  const options = list.getByRole('option')
  const buttons = page.getByRole('button', { name: /제거|제외/ })
  for (const story of ['default', 'custom', 'headless', 'async-search']) {
    for (const mode of ['desktop', 'mobile', 'dark']) {
      const narrow = mode === 'mobile'
      await page.setViewportSize(narrow ? { width: 320, height: 720 } : { width: 1280, height: 800 })
      await openStory('search-selection--' + story, mode === 'dark' ? { globals: 'theme:dark' } : {})
      if (story === 'async-search') await page.getByText('모의 검색 · 완료').waitFor()
      await capture('search-' + story + '-' + mode)
      if (narrow) await page.addStyleTag({ content: '.pg-frame * { font-family: sans-serif !important }' })
      await input.click()
      await list.waitFor()
      assert.equal(await input.getAttribute('aria-controls'), await list.getAttribute('id'))
      assert.equal(await options.count(), 8)
      assert.equal(await list.getAttribute('aria-multiselectable'), String(story !== 'default'))
      await input.press('ArrowDown')
      if (story === 'custom' || story === 'headless') {
        assert(await options.evaluateAll(nodes => nodes.every(node =>
          node.textContent.replace(/^✓ /, '').trim() === node.getAttribute('aria-label'))))
      }
      assert(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth))
      await capture('search-' + story + '-' + mode + '-open')
      await input.press('Escape')
      await list.waitFor({ state: 'hidden' })
    }
    if (story === 'custom' || story === 'headless') {
      assert.equal(await buttons.count(), story === 'custom' ? 1 : 2)
      await page.getByRole('button', { name: '초기화' }).click()
      await input.click()
      assert.equal(await options.first().getAttribute('aria-label'),
        story === 'custom' ? '바다의 문장 윤여름' : '바다의 문장 윤여름 · 산문')
    }
    await choose(page, '바다의 문장')
    if (story === 'default' || story === 'async-search') {
      await input.fill('바다')
      await list.waitFor()
      assert.equal(await options.count(), 3)
      await choose(page, '작은 바다', 'ArrowUp')
      assert.equal(await buttons.count(), story === 'default' ? 1 : 2)
    } else {
      await input.press('ArrowDown')
      assert.equal(await options.nth(1).getAttribute('aria-disabled'), 'true')
      assert.equal(await options.first().getAttribute('aria-selected'), 'true')
      await choose(page, '여름의 지도')
      assert.equal(await buttons.count(), 2)
      assert.equal(await buttons.first().getAttribute('aria-label'),
        story === 'custom' ? '바다의 문장 · 윤여름 제거' : '바다의 문장 제외')
    }
    await page.keyboard.press('Tab')
    assert(await buttons.first().evaluate(el => el === document.activeElement))
    await page.keyboard.press('Space')
    assert(await input.evaluate(el => el === document.activeElement))
    assert.equal(await buttons.count(), story === 'default' ? 0 : 1)
    await page.getByRole('button', { name: '초기화' }).click()
    assert.equal(await buttons.count(), 0)
    assert.equal(await input.inputValue(), '')
    await page.getByText('이달의 추천 도서').waitFor()
  }

  await openStory('search-selection--default', { args: 'count:999;filter:prefix;width:0;label:!null' })
  await input.click()
  assert.equal(await options.count(), 12)
  await input.fill('바다')
  assert.equal(await options.count(), 2)
  await input.fill('없음')
  await page.getByText('검색 결과 없음').waitFor()
}
