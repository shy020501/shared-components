import assert from 'node:assert/strict'
import { readFileSync, statSync } from 'node:fs'
import { resolve } from 'node:path'
import ts from 'typescript'
import { checkIcon } from './screens.mjs'

export async function documentLinks(page, { path }) {
  const source = readFileSync('../' + path + '/README.md', 'utf8')
  const heading = source.match(/^# (.+)$/m)?.[1]
  assert(heading, path)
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
  for (const [, href] of source.matchAll(/\]\(([^)]+)\)/g)) {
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
  await page.keyboard.press('Escape')
  await dialog.waitFor({ state: 'hidden' })
  assert(await button.evaluate(el => document.activeElement === el))
  return links.length
}

function checkImports(source, { id, component }) {
  const file = ts.createSourceFile('Example.tsx', source, ts.ScriptTarget.Latest, true)
  const values = []
  for (const node of file.statements.filter(ts.isImportDeclaration)) {
    const pkg = node.moduleSpecifier.text
    assert(!pkg.startsWith('.') && !pkg.startsWith('/'), pkg)
    if (!pkg.startsWith('@shared-components/')) continue
    assert.equal(pkg, component.pkg)
    const bindings = node.importClause?.namedBindings
    assert(bindings && ts.isNamedImports(bindings), id)
    for (const spec of bindings.elements) {
      const name = (spec.propertyName ?? spec.name).text
      assert(component.api.includes(name), name)
      if (!node.importClause.isTypeOnly && !spec.isTypeOnly) values.push(name)
    }
  }
  assert(values.length, id)
  if (id.endsWith('--headless')) assert(values.some(name => /^use[A-Z]/.test(name)), id)
}

export async function manager({ page, baseURL }, { id, component }) {
  const frame = page.frameLocator('#storybook-preview-iframe')
  const example = frame.locator(`.pg-frame[data-component="${component.id}"] .pg-example`)
  const controls = page.getByRole('tab', { name: /Controls/ })
  const reset = page.getByRole('button', { name: 'Reset controls' })
  await page.context().grantPermissions(['clipboard-read', 'clipboard-write'], { origin: new URL(baseURL).origin })
  for (const refresh of [false, true]) {
    const response = refresh ? await page.reload() : await page.goto(baseURL + '?path=/story/' + id)
    assert.equal(response.status(), 200)
    await checkIcon(page)
    await example.locator(':scope > :visible').first().waitFor()
    assert.equal(await example.evaluate(() => new URL(location.href).searchParams.get('id')), id)
    await controls.click()
    await reset.waitFor()
    // Storybook prefetches adjacent stories after painting the selected canvas.
    if (!refresh) await page.waitForLoadState('networkidle')
  }
  async function code(copy = false) {
    await page.getByRole('tab', { name: 'Code', exact: true }).click()
    const snippet = page.getByRole('tabpanel').locator('pre').filter({ hasText: component.pkg }).first()
    const text = await snippet.innerText()
    checkImports(text, { id, component })
    if (copy) {
      await page.getByRole('tabpanel').getByRole('button', { name: /^Cop(y|ied!)/ }).click()
      await page.waitForFunction(value => navigator.clipboard.readText().then(s =>
        s.replaceAll('\r\n', '\n').trim() === value.trim()), text)
    }
    await controls.click()
    return text
  }

  const initial = await code()
  const slider = page.getByRole('slider', { name: /^(gap|width|height|padding|indent|spacing)$/ }).first()
  const layout = page.getByRole('row', { name: /^layout/ }).getByRole('radio', { checked: false }).first()
  // Compare the actual changed declarations, independent of generated ids and Blob URLs.
  const styles = () => example.locator('[style], [data-layout]').evaluateAll(nodes =>
    nodes.flatMap(el => [...el.style].map(prop => prop + ': ' + el.style.getPropertyValue(prop))
      .concat(el.dataset.layout ?? [])))
  const before = await styles()
  let key, value
  if (await slider.count()) {
    key = await slider.getAttribute('name')
    const max = await slider.getAttribute('max')
    value = await slider.inputValue() === max ? await slider.getAttribute('min') : max
    await slider.press(value === max ? 'End' : 'Home')
    await example.locator(`[style*="${value}px"], [style*="${value}rem"]`).first().waitFor()
  } else if (await layout.count()) {
    key = 'layout'
    const previous = await example.locator('[data-layout]').getAttribute('data-layout')
    await layout.check()
    const changed = example.locator(`[data-layout]:not([data-layout="${previous}"])`)
    value = await changed.getAttribute('data-layout')
  } else {
    key = 'text'
    value = '새 제목'
    await page.getByRole('tabpanel').getByRole('textbox').first().fill(value)
    await example.getByText(value).first().waitFor()
  }
  const changed = await code(true)
  const lines = initial.split('\n')
  assert(changed.split('\n').some(line => line.includes(value) && !lines.includes(line)), id)
  if (key !== 'text') {
    assert((await styles()).some(style => !before.includes(style) && style.includes(value)), id)
  }
  await reset.click()
  assert.equal(await code(), initial, id)
  assert.deepEqual(await styles(), before, id)
  if (key === 'text') assert.equal(await example.getByText(value).count(), 0)
  console.log('  Controls → Code → Reset', key)
  return { initial, changed }
}

export function typecheck(samples) {
  const config = ts.readConfigFile('tsconfig.json', ts.sys.readFile)
  const { options, fileNames } = ts.parseJsonConfigFileContent(config.config, ts.sys, process.cwd())
  const host = ts.createCompilerHost(options)
  const read = host.readFile
  host.readFile = file => samples.get(resolve(file)) ?? read(file)
  const files = [...samples.keys(), ...fileNames.filter(name => name.endsWith('.d.ts'))]
  const program = ts.createProgram(files, options, host)
  const diagnostics = ts.getPreEmitDiagnostics(program)
  assert.equal(diagnostics.length, 0, ts.formatDiagnostics(diagnostics, host))
  console.log(`Code TSX ${samples.size}건 공개 API 타입 검사 통과`)
}
