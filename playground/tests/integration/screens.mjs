import assert from 'node:assert/strict'
import { fileURLToPath } from 'node:url'

const axe = fileURLToPath(import.meta.resolve('axe-core/axe.min.js'))
const sizes = [[1280, 800], [768, 1024], [390, 844]]

// axe includes descendants of an expanded treeitem in its visible label.
// Check each reported row against Chromium's accessible name without its child group.
async function verifyNames(page, name, violations) {
  for (const [rule, ...nodes] of violations) {
    console.warn('axe', name, rule, JSON.stringify(nodes))
    assert.equal(rule, 'label-content-name-mismatch', name)
    for (const [target] of nodes) {
      assert.equal(target.length, 1)
      const label = await treeLabel(page, page.locator(target[0]))
      console.log('  펼친 행 표시명과 접근성 이름 일치', label)
    }
  }
}

export async function treeLabel(page, item) {
  assert(await item.getByRole('group').getByRole('treeitem').count(), '펼친 자식 그룹 누락')
  const label = await item.evaluate(el => {
    const text = []
    const walker = document.createTreeWalker(el, NodeFilter.SHOW_TEXT)
    for (let node = walker.nextNode(); node; node = walker.nextNode()) {
      const parent = node.parentElement
      if (parent.closest('[role="treeitem"], [role="group"], [aria-hidden="true"]') !== el) continue
      if (parent.checkVisibility({ visibilityProperty: true, opacityProperty: true })) text.push(node.data)
    }
    return text.join(' ').trim().replace(/\s+/g, ' ')
  })
  assert(label)
  assert.equal(await item.and(page.getByRole('treeitem', { name: label, exact: true, expanded: true })).count(), 1, label)
  return label
}

export async function checkIcon(page) {
  await page.locator('link[rel~="icon"][href^="data:image/svg+xml,"]').evaluate(async link => {
    const image = new Image()
    image.src = link.href
    await image.decode()
  })
}

export async function checkExample(page, component) {
  const frame = page.locator('.pg-frame')
  assert.equal(await frame.getAttribute('data-component'), component.id)
  assert((await frame.locator('.pg-guide span').innerText()).trim(), '빈 안내')
  assert((await frame.locator('.pg-example').innerText()).trim(), '빈 예제')
}

export async function screens({ page, openStory, capture }, id) {
  for (const theme of ['light', 'dark']) {
    if (theme === 'dark') await openStory(id, { globals: 'theme:dark' })
    await page.locator(`html[lang="ko"][data-pg-theme="${theme}"]`).waitFor()
    await page.addScriptTag({ path: axe })
    for (const [width, height] of sizes) {
      const name = `${id}-${width}-${theme}`
      await page.setViewportSize({ width, height })
      await page.evaluate(async () => {
        await document.fonts.ready
        await Promise.all(Array.from(document.querySelectorAll('.pg-example img'), img => img.decode()))
        await new Promise(resolve => requestAnimationFrame(() => requestAnimationFrame(resolve)))
      })
      await capture(name, { fullPage: true, animations: 'disabled' })
      const result = await page.evaluate(async () => {
        const root = document.querySelector('.pg-frame')
        const report = await window.axe.run(root, {
          runOnly: { type: 'tag', values: ['wcag2a', 'wcag2aa', 'wcag21a', 'wcag21aa', 'wcag22aa'] },
          resultTypes: ['violations'],
        })
        return {
          overflow: document.documentElement.scrollWidth - innerWidth,
          violations: report.violations.map(rule => [rule.id, ...rule.nodes.map(n => [n.target, n.failureSummary])]),
        }
      })
      assert.equal(result.overflow, 0, name)
      await verifyNames(page, name, result.violations)
      assert(await page.locator('.pg-guide').evaluate(el => {
        const hint = el.querySelector('span').getBoundingClientRect()
        const button = el.querySelector('button').getBoundingClientRect()
        return hint.right <= button.left && button.height >= 44
      }), name)
    }
    const fallback = await page.addStyleTag({ content: 'body { font-family: "Missing Playground Font", sans-serif !important }' })
    assert(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth), id)
    await fallback.evaluate(el => el.remove())
    const guide = page.getByRole('button', { name: '사용 문서' })
    await guide.press('Tab')
    await page.keyboard.press('Shift+Tab')
    assert(await guide.evaluate(el => el.matches(':focus-visible') && getComputedStyle(el).outlineStyle === 'solid'))
    await page.keyboard.press('Tab')
    assert(await page.evaluate(() => document.activeElement.closest('.pg-example') !== null), id)
  }
  console.log('  화면·axe', sizes.length * 2, id)
}
