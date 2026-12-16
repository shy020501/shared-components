import assert from 'node:assert/strict'
import { renderConsumer } from '../shared/consumer.mjs'
import { play, trackMedia } from './observe.mjs'

export default async function controls({ page, baseURL, capture }) {
  await trackMedia(page)
  await page.goto(baseURL + '?path=/story/file-preview--default')
  const frame = page.frameLocator('#storybook-preview-iframe')
  const stage = frame.locator('.coast-stage')
  const assets = () => stage.evaluate(() => window.assets())
  const controls = page.getByRole('tab', { name: /Controls/ })
  const reset = page.getByRole('button', { name: 'Reset controls' })
  const choose = label => page.getByRole('combobox', { name: 'asset' }).selectOption({ label })
  const copy = async (part, check) => {
    await page.getByRole('tab', { name: 'Code' }).click()
    const code = page.getByRole('tabpanel').locator('pre').first()
    await code.filter({ hasText: part }).waitFor()
    const text = await code.innerText()
    assert.match(text, /@shared-components\/file-preview/)
    await controls.click()
    await renderConsumer(page, baseURL, text + `
      import { createRoot } from 'react-dom/client'
      createRoot(document.getElementById('root')).render(<IssuePreview />)
    `, async consumer => {
      await check(consumer)
      await consumer.setViewportSize({ width: 390, height: 880 })
      await consumer.addStyleTag({ content: 'body { color-scheme: dark; background: #101522; color: #f7f8ff }' })
      const colors = await consumer.locator('h1, .coast-info > *').evaluateAll(nodes =>
        nodes.map(node => getComputedStyle(node).color))
      assert.deepEqual([...new Set(colors)], ['rgb(247, 248, 255)'])
      assert(await consumer.evaluate(() => document.documentElement.scrollWidth <= innerWidth))
    })
  }
  await stage.locator('img').waitFor()
  await controls.click()
  await frame.getByRole('button', { name: '영상' }).click()
  await stage.locator('video').waitFor()
  await copy('출항.webm', async consumer => {
    await play(consumer.locator('video'))
    assert.equal(await consumer.locator('figure').count(), 0)
  })
  await play(stage.locator('video'))
  await reset.click()
  await stage.locator('img').waitFor()
  const first = await assets()
  assert(first.stopped && first.released.includes('video/webm'))
  assert.deepEqual(first.live, ['image/png'])
  await choose('음성')
  await play(stage.locator('audio'))
  await page.getByText('맞춤 · 교정용 자료실', { exact: true }).click()
  await frame.locator('.coast-proof img').waitFor()
  const second = await assets()
  assert(second.stopped && second.released.includes('audio/wav'))
  assert.deepEqual(second.live, ['image/png'])
  console.log('  재생 중 초기화 및 전환', second)

  await page.getByRole('radio', { name: '위', exact: true }).check()
  await page.getByRole('radio', { name: '미색' }).check()
  await page.getByRole('slider', { name: 'height' }).press('Home')
  await page.getByRole('slider', { name: 'gap' }).press('End')
  await page.getByRole('switch', { name: 'download' }).press('Space')
  await stage.getByRole('link', { name: '다운로드' }).waitFor()
  await stage.locator('figcaption:first-child').waitFor()
  await capture('preview-caption')
  await copy('180px', async consumer => {
    await consumer.locator('figcaption:first-child').waitFor()
    await consumer.locator('img').evaluate(el => el.decode())
    const style = await consumer.locator('.coast-proof').evaluate(el => {
      const style = getComputedStyle(el)
      return [style.backgroundColor, style.padding, getComputedStyle(el.querySelector('[role=group]')).maxHeight]
    })
    assert.deepEqual(style, ['rgb(255, 245, 225)', '32px', '180px'])
    await consumer.getByRole('link', { name: '다운로드' }).waitFor()
  })
  await choose('차단')
  await stage.getByText(/검증한 원본/).waitFor()
  await copy('original.slice', async consumer => {
    await consumer.getByText(/검증한 원본/).waitFor()
    assert.equal(await consumer.locator('iframe, a').count(), 0)
  })
  await reset.click()
  await stage.locator('figcaption:last-child').waitFor()
  assert.equal(await stage.getByRole('link').count(), 0)
  assert.deepEqual((await assets()).live, ['image/png'])
}
