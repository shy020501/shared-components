import assert from 'node:assert/strict'
import { globSync, readFileSync } from 'node:fs'
import { posix, resolve } from 'node:path'
import { readCsf } from 'storybook/internal/csf-tools'
import { normalizePath } from 'vite'
import { parse } from 'yaml'
import { entries } from '../.storybook/packages.ts'

const read = file => readFileSync(file, 'utf8')

export function registry() {
  const components = parse(read('../registry.yaml')).components
    .filter(item => item.category === 'frontend' && item.frameworks.includes('React'))
  assert(components.length, '빈 React Registry')
  const packages = new Map()
  for (const { id, name, path, version } of components) {
    assert.match(id, /^[a-z][a-z0-9_]*$/)
    assert(!packages.has(id), `중복 Registry ID: ${id}`)
    assert.equal(path, 'components/frontend/' + id)
    const meta = parse(read('../' + path + '/component.yaml'))
    const manifest = JSON.parse(read('../' + path + '/package.json'))
    const slug = id.replaceAll('_', '-')
    const pkg = '@shared-components/' + slug
    assert.deepEqual([meta.id, meta.name, meta.version, meta.integration.package.name, manifest.name, manifest.version],
      [id, name, version, pkg, pkg, version], path)
    assert(read('../' + path + '/README.md').trim(), path)
    const entry = normalizePath(resolve('..', path, 'src/index.ts'))
    assert.equal(entries.find(e => e.name === pkg)?.entry, entry, `tsconfig.json paths: ${pkg}`)
    packages.set(id, { id, slug, name, pkg, path, api: meta.public_api.map(item => item.name) })
  }
  assert.equal(entries.length, packages.size, 'Registry에 없는 TypeScript 별칭')
  return packages
}

export async function catalog() {
  const packages = registry()
  const stories = new Map()
  const files = new Set()
  for (const file of globSync('stories/*/*.stories.tsx')) {
    const importPath = './' + normalizePath(file)
    const id = posix.basename(posix.dirname(importPath))
    const component = packages.get(id)
    assert(component, `미등록 CSF: ${file}`)
    assert(!files.has(id), `중복 CSF: ${id}`)
    files.add(id)
    const csf = (await readCsf(file, { makeTitle: title => title })).parse()
    const { title } = csf.meta
    assert.equal(csf.meta.id, component.slug, file)
    assert.equal(title.split('/').at(-1), component.name, file)
    assert(csf.stories.length, `빈 CSF: ${file}`)
    for (const story of csf.stories) {
      assert(!stories.has(story.id), `중복 Story ID: ${story.id}`)
      stories.set(story.id, { component, importPath, title, name: story.name, exportName: story.exportName })
    }
  }
  for (const id of packages.keys()) assert(files.has(id), `CSF 누락: ${id}`)
  return stories
}

export function readIndex(text) {
  // JSON.parse alone silently discards repeated object keys.
  JSON.parse(text)
  return parse(text, { schema: 'json' }).entries
}

export function browserTests(stories, files = globSync('tests/*/*.test.mjs')) {
  const folders = new Set(files.map(file => posix.dirname(normalizePath(file))))
  for (const { component } of stories.values()) {
    const folder = 'tests/' + component.id
    assert(folders.has(folder), `브라우저 검사 누락: ${folder}/*.test.mjs`)
  }
  return files.sort()
}

export function compareIndex(expected, entries) {
  const seen = new Set()
  const stories = Object.values(entries).filter(item => item.type === 'story')
  assert(stories.length, '빈 Story 인덱스')
  for (const story of stories) {
    assert(!seen.has(story.id), `중복 Story ID: ${story.id}`)
    seen.add(story.id)
  }
  for (const story of stories) {
    const { id, importPath, title, name, exportName } = story
    assert.equal(entries[id], story, `인덱스 키 불일치: ${id}`)
    assert(name?.trim() && exportName?.trim(), `빈 Story: ${id}`)
    const source = expected.get(id)
    assert(source, `미등록 Story: ${id}`)
    assert.deepEqual({ importPath, title, name, exportName }, {
      importPath: source.importPath, title: source.title, name: source.name, exportName: source.exportName,
    }, `CSF와 인덱스 불일치: ${id}`)
  }
  for (const id of expected.keys()) assert(seen.has(id), `Story 누락: ${id}`)
  return stories
}
