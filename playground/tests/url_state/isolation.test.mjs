import assert from 'node:assert/strict'
import { renderConsumer } from '../shared/consumer.mjs'

const button = (root, name) => root.getByRole('button', { name, exact: true })
const address = root => root.locator('.workshop-address')
const start = '/classes?lang=ko&ref=map&ref=week#sessions'

export default async function isolation({ page, baseURL, capture }) {
  await page.addInitScript(() => {
    const counts = { 'workshop-history': 0, 'workshop-route': 0 }
    for (const method of ['addEventListener', 'removeEventListener']) {
      const original = EventTarget.prototype[method]
      EventTarget.prototype[method] = function (name, ...args) {
        if (Object.hasOwn(counts, name)) counts[name] += method === 'addEventListener' ? 1 : -1
        return original.call(this, name, ...args)
      }
    }
    window.workshopCounts = counts
  })
  await page.goto(baseURL + '?path=/story/url-state--headless')
  const frame = page.frameLocator('#storybook-preview-iframe')
  const root = frame.locator('.pg-example')
  const panel = page.getByRole('tab', { name: /Controls/ })
  const counts = () => root.evaluate(() => Object.values(window.workshopCounts))
  const location = () => root.evaluate(() => [
    parent.location.href, parent.history.length, parent.history.state,
    window.location.href, history.length, history.state,
  ])
  const radio = name => page.getByRole('radio', { name, exact: true }).check()
  const slide = name => page.getByRole('slider', { name, exact: true }).press('End')
  const copy = async (expected, changed) => {
    await page.getByRole('tab', { name: 'Code' }).click()
    const snippet = page.getByRole('tabpanel').locator('pre').first()
    await snippet.filter({ hasText: expected }).waitFor()
    const source = await snippet.innerText()
    assert.match(source, /from '@shared-components\/url-state'/)
    await renderConsumer(page, baseURL, source + `
      import { createRoot } from 'react-dom/client'
      import { renderToString } from 'react-dom/server'
      const root = document.getElementById('root')!
      root.dataset.serverMarkup = renderToString(<Example />)
      createRoot(root).render(<>
        <Example /><Example />
        <aside><code>주소</code><code className="workshop-address">주소</code></aside>
      </>)
    `, async consumer => {
      await consumer.addStyleTag({ content: 'body { color-scheme:dark; background:#101522; color:#f7f8ff }' })
      const first = consumer.locator('.workshops').first()
      const second = consumer.locator('.workshops').last()
      const target = first.getByRole('combobox', { name: '지역' })
      assert.equal(await target.inputValue(), changed ? 'west' : 'all')
      assert.equal(await first.getByRole('checkbox').isChecked(), changed)
      assert.equal(await first.getByRole('combobox', { name: '인원' }).inputValue(), changed ? '4' : '1')
      assert.deepEqual(await first.evaluate(el => [
        el.dataset.monitor, getComputedStyle(el.querySelector('section')).gap,
        getComputedStyle(el.querySelector('[aria-pressed="true"]')).backgroundColor,
        getComputedStyle(el).color,
      ]), [changed ? 'below' : 'beside', changed ? '24px' : '14px',
        changed ? 'rgb(9, 97, 79)' : 'rgb(65, 72, 198)', 'rgb(25, 32, 57)'])
      const initial = await consumer.locator('#root').evaluate(root => {
        const doc = new DOMParser().parseFromString(root.dataset.serverMarkup, 'text/html')
        return [doc.querySelector('.workshop-address').textContent,
          ...Array.from(doc.querySelectorAll('td:last-child'), cell => JSON.parse(cell.textContent))]
      })
      assert.deepEqual(initial, changed ? [start, 'west', 4, true, []] : [start, 'all', 1, false, []])
      const [plain, hostAddress] = await consumer.locator('aside code').evaluateAll(items =>
        items.map(item => getComputedStyle(item).padding))
      assert.equal(hostAddress, plain)
      await target.selectOption('east')
      assert.equal(await address(first).textContent(), start.replace('#', changed ? '&zone=east#' : '&area=east#'))
      await first.getByText(changed ? '2 / 2 · push' : '1 / 1 · replace').waitFor()
      assert.equal(await address(second).textContent(), start)
    })
    await panel.click()
  }

  await address(frame).waitFor()
  await panel.click()
  await page.getByRole('row', { name: /^areaKey/ }).getByRole('textbox').fill('zone')
  await frame.locator('th').filter({ hasText: 'zone' }).waitFor()
  await radio('서쪽')
  await slide('seats')
  await page.getByRole('switch', { name: 'weekend' }).press('Space')
  await radio('push')
  await radio('아래')
  await radio('청록')
  await slide('spacing')
  await frame.locator('[data-monitor="below"][style*="24px"]').waitFor()
  await frame.getByRole('combobox', { name: '지역' }).selectOption('east')
  await frame.getByText('2 / 2 · push').waitFor()
  assert.equal(await address(frame).textContent(), start.replace('#', '&zone=east#'))
  assert.deepEqual(await counts(), [1, 1])
  await copy('"spacing": 24', true)
  await button(page, 'Reset controls').click()
  await frame.locator('[data-monitor="beside"]').waitFor()
  await frame.getByText('1 / 1 · 시작').waitFor()
  assert.equal(await address(frame).textContent(), start)
  await copy('"spacing": 14', false)

  await root.evaluate(() => { window.workshopDocument = document })
  for (let round = 1; round <= 2; round++) {
    const before = await location()
    assert.deepEqual(await counts(), [1, 1])
    await button(frame, 'push · 추가').click()
    await button(frame, '도예').click()
    await button(frame, '잘못된 링크 열기').click()
    await button(frame, '← 뒤로').click()
    await button(frame, '앞으로 →').click()
    await frame.getByText('3 / 3 · 앞으로').waitFor()
    await frame.getByText(/중복 지역과 잘못된 수/).waitFor()
    assert.deepEqual(await location(), before)
    await capture('url-state-isolation-' + round)
    const other = page.getByText('기본 · 인쇄 파일 검사', { exact: true })
    if (!await other.isVisible()) await page.getByText('Feedback System', { exact: true }).click()
    if (!await root.locator('.print-desk').isVisible()) await other.click()
    await root.locator('.print-desk').waitFor()
    assert.equal(new URL(page.url()).searchParams.get('path'), '/story/feedback--default')
    assert.deepEqual(await counts(), [0, 0])
    assert(await root.evaluate(() => window.workshopDocument === document))
    await frame.getByText('아직 검사한 기록이 없습니다.').waitFor()
    await page.goBack()
    await frame.getByText('1 / 1 · 시작').waitFor()
    assert.equal(await address(frame).textContent(), start)
    assert.deepEqual(await counts(), [1, 1])
    assert.equal(new URL(page.url()).searchParams.get('path'), '/story/url-state--headless')
    console.log('  Story 전환', round, before[0], '이력 길이', before[1], '유지, 구독 [1,1] → [0,0] → [1,1]')
  }
}
