import assert from 'node:assert/strict'

async function point(locator, inset = false) {
  const { x, y, width, height } = await locator.boundingBox()
  return { x: x + (inset ? 24 : width / 2), y: y + height / 2 }
}

export default async function moves({ page, openStory, capture }) {
  const cdp = await page.context().newCDPSession(page)
  const touch = (type, point) => cdp.send('Input.dispatchTouchEvent', {
    type: 'touch' + type, touchPoints: point ? [point] : [],
  })
  const handle = title => page.getByRole('button', { name: title + ' 이동' })
  const preview = page.locator('.sc-dd-preview')
  const result = page.locator('.issue-result')
  const order = () => page.getByRole('list').evaluateAll(lists =>
    lists.map(list => [...list.querySelectorAll('button')].map(button => button.getAttribute('aria-label'))))
  const cover = '봄호 표지 시안'
  const map = '동네 서점 지도'
  for (const custom of [false, true]) {
    const id = custom ? 'drag-drop--custom' : 'drag-drop--default'
    const from = handle(cover)
    const to = custom ? page.getByText('여기에 작업 놓기') : handle(map)
    const key = custom ? 'ArrowRight' : 'ArrowDown'
    for (const input of ['mouse', 'keyboard', 'touch']) {
      const args = custom ? 'groupCount:2;itemCount:3' : 'itemCount:3'
      for (const action of ['cancel', 'deny', 'apply']) {
        const block = custom ? ';crossGroup:false' : ';lockCover:true'
        await openStory(id, { args: args + (action === 'deny' ? block : '') })
        const before = await order()
        assert.equal(await from.locator('svg').count(), Number(custom))
        const start = await point(from)
        const end = await point(to, custom)
        if (input === 'keyboard') await from.press('Space')
        if (input === 'mouse') {
          await page.mouse.move(start.x, start.y)
          await page.mouse.down()
        }
        if (input === 'touch') await touch('Start', start)
        await preview.waitFor()
        assert.equal(await preview.getAttribute('aria-hidden'), 'true')
        assert.equal(await from.getAttribute('aria-pressed'), 'true')
        assert.equal(await preview.textContent(), (custom ? '할 일 · 윤서' : '') + cover)
        if (input === 'keyboard') await page.keyboard.press(key)
        if (input === 'mouse') await page.mouse.move(end.x, end.y, { steps: 4 })
        if (input === 'touch') await touch('Move', end)
        await result.filter({ hasText: custom ? '→ 진행 중 1' : '→ 작업 순서 2' }).waitFor()
        const status = page.locator('.issue-tasks').getByRole('status')
        assert.equal(await status.count(), 1)
        assert.match(await status.innerText(), action === 'deny' ? /이동 금지/ : /이동 가능/)
        assert.deepEqual(await order(), before)
        if (action === 'apply') await capture(id + '-' + input + '-overlay')
        if (input === 'touch') await touch(action === 'cancel' ? 'Cancel' : 'End')
        else if (action === 'cancel') await page.keyboard.press('Escape')
        else if (input === 'keyboard') await page.keyboard.press('Space')
        if (input === 'mouse') await page.mouse.up()
        await preview.waitFor({ state: 'detached' })
        const expected = action === 'apply' ? 'onDrop 반영' : 'onCancel'
        await result.filter({ hasText: expected }).waitFor()
        if (action === 'apply') {
          const [first, ...rest] = before[0]
          assert.deepEqual(await order(), custom ? [rest, [first]] : [[rest[0], first, rest[1]]])
        } else {
          assert.deepEqual(await order(), before)
          assert.match(await result.innerText(), action === 'cancel' ? /조작 취소/
            : custom ? /같은 그룹에서만/ : /표지 시안은 이동할 수 없습니다/)
        }
        assert(await from.evaluate(el => el === document.activeElement && getComputedStyle(el).outlineStyle !== 'none'))
        if (input === 'keyboard') await capture(id + '-' + action)
      }
    }
  }

  // A touch drag cannot scroll to a target below the viewport.
  await page.setViewportSize({ width: 390, height: 844 })
  await openStory('drag-drop--custom')
  const empty = page.getByText('여기에 작업 놓기')
  const start = await point(handle(cover))
  const end = await point(empty, true)
  assert(await empty.evaluate(el => el.getBoundingClientRect().bottom <= innerHeight))
  assert(start.y > 0 && start.y < end.y)
  const [todo, active, review] = await order()
  assert.deepEqual(review, [])
  await capture('drag-mobile-board')
  await touch('Start', start)
  await preview.waitFor()
  await touch('Move', end)
  await result.filter({ hasText: '→ 검토 1' }).waitFor()
  assert.equal(await page.evaluate(() => scrollY), 0)
  await capture('drag-mobile-review-overlay')
  await touch('End')
  await preview.waitFor({ state: 'detached' })
  await result.filter({ hasText: 'onDrop 반영' }).waitFor()
  assert.deepEqual(await order(), [todo.slice(1), active, [cover + ' 이동']])
  assert(await handle(cover).evaluate(el => el === document.activeElement))
  await capture('drag-mobile-review-drop')

  // With more tasks, the keyboard can still reach the off-screen group.
  await openStory('drag-drop--custom', { args: 'itemCount:12' })
  assert(await empty.evaluate(el => el.getBoundingClientRect().top > innerHeight))
  await handle(cover).press('Space')
  await preview.waitFor()
  for (const group of ['진행 중', '검토']) {
    await page.keyboard.press('ArrowRight')
    await result.filter({ hasText: '→ ' + group + ' 1' }).waitFor()
  }
  await page.keyboard.press('Space')
  await result.filter({ hasText: 'onDrop 반영' }).waitFor()
  assert.deepEqual((await order())[2], [cover + ' 이동'])

  await openStory('drag-drop--custom', { args: 'itemCount:999;groupCount:0;gap:0;column:999' })
  assert.equal(await page.getByRole('listitem').count(), 4)
  assert.equal((await order()).length, 3)
  await handle(cover).press('Space')
  await preview.waitFor()
  await page.setViewportSize({ width: 320, height: 850 })
  await result.filter({ hasText: '조작 취소' }).waitFor()
  await preview.waitFor({ state: 'detached' })
  for (const id of ['drag-drop--default', 'drag-drop--custom']) {
    await openStory(id, { globals: 'theme:dark' })
    assert(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth))
    await handle(cover).press('Space')
    await preview.waitFor()
    await page.keyboard.press('ArrowDown')
    await result.filter({ hasText: /→ .* 2/ }).waitFor()
    await page.keyboard.press('Space')
    await result.filter({ hasText: 'onDrop 반영' }).waitFor()
  }
}
