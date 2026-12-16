import assert from 'node:assert/strict'

export default async function toolbar({ page, baseURL, capture }) {
  await page.goto(baseURL)
  const story = page.frameLocator('#storybook-preview-iframe')
  await story.locator('.pg-frame[data-component="app_layout"]').waitFor()
  await page.getByRole('tab', { name: /Controls/ }).waitFor()
  assert.equal(new URL(page.url()).searchParams.get('path'), '/story/app-layout--default')
  const home = await page.getByRole('link', { name: 'Shared Components' }).getAttribute('href')
  assert.equal(new URL(home, baseURL).href, baseURL + '?path=/story/app-layout--default')
  await capture('manager')

  await story.getByRole('button', { name: '사용 문서' }).click()
  const guide = story.getByRole('dialog')
  await guide.getByRole('heading', { name: /Application Layout/ }).waitFor()
  assert.match(await guide.getByText(/GitHub 원문/).getAttribute('href'), /app_layout\/README.md$/)
  await capture('guide')
  await page.keyboard.press('Escape')
  await guide.waitFor({ state: 'hidden' })

  for (const [name, width] of [['모바일', 390], ['태블릿', 768], ['데스크톱', 1280]]) {
    await page.getByRole('button', { name: /Viewport size/ }).click()
    await page.getByRole('option', { name }).click()
    await page.waitForFunction(w => document.querySelector('#storybook-preview-iframe').contentWindow.innerWidth === w, width)
    const button = story.getByRole('button', { name: '메뉴 열기' })
    await button.waitFor({ state: width < 768 ? 'visible' : 'hidden' })
    await capture('viewport-' + width)
  }
  // Like a second render after Reset, a theme change sends a fresh snapshot
  // of the same TSX. Keep the existing code view instead of replacing it.
  await page.getByRole('tab', { name: 'Code', exact: true }).click()
  const snippet = page.getByRole('tabpanel').locator('pre:visible').first()
  const original = await snippet.elementHandle()
  for (const [label, theme] of [['다크', 'dark'], ['라이트', 'light']]) {
    await page.getByRole('button', { name: /예제 테마/ }).click()
    await page.getByText(label, { exact: true }).click()
    await story.locator(`html[data-pg-theme="${theme}"]`).waitFor()
    await capture('theme-' + theme)
    assert(await snippet.evaluate((node, first) => node === first, original), '동일한 예제 코드가 교체됐습니다.')
  }
  await original.dispose()
}
