import assert from 'node:assert/strict'
import { build, normalizePath } from 'vite'
import { entries, resolution, root } from '../.storybook/packages.ts'
import { registry } from './catalog.mjs'

registry()
const imports = entries.map(({ name }, i) => `export * as entry${i} from "${name}"`)
const modules = new Set()
await build({
  configFile: false,
  resolve: resolution,
  logLevel: 'warn',
  plugins: [{
    name: 'check-public-exports',
    resolveId: id => id === 'public-entries' ? '\0public-entries' : null,
    load: id => id === '\0public-entries' ? imports.join('\n') : null,
    moduleParsed({ id }) { modules.add(normalizePath(id)) },
  }],
  build: { write: false, rolldownOptions: { input: 'public-entries' } },
})
for (const { name, entry } of entries) {
  assert(modules.has(entry), name)
  console.log(name, '→ ./src/index.ts')
}
for (const pkg of ['react', 'react-dom']) {
  const suffix = `/node_modules/${pkg}/index.js`
  assert.deepEqual([...modules].filter(id => id.endsWith(suffix)), [normalizePath(root) + suffix])
  console.log(pkg, '→ playground/node_modules')
}
