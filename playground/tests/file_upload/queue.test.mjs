import assert from 'node:assert/strict'
import { file, select, trackTransfers } from './observe.mjs'

export default async function transfers({ page, openStory, capture }) {
  await trackTransfers(page)
  const requests = []
  page.on('request', request => requests.push([request.method(), request.resourceType(), request.url()]))
  const input = page.locator('input[type=file]')
  const status = (name, part) => page.getByRole('listitem').filter({ hasText: name })
    .getByRole('status').filter({ hasText: part }).waitFor()
  const action = name => page.getByRole('button', { name: new RegExp('^' + name) })
  const state = () => page.evaluate(() => window.transfers())
  for (const mode of ['default', 'custom']) {
    const id = 'file-upload--' + mode
    await openStory(id, { args: 'seconds:1' })
    const pending = page.waitForEvent('download')
    await page.getByRole('link', { name: /예시 원고/ }).click()
    const download = await pending
    const name = download.suggestedFilename()
    assert.equal(name, '포구.txt')
    const buffer = Buffer.concat(await (await download.createReadStream()).toArray())
    assert.match(buffer.toString(), /해가 오르면/)
    await input.setInputFiles({ name, buffer, mimeType: 'text/plain' })
    if (mode === 'custom') {
      await status(name, '전송 실패')
      await capture(id + '-failed')
      await action('재시도 포구').click()
      await page.getByText('접수 001').waitFor()
    }
    await status(name, '완료')
    await capture(id + '-complete')
  }
  for (const mode of ['default', 'custom', 'headless']) {
    const id = 'file-upload--' + mode
    await openStory(id, {
      args: 'multiple:true;maxFiles:3;maxBytes:4;concurrency:2;seconds:2;failFirst:true;accept:notes',
      globals: 'theme:dark',
    })
    assert.equal(await input.getAttribute('accept'), '.txt,.md')
    assert.equal(await page.locator('a[download]').count(), 0)
    requests.length = 0
    await select(page, input, [
      file('초과.txt', 5), file('그림.gif'), file('서문.txt'), file('목차.md'), file('후기.txt'), file('별첨.txt'),
    ])
    const alert = await page.getByRole('alert').innerText()
    for (const reason of ['크기 초과', '허용되지 않은 형식', '개수 초과']) assert(alert.includes(reason), alert)
    await status('후기', '대기 중')
    await status('서문', /전송 중 · [1-9]\d?%/)
    assert.equal(await page.getByRole('progressbar').count(), 2)
    assert.deepEqual(await state(), { timers: 2, attempts: 2, aborted: 0 })
    await capture(id + '-progress')
    await action('취소 서문').press('Space')
    await status('서문', '취소됨')
    await status('후기', '전송 중')
    assert.deepEqual(await state(), { timers: 2, attempts: 3, aborted: 1 })
    const retry = action('재시도 서문')
    assert(await retry.evaluate(el => el === document.activeElement))
    await retry.press('Enter')
    await status('서문', '대기 중')
    await status('후기', '전송 실패')
    await status('목차', '전송 실패')
    await action('재시도 목차').click()
    await status('서문', '완료')
    await status('목차', '완료')
    if (mode === 'custom') await page.getByText('접수 002').waitFor()
    assert(await input.evaluate(el => el === document.activeElement))
    assert.deepEqual(await state(), { timers: 0, attempts: 5, aborted: 1 })
    await action('제거 후기').click()
    assert.equal(await page.getByRole('listitem').count(), 2)
    await page.setViewportSize({ width: 320, height: 850 })
    await page.addStyleTag({ content: '.press-upload { font-family: "Missing Test Font", sans-serif }' })
    assert(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth))
    await capture(id + '-retry')
    assert.deepEqual(requests.filter(([method, kind]) => method !== 'GET' || ['fetch', 'xhr', 'ping'].includes(kind)), [])
    console.log(' ', id, '4 B × 3 / 동시 2 / 3가지 거부 / 취소·실패 후 재시도', await state(),
      '전송 요청 0, 관찰한 요청', requests.map(([method, type]) => [method, type]))
    await page.setViewportSize({ width: 1280, height: 850 })
  }

  await openStory('file-upload--default', { args: 'maxBytes:0;seconds:-1;width:999;multiple:false' })
  await select(page, input, [file('빈 파일', 0)])
  await status('빈 파일', '전송 중')
  await select(page, input, [file('거부', 1)])
  await status('빈 파일', '전송 중')
  await select(page, input, [file('교체', 0)])
  assert.equal((await state()).aborted, 1)
  await status('교체', '전송 중')
  assert.equal(await page.getByRole('listitem').count(), 1)
  await openStory('file-upload--headless', { args: 'maxFiles:-1;concurrency:0;seconds:12' })
  await action('예시 원고').click()
  await status('작가 소개', '대기 중')
  await action('예시 원고').click()
  assert.match(await page.getByRole('alert').innerText(), /이미 추가된 파일/)
  await action('취소 작가').click()
  await status('작가 소개', '취소됨')
  await page.locator('.press-picker').evaluate(target => {
    const dataTransfer = new DataTransfer()
    dataTransfer.items.add(new File(['a'], '추가 원고.txt'))
    target.dispatchEvent(new DragEvent('drop', { bubbles: true, cancelable: true, dataTransfer }))
  })
  await status('추가 원고', '대기 중')
}
