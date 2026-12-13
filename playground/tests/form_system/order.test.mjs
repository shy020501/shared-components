import assert from 'node:assert/strict'
import { renderConsumer } from '../shared/consumer.mjs'

export default async function order({ page, openStory, baseURL, capture }) {
  const title = root => root.getByLabel('작업명', { exact: true })
  const copies = root => root.getByLabel('인쇄 수량 (부)')
  const submit = root => root.locator('button[type=submit]')
  const alert = page.getByRole('alert')
  const count = n => page.getByText('로컬 제출 ' + n + '회').waitFor()
  for (const variant of ['default', 'custom']) {
    const custom = variant === 'custom'
    await openStory('form-system--' + variant)
    await page.setViewportSize({ width: 320, height: 840 })
    assert(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth))
    assert.equal(await page.getByRole('combobox').count(), Number(custom))
    await title(page).fill(' ')
    await copies(page).press('Enter')
    await alert.getByText('작업명을 입력하세요.').waitFor()
    assert(await title(page).evaluate(el => el === document.activeElement))
    assert.equal(await copies(page).getAttribute('aria-invalid'), 'true')
    assert.equal(await copies(page).evaluate(el => el.ariaDescribedByElements.length), 2)
    await count(0)
    if (custom) await page.getByRole('button', { name: '작업명 수정' }).press('Space')
    await capture('form-' + variant + '-errors')
    await title(page).fill('종이 정원')
    await copies(page).fill(custom ? '29' : '9')
    await submit(page).click()
    await page.locator('input[name=copies]:focus').waitFor()
    assert.equal(await alert.locator('p').count(), 1)
    if (custom) await page.getByRole('combobox').selectOption({ label: '백색 아트지' })
    await copies(page).fill('500')
    await page.locator('form').evaluate(form => {
      form.requestSubmit()
      form.requestSubmit()
    })
    await count(1)
    assert(await title(page).isDisabled())
    assert.equal(await page.locator('form').getAttribute('aria-busy'), 'true')
    await page.locator('form').evaluate(form => { form.reset(); form.requestSubmit() })
    await alert.getByText(/제출하지 못했습니다/).waitFor()
    await count(1)
    assert.equal(await title(page).inputValue(), '종이 정원')
    await page.getByRole('button', { name: '다시 접수' }).press('Enter')
    await count(2)
    await page.getByText(custom ? /접수 완료 · 종이 정원 · 500부 · 백색 아트지/ : /접수 완료 · 종이 정원 · 500부/).waitFor()
    assert.equal(await alert.count(), 0)
    await capture('form-' + variant + '-retry')
    await page.getByRole('button', { name: '초기화' }).click()
    await count(0)
    assert.equal(await title(page).inputValue(), custom ? '골목 산책 지도' : '')
    assert.equal(await copies(page).inputValue(), '')
    assert.equal(await copies(page).evaluate(el => el.ariaDescribedByElements.length), 1)
    console.log('  Form', variant, '첫 오류 작업명 → 수량, 호출 0 → 중복·실패 1 → 성공 2 → 초기화 0')
  }

  await page.setViewportSize({ width: 1440, height: 960 })
  await openStory('form-system--default', { args: 'minimum:9999;delay:-1;gap:9999' })
  await page.getByText('최소 100부 · 최대 500부').waitFor()
  assert.equal(await page.locator('fieldset').evaluate(el => getComputedStyle(el).gap), '32px')

  await page.addInitScript(() => {
    const schedule = window.setTimeout
    const clear = window.clearTimeout
    const active = new Set()
    window.setTimeout = (callback, delay, ...args) => {
      if (delay !== 3000) return schedule(callback, delay, ...args)
      const timer = schedule(() => { active.delete(timer); callback(...args) }, delay)
      active.add(timer)
      return timer
    }
    window.clearTimeout = timer => { active.delete(timer); clear(timer) }
    window.activeOrders = active
  })
  await page.goto(baseURL + '?path=/story/form-system--default')
  const frame = page.frameLocator('#storybook-preview-iframe')
  const active = () => frame.locator('.pg-example').evaluate(() => window.activeOrders.size)
  await title(frame).waitFor()
  await page.getByRole('tab', { name: /Controls/ }).click()
  for (const name of ['stock', 'columns', 'failFirst']) await page.getByRole('switch', { name }).press('Space')
  for (const name of ['minimum', 'gap', 'delay']) await page.getByRole('slider', { name }).press('End')
  await page.getByRole('row', { name: /^title/ }).getByRole('textbox').fill('해안 산책')
  await frame.locator('.print-columns select').waitFor()
  await frame.getByText('최소 100부 · 최대 500부').waitFor()
  await page.waitForFunction(() =>
    document.querySelector('#storybook-preview-iframe').contentDocument
      .querySelector('input[name=title]')?.value === '해안 산책')
  await copies(frame).fill('99')
  await submit(frame).click()
  await frame.getByRole('alert').filter({ hasText: '100부터' }).waitFor()
  await copies(frame).fill('100')
  await submit(frame).click()
  await frame.getByText('응답 대기 중').waitFor()
  assert.equal(await active(), 1)
  await frame.getByRole('button', { name: '취소하고 새로 시작' }).click()
  assert.equal(await active(), 0)
  assert.equal(await copies(frame).inputValue(), '')
  await page.getByRole('tab', { name: 'Code' }).click()
  const source = await page.getByRole('tabpanel').locator('pre').filter({ hasText: '해안 산책' }).first().innerText()
  await renderConsumer(page, baseURL, source + `
    import { createRoot } from 'react-dom/client'
    createRoot(document.getElementById('root')).render(<Example />)
  `, async consumer => {
    assert.equal(await title(consumer).inputValue(), '해안 산책')
    assert.equal(await consumer.locator('.print-columns').evaluate(el => getComputedStyle(el).gap), '32px')
    await copies(consumer).fill('100')
    await submit(consumer).click()
    await consumer.getByText(/접수 완료 · 해안 산책 · 100부 · 미색 모조지/).waitFor()
  })
  await page.getByRole('tab', { name: /Controls/ }).click()
  await copies(frame).fill('100')
  await submit(frame).click()
  await frame.getByText('응답 대기 중').waitFor()
  await page.getByText('맞춤 · 소책자 제작 의뢰', { exact: true }).click()
  await frame.getByRole('heading', { name: '소책자 제작 의뢰' }).waitFor()
  assert.equal(await active(), 0)
  await page.getByText('기본 · 포스터 인쇄 신청', { exact: true }).click()
  await frame.getByRole('heading', { name: '포스터 인쇄 신청' }).waitFor()
  await page.getByRole('button', { name: 'Reset controls' }).click()
  await frame.getByText('최소 10부 · 최대 500부').waitFor()
  assert.equal(await title(frame).inputValue(), '')
  assert.equal(await frame.getByRole('combobox').count(), 0)
}
