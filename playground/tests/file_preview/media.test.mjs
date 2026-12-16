import assert from 'node:assert/strict'
import { createHash } from 'node:crypto'
import { play, trackMedia } from './observe.mjs'

// 뷰어의 load 이벤트와 실제 인쇄 색상표가 그려진 결과를 구별한다.
async function painted(page, frame) {
  for (let i = 0; i < 30; i++) {
    const pixels = await page.evaluate(async base64 => {
      const image = new Image()
      image.src = 'data:image/png;base64,' + base64
      await image.decode()
      const context = document.createElement('canvas').getContext('2d')
      context.drawImage(image, 0, 0, 100, 100)
      const data = context.getImageData(0, 0, 100, 100).data
      let coral = 0
      let teal = 0
      for (let i = 0; i < data.length; i += 4) {
        const [r, g, b] = data.subarray(i, i + 3)
        if (r > 240 && Math.abs(g - 115) < 12 && Math.abs(b - 74) < 12) coral++
        if (Math.abs(r - 87) < 12 && Math.abs(g - 184) < 12 && Math.abs(b - 173) < 12) teal++
      }
      return { coral, teal }
    }, (await frame.screenshot()).toString('base64'))
    if (pixels.coral > 50 && pixels.teal > 50) return pixels
    await page.waitForTimeout(100)
  }
  assert.fail('PDF 색상표가 표시되지 않았습니다.')
}

export default async function media({ page, openStory, capture }) {
  await trackMedia(page)
  // Chromium 내장 PDF 뷰어의 브라우저 번들만 허용한다. HTTP(S)는 공통 격리를 유지한다.
  await page.route('chrome-extension://mhjfbmdgcfjbbpaeojofohoefgiehjai/**', route => route.continue())
  await page.route('chrome://resources/**', route => route.continue())
  const assets = () => page.evaluate(() => window.assets())
  const choose = name => page.locator('.coast-choices').getByRole('button', { name: new RegExp('^' + name) }).click()
  const stage = page.locator('.coast-stage')
  const frame = stage.locator('iframe')
  const image = stage.locator('img')
  const link = stage.getByRole('link')
  for (const mode of ['default', 'custom']) {
    const custom = mode === 'custom'
    const id = 'file-preview--' + mode
    await openStory(id, { args: 'download:true;asset:unknown;gap:-1;height:9999' })
    assert.equal(await image.evaluate(async el => { await el.decode(); return el.naturalWidth }), 1200)
    assert.equal(await stage.locator('figure').count(), Number(custom))
    const zoom = stage.getByRole('button', { name: '확대' })
    await zoom.press('Enter')
    await stage.getByText('125%').waitFor()
    assert.equal(await image.evaluate(el => el.style.width), '125%')
    await capture(id + '-zoom')
    await stage.getByRole('button', { name: '축소' }).press('Space')
    await stage.getByText('100%').waitFor()

    for (const [name, tag] of [['영상', 'video'], ['음성', 'audio']]) {
      await choose(name)
      const player = stage.locator(tag)
      console.log(' ', mode, tag, await play(player))
      await capture(id + '-' + tag)
      await choose('표지')
      await stage.getByText('100%').waitFor()
      const state = await assets()
      assert(state.stopped)
      assert.deepEqual(state.live, ['image/png'])
    }

    await choose('PDF')
    if (await page.evaluate(() => navigator.pdfViewerEnabled !== false)) {
      await stage.getByText('PDF 뷰어에 전달했습니다.').waitFor()
      await stage.getByText(/문서가 보이지 않으면 아래에서 색상값/).waitFor()
      const url = await frame.getAttribute('src')
      assert.equal(await link.getAttribute('href'), url)
      const bytes = await page.evaluate(async src => Array.from(await window.blobAt(src).bytes()), url)
      assert.equal(createHash('sha256').update(Buffer.from(bytes)).digest('hex'),
        '4a4a9c78528d58faa94a893484f46bfde2462625fa403edfeaea63cfdb570ab7')
      console.log(' ', mode, 'PDF 579 B SHA-256 일치, 실제 뷰어', await painted(page, frame))
      await capture(id + '-viewer')
    } else {
      console.log(' ', mode, '내장 PDF 뷰어 미지원 · 실제 렌더링 미실행')
      assert.equal(await frame.count(), 0)
    }
    for (const [name, expected] of [
      ['차단', '허용되지 않았습니다'],
      ['미지원', '지원하지 않습니다'],
      ['로드 실패', '불러오지 못했습니다'],
    ]) {
      await choose(name)
      await stage.getByText(expected, { exact: false }).waitFor()
      assert.equal(await stage.locator('iframe, img, a, figure, details').count(), 0)
      assert.equal(await stage.locator('.coast-message').count(), Number(custom))
      assert.doesNotMatch(await stage.innerText(), /다시 선택|편집기|리더/)
      assert.deepEqual((await assets()).live, [])
    }
    assert.equal(await stage.getByRole('alert').count(), 1)
    console.log(' ', mode, '교체·오류 후', await assets())
    await capture(id + '-error')
    await page.setViewportSize({ width: 320, height: 900 })
    await page.addStyleTag({ content: '.coast-library { font-family: "Missing Test Font", sans-serif }' })
    await choose('표지')
    await image.evaluate(el => el.decode())
    assert(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth))
    await page.setViewportSize({ width: 1280, height: 850 })
  }

  // 새 문서에서만 내장 뷰어 비활성 환경을 재현한다.
  await page.addInitScript(() => Object.defineProperty(navigator, 'pdfViewerEnabled', { value: false }))
  await page.setViewportSize({ width: 390, height: 844 })
  for (const mode of ['default', 'custom']) {
    for (const download of [false, true]) {
      const args = download ? 'asset:pdf;download:true' : 'asset:pdf'
      await openStory('file-preview--' + mode, { args, globals: 'theme:dark' })
      await stage.getByText(/이 브라우저.*색상값/).waitFor()
      assert.equal(await stage.locator('figure,iframe').count(), 0)
      if (download) assert.match(await link.getAttribute('href'), /^blob:/)
      else assert.equal(await link.count(), 0)
      assert.deepEqual((await assets()).live, download ? ['application/pdf'] : [])
      await stage.locator('summary').press('Enter')
      await stage.getByText('#FF734A').waitFor()
      assert(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth))
      await capture('file-preview-' + mode + '-no-viewer' + (download ? '' : '-no-download'))
      await choose('차단')
      await stage.getByText(/허용되지 않았습니다/).waitFor()
      assert.equal(await stage.locator('a, details').count(), 0)
      assert.deepEqual((await assets()).live, [])
    }
  }
}
