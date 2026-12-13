import assert from 'node:assert/strict'

export default async function resize({ page, openStory, capture }) {
  const separator = page.getByRole('separator').first()
  const output = page.locator('.coast-studio output')
  const read = async () => (await output.innerText()).match(/[\d.]+(?=%)/g).map(Number)
  const button = name => page.getByRole('button', { name })
  const attribute = async (name, expected) => {
    await page.locator('[role="separator"][aria-' + name + '="' + expected + '"]').first().waitFor()
    assert.equal(await separator.getAttribute('aria-' + name), String(expected))
  }
  async function drag(vertical, delta) {
    const { x, y, width, height } = await separator.boundingBox()
    const before = await read()
    await page.mouse.move(x + width / 2, y + height / 2)
    await page.mouse.down()
    await page.mouse.move(x + width / 2 + (vertical ? 0 : delta), y + height / 2 + (vertical ? delta : 0), { steps: 5 })
    await page.locator('[data-preview]').waitFor()
    assert.deepEqual(await read(), before)
    await capture(vertical ? 'panel-vertical-preview' : 'panel-horizontal-preview')
    await page.mouse.up()
    await page.locator('[data-preview]').waitFor({ state: 'detached' })
    const after = await read()
    assert(after[0] > before[0])
    assert(Math.abs(after.reduce((a, b) => a + b) - 100) < 0.003)
    assert.equal(Number(await separator.getAttribute('aria-valuenow')), after[0])
    const regions = await page.getByRole('region').evaluateAll(nodes =>
      nodes.map(node => node.getBoundingClientRect().toJSON()))
    const axis = vertical ? 'height' : 'width'
    const space = regions.reduce((sum, region) => sum + region[axis], 0)
    after.forEach((size, i) => assert(Math.abs(regions[i][axis] - space * size / 100) < 1))
    await capture(vertical ? 'panel-vertical-drop' : 'panel-horizontal-drop')
    return after
  }

  await openStory('resizable-panel--default')
  await attribute('orientation', 'vertical')
  assert.deepEqual(await read(), [30, 70])
  await attribute('valuemin', 15)
  await attribute('valuemax', 65)
  await button(/바람이 만든 숲/).click()
  await page.getByRole('heading', { name: '바람이 만든 숲' }).waitFor()
  await separator.press('ArrowRight')
  await attribute('valuenow', 35)
  await drag(false, 100)
  for (const [key, size] of [['End', 65], ['Home', 15], ['ArrowRight', 20]]) {
    await separator.press(key)
    await attribute('valuenow', size)
    assert.deepEqual(await read(), [size, 100 - size])
  }

  await openStory('resizable-panel--custom')
  await attribute('orientation', 'horizontal')
  assert.deepEqual(await read(), [25, 37.5, 37.5])
  assert.deepEqual(await page.locator('.studio-split b').allTextContents(), ['25%', '37.5%'])
  await page.getByRole('textbox').fill('파도 소리로 시작')
  await separator.press('ArrowDown')
  await attribute('valuenow', 30)
  await page.getByRole('separator').last().press('ArrowUp')
  assert.deepEqual(await read(), [30, 27.5, 42.5])
  const saved = await drag(true, 32)
  await button('비율 저장').click()
  await separator.press('Enter')
  await attribute('valuenow', 0)
  assert(await button('비율 저장').isDisabled())
  assert.equal(await page.getByRole('navigation').count(), 0)
  await capture('panel-folded')
  await button('재생 순서 펼치기').press('Space')
  await attribute('valuenow', saved[0])
  assert.deepEqual(await read(), saved)
  await separator.press('End')
  await attribute('valuenow', 65)
  await button('재생 순서 접기').click()
  await attribute('valuenow', 0)
  await button('저장한 비율 복원').click()
  await attribute('valuenow', saved[0])
  assert.deepEqual(await read(), saved)
  assert.equal(await page.getByRole('textbox').inputValue(), '파도 소리로 시작')
  await capture('panel-restored')

  for (const [args, expected] of [
    ['orientation:horizontal;panelCount:3;min:35;max:40;initial:5', [35, 32.5, 32.5]],
    ['max:80;initial:80', [80, 10, 10]],
    ['panelCount:2;min:35;max:40;initial:80', [40, 60]],
    ['min:90;max:2;initial:777;panelCount:9;height:0;orientation:other', [25, 37.5, 37.5]],
  ]) {
    await openStory('resizable-panel--custom', { args, globals: 'theme:dark' })
    assert.deepEqual(await read(), expected)
    for (const width of [240, 390, 1280]) {
      await page.setViewportSize({ width, height: 900 })
      assert(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth))
      await attribute('valuenow', expected[0])
      assert.deepEqual(await read(), expected)
    }
  }
}
