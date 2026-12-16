import assert from 'node:assert/strict'
import { resolve } from 'node:path'
import { build, normalizePath } from 'vite'
import { resolution } from '../../.storybook/packages.ts'

// Bundle the actual panel text in memory, with no Storybook preview or host CSS.
export async function renderConsumer(page, baseURL, source, check) {
  const entry = normalizePath(resolve('consumer.tsx'))
  const { output } = await build({
    configFile: false,
    logLevel: 'error',
    resolve: resolution,
    plugins: [{
      name: 'consumer-example',
      resolveId: id => id === entry ? entry : null,
      load: id => id === entry ? source : null,
    }],
    build: { write: false, minify: false, rolldownOptions: { input: entry } },
  })
  const consumer = await page.context().newPage()
  const errors = []
  consumer.setDefaultTimeout(10000)
  consumer.on('pageerror', error => errors.push(error.message))
  try {
    await consumer.setViewportSize({ width: 1280, height: 800 })
    const url = baseURL + 'consumer.html'
    await consumer.route(url, route => route.fulfill({
      contentType: 'text/html', body: '<!doctype html><html><body><div id="root"></div></body></html>',
    }))
    await consumer.goto(url)
    for (const file of output) {
      if (file.fileName.endsWith('.css')) await consumer.addStyleTag({ content: file.source })
    }
    await consumer.addScriptTag({ type: 'module', content: output.find(file => file.isEntry).code })
    await check(consumer)
    assert.deepEqual(errors, [])
  } finally {
    await consumer.close()
  }
}
