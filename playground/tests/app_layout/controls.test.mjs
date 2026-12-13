import assert from 'node:assert/strict'
import ts from 'typescript'
import { checkCopy } from './copied.mjs'

export default async function controls({ page, baseURL, capture }) {
  // Count only the Layout queries exercised here, inside each isolated document.
  await page.addInitScript(() => {
    window.layoutListeners = 0
    for (const method of ['addEventListener', 'removeEventListener']) {
      const original = MediaQueryList.prototype[method]
      MediaQueryList.prototype[method] = function (...args) {
        if (args[0] === 'change' && ['(min-width: 48rem)', '(min-width: 1500px)'].includes(this.media)) {
          window.layoutListeners += method === 'addEventListener' ? 1 : -1
        }
        return original.apply(this, args)
      }
    }
  })
  await page.goto(baseURL)
  const frame = page.frameLocator('#storybook-preview-iframe')
  const layout = frame.locator('.sc-app-layout')
  const nav = frame.getByRole('navigation')
  const controls = page.getByRole('tab', { name: /Controls/ })
  const reset = page.getByRole('button', { name: 'Reset controls' })
  const side = page.getByRole('radio', { name: 'side' })
  const top = page.getByRole('radio', { name: 'top' })
  const slider = name => page.getByRole('slider', { name })
  const waitForWidth = width => page.waitForFunction(w => {
    const doc = document.querySelector('#storybook-preview-iframe').contentDocument
    return doc.querySelector('aside')?.getBoundingClientRect().width === w
  }, width)
  const code = async (part, screenshot) => {
    await page.getByRole('tab', { name: 'Code' }).click()
    const snippet = page.getByRole('tabpanel').locator('pre').first()
    await snippet.filter({ hasText: part }).waitFor()
    const text = await snippet.innerText()
    assert.match(text, /import \{ AppLayout \} from "@shared-components\/app-layout"/)
    assert.match(text, /<AppLayout/)
    const result = ts.transpileModule(text, {
      compilerOptions: { jsx: ts.JsxEmit.ReactJSX }, reportDiagnostics: true, fileName: 'Example.tsx',
    })
    assert.deepEqual(result.diagnostics.map(d => d.messageText), [])
    await capture(screenshot)
    await controls.click()
    return text
  }

  const listeners = () => layout.evaluate(() => window.layoutListeners)
  await nav.waitFor()
  assert.equal(await listeners(), 1)
  await controls.click()
  await top.check()
  await frame.locator('[data-panel-placement="top"]').waitFor()
  assert.equal(await nav.evaluate(el => getComputedStyle(el).display), 'flex')
  await capture('top')
  await side.check()
  await waitForWidth(256)
  await slider('sidebarWidth').press('Home')
  await waitForWidth(160)
  await slider('gap').press('End')
  await frame.locator('.desk[style*="3rem"]').waitFor()
  await nav.getByRole('link', { name: '발행 예약' }).click()
  await frame.getByText('주말의 섬 여행').waitFor()
  await page.getByRole('radio', { name: '완료부터' }).check()
  await nav.getByRole('link').first().filter({ hasText: '발행 완료' }).waitFor()
  await capture('side')
  const changed = await code('useState("scheduled")', 'code')
  assert(changed.indexOf('#published') < changed.indexOf('#review'))
  await checkCopy(page, baseURL, changed, {
    width: 160, gap: '48px', color: 'rgb(22, 69, 154)', background: 'rgb(237, 244, 255)', heading: '발행 예약 2',
  })
  await page.getByRole('combobox', { name: 'activeId' }).selectOption({ label: '발행 완료' })
  await frame.getByText('과수원의 아침').waitFor()
  await page.getByRole('row', { name: /^publication/ }).getByRole('textbox').fill('서가')
  await frame.getByText('서가').waitFor()
  for (const name of ['header', 'sidebar']) await page.getByRole('switch', { name }).press('Space')
  await frame.locator('.desk-deadline').waitFor({ state: 'detached' })
  assert.equal(await layout.locator('header').count(), 0)
  await page.getByRole('button', { name: 'Set number' }).click()
  const field = page.getByRole('spinbutton')
  assert.equal(await field.getAttribute('min'), '1')
  await field.fill('1500')
  await field.press('Tab')
  const toggle = frame.getByRole('button', { name: '메뉴 열기' })
  await toggle.waitFor()
  await field.press('ControlOrMeta+a')
  await page.keyboard.press('Backspace')
  await page.keyboard.press('Tab')
  await toggle.click()
  await code('breakpointPx={1500}', 'empty-breakpoint')
  assert.equal(await listeners(), 1)
  await capture('breakpoint')
  await reset.click()
  await waitForWidth(256)
  await frame.getByText('여백 매거진').waitFor()
  await frame.locator('.desk-deadline').waitFor()
  await nav.locator('[aria-current="page"]').filter({ hasText: '검토 대기' }).waitFor()
  assert.equal(await layout.evaluate(el => getComputedStyle(el).gap), '16px')
  assert(await side.isChecked())
  await capture('reset')
  const initial = await code('useState("review")', 'reset-code')
  assert.doesNotMatch(initial, /--sc-app-layout-|breakpointPx|renderNavigationItem/)

  await page.getByText('맞춤 · 표지 편집', { exact: true }).click()
  await frame.locator('.desk-edition').waitFor()
  const marker = nav.locator('[aria-current] .desk-link span')
  assert.equal(await marker.innerText(), '3')
  await side.check()
  await waitForWidth(256)
  const count = await code('panelPlacement="side"', 'count-code')
  assert.match(count, /검토 대기 3/)
  await checkCopy(page, baseURL, count, {
    width: 256, gap: '16px', color: 'rgb(65, 72, 198)', background: 'rgb(237, 237, 255)', heading: '검토 대기 3',
  })
  await page.getByRole('radio', { name: '순번' }).check()
  await marker.filter({ hasText: '01' }).waitFor()
  const custom = await code('검토 대기 01', 'custom-code')
  assert.match(custom, /renderNavigationItem/)
  assert.match(custom, /var\(--pg-accent, #4148c6\)/)
  await page.getByRole('radio', { name: '포레스트' }).check()
  await frame.locator('.desk[style*="#115746"]').waitFor()
  await slider('sidebarWidth').press('End')
  await waitForWidth(384)
  await slider('gap').press('End')
  await frame.locator('.desk[style*="3rem"]').waitFor()
  await page.getByRole('radio', { name: '완료부터' }).check()
  await marker.filter({ hasText: '03' }).waitFor()
  const numbered = await code('검토 대기 03', 'forest-code')
  await checkCopy(page, baseURL, numbered, {
    width: 384, gap: '48px', color: 'rgb(17, 87, 70)', background: 'rgb(220, 245, 232)', heading: '검토 대기 3',
  })
  await page.getByRole('radio', { name: '이름' }).check()
  await marker.waitFor({ state: 'detached' })
  await reset.click()
  await marker.filter({ hasText: '3' }).waitFor()
  await page.getByText('기본 · 원고 관리', { exact: true }).click()
  await frame.locator('.desk-bar').waitFor()
  assert.equal(await frame.locator('.desk-link').count(), 0)
  assert.equal(await listeners(), 1)
  await page.getByRole('button', { name: /Viewport size/ }).click()
  await page.getByRole('option', { name: '모바일' }).click()
  const open = frame.getByRole('button', { name: '메뉴 열기' })
  await open.click()
  await nav.waitFor()
  await reset.click()
  await open.waitFor()
  assert.equal(await listeners(), 1)
}
