import assert from 'node:assert/strict'
import { renderConsumer } from '../shared/consumer.mjs'

// A consumer can set a dark color scheme without any Playground tokens.
async function checkDark(consumer, card) {
  await consumer.addStyleTag({ content: ':root { color-scheme: dark }' })
  const color = locator => locator.evaluate(el => getComputedStyle(el).color)
  const background = locator => locator.evaluate(el => getComputedStyle(el).backgroundColor)
  assert.equal(await background(consumer.locator('.book-desk')), 'rgb(28, 34, 52)')
  assert.equal(await color(consumer.locator('.book-stock').first()), 'rgb(131, 226, 198)')
  if (card) {
    assert.equal(await background(consumer.locator('li').first()), 'rgb(18, 22, 35)')
    assert.equal(await color(consumer.getByRole('button', { name: '카드' })), 'rgb(28, 34, 52)')
  } else {
    assert.equal(await color(consumer.locator('.book-stock[data-low=true]').first()), 'rgb(255, 181, 147)')
    assert.equal(await color(consumer.getByRole('button', { name: '재고' })), 'rgb(131, 226, 198)')
    assert.equal(await color(consumer.getByRole('button', { name: '다음' })), 'rgb(131, 226, 198)')
  }
}

export default async function controls({ page, baseURL, capture }) {
  await page.goto(baseURL + '?path=/story/data-table--default')
  const frame = page.frameLocator('#storybook-preview-iframe')
  const desk = frame.locator('.book-desk')
  const tab = page.getByRole('tab', { name: /Controls/ })
  const reset = page.getByRole('button', { name: 'Reset controls' })
  const choose = name => page.getByRole('radio', { name, exact: true }).check()
  const toggle = name => page.getByRole('switch', { name }).press('Space')
  const slider = (name, key) => page.getByRole('slider', { name }).press(key)
  const status = text => desk.getByRole('status').filter({ hasText: text }).waitFor()
  async function code(match, check) {
    await page.getByRole('tab', { name: 'Code' }).click()
    const snippet = page.getByRole('tabpanel').locator('pre').first().filter({ hasText: match })
    const text = await snippet.innerText()
    assert.match(text, /from '@shared-components\/data-table'/)
    await tab.click()
    if (check) {
      await renderConsumer(page, baseURL, text + `
        import { createRoot } from 'react-dom/client'
        createRoot(document.getElementById('root')).render(<BookExample />)
      `, check)
    }
    return text
  }

  await status('총 18건 · 1 / 2')
  assert.equal(await desk.getByRole('navigation').evaluate(el => getComputedStyle(el).gap), '12px')
  await tab.click()
  await slider('rowCount', 'Home')
  await status('총 1건')
  await slider('rowCount', 'End')
  await status('총 18건')
  await choose('번호·도서명·재고')
  await desk.getByRole('textbox', { name: '분류 필터' }).waitFor({ state: 'hidden' })
  assert.equal(await desk.getByRole('columnheader').count(), 3)
  await slider('pageSize', 'Home')
  await status('1 / 18')
  await desk.getByRole('button', { name: '다음' }).click()
  await desk.getByText('B02').waitFor()
  await toggle('filters')
  await toggle('sortable')
  await desk.locator('th button').first().waitFor({ state: 'detached' })
  assert.equal(await desk.getByRole('textbox').count(), 0)
  await slider('padding', 'End')
  await desk.and(frame.locator('[style*="20px"]')).waitFor()
  await code('pageSize: 1', async consumer => {
    await consumer.getByRole('table').waitFor()
    assert.equal(await consumer.locator('tbody td').count(), 3)
    assert.equal(await consumer.locator('th button, input:not([type=search])').count(), 0)
    assert.equal(await consumer.locator('td').first().evaluate(el => getComputedStyle(el).padding), '20px')
  })
  await reset.click()
  await status('총 18건 · 1 / 2')
  assert.equal(await desk.locator('tbody tr').count(), 10)
  assert.equal(await desk.getByRole('columnheader').count(), 4)
  for (const [state, value, message, action] of [
    ['로딩', 'loading', '불러오는 중…', '취소'],
    ['빈 목록', 'empty', '결과가 없습니다.', '목록 복원'],
    ['오류', 'error', '재고를 불러오지 못했습니다.', '다시 시도'],
  ]) {
    await choose(state)
    await desk.getByRole(value === 'error' ? 'alert' : 'status').filter({ hasText: message }).waitFor()
    assert.equal(await desk.locator('tbody tr').count(), 0)
    await code("['state']>('" + value + "')")
    await desk.getByRole('button', { name: action }).click()
    await status('총 18건')
    assert(await desk.evaluate(el => el === document.activeElement))
  }
  await desk.getByRole('searchbox').fill('여행')
  await status('총 5건')
  await reset.click()
  await status('총 18건')
  assert.equal(await desk.getByRole('searchbox').inputValue(), '')

  await page.getByText('맞춤 · 재입고 도서 확인', { exact: true }).click()
  await desk.locator('.book-cover').first().waitFor()
  assert.equal(await desk.getByRole('searchbox').evaluate(el => getComputedStyle(el).borderRadius), '8px')
  await code('light-dark(#09614b', async consumer => {
    await consumer.getByRole('table').waitFor()
    await checkDark(consumer, false)
  })
  await toggle('covers')
  await choose('인디고')
  await desk.locator('.book-cover').first().waitFor({ state: 'detached' })
  await code('"--book-ink":"var(--book-accent)', async consumer => {
    await consumer.locator('tbody .book-stock').first().waitFor()
    assert.equal(await consumer.locator('.book-cover').count(), 0)
    assert.equal(await consumer.locator('.book-stock').first().evaluate(el => getComputedStyle(el).color), 'rgb(65, 72, 198)')
    await consumer.getByRole('button', { name: '재고' }).click()
    assert.equal(await consumer.locator('tbody td').first().innerText(), 'B04')
  })
  await reset.click()
  await desk.locator('.book-cover').first().waitFor()
  await page.getByText('Headless · 표지와 목록 탐색', { exact: true }).click()
  await desk.locator('[data-view=cards]').waitFor()
  await choose('목록')
  await slider('pageSize', 'Home')
  await status('1 / 18')
  await choose('솔잎')
  const text = await code('light-dark(#09614b', async consumer => {
    await consumer.locator('[data-view=list]').waitFor()
    await consumer.getByRole('button', { name: '카드' }).click()
    await consumer.locator('[data-view=cards]').waitFor()
    await checkDark(consumer, true)
    await consumer.getByRole('button', { name: '목록' }).click()
    await consumer.getByRole('searchbox').fill('바다')
    await consumer.getByRole('button', { name: '재고 정렬' }).click()
    await consumer.getByRole('button', { name: '카드' }).click()
    await consumer.locator('[data-view=cards]').waitFor()
    assert.equal(await consumer.locator('li').count(), 1)
    assert.match(await consumer.locator('li').innerText(), /B07/)
  })
  assert.match(text, /useDataTable\(data\)/)
  assert.match(text, /t\.visibleRows\.map/)
  await choose('로딩')
  await status('불러오는 중…')
  await desk.getByRole('button', { name: '취소' }).click()
  await status('1 / 18')
  await choose('빈 목록')
  await status('조건에 맞는 도서가 없습니다.')
  await desk.getByRole('button', { name: '목록 복원' }).click()
  await status('1 / 18')
  await choose('오류')
  await desk.getByRole('alert').waitFor()
  await desk.getByRole('button', { name: '다시 시도' }).click()
  await status('1 / 18')
  await reset.click()
  await desk.locator('[data-view=cards]').waitFor()
  await status('1 / 3')
  await desk.getByRole('searchbox').fill('바다')
  await capture('book-controls')
  await page.getByText('기본 · 서점 재고 조회', { exact: true }).click()
  await desk.getByRole('table').waitFor()
  await page.getByText('Headless · 표지와 목록 탐색', { exact: true }).click()
  await status('총 18건 · 1 / 3')
  assert.equal(await desk.getByRole('searchbox').inputValue(), '')
}
