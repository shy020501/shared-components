import assert from 'node:assert/strict'
import { choose } from './selection.test.mjs'

export default async function requests({ page, openStory, capture }) {
  const input = page.getByRole('combobox')
  const options = page.getByRole('option')
  const retry = page.getByRole('button', { name: '다시 시도' })
  const requests = []
  page.on('request', request => requests.push(request.url()))
  const id = 'search-selection--async-search'
  await openStory(id, { args: 'delay:300;response:race' })
  await page.getByText('모의 검색 · 완료').waitFor()
  const before = requests.length
  await input.fill('여')
  await page.getByText('검색 중', { exact: true }).waitFor()
  await input.fill('바다')
  await page.getByText('검색 결과 3개').waitFor()
  const fresh = ['바다의 문장', '바다 우체국', '작은 바다']
  assert.deepEqual(await options.allTextContents(), fresh)
  await page.getByText(/늦게 도착한 “여” 무시/).waitFor()
  assert.deepEqual(await options.allTextContents(), fresh)
  await capture('search-late')
  await choose(page, '바다의 문장')
  await input.fill('없는 책')
  await page.getByText('검색 결과 없음').waitFor()
  await input.press('Enter')
  assert.equal(await options.count(), 0)
  await input.fill('여름')
  await input.press('Escape')
  await page.getByText('모의 검색 · 완료').waitFor()
  assert.equal(await input.inputValue(), '여름')
  await input.fill('정원')
  await page.getByRole('button', { name: '검색 취소' }).click()
  await page.getByText('모의 검색 · 취소됨').waitFor()
  await retry.click()
  await page.getByText('검색 결과 1개').waitFor()
  assert.equal(await input.inputValue(), '정원')
  assert(await input.evaluate(el => el === document.activeElement))
  await page.getByRole('button', { name: '바다의 문장 제거' }).waitFor()
  assert.deepEqual(requests.slice(before), [])

  await openStory(id, { args: 'delay:100;response:error;filter:author;count:5' })
  await page.getByText('모의 검색 · 완료').waitFor()
  const loaded = requests.length
  await input.fill('이솔')
  await page.getByText(/검색할 수 없습니다/).waitFor()
  await capture('search-error')
  assert.equal(await options.count(), 0)
  await retry.click()
  await page.getByText('검색 결과 1개').waitFor()
  await choose(page, '여름의 지도')
  assert.deepEqual(requests.slice(loaded), [])
  console.log('  여 → 바다 3권 → 여 지연 응답 뒤에도 3권 · 취소/재시도 정원 1권 · 오류 복구 이솔 1권 · 검색 요청 0건')
}
