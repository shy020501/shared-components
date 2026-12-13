import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import test from 'node:test'
import { documentUrl } from '../../shared/documentUrl.ts'
import { catalog, compareIndex, readIndex } from '../../scripts/catalog.mjs'

const expected = await catalog()
const index = readIndex(readFileSync('storybook-static/index.json', 'utf8'))
const [first] = compareIndex(expected, index)
const { id } = first
const count = new Set([...expected.values()].map(s => s.component.id)).size
test(`Registry ${count}종 ↔ 빌드한 Story ${expected.size}개`, () => {
  assert.equal(compareIndex(expected, index).length, expected.size)
})

for (const [reason, change] of [
  ['Story 누락', entries => delete entries[id]],
  ['미등록 Story', entries => { entries.extra = { ...first, id: 'extra' } }],
  ['중복 Story ID', entries => { entries.extra = first }],
  ['빈 Story', entries => { entries[id].name = ' ' }],
  ['빈 Story 인덱스', entries => { for (const key in entries) delete entries[key] }],
  ['CSF와 인덱스 불일치', entries => { entries[id].importPath = './stories/typo/Bad.stories.tsx' }],
]) {
  test(reason + ' 거부', () => {
    const entries = structuredClone(index)
    change(entries)
    assert.throws(() => compareIndex(expected, entries), new RegExp(reason))
  })
}
test('JSON의 중복 키 거부', () => {
  assert.throws(() => readIndex('{"entries":{"same":{},"same":{}}}'), /unique/)
})

test('README의 상대 디렉터리와 파일·외부 주소 구분', () => {
  const repo = 'https://github.com/shy020501/shared-components/'
  const base = repo + 'blob/main/components/frontend/sample/'
  const readme = base + 'README.md'
  for (const href of ['src', 'src/', './src/', './tests', 'examples/', '../sample/examples', './other/']) {
    assert.equal(documentUrl(href, readme), new URL(href, base.replace('/blob/', '/tree/')).href)
  }
  assert.equal(documentUrl('./examples/basic.tsx#usage', readme), base + 'examples/basic.tsx#usage')
  assert.equal(documentUrl('https://example.org/src/', readme), 'https://example.org/src/')
})
