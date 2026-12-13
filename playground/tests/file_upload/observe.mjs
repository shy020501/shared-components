import assert from 'node:assert/strict'

export async function trackTransfers(page) {
  await page.addInitScript(() => {
    const timers = new Set()
    const signals = []
    const start = window.setInterval
    const clear = window.clearInterval
    const listen = AbortSignal.prototype.addEventListener
    window.setInterval = function (callback, delay, ...args) {
      const id = start(callback, delay, ...args)
      if (document.querySelector('.press-upload') && delay >= 50 && delay <= 600 && delay % 50 === 0) {
        timers.add(id)
      }
      return id
    }
    window.clearInterval = function (id) {
      timers.delete(id)
      clear(id)
    }
    AbortSignal.prototype.addEventListener = function (type, callback, options) {
      if (type === 'abort' && timers.size && options?.once) signals.push(this)
      return listen.call(this, type, callback, options)
    }
    window.transfers = () => ({
      timers: timers.size,
      attempts: new Set(signals).size,
      aborted: signals.filter(signal => signal.aborted).length,
    })
  })
}

export function file(name, bytes = 4) {
  return { name, mimeType: 'text/plain', buffer: Buffer.alloc(bytes, 97) }
}

export async function select(page, input, files) {
  const pending = page.waitForEvent('filechooser')
  await input.press('Enter')
  const chooser = await pending
  assert.equal(chooser.isMultiple(), files.length > 1)
  await chooser.setFiles(files)
}
