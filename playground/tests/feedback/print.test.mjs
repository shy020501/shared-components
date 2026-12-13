import assert from 'node:assert/strict'

const button = (root, name) => root.getByRole('button', { name, exact: true })
const focus = async locator => assert(await locator.evaluate(el => el === document.activeElement))

export default async function print({ page, openStory, capture }) {
  const toast = page.getByRole('button', { name: /^알림 닫기/ })
  const proof = button(page, '시안 보기')
  const clear = button(page, '기록 비우기')
  const run = button(page, '검사 시작')
  const cancel = button(page, '취소')
  const dialog = page.getByRole('dialog')
  const empty = button(page, '예시 기록 불러오기')

  for (const view of ['default', 'custom']) {
    const custom = view === 'custom'
    const id = 'feedback--' + view
    const confirm = button(page, custom ? '기록 삭제' : '확인')
    await openStory(id)
    await capture(id)
    await proof.press('Enter')
    await focus(button(page, '닫기'))
    await page.keyboard.press('Tab')
    await focus(button(page, '닫기'))
    assert.equal(await dialog.locator('.print-tools').count(), Number(custom))
    assert.match(await dialog.ariaSnapshot(), /해안 사진전 07\.12/)
    await capture(id + '-proof')
    await page.keyboard.press('Escape')
    await dialog.waitFor({ state: 'detached' })
    await focus(proof)
    await proof.press('Enter')
    await button(page, '닫기').click()
    await focus(proof)
    await run.click()
    await page.getByRole('status').filter({ hasText: custom ? '검사 중' : '불러오는 중' }).waitFor()
    await button(page, '검사 중단').click()
    await empty.waitFor()
    await empty.click()
    await focus(run)
    await page.getByText(/예시 · 재단선/).waitFor()
    await run.press('Enter')
    await toast.waitFor()
    assert.equal(await page.locator('.print-toast').count(), Number(custom))
    await capture(id + '-toast')
    if (custom) {
      await page.getByRole('alert').filter({ hasText: '색상 프로필' }).waitFor()
      await toast.click()
      await button(page, '다시 시도').click()
      await page.getByRole('status').filter({ hasText: '기본 색상 프로필' }).waitFor()
      await capture(id + '-retry')
    }
    await toast.focus()
    await page.keyboard.press('Enter')
    await focus(run)
    assert.equal(await toast.count(), 0)
    for (const exit of ['Escape', '취소', '확인']) {
      await clear.press('Enter')
      await focus(cancel)
      await page.keyboard.press('Shift+Tab')
      await focus(confirm)
      await page.keyboard.press('Tab')
      await focus(cancel)
      assert.equal(await dialog.locator('.print-decide').count(), Number(custom))
      await capture(id + '-confirm-' + exit)
      if (exit === 'Escape') await page.keyboard.press('Escape')
      else await (exit === '확인' ? confirm : cancel).click()
      await dialog.waitFor({ state: 'detached' })
      await focus(clear)
      assert.equal(await empty.count(), Number(exit === '확인'))
    }
    await capture(id + '-return')
    await page.setViewportSize({ width: 320, height: 850 })
    await openStory(id, { globals: 'theme:dark', args: 'delay:1;durationMs:-1;radius:999;message:!null' })
    await page.addStyleTag({ content: 'body { font-family: sans-serif !important }' })
    await run.click()
    await toast.waitFor()
    assert(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth))
    await page.getByText(/알림 직접 닫기/).waitFor()
    await capture(id + '-narrow')

    await page.setViewportSize({ width: 320, height: 568 })
    await openStory(id, { args: 'delay:250;durationMs:0' })
    await run.click()
    await toast.waitFor()
    await (custom ? button(page, '다시 시도') : run).click()
    await toast.nth(1).waitFor()
    await capture(id + '-two-toasts')
    for (const control of [proof, run, clear]) {
      await control.focus()
      assert(await control.evaluate(el => {
        const { left, top, width, height } = el.getBoundingClientRect()
        return [0.15, 0.5, 0.85].every(y => [0.15, 0.5, 0.85].every(x =>
          el.contains(document.elementFromPoint(left + width * x, top + height * y))))
      }), '직접 닫는 알림 두 개가 주요 버튼을 가리면 안 됩니다.')
    }
    await proof.click()
    await button(page, '닫기').click()
    await clear.click()
    await cancel.click()
    await run.click()
    await toast.nth(2).waitFor()
    await toast.first().click()
    assert.equal(await toast.count(), 2)
    await page.setViewportSize({ width: 1440, height: 960 })
  }

  // Observe the actual visible lifetime independently of Playwright polling.
  for (const tone of ['info', 'success', 'warning', 'error']) {
    const duration = tone === 'info' ? 5000 : 650
    await openStory('feedback--default', { args: 'tone:' + tone + ';delay:250' +
      (tone === 'info' ? '' : ';durationMs:' + duration) })
    await page.locator('.print-desk [aria-live="polite"]').evaluate(stack => {
      let start
      const watcher = new MutationObserver(() => {
        if (stack.childElementCount) start = performance.now()
        else {
          window.lifetime = performance.now() - start
          watcher.disconnect()
        }
      })
      watcher.observe(stack, { childList: true })
    })
    await run.click()
    await toast.waitFor()
    assert.equal(await page.locator('[aria-live="polite"] [data-tone]').getAttribute('data-tone'), tone)
    await page.locator('.print-log [data-tone="' + tone + '"]').waitFor()
    if (tone === 'warning') {
      await toast.focus()
      await page.waitForTimeout(duration + 100)
      await focus(toast)
      await run.focus()
    }
    await toast.waitFor({ state: 'detached' })
    const elapsed = Math.round(await page.evaluate(() => window.lifetime))
    assert(elapsed >= (tone === 'warning' ? duration * 2 : duration) - 20 && elapsed < duration * 2 + 2000)
    console.log('  Toast', tone, duration, 'ms →', elapsed, 'ms', tone === 'warning' ? '(초점 정지 포함)' : '')
    assert.equal(await page.locator('.print-log [data-tone]').count(), 1)
  }
}
