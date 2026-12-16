import assert from 'node:assert/strict'
import { renderConsumer } from '../shared/consumer.mjs'

const open = root => root.locator('.rental button[aria-expanded]')
const output = root => root.locator('output')
const action = (root, name) => root.getByRole('button', { name })
const day = (root, locale, number) => action(root,
  new Intl.DateTimeFormat(locale, { dateStyle: 'full', timeZone: 'UTC' }).format(Date.UTC(2027, 3, number)))
const focus = locator => locator.evaluate(el => el === document.activeElement)

export default async function rental({ page, baseURL, openStory, capture }) {
  await page.setViewportSize({ width: 320, height: 900 })
  for (const locale of ['ko-KR', 'en-US']) {
    const english = locale === 'en-US'
    const apply = action(page, english ? /Apply$/ : /적용$/)
    const cancel = action(page, english ? /Cancel$/ : /취소$/)
    const clear = action(page, english ? /Clear$/ : /초기화$/)
    const cell = n => day(page, locale, n)
    for (const mode of ['date', 'range', 'time']) {
      const story = mode === 'date' ? 'default' : mode === 'range' ? 'custom' : 'time'
      await openStory('date-time-picker--' + story, { args: 'locale:' + locale, globals: 'theme:dark' })
      const initial = await output(page).innerText()
      await open(page).press('Enter')
      await apply.waitFor()
      assert(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth))
      assert.equal(await page.locator('.sc-dtp').getAttribute('lang'), locale)
      if (mode !== 'time') {
        assert(await focus(cell(10)))
        for (const n of [1, 14, 30]) assert(await cell(n).isDisabled())
        for (const n of [2, 29]) assert(await cell(n).isEnabled())
        await page.keyboard.press('ArrowRight')
        assert(await focus(cell(11)))
        await page.keyboard.press('Enter')
        if (mode === 'range') {
          assert(await apply.isDisabled())
          assert.equal(await cell(11).getAttribute('aria-pressed'), 'true')
          assert.match(await cell(11).innerText(), english ? /^11\s*✓/ : /^11일\s*✓/)
          assert.match(await cell(14).innerText(), /×/)
          await cell(9).click()
          await page.getByText(english ? /End date/ : /종료일은/).waitFor()
          await cell(15).click()
          await page.getByText(english ? /unavailable value/ : /선택할 수 없는/).waitFor()
          assert(await apply.isDisabled())
          await capture('range-' + locale + '-blocked')
          await cell(13).click()
          assert.equal(await cell(12).getAttribute('aria-pressed'), 'true')
          assert((await apply.boundingBox()).y < (await cell(11).boundingBox()).y)
          for (let i = 0; i < 6 && !await focus(apply); i++) await page.keyboard.press('Shift+Tab')
          assert(await focus(apply))
        }
      } else {
        const clock = page.locator('input[type=time]')
        assert(await focus(clock))
        for (const value of ['08:59', '12:30', '18:01']) {
          await clock.fill(value)
          assert.equal(await clock.getAttribute('aria-invalid'), 'true')
          assert(await apply.isDisabled())
        }
        await capture('time-' + locale + '-blocked')
        for (const value of ['09:00', '18:00']) {
          await clock.fill(value)
          assert(await apply.isEnabled())
        }
      }
      assert.equal(await output(page).innerText(), initial)
      await apply.press('Enter')
      const result = mode === 'time' ? '18:00' : mode === 'date' ? '2027-04-11' : '2027-04-11 ~ 2027-04-13'
      assert.equal(await output(page).innerText(), result)
      assert(await focus(open(page)))
      await open(page).click()
      await clear.click()
      await cancel.click()
      assert.equal(await output(page).innerText(), result)
      await open(page).click()
      await clear.click()
      await page.keyboard.press('Escape')
      assert(await focus(open(page)))
      await page.getByText('적용 1회').waitFor()
      await open(page).click()
      await clear.click()
      await apply.click()
      await page.getByText('적용 2회').waitFor()
      assert.equal(await output(page).innerText(), '선택 없음')
      console.log('  Picker', mode, locale, '경계·휴무, 적용', result, '취소·Escape 유지, 초기화 적용 null')
    }
  }

  await page.setViewportSize({ width: 1440, height: 960 })
  await openStory('date-time-picker--default', { args: 'mode:bad;min:bad;locale:bad;width:0' })
  await open(page).click()
  assert(await day(page, 'ko-KR', 2).isEnabled())
  assert.equal(await page.locator('.rental').evaluate(el => getComputedStyle(el).maxWidth), '288px')
  const root = page.frameLocator('#storybook-preview-iframe')
  const buttonReset = () => page.getByRole('button', { name: 'Reset controls' }).click()
  const controls = page.getByRole('tab', { name: /Controls/ })
  const closed = page.getByRole('switch', { name: 'closed' })
  for (const story of ['default', 'time', 'custom']) {
    const time = story === 'time'
    const range = story === 'custom'
    await page.goto(baseURL + '?path=/story/date-time-picker--' + story)
    await open(root).waitFor()
    await controls.click()
    await open(root).click()
    if (time) await root.locator('input[type=time]').fill('17:30')
    else await day(root, 'ko-KR', 2).click()
    if (range) await day(root, 'ko-KR', 5).click()
    await action(root, /적용$/).click()
    const applied = await output(root).innerText()
    await open(root).click()
    if (time) await root.locator('input[type=time]').fill('14:00')
    else await day(root, 'ko-KR', 10).click()
    const boundary = page.getByRole('combobox', { name: time ? 'earliest' : 'min', exact: true })
    await boundary.focus()
    await page.keyboard.press('End')
    await root.locator('.rental [aria-expanded=false]').waitFor()
    assert(await focus(boundary))
    if (time) {
      assert.equal(await output(root).innerText(), '17:30')
      await open(root).click()
      const latest = page.getByRole('combobox', { name: 'latest' })
      await latest.press('End')
      await root.locator('.rental [aria-expanded=false]').waitFor()
      assert(await focus(latest))
    }
    await output(root).filter({ hasText: '현재 조건에서 선택 불가' }).waitFor()
    assert((await output(root).innerText()).includes(applied))
    await root.getByText('적용 1회').waitFor()
    await capture('picker-' + story + '-constraint')
    await buttonReset()
    await open(root).filter({ hasText: time ? '10:30' : range ? '04-11' : '2027. 4. 10.' }).waitFor()
    await closed.press('Space')
    await root.locator('.rental p').filter({ hasText: /휴게|휴무/ }).waitFor({ state: 'detached' })
    await open(root).click()
    if (time) await root.locator('input[type=time]').fill('12:30')
    else if (range) {
      await day(root, 'ko-KR', 13).click()
      await day(root, 'ko-KR', 15).click()
    } else await day(root, 'ko-KR', 14).click()
    await action(root, /적용$/).click()
    const last = await output(root).innerText()
    await open(root).click()
    await closed.press('Space')
    await output(root).filter({ hasText: '현재 조건에서 선택 불가' }).waitFor()
    assert(await focus(closed))
    await page.keyboard.press('Space')
    await output(root).filter({ hasText: '선택 불가' }).waitFor({ state: 'detached' })
    assert.equal(await output(root).innerText(), last)
    await buttonReset()
    await root.getByText('적용 0회').waitFor()
    console.log('  Picker', story, '제약 변경 후 Controls 초점 유지, 마지막 적용값과 선택 불가 표시 확인')
  }

  const select = name => page.getByRole('radio', { name, exact: true }).check()
  const choose = (name, label) => page.getByRole('combobox', { name, exact: true }).selectOption({ label })
  const code = async (part, check) => {
    await page.getByRole('tab', { name: 'Code' }).click()
    const source = await page.getByRole('tabpanel').locator('pre').filter({ hasText: part }).first().innerText()
    await renderConsumer(page, baseURL, source + `
      import { createRoot } from 'react-dom/client'
      createRoot(document.getElementById('root')).render(<Example />)
    `, check)
    await page.getByRole('tab', { name: /Controls/ }).click()
  }
  await page.getByRole('tab', { name: /Controls/ }).click()
  await open(root).click()
  await day(root, 'ko-KR', 12).click()
  await choose('min', '2027-04-08')
  await root.locator('[aria-expanded=false]').waitFor()
  await choose('max', '2027-04-22')
  await root.getByText(/04-08 ~ 2027-04-22/).waitFor()
  await select('en-US')
  await select('아래')
  await select('자두')
  await root.locator('.rental[style*="#783765"]').waitFor()
  await open(root).click()
  const checkRange = async target => {
    const cell = n => day(target, 'en-US', n)
    for (const n of [7, 14, 23]) assert(await cell(n).isDisabled())
    for (const n of [8, 22]) assert(await cell(n).isEnabled())
    const save = action(target, /Save Apply/)
    assert((await save.boundingBox()).y > (await cell(22).boundingBox()).y)
    assert.equal(await save.evaluate(el => getComputedStyle(el).backgroundColor), 'rgb(120, 55, 101)')
    await cell(8).click()
    await cell(10).click()
    await save.click()
    assert.equal(await output(target).innerText(), '2027-04-08 ~ 2027-04-10')
  }
  await checkRange(root)
  await code('"tone": "plum"', async consumer => {
    await open(consumer).click()
    await checkRange(consumer)
  })
  await open(root).click()
  await day(root, 'en-US', 9).click()
  await select('date')
  await open(root).filter({ hasText: 'Apr 10, 2027' }).waitFor()
  await open(root).click()
  await day(root, 'en-US', 12).click()
  await action(root, /Save Apply/).click()
  assert.equal(await output(root).innerText(), '2027-04-12')
  await select('time')
  await open(root).filter({ hasText: '10:30' }).waitFor()
  assert.equal(await root.getByRole('grid').count(), 0)
  await choose('earliest', '10:00')
  await choose('latest', '16:00')
  await root.getByText(/10:00 ~ 16:00/).waitFor()
  await page.getByRole('switch', { name: 'closed' }).press('Space')
  await root.getByText('10:00 ~ 16:00', { exact: true }).waitFor()
  await code('"closed": false', async consumer => {
    await open(consumer).click()
    const clock = consumer.locator('input[type=time]')
    assert.equal(await clock.getAttribute('min'), '10:00')
    assert.equal(await clock.getAttribute('max'), '16:00')
    await clock.fill('12:30')
    await action(consumer, /Save Apply/).click()
    assert.equal(await output(consumer).innerText(), '12:30')
  })
  await open(root).click()
  await root.locator('input[type=time]').fill('15:00')
  await page.getByText('기본 · 스튜디오 대관일', { exact: true }).click()
  await open(root).filter({ hasText: '열기' }).waitFor()
  assert.equal(await root.locator('input[type=time]').count(), 0)
  await page.getByText('맞춤 · 연속 대관 기간', { exact: true }).click()
  await open(root).filter({ hasText: '10:30' }).waitFor()
  await page.getByRole('button', { name: 'Reset controls' }).click()
  await open(root).filter({ hasText: '수정' }).waitFor()
  assert.equal(await output(root).innerText(), '2027-04-10 ~ 2027-04-11')

  await page.context().grantPermissions(['clipboard-read', 'clipboard-write'], { origin: new URL(baseURL).origin })
  const label = page.getByRole('row', { name: /^label/ }).getByRole('textbox')
  const exact = '가'.repeat(29) + '😀'
  const prefix = '나'.repeat(29) + '😀'
  const toned = '다'.repeat(29) + '👍🏽'
  const tonedPrefix = '라'.repeat(29) + '👍🏽'
  for (const [input, expected] of [
    [exact, exact], ['  ' + prefix + '초과', prefix],
    [toned, toned], [tonedPrefix + '끝', tonedPrefix], [null, '연속 대관'],
  ]) {
    if (input === null) await buttonReset()
    else await label.fill(input)
    assert.equal(await label.inputValue(), input ?? expected)
    await open(root).filter({ hasText: expected + ' · ' }).waitFor()
    assert.equal((await open(root).innerText()).split(' · ')[0], expected)
    if (input === null) await capture('picker-label-reset-controls')
    await page.getByRole('tab', { name: 'Code' }).click()
    await page.getByRole('tabpanel').getByRole('button', { name: /^Cop(y|ied!)/ }).click()
    const copied = await page.evaluate(() => navigator.clipboard.readText())
    assert(copied.includes(`"label": "${expected}"`))
    assert.equal(copied.trim(), (await page.getByRole('tabpanel').locator('pre').first().innerText()).trim())
    await controls.click()
    assert.equal(await label.inputValue(), input ?? expected)
  }
  console.log('  Picker 대관 문구 30자 경계·초과·Reset → 😀·👍🏽 버튼과 복사한 Code 일치')
}
