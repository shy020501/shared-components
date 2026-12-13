import assert from 'node:assert/strict'

export default async function keyboard({ page, openStory, capture }) {
  const item = name => page.getByRole('treeitem', { name: new RegExp('^' + name + '( |$)') })
  const search = page.getByRole('searchbox', { name: '서가 검색' })
  const focused = async name => {
    await page.locator('[role=treeitem]:focus').and(item(name)).waitFor()
    assert.equal(await page.locator('[role=treeitem][tabindex="0"]').count(), 1)
    assert.equal(await item(name).evaluate(el => getComputedStyle(el.firstElementChild).outlineStyle), 'solid')
  }
  const key = async (input, name) => {
    await page.keyboard.press(input)
    await focused(name)
  }
  for (const story of ['default', 'custom']) {
    const custom = story === 'custom'
    await openStory('tree-view--' + story)
    const tree = page.getByRole('tree', { name: '서점 서가' })
    assert.equal(await tree.getAttribute('aria-multiselectable'), String(custom))
    assert.equal(await tree.locator('a, button, input, .shelf-node [tabindex]').count(), 0)
    const labels = await tree.getByRole('treeitem').evaluateAll(items => items.map(el => [
      el.getAttribute('aria-label'), el.firstElementChild.lastElementChild.textContent.trim().replace(/\s+/g, ' '),
    ]))
    assert.equal(labels.length, 11)
    for (const [name, visible] of labels) {
      assert.equal(name, visible)
      assert.equal(await tree.getByRole('treeitem', { name, exact: true }).count(), 1)
    }
    await search.press('Tab')
    await focused('소설')
    await key('ArrowLeft', '소설')
    await item('한국 소설').waitFor({ state: 'detached' })
    assert.equal(await item('소설').getAttribute('aria-expanded'), 'false')
    await key('ArrowRight', '소설')
    await item('한국 소설').waitFor()
    await key('ArrowRight', '한국 소설')
    await key('ArrowDown', '바다 우체국')
    await page.keyboard.press('Enter')
    await page.locator('[aria-label^="바다 우체국"][aria-selected="true"]').waitFor()
    assert.equal(await item('소설').getAttribute('aria-selected'), String(custom))
    await key('ArrowDown', '바다의 편지')
    await page.keyboard.press('Space')
    await page.locator('aside li').filter({ hasText: '문학 / 소설 / 한국 소설 / 바다의 편지' }).waitFor()
    assert.equal(await page.locator('aside li').count(), custom ? 3 : 1)
    await key('ArrowUp', '바다 우체국')
    await key('ArrowLeft', '한국 소설')
    await key('End', '보존 서가')
    assert.equal(await item('보존 서가').getAttribute('aria-disabled'), 'true')
    await page.keyboard.press('Enter')
    assert.equal(await item('보존 서가').getAttribute('aria-selected'), 'false')
    await key('Home', '문학')
    if (custom) {
      await page.keyboard.press('Space')
      await page.locator('[aria-label="문학"][aria-selected="true"]').waitFor()
      await page.keyboard.press('Space')
      await page.locator('[aria-label="문학"][aria-selected="false"]').waitFor()
      await search.fill('문학')
      await item('소설').waitFor({ state: 'detached' })
      assert.equal(await tree.getByRole('treeitem').count(), 1)
    }
    await search.fill('여름')
    await item('여름 바다 일기').waitFor()
    assert(await search.evaluate(el => el === document.activeElement))
    await search.press('Tab')
    await focused('여행')
    await key('ArrowRight', '국내 여행')
    await key('ArrowLeft', '여행')
    await key('End', '여름 바다 일기')
    await page.keyboard.press('Space')
    await page.locator('aside li').filter({ hasText: '여행 / 국내 여행 / 여름 바다 일기' }).waitFor()
    await capture('shelves-' + story + '-focus')
    await search.fill('아무것도없음')
    await page.getByText('검색 결과가 없습니다.').waitFor()
    assert.equal(await tree.getAttribute('tabindex'), '0')
    await search.clear()
    await item('여행').waitFor()
    assert.equal(await item('여행').getAttribute('aria-expanded'), 'false')
    assert.equal(await item('소설').getAttribute('aria-expanded'), 'true')
    await page.getByRole('button', { name: '선택 해제' }).click()
    await page.getByText(/선택 · 0개/).waitFor()
    await page.getByRole('button', { name: '사용 문서' }).click()
    await page.getByRole('dialog').getByRole('heading', { name: /^Tree View/ }).first().waitFor()
    assert.match(await page.getByRole('link', { name: /GitHub 원문/ }).getAttribute('href'), /tree_view\/README.md$/)
    await page.keyboard.press('Escape')

    await page.setViewportSize({ width: 320, height: 900 })
    await openStory('tree-view--' + story, {
      globals: 'theme:dark', args: 'indent:32;padding:16;depth:999;renderer:bad;query:!null',
    })
    await page.addStyleTag({ content: '.shelf-browser {font-family:"Missing Test Font",sans-serif}' })
    await item('바다 우체국').waitFor()
    assert(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth))
    await page.setViewportSize({ width: 1280, height: 900 })
  }
}
