import assert from 'node:assert/strict'
import { readFileSync, statSync } from 'node:fs'
import { renderConsumer } from '../shared/consumer.mjs'

export async function documentLinks(page, { path }, hrefs, keyboard) {
  const source = readFileSync('../' + path + '/README.md', 'utf8')
  const heading = source.match(/^# (.+)$/m)?.[1]
  assert(heading, path)
  if (keyboard) await page.setViewportSize({ width: 390, height: 844 })
  const button = page.getByRole('button', { name: '사용 문서' })
  await button.press('Enter')
  const dialog = page.getByRole('dialog', { name: '컴포넌트 사용 문서' })
  await dialog.getByRole('heading', { level: 1, name: heading, exact: true }).waitFor()
  const links = await dialog.locator('a').evaluateAll(nodes => nodes.map(a => {
    if (a.target !== '_blank' || !a.relList.contains('noreferrer')) throw Error(a.href)
    return a.href
  }))
  const repo = 'https://github.com/shy020501/shared-components/'
  const url = repo + 'blob/main/' + path + '/README.md'
  const expected = [url]
  for (const href of hrefs) {
    const target = new URL(href, url)
    assert.equal(target.protocol, 'https:')
    if (target.href.startsWith(repo)) {
      const file = '../' + decodeURIComponent(target.pathname.split('/').slice(5).join('/'))
      if (statSync(file).isDirectory()) target.pathname = target.pathname.replace('/blob/', '/tree/')
      if (target.hash) {
        const headings = [...readFileSync(file, 'utf8').matchAll(/^#+ (.+)$/gm)]
        assert(headings.some(([, title]) => title.toLowerCase().replaceAll('.', '').replaceAll(' ', '-') ===
          decodeURIComponent(target.hash.slice(1))), href)
      }
    }
    expected.push(target.href)
  }
  assert.deepEqual(links.sort(), expected.sort(), path)
  if (keyboard) await traverse(page, dialog, path)
  await page.keyboard.press('Escape')
  await dialog.waitFor({ state: 'hidden' })
  assert(await button.evaluate(el => document.activeElement === el))
  return links.length
}

// Parse the local originals without the Frame's URL mapping. Markdown titles,
// reference links, images and code samples must be interpreted as in Storybook.
export async function readGuides(page, baseURL, paths) {
  const sources = [...paths].map(path => readFileSync('../' + path + '/README.md', 'utf8'))
  let links
  await renderConsumer(page, baseURL, `
    import { Markdown } from '@storybook/addon-docs/blocks'
    import { renderToStaticMarkup } from 'react-dom/server'
    window.links = source => {
      const hrefs = []
      const a = ({ href }) => { hrefs.push(href); return null }
      const overrides = { a, img: () => null }
      renderToStaticMarkup(<Markdown options={{ disableParsingRawHTML: true, overrides }}>{source}</Markdown>)
      return hrefs
    }
  `, async consumer => {
    await consumer.waitForFunction(() => typeof window.links === 'function')
    const sample = [
      '[예제](examples/basic.tsx "실행 예제")',
      "[소스](src/index.ts '공개 진입점')",
      '`[코드](ignore)`',
      '```md\n[가상 링크](sample.md)\n```',
    ].join('\n\n')
    assert.deepEqual(await consumer.evaluate(text => window.links(text), sample), ['examples/basic.tsx', 'src/index.ts'])
    links = await consumer.evaluate(sources => sources.map(window.links), sources)
  })
  return [...paths].map((path, index) => [path, links[index]])
}

async function traverse(page, dialog, path) {
  await dialog.evaluate(async el => {
    await document.fonts.ready
    if (el.scrollWidth > el.clientWidth) throw Error('문서 가로 넘침')
  })
  const count = await dialog.locator('a, button').count()
  const limit = await dialog.locator('*').count()
  for (const key of ['Tab', 'Shift+Tab']) {
    const seen = new Set()
    // Scrollable code blocks and tables can also receive keyboard focus.
    for (let step = 0; step <= limit; step++) {
      await page.keyboard.press(key)
      const index = await dialog.evaluate(el => {
        const target = document.activeElement
        if (!el.contains(target)) return -1
        const index = [...el.querySelectorAll('a, button')].indexOf(target)
        if (index < 0) return -1
        const visible = [...target.getClientRects()].some(r =>
          target.contains(document.elementFromPoint(r.left + r.width / 2, r.top + r.height / 2)))
        if (!visible) throw Error('문서 초점 가림: ' + target.innerText)
        return index
      })
      if (index < 0) continue
      if (seen.has(index)) break
      seen.add(index)
      if (index === 0) break
    }
    assert.equal(seen.size, count, path + ' ' + key)
  }
  console.log('  문서 Tab·Shift+Tab', path, count)
}
