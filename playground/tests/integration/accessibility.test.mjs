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
  const parent = page.locator('#parent')
  const check = () => treeLabel(page, parent)
  assert.equal(await check(), '문학')
  const label = page.locator('strong')
  await label.evaluate(el => { el.innerHTML = '<span>문</span>학' })
  assert.equal(await label.innerText(), '문학')
  assert.equal(await check(), '문학')
  await parent.evaluate(el => el.setAttribute('aria-label', '문 학'))
  await assert.rejects(check, /문학/)
  await label.evaluate(el => { el.innerHTML = '<span>문</span> 학' })
  assert.equal(await check(), '문 학')
  await label.evaluate(el => { el.innerHTML = '문<br>학' })
  assert.equal(await check(), '문 학')
  await parent.evaluate(el => el.setAttribute('aria-label', '문학'))
  await assert.rejects(check, /문 학/)
  await label.evaluate(el => { el.innerHTML = '<span>문</span>학' })
  await label.evaluate(el => el.before('추천 분야 '))
  await assert.rejects(check, /추천 분야 문학/)
  assert.equal(await parent.count(), 1)
}
