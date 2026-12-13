import assert from 'node:assert/strict'
import { resolve } from 'node:path'
import ts from 'typescript'
import { renderConsumer } from '../shared/consumer.mjs'
import { file, select, trackTransfers } from './observe.mjs'

// Vite는 번들 과정에서 타입을 지우므로 결합된 import와 Hook 타입도 별도로 확인한다.
function checkTypes(snippets) {
  const config = ts.getParsedCommandLineOfConfigFile('tsconfig.json', {}, ts.sys)
  const host = ts.createCompilerHost(config.options)
  const read = host.readFile
  host.readFile = file => snippets.get(file) ?? read(file)
  const program = ts.createProgram([...snippets.keys()], config.options, host)
  for (const file of snippets.keys()) {
    const source = program.getSourceFile(file)
    assert(source, file)
    assert.equal(ts.formatDiagnostics(ts.getPreEmitDiagnostics(program, source), host), '')
  }
}

export default async function controls({ page, baseURL, capture }) {
  await trackTransfers(page)
  await page.goto(baseURL + '?path=/story/file-upload--default')
  const frame = page.frameLocator('#storybook-preview-iframe')
  const input = frame.locator('input[type=file]')
  const controls = page.getByRole('tab', { name: /Controls/ })
  const reset = page.getByRole('button', { name: 'Reset controls' })
  const slider = name => page.getByRole('slider', { name })
  const set = name => page.getByRole('switch', { name }).press('Space')
  const snippets = new Map()
  const copy = async (part, check) => {
    await page.getByRole('tab', { name: 'Code' }).click()
    const code = page.getByRole('tabpanel').locator('pre').first()
    await code.filter({ hasText: part }).waitFor()
    const text = await code.innerText()
    snippets.set(resolve('upload-' + snippets.size + '.tsx'), text)
    assert.match(text, /@shared-components\/file-upload/)
    await controls.click()
    await renderConsumer(page, baseURL, text + `
      import { createRoot } from 'react-dom/client'
      createRoot(document.getElementById('root')).render(<ManuscriptUpload />)
    `, async consumer => {
      await check(consumer)
      await consumer.setViewportSize({ width: 390, height: 880 })
      await consumer.addStyleTag({ content: 'body { color-scheme: dark; background: #101522; color: #f7f8ff }' })
      const colors = await consumer.locator('h1, header p, h2').evaluateAll(nodes =>
        nodes.map(node => getComputedStyle(node).color))
      assert.deepEqual([...new Set(colors)], ['rgb(247, 248, 255)'])
      assert(await consumer.evaluate(() => document.documentElement.scrollWidth <= innerWidth))
      for (const link of await consumer.locator('header a').all()) {
        assert.equal(await link.evaluate(el => getComputedStyle(el).color), 'rgb(182, 186, 255)')
      }
      for (const button of await consumer.locator('.press-picker button').all()) {
        const pair = await button.evaluate(el => [getComputedStyle(el).color, getComputedStyle(el).backgroundColor])
        assert.deepEqual(pair, ['rgb(28, 34, 52)', 'rgb(182, 186, 255)'])
      }
    })
  }
  await input.waitFor()
  await controls.click()
  await set('multiple')
  await slider('maxFiles').press('Home')
  await slider('concurrency').press('Home')
  await slider('seconds').press('End')
  await page.getByRole('button', { name: 'Set number' }).click()
  await page.getByRole('spinbutton').fill('8')
  await page.getByRole('spinbutton').press('Tab')
  await frame.getByText(/최대 1개 · 파일당 최대 8 B/).waitFor()
  await copy('simulate(12, false)', async consumer => {
    await consumer.getByText(/최대 1개 · 파일당 최대 8 B/).waitFor()
    await consumer.locator('input').setInputFiles([file('첫 파일'), file('두 번째')])
    await consumer.getByText(/파일 개수 초과/).waitFor()
  })
  // 원래 iframe의 관측기를 유지한다. 문서가 다시 로드되면 새 카운터를 읽지 않고 실패한다.
  const observer = await input.evaluateHandle(() => window.transfers)
  const state = () => observer.evaluate(read => read())
  await page.waitForURL(url => url.searchParams.get('args')?.includes('maxBytes:8'))
  await input.setInputFiles(file('대기.txt'))
  await frame.getByRole('progressbar').waitFor()
  assert.deepEqual(await state(), { timers: 1, attempts: 1, aborted: 0 })
  await reset.click()
  await frame.getByText(/1개, 새 파일로 교체/).waitFor()
  // Canvas의 첫 커밋 뒤에도 Reset으로 예약된 렌더가 남을 수 있다.
  // 매니저가 초기화된 args를 반영한 뒤 다음 전송과 Story 전환을 시작한다.
  await page.waitForURL(url => !url.searchParams.has('args'))
  assert.deepEqual(await state(), { timers: 0, attempts: 1, aborted: 1 })
  await select(page, input, [file('다시.txt')])
  await frame.getByRole('progressbar').waitFor()
  const active = await state()
  assert.deepEqual(active, { timers: 1, attempts: 2, aborted: 1 })
  await page.getByText('맞춤 · 접수 내역', { exact: true }).click()
  await frame.locator('.press-batch').waitFor()
  assert.deepEqual(await state(), { timers: 0, attempts: 2, aborted: 2 })
  console.log('  같은 문서에서 Story 전환 전', active, '전환 후', await state())
  await page.getByRole('radio', { name: '자두' }).check()
  await page.getByRole('radio', { name: '파일 형식' }).check()
  await slider('seconds').press('Home')
  await frame.locator('.press-upload[style*="#823960"]').waitFor()
  await input.setInputFiles(file('소개.txt'))
  await frame.getByText('text/plain').waitFor()
  await capture('upload-format')
  await copy('simulate(1, true)', async consumer => {
    await consumer.locator('input').setInputFiles(file('소개.txt'))
    const details = consumer.locator('.press-details')
    await details.getByText('text/plain').waitFor()
    assert.equal(await details.evaluate(el => getComputedStyle(el).color), 'rgb(130, 57, 96)')
    await consumer.getByRole('button', { name: /^재시도/ }).click()
    await details.getByText('2차 시도').waitFor()
    await consumer.getByRole('status').filter({ hasText: '완료' }).waitFor()
  })
  await page.getByText('Headless · 전송 대기열', { exact: true }).click()
  await frame.locator('.press-grid').waitFor({ state: 'attached' })
  await set('columns')
  await frame.locator('.press-grid').waitFor({ state: 'detached' })
  await copy('columns={false}', async consumer => {
    await consumer.getByRole('button', { name: /예시 원고/ }).click()
    assert.equal(await consumer.locator('.press-grid').count(), 0)
    assert.equal(await consumer.getByRole('listitem').count(), 3)
    await consumer.getByRole('status').filter({ hasText: '대기 중' }).waitFor()
  })
  await frame.getByRole('button', { name: /예시 원고/ }).click()
  await frame.getByRole('progressbar').first().waitFor()
  const before = await state()
  assert.equal(before.timers, 2)
  await reset.click()
  await frame.locator('.press-grid').waitFor({ state: 'attached' })
  assert.equal((await state()).aborted, before.aborted + 2)
  assert.equal((await state()).timers, 0)
  await observer.dispose()
  assert.equal(await frame.getByRole('listitem').count(), 0)
  checkTypes(snippets)
}
