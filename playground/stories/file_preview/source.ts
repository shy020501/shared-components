/// <reference types="vite/client" />
import coast from '../../fixtures/file_preview/coast.png?inline'
import sail from '../../fixtures/file_preview/sail.webm?inline'
import chart from '../../fixtures/file_preview/chart.ts?raw'
import chime from '../../fixtures/file_preview/chime.ts?raw'
import { settings, type Key, type Settings } from '../../fixtures/file_preview/library'
import proofLayout from './Proof.tsx?raw'
import colorKey from './ColorKey.tsx?raw'
import css from './coast.css?raw'

function fixture(key: Key) {
  switch (key) {
    case 'pdf': return chart + '\nconst file = colorProof()'
    case 'blocked': return chart + `
const original = colorProof()
const file = original.slice(0, original.size, original.type)`
    case 'audio': return chime + '\nconst file = chime()'
    case 'unsupported': return "const file = new Blob(['새벽 촬영'], { type: 'text/plain' })"
    case 'broken': return "const file = new Blob(['invalid'], { type: 'image/png' })"
    default: {
      const data = key === 'image' ? coast : sail
      return `const data = "${data.split(',')[1]}"
const file = new Blob([Uint8Array.from(atob(data), ch => ch.charCodeAt(0))],
  { type: "${key === 'image' ? 'image/png' : 'video/webm'}" })`
    }
  }
}

export function source(args: Settings, custom: boolean) {
  const { asset, style, above, verified, download, title, file, labels } = settings(args, custom)
  return `import type { CSSProperties } from 'react'
import { FilePreview } from '@shared-components/file-preview'

// 선택한 파일만 포함합니다. 다른 부록과 선택 메뉴는 생략합니다.
export function IssuePreview() {
  return (
    <section className="coast-library" style={{
${Object.entries(style).map(([key, value]) => `      "${key}": ${JSON.stringify(value)},`).join('\n')}
    } as CSSProperties}>
      <h1>{${JSON.stringify(title)}}</h1>
      <div className="coast-stage">${custom ? '' : `
        <div className="coast-info">
          <strong>${file.name}</strong><span>${file.description}</span>
        </div>`}
        <FilePreview name="${file.name}" source={file} labels={labels}${verified ? `
          trustedPdf={{ blob: file, verified: true }}` : ''}${download ? ' download' : ''}${custom ? `
          {...proofLayout(${above}, ${JSON.stringify(file.description)}, labels)}` : ''} />${verified ? `
        <ColorKey />` : ''}
      </div>
      <style>{styles}</style>
    </section>
  )
}

const labels = ${JSON.stringify(labels, null, 2)}

${custom ? proofLayout : ''}${verified ? colorKey : ''}
const styles = \`
${css.trim()}
\`

${fixture(asset)}`
}
