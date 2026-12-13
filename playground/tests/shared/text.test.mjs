import assert from 'node:assert/strict'

// 작업명·대관 문구·완료 버튼은 각 화면의 검사에서 복사본과 함께 확인한다.
const limits = [
  ['app-layout', 'publication', 40],
  ['command-palette', 'title', 40],
  ['data-table', 'caption', 40],
  ['drag-drop', 'title', 40],
  ['feedback', 'message', 90],
  ['feedback', 'confirmLabel', 16],
  ['feedback', 'emptyTitle', 60],
  ['file-preview', 'title', 40],
  ['file-upload', 'title', 40],
  ['search-selection', 'label', 36],
  ['tree-view', 'query', 60],
]

export default async function text({ page, baseURL }) {
  const controls = page.getByRole('tab', { name: /Controls/ })
  const code = page.getByRole('tab', { name: 'Code', exact: true })
  const panel = page.getByRole('tabpanel').locator('pre')
  for (const [story, field, max] of limits) {
    await page.goto(baseURL + '?path=/story/' + story + '--default')
    await page.frameLocator('#storybook-preview-iframe').locator('.pg-example > :visible').first().waitFor()
    const input = page.getByRole('row', { name: new RegExp('^' + field + '\\b') }).getByRole('textbox')
    const exact = '가'.repeat(max - 1) + '🇰🇷'
    const prefix = '나'.repeat(max - 1) + '👩‍💻'
    for (const [value, expected] of [[exact, exact], [prefix + '끝', prefix]]) {
      await controls.click()
      await input.fill(value)
      await code.click()
      const literal = JSON.stringify(expected)
      const source = await panel.filter({ hasText: literal }).first().innerText()
      assert(source.includes(literal), story + ' ' + field)
    }
  }
  console.log('  결합 문자 경계·초과 → Controls와 Code 일치', limits.length, '개 설정')
}
