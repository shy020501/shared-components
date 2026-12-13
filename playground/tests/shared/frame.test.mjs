import assert from 'node:assert/strict'
import { renderConsumer } from './consumer.mjs'

export default async function frame({ page, baseURL }) {
  await renderConsumer(page, baseURL, `
    import { createRoot } from 'react-dom/client'
    import { Frame } from './shared/Frame'
    document.documentElement.lang = 'en'
    document.documentElement.dataset.pgTheme = 'host'
    const root = createRoot(document.getElementById('root'))
    root.render(<Frame id="app_layout" hint="안내" theme="dark">
      <button onClick={() => root.unmount()}>이탈</button>
    </Frame>)
  `, async consumer => {
    await consumer.locator('html[lang="ko"][data-pg-theme="dark"]').waitFor()
    await consumer.getByRole('button', { name: '이탈' }).click()
    await consumer.locator('.pg-frame').waitFor({ state: 'detached' })
    assert.equal(await consumer.locator('html').getAttribute('lang'), 'en')
    assert.equal(await consumer.locator('html').getAttribute('data-pg-theme'), 'host')
  })
}
