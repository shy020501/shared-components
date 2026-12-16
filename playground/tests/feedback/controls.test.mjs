import assert from 'node:assert/strict'
import { renderConsumer } from '../shared/consumer.mjs'

const button = (root, name) => root.getByRole('button', { name, exact: true })
const toast = root => root.getByRole('button', { name: /^알림 닫기/ })

async function checkResult(root, tone, message) {
  await root.locator(`.print-log [data-tone="${tone}"]`).filter({ hasText: message }).waitFor()
  await root.locator(`[aria-live="polite"] [data-tone="${tone}"]`).filter({ hasText: message }).waitFor()
  assert.equal(await toast(root).getAttribute('aria-label'), '알림 닫기 ' + message)
}

export default async function controls({ page, baseURL, capture }) {
  await page.context().grantPermissions(['clipboard-read', 'clipboard-write'], { origin: new URL(baseURL).origin })
  await page.addInitScript(() => {
    const start = window.setTimeout
    const stop = window.clearTimeout
    const active = new Map()
    window.setTimeout = (fn, ms, ...args) => {
      if (ms !== 10000 && ms !== 3000) return start(fn, ms, ...args)
      const id = start(() => { active.delete(id); fn(...args) }, ms)
      active.set(id, ms)
      return id
    }
    window.clearTimeout = id => { active.delete(id); stop(id) }
    window.printTimers = active
  })
  const frame = page.frameLocator('#storybook-preview-iframe')
  const controls = page.getByRole('tab', { name: /Controls/ })
  const reset = button(page, 'Reset controls')
  const radio = name => page.getByRole('radio', { name, exact: true }).check()
  const slide = (name, key) => page.getByRole('slider', { name, exact: true }).press(key)
  const fill = (name, text) => page.getByRole('row', { name }).getByRole('textbox').fill(text)
  const timers = () => frame.locator('.pg-example').evaluate(() => [...window.printTimers.values()])
  const empty = frame.getByText('아직 검사한 기록이 없습니다.')
  const run = button(frame, '검사 시작')
  const copy = async (expected, custom, result) => {
    await page.getByRole('tab', { name: 'Code' }).click()
    const panel = page.getByRole('tabpanel').locator('pre').first()
    await panel.filter({ hasText: expected }).waitFor()
    await page.getByRole('tabpanel').getByRole('button', { name: /^Cop(y|ied!)/ }).click()
    const source = await page.evaluate(() => navigator.clipboard.readText())
    assert.equal(source.trim(), (await panel.innerText()).trim())
    assert.match(source, /from '@shared-components\/feedback'/)
    await renderConsumer(page, baseURL, source + `
      import { createRoot } from 'react-dom/client'
      createRoot(document.getElementById('root')!).render(<>
        <Example />
        <aside><button>일반</button><button className="print-action">인쇄</button></aside>
      </>)
    `, async consumer => {
      await consumer.addStyleTag({ content: 'body { color-scheme:dark; background:#101522; color:#f7f8ff }' })
      await button(consumer, '검사 시작').click()
      await toast(consumer).waitFor()
      if (result) await checkResult(consumer, result.tone, result.message)
      const [plain, print] = await consumer.locator('aside button').evaluateAll(buttons =>
        buttons.map(button => {
          const { padding, borderRadius, fontWeight } = getComputedStyle(button)
          return [padding, borderRadius, fontWeight]
        }))
      assert.deepEqual(print, plain)
      const root = consumer.locator('.print-desk')
      assert.equal(await root.evaluate(el => getComputedStyle(el).color), 'rgb(24, 32, 57)')
      assert.equal(await root.locator('.print-toast[data-order="row"]').count(), Number(custom))
      if (custom) {
        assert.equal(await toast(consumer).getAttribute('aria-label'), '알림 닫기 검수 "완료"')
        await toast(consumer).click()
        await button(consumer, '기록 비우기').click()
        const confirm = button(consumer, '삭제 확정')
        assert.deepEqual(await confirm.evaluate(el => {
          const style = getComputedStyle(el)
          return [style.backgroundColor, style.borderRadius]
        }), ['rgb(53, 72, 186)', '24px'])
        await confirm.click()
        await consumer.getByText('검사 전입니다').waitFor()
      }
    })
    await controls.click()
  }

  await page.goto(baseURL + '?path=/story/feedback--custom')
  await empty.waitFor()
  await controls.click()
  await radio('success')
  await radio('한 줄')
  await radio('파랑')
  await radio('왼쪽')
  await slide('radius', 'End')
  await slide('durationMs', 'Home')
  await slide('delay', 'Home')
  await fill(/^message/, '검수 "완료"')
  await frame.getByText(/알림 직접 닫기/).waitFor()
  await fill(/^confirmLabel/, '삭제 확정')
  await fill(/^emptyTitle/, '검사 전입니다')
  await frame.locator('.print-desk[data-layout="side"]').waitFor()
  await frame.getByText('검사 전입니다').waitFor()
  await run.click()
  await frame.locator('.print-toast[data-order="row"]').waitFor()
  await capture('feedback-controls')
  await copy('"emptyTitle": "검사 전입니다"', true)
  assert.equal(await toast(frame).getAttribute('aria-label'), '알림 닫기 검수 "완료"')
  await toast(frame).click()

  await slide('durationMs', 'End')
  await frame.getByText(/다음 알림 10초/).waitFor()
  for (const exit of ['reset', 'switch']) {
    await run.click()
    await toast(frame).waitFor()
    assert.deepEqual(await timers(), [10000])
    await slide('delay', 'End')
    await page.getByRole('tab', { name: 'Code' }).click()
    await page.getByRole('tabpanel').locator('pre').filter({ hasText: '"delay": 3000' }).first().waitFor()
    await controls.click()
    await (exit === 'reset' ? run : button(frame, '다시 시도')).click()
    await button(frame, '검사 중단').waitFor()
    await button(frame, '시안 보기').click()
    await frame.getByRole('dialog').waitFor()
    assert.deepEqual(await timers(), [10000, 3000])
    if (exit === 'reset') {
      await reset.click()
    } else {
      await page.getByText('기본 · 인쇄 파일 검사', { exact: true }).click()
    }
    await empty.waitFor()
    await frame.locator('dialog[open]').waitFor({ state: 'detached' })
    assert.equal(await toast(frame).count(), 0)
    assert.deepEqual(await timers(), [])
    console.log('  Feedback', exit, '검사·알림 타이머 2 → 0, 열린 대화상자·알림 0')
    if (exit === 'reset') {
      await frame.locator('.print-desk[data-layout="top"]').waitFor()
      await slide('durationMs', 'Home')
      await frame.getByText(/직접 닫기/).waitFor()
      await slide('durationMs', 'End')
      await frame.getByText(/다음 알림 10초/).waitFor()
      await slide('delay', 'Home')
    }
  }
  await copy('"custom": false', false)
  await page.getByText('맞춤 · 색상 오류 복구', { exact: true }).click()
  await frame.locator('.print-desk[data-layout="top"]').waitFor()
  await empty.waitFor()
  assert.deepEqual(await timers(), [])

  await page.goto(baseURL + '?path=/story/feedback--default&args=durationMs:0')
  await empty.waitFor()
  await controls.click()
  await frame.getByText(/알림 직접 닫기/).waitFor()
  const message = page.getByRole('row', { name: /^message/ }).getByRole('textbox')
  await message.click()
  for (const part of ['새', '봄', '"', '🌱', '"', '0']) await page.keyboard.insertText(part)
  await page.keyboard.press('Tab')
  await run.click()
  await checkResult(frame, 'info', '새봄"🌱"0')
  await capture('feedback-immediate')
  await toast(frame).click()

  // Only the result changes during an inspection. Its timer and toast lifetime stay fixed.
  await slide('delay', 'End')
  await slide('durationMs', 'End')
  await frame.getByText(/다음 알림 10초/).waitFor()
  await run.click()
  await button(frame, '검사 중단').waitFor()
  const timerIds = () => frame.locator('.pg-example').evaluate(() => [...window.printTimers.keys()])
  const started = await timerIds()
  assert.deepEqual(await timers(), [3000])
  await fill(/^message/, '최종 교정 결과')
  await radio('error')
  await slide('delay', 'Home')
  await slide('durationMs', 'Home')
  await frame.getByText(/알림 직접 닫기/).waitFor()
  assert.deepEqual(await timerIds(), started)
  await checkResult(frame, 'error', '최종 교정 결과')
  assert.deepEqual(await timers(), [10000])
  await capture('feedback-completed')
  await toast(frame).click()
  await copy('"message": "최종 교정 결과"', false, { tone: 'error', message: '최종 교정 결과' })
  await button(frame, '다시 시도').click()
  await checkResult(frame, 'success', '기본 색상 프로필로 검사를 마쳤습니다.')
  await reset.click()
  await empty.waitFor()
  assert.equal(await toast(frame).count(), 0)
  assert.deepEqual(await timers(), [])
}
