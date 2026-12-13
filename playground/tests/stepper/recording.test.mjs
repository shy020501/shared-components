import assert from 'node:assert/strict'
import { renderConsumer } from '../shared/consumer.mjs'

const button = (root, name) => root.getByRole('button', { name, exact: true })
const status = (root, text) => root.getByRole('status').filter({ hasText: text }).waitFor()
const steps = root => root.locator('.studio ol li, .studio select option')
const focus = locator => locator.evaluate(el => el === document.activeElement)
const mount = `
  import { createRoot } from 'react-dom/client'
  createRoot(document.getElementById('root')).render(<Example />)
`

export default async function recording({ page, openStory, capture, baseURL }) {
  await page.addInitScript(() => {
    const schedule = window.setTimeout
    const clear = window.clearTimeout
    const timers = new Set()
    window.setTimeout = (callback, delay, ...args) => {
      if (delay !== 3000) return schedule(callback, delay, ...args)
      const timer = schedule(() => { timers.delete(timer); callback(...args) }, delay)
      timers.add(timer)
      return timer
    }
    window.clearTimeout = id => { timers.delete(id); clear(id) }
    window.studioTimers = timers
    // Count the listeners attached to the same signal as the host's validator.
    const listen = AbortSignal.prototype.addEventListener
    const unlisten = AbortSignal.prototype.removeEventListener
    const listeners = new Set()
    AbortSignal.prototype.addEventListener = function (type, listener, options) {
      if (type === 'abort' && timers.size) {
        listeners.add(listener)
        listen.call(this, type, () => listeners.delete(listener), { once: true })
      }
      return listen.call(this, type, listener, options)
    }
    AbortSignal.prototype.removeEventListener = function (type, listener, options) {
      listeners.delete(listener)
      return unlisten.call(this, type, listener, options)
    }
    window.studioListeners = listeners
  })

  for (const view of ['default', 'custom', 'headless']) {
    const id = 'stepper--' + view
    const hook = view === 'headless'
    const custom = view === 'custom'
    const jump = root => hook ? root.getByRole('combobox').selectOption('review')
      : root.getByRole('button', { name: /예약 확인/ }).click()
    await page.setViewportSize({ width: 320, height: 900 })
    await openStory(id, { globals: 'theme:dark', args: 'count:999;rehearsal:true;delay:1' })
    assert.equal(await steps(page).count(), 5)
    assert(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth))
    if (!hook) assert.equal(await page.locator('[data-orientation]').getAttribute('data-orientation'),
      custom ? 'vertical' : 'horizontal')
    await button(page, '오후 2시').press('Space')
    await jump(page)
    await page.getByRole('alert').filter({ hasText: '조회에 실패' }).waitFor()
    assert(await focus(page.getByRole('alert')))
    await capture(id + '-error')
    await button(page, '다음').press('Enter')
    await status(page, '1/5단계 통과')
    assert(await focus(page.locator('h2')))
    await button(page, '이전').click()
    await status(page, '0/5단계 통과')
    assert.equal(await button(page, '오후 2시').getAttribute('aria-pressed'), 'true')
    await jump(page)
    await status(page, '4/5단계 통과')
    await page.getByText(/오후 2시 · 콘덴서 마이크 · 10분 · 원본만 받기/).waitFor()
    const finish = button(page, view === 'default' ? '완료' : '예약 확정')
    await finish.press('Enter')
    await page.getByText(/예약 완료 · 오후 2시/).waitFor()
    assert(await finish.isDisabled())
    assert.equal(await page.getByRole('progressbar').getAttribute('value'), '100')
    await capture(id + '-complete')
    await button(page, '처음부터').click()
    await status(page, '0/5단계 통과')

    await page.setViewportSize({ width: 1440, height: 960 })
    await page.goto(baseURL + '?path=/story/' + id)
    const root = page.frameLocator('#storybook-preview-iframe')
    await root.locator('.studio').waitFor()
    const resources = () => root.locator('.pg-example').evaluate(() =>
      [window.studioTimers.size, window.studioListeners.size])
    const slide = (name, key) => page.getByRole('slider', { name }).press(key)
    const select = name => page.getByRole('radio', { name, exact: true }).check()
    const toggle = name => page.getByRole('switch', { name }).press('Space')
    await page.getByRole('tab', { name: /Controls/ }).click()
    await slide('count', 'Home')
    await status(root, custom ? '0/3단계' : '0/2단계')
    if (!custom) await toggle('rehearsal')
    await status(root, '0/3단계')
    assert.match((await steps(root).allTextContents()).join(' '), /리허설/)
    await button(root, '다음').click()
    await root.getByRole('alert').filter({ hasText: '조회에 실패' }).waitFor()
    await page.getByRole('radio', { name: '첫 조회 실패' }).focus()
    await page.keyboard.press('ArrowLeft')
    await root.getByText(/모든 시간에 예약/).waitFor()
    assert(await focus(page.getByRole('radio', { name: '통과', exact: true })))
    if (hook) await capture('stepper-headless-control-focus')
    if (hook) {
      await button(root, '다음').click()
      await status(root, '검증 중')
      const slider = page.getByRole('slider', { name: 'gap' })
      await slider.focus()
      await status(root, '1/3단계 통과')
      assert(await focus(slider))
    }
    await select('항상 차단')
    await root.getByText(/모든 시간대가 마감/).waitFor()
    await button(root, '다음').click()
    await root.getByRole('alert').filter({ hasText: '잔여 시간이 없습니다' }).waitFor()
    await select('통과')
    await root.getByText(/모든 시간에 예약/).waitFor()
    assert(await focus(page.getByRole('radio', { name: '통과', exact: true })))
    await button(root, '오후 5시').click()
    await button(root, '다음').click()
    await status(root, '1/3단계 통과')
    await slide('delay', 'End')
    await root.getByText(/3000ms · 모든 시간에 예약/).waitFor()
    assert(await focus(page.getByRole('slider', { name: 'delay' })))
    assert.equal(await button(root, '오후 5시').getAttribute('aria-pressed'), 'true')
    await button(root, '다음').click()
    await status(root, '검증 중')
    assert.deepEqual(await resources(), [1, 1])
    assert(await button(root, '다음').isDisabled())
    await toggle('rehearsal')
    await status(root, '0/2단계 통과')
    assert(await focus(page.getByRole('switch', { name: 'rehearsal' })))
    assert.equal(await button(root, '오후 5시').getAttribute('aria-pressed'), 'true')
    assert.deepEqual(await resources(), [0, 0])
    await button(root, '다음').click()
    await status(root, '검증 중')
    await button(root, '처음부터').click()
    assert.equal(await button(root, '오전 10시').getAttribute('aria-pressed'), 'true')
    assert.deepEqual(await resources(), [0, 0])
    await button(root, '다음').click()
    await status(root, '검증 중')
    const other = custom ? 'Headless · 녹음 순서 선택' : '맞춤 · 리허설 추가 예약'
    await page.getByText(other, { exact: true }).click()
    await root.locator(custom ? '.studio-console' : '[data-orientation=vertical]').waitFor()
    assert.deepEqual(await resources(), [0, 0])
    await page.getByText(['기본 · 녹음 시간 예약', '맞춤 · 리허설 추가 예약', 'Headless · 녹음 순서 선택'][
      custom ? 1 : hook ? 2 : 0
    ], { exact: true }).click()
    await status(root, '0/2단계 통과')
    await slide('delay', 'Home')
    await root.getByText(/250ms/).waitFor()
    await slide('gap', 'End')
    await root.locator('.studio-flow[style*="32px"]').waitFor()
    if (custom) {
      await toggle('labels')
      await root.locator('.studio ol small').first().waitFor({ state: 'detached' })
      await select('포도')
    }
    if (hook) await select('소나무')
    if (view === 'default') {
      await select('세로')
      await root.locator('[data-orientation=vertical]').waitFor()
    }
    const finishControl = page.getByRole('row', { name: /^finish/ }).getByRole('textbox')
    await finishControl.fill('확정하기')
    await page.getByRole('tab', { name: 'Code' }).click()
    const source = await page.getByRole('tabpanel').locator('pre').filter({ hasText: '확정하기' }).first().innerText()
    await renderConsumer(page, baseURL, source + mount, async consumer => {
      await status(consumer, '0/2단계 통과')
      const flow = consumer.locator(hook ? '.studio-console' : '.sc-stepper')
      assert.equal(await flow.evaluate(el => getComputedStyle(el).gap), '32px')
      if (view !== 'default') assert.equal(await button(consumer, '오전 10시').evaluate(el =>
        getComputedStyle(el).backgroundColor), custom ? 'rgb(101, 64, 145)' : 'rgb(17, 100, 87)')
      // The copied header sits on the consumer's own surface without Storybook tokens.
      await consumer.setViewportSize({ width: 390, height: 844 })
      for (const theme of ['light', 'dark']) {
        await consumer.addStyleTag({ content: theme === 'dark'
          ? 'body { color-scheme: dark; background: #101522; color: #f7f8ff; }'
          : 'body { color-scheme: light; background: #fff; color: #1b243c; }' })
        const header = await consumer.locator('.studio header').evaluate(el => {
          const text = getComputedStyle(document.body).color
          return [el, el.querySelector('h1'), el.querySelector('button')].every(node => {
            const style = getComputedStyle(node)
            return style.color === text && style.backgroundColor === 'rgba(0, 0, 0, 0)'
          })
        })
        assert(header, view + ' ' + theme + ' 헤더가 소비자의 글자색과 배경을 유지해야 합니다.')
        assert(await consumer.evaluate(() => document.documentElement.scrollWidth <= innerWidth))
      }
      await consumer.keyboard.press('Tab')
      const reset = button(consumer, '처음부터')
      assert(await focus(reset))
      assert(await reset.evaluate(el => {
        const style = getComputedStyle(el)
        return style.outlineStyle !== 'none' && style.outlineColor === style.color
      }))
      await jump(consumer)
      await button(consumer, '확정하기').click()
      await consumer.getByText('예약 완료 · 오전 10시').waitFor()
    })
    await page.getByRole('tab', { name: /Controls/ }).click()
    const checkFinish = async (expected, input = expected) => {
      await button(root, expected).waitFor()
      assert.equal(await finishControl.inputValue(), input)
      await page.getByRole('tab', { name: 'Code' }).click()
      await page.getByRole('tabpanel').getByRole('button', { name: /^Cop(y|ied!)/ }).click()
      const copied = await page.evaluate(() => navigator.clipboard.readText())
      assert(copied.includes(`"finish": "${expected}"`))
      assert.equal(copied.trim(), (await page.getByRole('tabpanel').locator('pre').first().innerText()).trim())
      await page.getByRole('tab', { name: /Controls/ }).click()
      assert.equal(await finishControl.inputValue(), input)
    }
    if (view === 'default') {
      await page.context().grantPermissions(['clipboard-read', 'clipboard-write'], { origin: new URL(baseURL).origin })
      await jump(root)
      await button(root, '확정하기').waitFor()
      for (const ending of ['😀', '\u1100\u1161']) {
        const exact = '가'.repeat(23) + ending
        const prefix = '나'.repeat(23) + ending
        const over = '  ' + prefix + '초과'
        await finishControl.fill(exact)
        await checkFinish(exact)
        await finishControl.fill(over)
        await checkFinish(prefix, over)
      }
    }
    await button(page, 'Reset controls').click()
    assert.equal(await finishControl.inputValue(), view === 'default' ? '완료' : '예약 확정')
    await status(root, view === 'default' ? '0/3단계' : '0/4단계')
    if (view === 'default') {
      await capture('stepper-finish-reset-controls')
      await jump(root)
      await root.getByRole('alert').filter({ hasText: '조회에 실패' }).waitFor()
      await jump(root)
      await checkFinish('완료')
      console.log('  Stepper 완료 문구 24자 경계·초과·Reset → 😀·분해형 한글 버튼과 복사한 Code 일치')
    }
    console.log('  Stepper', view, '5단계 재시도·완료, 3단계 차단, 2단계 전환·초기화·이탈 타이머 0, 복사본 완료')
  }
}
