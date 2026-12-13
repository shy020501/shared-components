import assert from 'node:assert/strict'
import { existsSync, globSync, mkdirSync } from 'node:fs'
import { delimiter, join, resolve } from 'node:path'
import { pathToFileURL } from 'node:url'
import { chromium } from 'playwright-core'
import { catalog, compareIndex, readIndex } from './catalog.mjs'
import { checkExample, checkIcon, screens } from '../tests/integration/screens.mjs'
import { documentLinks, readGuides } from '../tests/integration/guides.mjs'
import { manager, typecheck } from '../tests/integration/manager.mjs'
import { preview } from 'vite'

function browserPath() {
  if (process.env.CHROMIUM_PATH) return process.env.CHROMIUM_PATH
  const dirs = [
    ...(process.env.PATH ?? '').split(delimiter),
    '/Applications/Google Chrome.app/Contents/MacOS',
    '/Applications/Chromium.app/Contents/MacOS',
    ...[process.env.ProgramFiles, process.env['ProgramFiles(x86)'], process.env.LOCALAPPDATA]
      .filter(Boolean).map(root => join(root, 'Google', 'Chrome', 'Application')),
  ]
  const names = ['chromium', 'chromium-browser', 'google-chrome', 'Google Chrome', 'Chromium', 'chrome.exe']
  const found = dirs.flatMap(dir => names.map(name => join(dir, name))).find(existsSync)
  assert(found, 'Chromium 실행 파일을 CHROMIUM_PATH로 지정하세요.')
  return found
}

if (!process.env.PLAYGROUND_URL) {
  assert(!existsSync('storybook-static/manifests/components.json'), '예제 전용 Component manifest가 생성되었습니다.')
}
const server = process.env.PLAYGROUND_URL ? null : await preview({
  configFile: false,
  base: '/shared-components/',
  appType: 'mpa',
  build: { outDir: 'storybook-static' },
  preview: { host: '127.0.0.1', port: 0 },
})
let browser
try {
  const baseURL = server?.resolvedUrls.local[0] ?? process.env.PLAYGROUND_URL
  const base = new URL(baseURL)
  assert(['http:', 'https:'].includes(base.protocol) && !base.username && !base.password)
  assert(['localhost', '127.0.0.1', '[::1]'].includes(base.hostname) && base.pathname.endsWith('/'))
  const response = await fetch(new URL('index.json', base), { redirect: 'error' })
  assert.equal(response.status, 200)
  const expected = await catalog()
  const entries = readIndex(await response.text())
  const stories = compareIndex(expected, entries)
  browser = await chromium.launch({ executablePath: browserPath() })
  console.log(`Chromium ${browser.version()} · ${baseURL} · ${stories.length} stories`)

  const warnings = new Set()
  let requests = 0
  async function run(name, test) {
    const context = await browser.newContext({
      viewport: { width: 1440, height: 960 }, locale: 'ko-KR', serviceWorkers: 'block',
    })
    const errors = []
    await context.route('**/*', route => {
      const url = new URL(route.request().url())
      if (url.origin === base.origin && url.pathname.startsWith(base.pathname)) return route.continue()
      errors.push(`허용 경로 밖 요청: ${url.origin}${url.pathname}`)
      return route.abort()
    })
    context.on('request', request => {
      const url = new URL(request.url())
      if (['http:', 'https:'].includes(url.protocol)) {
        requests++
        if (url.origin !== base.origin || !url.pathname.startsWith(base.pathname)) errors.push(request.url())
      }
    })
    context.on('requestfailed', req => errors.push(`${req.failure()?.errorText} ${req.url()}`))
    context.on('response', res => { if (res.status() >= 400) errors.push(`${res.status()} ${res.url()}`) })
    context.on('weberror', event => errors.push(event.error().message))
    context.on('console', msg => {
      if (msg.type() === 'error') errors.push(msg.text())
      if (msg.type() === 'warning' && !warnings.has(msg.text())) {
        warnings.add(msg.text())
        console.warn(name, msg.text())
      }
    })
    const page = await context.newPage()
    page.setDefaultTimeout(10000)

    async function openStory(id, query = {}) {
      assert.equal(entries[id]?.type, 'story', id)
      const params = new URLSearchParams({ ...query, id, viewMode: 'story' })
      assert.equal((await page.goto(`${baseURL}iframe.html?${params}`)).status(), 200)
      await checkIcon(page)
      await page.locator('.sb-show-main .pg-example > :visible').first().waitFor()
    }
    async function capture(file, options = {}) {
      const dir = process.env.CAPTURE_DIR
      if (!dir) return
      mkdirSync(dir, { recursive: true })
      await page.screenshot({ ...options, path: join(dir, file + '.png') })
    }

    try {
      const result = await test({ page, baseURL, openStory, capture })
      assert.deepEqual(errors, [])
      console.log('✓', name)
      return result
    } catch (error) {
      console.error(name, errors, (await page.locator('body').innerText()).slice(0, 800))
      throw error
    } finally {
      await context.close()
    }
  }

  await run('안내만 남은 빈 예제 거부', async ({ page, openStory }) => {
    const { id } = stories[0]
    await openStory(id)
    await page.locator('.pg-example').evaluate(el => el.replaceChildren())
    await assert.rejects(checkExample(page, expected.get(id).component), /빈 예제/)
  })

  const guides = await run('README Markdown 링크 대조', async ({ page, baseURL }) => {
    const paths = new Set([...expected.values()].map(s => s.component.path))
    return new Map(await readGuides(page, baseURL, paths))
  })
  const visited = new Set()
  const samples = new Map()
  for (const { id } of stories) {
    const { component } = expected.get(id)
    await run(id, async ({ page, openStory, capture }) => {
      await openStory(id)
      await checkExample(page, component)
      assert.equal((await page.reload()).status(), 200)
      await checkIcon(page)
      await page.locator('.sb-show-main .pg-example > :visible').first().waitFor()
      await checkExample(page, component)
      const { path } = component
      console.log('  문서 링크', await documentLinks(page, component, guides.get(path), !visited.has(path)))
      visited.add(path)
      await screens({ page, openStory, capture }, id)
    })
    await run('manager ' + id, async context => {
      const sources = await manager(context, { id, component })
      for (const [state, text] of Object.entries(sources)) {
        samples.set(resolve(id + '-' + state + '.tsx'), text)
      }
    })
  }
  typecheck(samples)
  const files = globSync('tests/*/*.test.mjs').sort()
  assert(files.length)
  for (const file of files) {
    const { default: test } = await import(pathToFileURL(resolve(file)))
    await run(file, test)
  }
  console.log(`HTTP 요청 ${requests}건 · 오류와 경로 밖 요청 없음 · 콘솔 경고 ${warnings.size}종`)
  console.log(`${stories.length}개 Story 실행 · ${files.length}개 브라우저 검사 파일 통과`)
} finally {
  await browser?.close()
  await server?.close()
}
