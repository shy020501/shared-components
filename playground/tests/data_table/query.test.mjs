import assert from 'node:assert/strict'

export default async function query({ page, openStory, capture }) {
  const search = page.getByRole('searchbox')
  const filter = page.getByRole('textbox', { name: '분류 필터' })
  const status = page.getByRole('status')
  const button = name => page.getByRole('button', { name, exact: true })
  const results = {}
  for (const story of ['default', 'custom', 'headless']) {
    const headless = story === 'headless'
    await openStory('data-table--' + story, { args: 'pageSize:2;columns:full' })
    const ids = () => page.locator('.book-desk')
      .locator(headless ? 'li > span:not(.book-stock) > small' : 'tbody tr td:first-child').allTextContents()
    assert.deepEqual(await ids(), ['B01', 'B02'])
    if (story === 'custom') {
      assert.equal(await page.locator('.book-desk').locator('tbody tr').last().locator('.book-stock').textContent(), '2권소량')
      await page.getByText('16,800원').waitFor()
    }
    await button('다음').press('Enter')
    assert.deepEqual(await ids(), ['B03', 'B04'])
    await search.fill(' 바다 ')
    assert.match(await status.innerText(), /총 6건 · 1 \/ 3 페이지/)
    await filter.fill('소설')
    assert.match(await status.innerText(), /총 5건/)
    await page.getByRole('textbox', { name: '도서명 필터' }).fill('편지')
    assert.deepEqual(await ids(), ['B07'])
    await page.getByRole('textbox', { name: '도서명 필터' }).clear()
    const sort = page.getByRole('button', { name: /^재고/ })
    await sort.press('Space')
    assert(await sort.evaluate(el => el === document.activeElement))
    if (!headless) assert.equal(await page.locator('.book-desk').locator('[aria-sort]').getAttribute('aria-sort'), 'ascending')
    const first = await ids()
    await button('다음').click()
    if (headless) {
      assert(await status.evaluate(el => el === document.activeElement))
      await button('목록').press('Enter')
      await page.locator('.book-desk').locator('[data-view="list"]').waitFor()
      assert.equal(await search.inputValue(), ' 바다 ')
      assert.equal(await filter.inputValue(), '소설')
      assert.match(await status.innerText(), /2 \/ 3 페이지 · 재고 오름차순/)
    }
    const second = await ids()
    await capture('books-' + story + '-page2')
    await button('다음').click()
    if (headless) {
      await button('카드').click()
      await page.locator('.book-desk').locator('[data-view="cards"]').waitFor()
    }
    const last = await ids()
    assert(await button('다음').isDisabled())
    await button('이전').click()
    assert.deepEqual(await ids(), second)
    await sort.press('Enter')
    const descending = await ids()
    await sort.press('Enter')
    results[story] = [first, second, last, descending, await ids()]
    assert.deepEqual(results[story], [['B07', 'B11'], ['B09', 'B01'], ['B03'], ['B03', 'B01'], ['B01', 'B03']])
    await search.fill('없는 도서')
    assert.match(await status.innerText(), /없습니다/)
    assert.equal(await button('다음').count(), 0)
    await search.clear()
    assert.deepEqual(await ids(), ['B01', 'B03'])
  }
  console.log('  재고 오름차순 1~3쪽 · 내림차순 · 정렬 해제', JSON.stringify(results))

  await page.setViewportSize({ width: 320, height: 900 })
  for (const story of ['default', 'custom', 'headless']) {
    await openStory('data-table--' + story, {
      globals: 'theme:dark', args: 'pageSize:-3;columns:full;rowCount:999;state:bad;caption:' + 'A'.repeat(55),
    })
    await page.addStyleTag({ content: '.book-desk {font-family:"Missing Test Font",sans-serif}' })
    assert.equal((await page.locator('.book-desk').locator('caption, h1').innerText()).length, 40)
    assert.equal(await page.locator('.book-desk').locator('tbody tr, .book-results li').count(), story === 'default' ? 10 : 6)
    assert(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth))
    if (story === 'custom') {
      assert(await page.locator('.book-desk').locator('table').evaluate(el => el.offsetWidth <= el.parentElement.clientWidth))
    }
    await page.getByRole('button', { name: '사용 문서' }).click()
    await page.getByRole('dialog').getByRole('heading', { name: 'Data Table', exact: true }).waitFor()
    assert.match(await page.getByRole('link', { name: /GitHub 원문/ }).getAttribute('href'), /data_table\/README.md$/)
    await page.keyboard.press('Escape')
  }
}
