import assert from 'node:assert/strict'
import { existsSync, globSync, mkdirSync } from 'node:fs'
import { delimiter, join, resolve } from 'node:path'
import { pathToFileURL } from 'node:url'
import { chromium } from 'playwright-core'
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
  assert(['localhost', '127.0.0.1', '[::1]'].includes(base.hostname) && base.pathname.endsWith('/'))
  const response = await fetch(new URL('index.json', base), { redirect: 'error' })
  assert.equal(response.status, 200)
  const { entries } = await response.json()
  const stories = Object.values(entries).filter(entry => entry.type === 'story')
  assert(stories.length > 0, '등록된 Story가 없습니다.')
  browser = await chromium.launch({ executablePath: browserPath() })
  console.log(`Chromium ${browser.version()} · ${baseURL} · ${stories.length} stories`)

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
    const page = await context.newPage()
    page.setDefaultTimeout(10000)
    page.on('pageerror', error => errors.push(error.message))
    page.on('console', msg => { if (msg.type() === 'error') errors.push(msg.text()) })
    page.on('response', res => { if (res.status() >= 400) errors.push(`${res.status()} ${res.url()}`) })

    async function openStory(id, query = {}) {
      assert.equal(entries[id]?.type, 'story', id)
      const params = new URLSearchParams({ ...query, id, viewMode: 'story' })
      await page.goto(`${baseURL}iframe.html?${params}`)
      await page.locator('.sb-show-main .pg-example > :visible').first().waitFor()
    }
    async function capture(file) {
      const dir = process.env.CAPTURE_DIR
      if (!dir) return
      mkdirSync(dir, { recursive: true })
      await page.screenshot({ path: join(dir, file + '.png') })
    }

    try {
      await test({ page, baseURL, openStory, capture })
      assert.deepEqual(errors, [])
      console.log('✓', name)
    } catch (error) {
      console.error(name, errors, (await page.locator('body').innerText()).slice(0, 800))
      throw error
    } finally {
      await context.close()
    }
  }

  for (const { id, importPath } of stories) {
    await run(id, async ({ page, openStory }) => {
      await openStory(id)
      assert.equal(await page.locator('.pg-frame').getAttribute('data-component'), importPath.split('/').at(-2))
      assert(await page.locator('.pg-guide span').innerText())
    })
  }
  const files = globSync('tests/*/*.test.mjs').sort()
  assert(files.length)
  for (const file of files) {
    const { default: test } = await import(pathToFileURL(resolve(file)))
    await run(file, test)
  }
  console.log(`${stories.length}개 Story 실행 · ${files.length}개 브라우저 검사 파일 통과`)
} finally {
  await browser?.close()
  await server?.close()
}
