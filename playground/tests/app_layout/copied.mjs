import assert from 'node:assert/strict'
import { renderConsumer } from '../shared/consumer.mjs'

export async function checkCopy(page, baseURL, text, expected) {
  await renderConsumer(page, baseURL, text + `
    import { createRoot } from 'react-dom/client'
    createRoot(document.getElementById('root')).render(<EditorialDesk />)
  `, async consumer => {
    const actual = await consumer.locator('.sc-app-layout').evaluate(layout => {
      const active = getComputedStyle(layout.querySelector('[aria-current]'))
      return {
        width: layout.querySelector('aside').getBoundingClientRect().width,
        gap: getComputedStyle(layout).gap,
        color: active.color,
        background: active.backgroundColor,
        heading: layout.querySelector('h1').innerText,
      }
    })
    assert.deepEqual(actual, expected)
    await consumer.getByRole('link', { name: /^발행 예약/ }).click()
    await consumer.locator('h1#scheduled').waitFor()
    assert.equal(await consumer.locator('h1').innerText(), '발행 예약 2')
    assert.equal(await consumer.locator('article').count(), 2)
    console.log('  Code → Chromium', JSON.stringify(actual))
  })
}
