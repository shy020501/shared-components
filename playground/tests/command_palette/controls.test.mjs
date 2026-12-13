import assert from 'node:assert/strict'
import { renderConsumer } from '../shared/consumer.mjs'

export default async function controls({ page, baseURL, capture }) {
  // 격리한 미리보기 안에서 수첩이 추가한 키 구독과 3초 모의 실행만 추적한다.
  await page.addInitScript(() => {
    const listeners = new Map()
    const timers = new Set()
    const stats = window.tripStats = { listeners, timers, calls: 0 }
    const add = document.addEventListener.bind(document)
    const remove = document.removeEventListener.bind(document)
    document.addEventListener = function (type, fn, options) {
      if (type !== 'keydown' || !document.querySelector('.trip-notes') || typeof fn !== 'function') {
        return add(type, fn, options)
      }
      function counted(event) {
        stats.calls++
        fn.call(this, event)
      }
      listeners.set(fn, counted)
      add(type, counted, options)
    }
    document.removeEventListener = function (type, fn, options) {
      if (type === 'keydown' && listeners.has(fn)) {
        remove(type, listeners.get(fn), options)
        listeners.delete(fn)
      } else remove(type, fn, options)
    }
    const schedule = window.setTimeout
    const cancel = window.clearTimeout
    window.setTimeout = (fn, delay, ...args) => {
      const id = schedule(fn, delay, ...args)
      if (delay === 3000) timers.add(id)
      return id
    }
    window.clearTimeout = id => { timers.delete(id); cancel(id) }
  })
  await page.goto(baseURL + '?path=/story/command-palette--default')
  const frame = page.frameLocator('#storybook-preview-iframe')
  const trigger = frame.getByRole('button', { name: '명령 열기' })
  const input = frame.getByRole('combobox', { name: '명령 검색' })
  const dialog = frame.getByRole('dialog')
  const stories = page.getByRole('treegrid')
  const controls = page.getByRole('tab', { name: /Controls/ })
  const reset = page.getByRole('button', { name: 'Reset controls' })
  const radio = name => page.getByRole('radio', { name, exact: true }).check()
  const slider = name => page.getByRole('slider', { name, exact: true })
  const stats = () => frame.locator('body').evaluate(() => {
    const { calls, listeners, timers } = window.tripStats
    return { calls, listeners: listeners.size, timers: timers.size }
  })
  async function copy(part, check) {
    await page.getByRole('tab', { name: 'Code' }).click()
    const snippet = page.getByRole('tabpanel', { name: 'Code', exact: true }).locator('pre')
      .filter({ hasText: 'export function TripNotes()' }).filter({ hasText: part })
    await snippet.waitFor()
    const text = await snippet.innerText()
    assert.match(text, /@shared-components\/command-palette/)
    assert.doesNotMatch(text, /from '\./)
    await controls.click()
    await renderConsumer(page, baseURL, text + `
      import { createRoot } from 'react-dom/client'
      createRoot(document.getElementById('root')).render(<TripNotes />)
    `, check)
    console.log('  명령 Code → Chromium', part)
  }

  await trigger.waitFor()
  await controls.click()
  assert.equal((await stats()).listeners, 1)
  await page.getByRole('switch', { name: 'vertical' }).press('Space')
  await frame.locator('[data-vertical="true"]').waitFor()
  await slider('width').press('Home')
  await frame.locator('.trip-notes[style*="30rem"]').waitFor()
  await radio('Alt + J')
  await frame.getByText('Alt + J').waitFor()
  await controls.press('Alt+j')
  assert.equal((await stats()).calls, 0)
  await trigger.press('Control+k')
  assert.equal(await dialog.count(), 0)
  await trigger.press('Alt+j')
  await input.waitFor()
  assert.equal((await stats()).listeners, 0)
  await input.press('Escape')
  await radio('사용 안 함')
  await frame.getByText('버튼 전용').waitFor()
  assert.equal((await stats()).listeners, 0)
  await trigger.press('Alt+j')
  assert.equal(await dialog.count(), 0)
  await radio('보기만')
  await frame.getByText('2개 명령').waitFor()
  await page.getByRole('switch', { name: 'group' }).press('Space')
  await radio('모두 잠금')
  await radio('이름 시작 일치')
  await trigger.click()
  await dialog.getByText('실행 가능한 명령 없음').waitFor()
  assert.equal(await dialog.getByRole('group').count(), 0)
  assert.equal(await dialog.getByRole('option', { disabled: true }).count(), 2)
  await input.press('Enter')
  await input.fill('star')
  await dialog.getByText('검색 결과 없음').waitFor()
  await input.press('Escape')
  await copy('버튼 전용', async consumer => {
    const button = consumer.getByRole('button', { name: '명령 열기' })
    await button.press('Control+k')
    assert.equal(await consumer.getByRole('dialog').count(), 0)
    await button.click()
    await consumer.getByText('실행 가능한 명령 없음').waitFor()
    assert.equal(await consumer.getByRole('option').count(), 2)
    assert.equal(await consumer.getByRole('group').count(), 0)
  })
  await reset.click()
  await frame.getByText('4개 명령').waitFor()
  await frame.locator('[data-vertical="false"]').waitFor()
  await trigger.press('Control+k')
  await input.fill('next')
  await input.press('Enter')
  await frame.getByRole('textbox', { name: '오래된 책방 메모' }).waitFor()
  assert(await trigger.evaluate(el => el === document.activeElement))
  await reset.click()
  await frame.getByRole('textbox', { name: '해안 산책로 메모' }).waitFor()

  await stories.getByRole('row', { name: '맞춤 · 명령 설명과 실행 상태', exact: true }).click()
  await frame.locator('.trip-menu').waitFor()
  await radio('검색 키워드')
  await radio('파랑')
  await slider('radius').press('End')
  await radio('첫 실행 실패')
  await frame.getByText(/명령별 첫 실행/).waitFor()
  await slider('delay').press('Home')
  await trigger.press('Alt+j')
  await dialog.getByText('이동 · 2').waitFor()
  await dialog.getByText('back · 뒤로').waitFor()
  await input.press('Enter')
  await dialog.getByRole('alert').waitFor()
  await capture('palette-failure')
  await input.press('Enter')
  await frame.getByRole('textbox', { name: '노을 전망대 메모' }).waitFor()
  await copy('"delay": 100', async consumer => {
    await consumer.getByRole('button', { name: '명령 열기' }).press('Alt+j')
    const field = consumer.getByRole('combobox')
    const modal = consumer.getByRole('dialog')
    assert.equal(await modal.evaluate(el => getComputedStyle(el).borderRadius), '22px')
    assert.equal(await field.evaluate(el => getComputedStyle(el).outlineColor), 'rgb(19, 92, 161)')
    await modal.getByText('back · 뒤로').waitFor()
    await field.press('Enter')
    await consumer.getByRole('alert').waitFor()
    await field.press('Enter')
    await consumer.getByRole('textbox', { name: '노을 전망대 메모' }).waitFor()
  })
  await radio('지연')
  await frame.getByText(/실행 중 Esc/).waitFor()
  await slider('delay').press('End')
  await page.waitForFunction(() => decodeURIComponent(location.search).includes('delay:3000'))
  await trigger.press('Alt+j')
  await input.press('Enter')
  await dialog.getByText('실행 중…').waitFor()
  assert.equal((await stats()).timers, 1)
  await input.press('Escape')
  await dialog.waitFor({ state: 'hidden' })
  assert.equal((await stats()).timers, 0)
  await frame.getByRole('textbox', { name: '해안 산책로 메모' }).waitFor()
  assert.equal((await stats()).listeners, 1)
  await trigger.press('Alt+j')
  await input.press('Enter')
  await dialog.getByText('실행 중…').waitFor()
  await reset.click()
  await dialog.waitFor({ state: 'hidden' })
  assert.equal((await stats()).timers, 0)
  assert.equal((await stats()).listeners, 1)
  const before = await stats()
  await stories.getByRole('row', { name: 'Search & Selection', exact: true }).click()
  await stories.getByRole('row', { name: '기본 · 독서 모임', exact: true }).click()
  await frame.locator('.club-shelf').waitFor()
  await frame.getByRole('button', { name: '초기화' }).press('Alt+j')
  assert.deepEqual(await stats(), { ...before, listeners: 0 })
  assert.equal(await dialog.count(), 0)
  console.log('  Alt+J 구독 1 → 0 · 이탈 후 추가 호출 0회 · 3초 실행 타이머 1 → 0')
}
