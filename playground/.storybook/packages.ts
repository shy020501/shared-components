import { readFileSync } from 'node:fs'
import { dirname, join, resolve } from 'node:path'
import { normalizePath } from 'vite'

export const root = process.cwd()
const read = (path: string) => JSON.parse(readFileSync(path, 'utf8'))
const paths: Record<string, string[]> = read(join(root, 'tsconfig.json')).compilerOptions.paths
export const entries = Object.entries(paths)
  .filter(([name]) => name.startsWith('@shared-components/'))
  .map(([name, [file]]) => {
    const entry = resolve(root, file)
    const src = dirname(entry)
    const manifest = read(join(src, '../package.json'))
    if (manifest.name !== name || manifest.exports !== './src/index.ts' ||
        resolve(src, '..', manifest.exports) !== entry) {
      throw new Error(`공개 진입점 불일치: ${name}`)
    }
    return { name, src, entry: normalizePath(entry) }
  })

export const resolution = {
  alias: entries.map(({ name, entry }) => ({ find: new RegExp(`^${name}$`), replacement: entry })),
  dedupe: Object.keys(read(join(root, 'package.json')).dependencies),
}
