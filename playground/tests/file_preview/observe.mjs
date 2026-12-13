import assert from 'node:assert/strict'

export async function trackMedia(page) {
  await page.addInitScript(() => {
    const allocate = URL.createObjectURL
    const revoke = URL.revokeObjectURL
    const live = new Map()
    const players = new Set()
    const released = []
    URL.createObjectURL = blob => {
      const url = allocate(blob)
      live.set(url, blob)
      return url
    }
    URL.revokeObjectURL = url => {
      if (live.has(url)) released.push(live.get(url).type)
      live.delete(url)
      revoke(url)
    }
    document.addEventListener('play', event => players.add(event.target), true)
    window.assets = () => ({
      live: [...live.values()].map(blob => blob.type),
      released,
      stopped: [...players].every(player => player.paused && !player.hasAttribute('src')),
    })
    window.blobAt = url => live.get(url)
  })
}

export async function play(player) {
  await player.evaluate(async el => {
    el.muted = true
    await el.play()
    await new Promise((resolve, reject) => {
      el.addEventListener('timeupdate', resolve, { once: true })
      el.addEventListener('error', reject, { once: true })
    })
  })
  const result = await player.evaluate(el => ({
    time: el.currentTime, duration: el.duration, width: el.videoWidth, playing: !el.paused,
  }))
  assert(result.playing && result.time > 0 && Math.abs(result.duration - 3) < .1, JSON.stringify(result))
  if (result.width !== undefined) assert.equal(result.width, 400)
  return result
}
