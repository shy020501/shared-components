import assert from 'node:assert/strict'
import { join } from 'node:path'
import { renderConsumer } from '../shared/consumer.mjs'

export default async function fallback({ page, baseURL }) {
  const context = page.context()
  await context.grantPermissions(['clipboard-read', 'clipboard-write'], { origin: new URL(baseURL).origin })
  await context.addInitScript(() => Object.defineProperty(navigator, 'pdfViewerEnabled', { value: false }))
  for (const mode of ['default', 'custom']) {
    await page.goto(baseURL + '?path=/story/file-preview--' + mode)
    const canvas = page.frameLocator('#storybook-preview-iframe')
    await canvas.getByRole('button', { name: /^PDF/ }).click()
    await canvas.getByText(/이 브라우저.*색상값/).waitFor()
    await page.getByRole('tab', { name: 'Code' }).click()
    const panel = page.getByRole('tabpanel')
    await panel.getByRole('button', { name: /^Cop(y|ied!)/ }).click()
    const text = await page.evaluate(() => navigator.clipboard.readText())
    assert.equal(text, await panel.locator('pre').first().innerText())
    await renderConsumer(page, baseURL, text + `
      import { createRoot } from 'react-dom/client'
      createRoot(document.getElementById('root')).render(<IssuePreview />)
    `, async consumer => {
      await consumer.setViewportSize({ width: 390, height: 844 })
      await consumer.addStyleTag({ content: 'body { color-scheme: dark; background: #101522; color: #f7f8ff }' })
      await consumer.getByText(/이 브라우저.*색상값/).waitFor()
      assert.equal(await consumer.locator('iframe, a').count(), 0)
      assert.equal(await consumer.locator('.coast-message').count(), Number(mode === 'custom'))
      const summary = consumer.locator('summary')
      await consumer.keyboard.press('Tab')
      assert(await summary.evaluate(el => el.matches(':focus-visible')))
      await consumer.keyboard.press('Space')
      await consumer.getByText('#FF734A').waitFor()
      assert.deepEqual(await consumer.locator('li').allTextContents(),
        ['남색 #123854', '산호색 #FF734A', '청록색 #57B8AD', '모래색 #F5DEC7'])
      assert(await consumer.evaluate(() => document.documentElement.scrollWidth <= innerWidth))
      if (process.env.CAPTURE_DIR) {
        await consumer.screenshot({ path: join(process.env.CAPTURE_DIR, 'consumer-pdf-' + mode + '.png') })
      }
      await summary.press('Enter')
      await consumer.getByText('#FF734A').waitFor({ state: 'hidden' })
      console.log(' ', mode, 'PDF 뷰어·다운로드 없는 Code → Copy · 키보드 색상값 4개 확인')
    })
  }
}
