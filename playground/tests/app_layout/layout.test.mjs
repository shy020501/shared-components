import assert from 'node:assert/strict'

export default async function layout({ page, openStory, capture }) {
  const toggle = page.getByRole('button', { name: /^메뉴 / })
  const panel = page.getByRole('complementary')
  const focus = locator => locator.evaluate(el => el === document.activeElement)
  const resize = width => page.setViewportSize({ width, height: 850 })
  const noOverflow = async () => {
    assert(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth &&
      [...document.querySelectorAll('.desk *')].every(el => el.scrollWidth <= el.clientWidth + 1 || !el.clientWidth)))
  }

  await openStory('app-layout--default')
  const link = page.getByRole('link', { name: '검토 대기' })
  assert.deepEqual(await link.evaluate(el => {
    const style = getComputedStyle(el)
    return [style.color, style.backgroundColor, style.padding]
  }), ['rgb(22, 69, 154)', 'rgb(237, 244, 255)', '10px 14px'])
  assert.equal((await panel.boundingBox()).width, 256)
  await resize(768)
  await link.focus()
  await resize(767)
  await toggle.waitFor()
  assert(await focus(toggle))
  await resize(768)
  await panel.waitFor()
  assert(await focus(panel))
  await resize(320)
  await toggle.waitFor()
  await toggle.press('Enter')
  await page.keyboard.press('Tab')
  assert(await focus(link))
  await noOverflow()
  await capture('menu')
  await page.keyboard.press('Escape')
  await panel.waitFor({ state: 'hidden' })
  assert(await focus(toggle))
  await capture('escape-focus')
  await toggle.press('Space')
  await page.getByRole('link', { name: '발행 예약' }).press('Enter')
  await page.getByText('햇빛을 담는 집').waitFor()
  assert(await focus(toggle))
  assert.equal(await toggle.getAttribute('aria-expanded'), 'false')
  await noOverflow()
  await capture('navigation-focus')

  await openStory('app-layout--custom', { globals: 'theme:dark' })
  await page.addStyleTag({ content: '.desk { font-family: "Missing Test Font", sans-serif }' })
  await toggle.click()
  await page.getByRole('link', { name: '발행 완료 1', exact: true }).click()
  await page.getByText('과수원의 아침').waitFor()
  await noOverflow()
  await capture('custom-mobile')
  await resize(1280)
  await panel.waitFor()
  assert.equal(await page.locator('nav [aria-current] .desk-link span').innerText(), '1')
  await noOverflow()
  for (const anchor of await page.getByRole('link').all()) {
    assert.equal(await anchor.getAttribute('aria-label'), (await anchor.innerText()).replace(/\s+/g, ' '))
  }
  await capture('custom-dark')
  await resize(320)
  await openStory('app-layout--custom', {
    args: 'panelPlacement:side;breakpointPx:1;gap:3;sidebarWidth:24;publication:' + 'A'.repeat(55),
  })
  await panel.waitFor()
  assert.equal((await page.locator('header strong').innerText()).length, 40)
  await noOverflow()
  await resize(1280)
  await openStory('app-layout--default', { args: 'panelPlacement:nope;breakpointPx:-1;sidebarWidth:999;gap:999;activeId:bad' })
  await link.waitFor()
  assert.equal((await panel.boundingBox()).width, 256)
  assert.equal(await page.locator('.sc-app-layout').evaluate(el => getComputedStyle(el).gap), '16px')
}
