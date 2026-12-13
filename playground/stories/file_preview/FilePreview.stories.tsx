import type { CSSProperties } from 'react'
import type { Meta, StoryObj } from '@storybook/react-vite'
import { useArgs } from 'storybook/preview-api'
import { FilePreview } from '@shared-components/file-preview'
import { defaults, keys, library, proof, settings, type Settings } from '../../fixtures/file_preview/library'
import { example } from '../../shared/example'
import { ColorKey } from './ColorKey'
import { proofLayout } from './Proof'
import { source } from './source'
import './coast.css'

const host = { category: '호스트 · 자료실' }
const design = { category: '디자인 · 공개 CSS 변수', disable: false }
const meta = {
  id: 'file-preview', title: '파일/File Preview',
  args: defaults,
  argTypes: {
    asset: {
      table: host, options: keys, description: '직접 만든 로컬 파일. 검증한 색상표 원본만 trustedPdf로 전달합니다.',
      control: { type: 'select', labels: Object.fromEntries(keys.map(key => [key, library[key].label])) },
    },
    title: { table: host, control: 'text', description: '자료실 제목(최대 40자)' },
    width: { table: host, control: { type: 'range', min: 24, max: 70, step: 1 }, description: '최대 폭(rem)' },
    download: {
      table: { category: '공개 Props' }, control: 'boolean',
      description: '정상 미디어·원본 PDF에만 다운로드 링크를 표시합니다.',
    },
    height: { table: { disable: true } },
    tone: { table: { disable: true } },
    gap: { table: { disable: true } },
    placement: { table: { disable: true } },
  },
  render(args, context) {
    const [, updateArgs] = useArgs<Settings>()
    const custom = context.id === 'file-preview--custom'
    const { title, asset, file, style, above, verified, download, labels } = settings(args, custom)
    return <section className="coast-library" style={style as CSSProperties}>
      <h1>{title}</h1>
      <div className={custom ? 'coast-split' : undefined}>
        <div className="coast-choices" role="group" aria-label="부록 선택">
          {keys.map(key =>
            <button key={key} type="button" onClick={() => updateArgs({ asset: key })} aria-pressed={asset === key}>
              {library[key].label}
              {custom && <small>{library[key].name}</small>}
            </button>)}
        </div>
        <div className="coast-stage">
          {!custom && <div className="coast-info">
            <strong>{file.name}</strong><span>{file.description}</span>
          </div>}
          <FilePreview name={file.name} source={file.blob} labels={labels}
            trustedPdf={verified ? { blob: proof, verified: true } : undefined}
            download={download}
            {...(custom && proofLayout(above, file.description, labels))} />
          {verified && <ColorKey />}
        </div>
      </div>
    </section>
  },
} satisfies Meta<Settings>
export default meta
type Story = StoryObj<typeof meta>

export const Default: Story = {
  name: '기본 · 여름호 부록',
  parameters: example<Settings>('file_preview', '표지를 확대하거나 다른 부록을 선택해 직접 재생하세요.', args => source(args, false)),
}

export const Custom: Story = {
  name: '맞춤 · 교정용 자료실',
  args: { width: 62, title: '발행 전 교정실' },
  argTypes: {
    gap: { table: design, control: { type: 'range', min: 8, max: 32, step: 1 }, description: '요소 간격과 여백(px)' },
    height: {
      table: design, control: { type: 'range', min: 180, max: 560, step: 10 },
      description: '이미지·영상 최대 높이와 PDF 높이(px)',
    },
    tone: {
      table: design, options: ['ocean', 'paper'], description: '배경·글자·포커스 색',
      control: { type: 'inline-radio', labels: { ocean: '심해', paper: '미색' } },
    },
    placement: {
      table: { category: '공개 Props · renderPreview', disable: false }, description: '미리보기 설명 위치',
      options: ['above', 'below'], control: { type: 'inline-radio', labels: { above: '위', below: '아래' } },
    },
  },
  parameters: example<Settings>('file_preview', '검증된 PDF와 차단된 사본을 비교하고, 로드 실패 시 대체 안내를 확인하세요.', args => source(args, true)),
}
