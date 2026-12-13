import assert from 'node:assert/strict'
import { treeLabel } from './screens.mjs'

export default async function accessibility({ page }) {
  await page.setContent(`
    <div role="tree">
      <div id="parent" role="treeitem" aria-expanded="true" aria-label="문학">
        <div><span aria-hidden="true">▾</span><span hidden>숨김</span><strong>문학</strong></div>
        <div role="group"><div role="treeitem">소설</div></div>
      </div>
    </div>
  `)
  const check = () => treeLabel(page, page.locator('#parent'))
  assert.equal(await check(), '문학')
  await page.locator('strong').evaluate(el => el.before('추천 분야 '))
  await assert.rejects(check, /추천 분야 문학/)
}
