import assert from 'node:assert/strict'
import { renderConsumer } from '../shared/consumer.mjs'

export default async function controls({ page, baseURL, capture }) {
  // 격리한 미리보기 안에서 수첩이 추가한 키 구독과 3초 모의 실행만 추적한다.
  await page.addInitScript(() => {
    if (window === window.top) return
    const listeners = new Map()
    const timers = new Set()
    const stats = window.tripStats = { listeners, timers, calls: 0, forwarded: 0 }
    window.addEventListener('keydown', event => {
      if (event.key.toLowerCase() === 'k' && (event.ctrlKey || event.metaKey)) stats.forwarded++
    })
    // 개발 서버는 미리보기의 초기 document를 교체하므로 실제 등록 대상에 위임한다.
    const add = Document.prototype.addEventListener
    const remove = Document.prototype.removeEventListener
    Document.prototype.addEventListener = function (type, fn, options) {
      if (this !== document || type !== 'keydown' || !this.querySelector('.trip-notes') || typeof fn !== 'function') {
        return add.call(this, type, fn, options)
      }
      function counted(event) {
        stats.calls++
        fn.call(this, event)
      }
      listeners.set(fn, counted)
      add.call(this, type, counted, options)
    }
    Document.prototype.removeEventListener = function (type, fn, options) {
      if (this === document && type === 'keydown' && listeners.has(fn)) {
        remove.call(this, type, listeners.get(fn), options)
        listeners.delete(fn)
      } else remove.call(this, type, fn, options)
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
  const search = page.getByRole('searchbox', { name: 'Search for components' })
  // 개발 모드에서 행의 접근 가능한 이름에 추가 작업 단축키가 붙는다.
  const story = name => page.getByRole('treegrid').getByRole('row')
    .filter({ has: page.getByText(name, { exact: true }) })
  const controls = page.getByRole('tab', { name: /Controls/ })
  const reset = page.getByRole('button', { name: 'Reset controls' })
  const radio = name => page.getByRole('radio', { name, exact: true }).check()
  const slider = name => page.getByRole('slider', { name, exact: true })
  const stats = () => frame.locator('body').evaluate(() => {
    const { calls, listeners, timers, forwarded } = window.tripStats
    return { calls, listeners: listeners.size, timers: timers.size, forwarded }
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
  await trigger.press('ControlOrMeta+k')
  assert.equal(await dialog.count(), 0)
  assert.equal((await stats()).forwarded, 1)
  await search.and(page.locator(':focus')).waitFor()
  await page.keyboard.press('Escape')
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
  const forwarded = (await stats()).forwarded
  await trigger.focus()
  for (const [shortcut, action] of [['Meta+k', 'Escape'], ['Control+k', 'Enter']]) {
    await page.keyboard.press(shortcut)
    await input.waitFor()
    assert(await input.evaluate(el => document.hasFocus() && el === document.activeElement))
    await page.keyboard.type('next')
    assert.equal(await input.inputValue(), 'next')
    assert.equal(await search.inputValue(), '')
    assert.equal((await stats()).forwarded, forwarded)
    if (action === 'Enter') await capture('palette-shortcut')
    await page.keyboard.press(action)
    await dialog.waitFor({ state: 'hidden' })
    assert(await trigger.evaluate(el => document.hasFocus() && el === document.activeElement))
  }
  await frame.getByRole('textbox', { name: '오래된 책방 메모' }).waitFor()
  await reset.click()
  await frame.getByRole('textbox', { name: '해안 산책로 메모' }).waitFor()

  await story('맞춤 · 명령 설명과 실행 상태').click()
  await frame.locator('.trip-menu').waitFor()
  await radio('검색 키워드')
  await radio('파랑')
  await slider('radius').press('End')
  await radio('첫 실행 실패')
  await frame.getByText(/명령별 첫 실행/).waitFor()
  await slider('delay').press('Home')
  await page.waitForFunction(() => new URLSearchParams(location.search).get('args')?.split(';').includes('delay:100'))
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
  await story('Search & Selection').click()
  await story('기본 · 독서 모임').click()
  await frame.locator('.club-shelf').waitFor()
  await frame.getByRole('button', { name: '초기화' }).press('Alt+j')
  assert.deepEqual(await stats(), { ...before, listeners: 0 })
  assert.equal(await dialog.count(), 0)
  console.log('  Alt+J 구독 1 → 0 · 이탈 후 추가 호출 0회 · 3초 실행 타이머 1 → 0')
}
