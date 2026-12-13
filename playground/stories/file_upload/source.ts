/// <reference types="vite/client" />
import { settings, type Mode, type Settings } from '../../fixtures/file_upload/settings'
import transfer from '../../fixtures/file_upload/transfer.ts?raw'
import queue from './Queue.tsx?raw'
import details from './Details.tsx?raw'
import css from './press.css?raw'

export function note({ policy, seconds, failFirst }: ReturnType<typeof settings>) {
  return [
    '로컬 모의 전송', '파일당 약 ' + seconds + '초',
    policy.multiple && '동시 ' + policy.concurrency + '개',
    failFirst && '각 파일의 첫 시도 실패',
  ].filter(Boolean).join(' · ')
}

// 전송과 행, Hook은 실행하는 TSX 그대로 제공한다.
export function source(args: Settings, mode: Mode) {
  const config = settings(args, mode)
  const { width, policy, seconds, failFirst, title, color, receipt, columns, sample } = config
  const helper = mode === 'headless' ? queue : mode === 'custom' ? details : ''
  const limits = Object.entries(policy).map(([key, value]) => `    ${key}: ${JSON.stringify(value)},\n`).join('')
  const style = { maxWidth: width + 'rem', ...(mode === 'custom' && { '--sc-upload-accent': color }) }
  const content = mode === 'headless'
    ? `<Queue options={options} columns={${columns}} />`
    : `<div className="press-sheet">
        <FileUpload {...options}${mode === 'custom' ?
          ` className="press-batch"
          renderFile={row => details(row, ${receipt})}` : ''} />
      </div>`
  return `${mode !== 'headless' ? "import { FileUpload } from '@shared-components/file-upload'\n" : ''}import type { CSSProperties } from 'react'

export function ManuscriptUpload() {
  const options = {
${limits}    upload: simulate(${seconds}, ${failFirst}),
  }
  return (
    <section className="press-upload" style={${JSON.stringify(style)} as CSSProperties}>
      <header>
        <h1>{${JSON.stringify(title)}}</h1>
        <p>${note(config)}</p>${sample ? `
        <a href="${sample}" download="포구.txt">예시 원고 받기 · TXT</a>` : ''}
      </header>
      ${content}
      <style>{styles}</style>
    </section>
  )
}

${transfer}
${helper}
const styles = \`
${css.trim()}
\``
}
