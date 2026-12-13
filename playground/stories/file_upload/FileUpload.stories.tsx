import type { CSSProperties } from 'react'
import type { Meta, StoryObj } from '@storybook/react-vite'
import { FileUpload } from '@shared-components/file-upload'
import { defaults, settings, type Mode, type Settings } from '../../fixtures/file_upload/settings'
import { example } from '../../shared/example'
import { details } from './Details'
import { Queue } from './Queue'
import { note, source } from './source'
import './press.css'

const props = { category: '공개 Props · 다음 등록부터 적용' }
const simulation = { category: '모의 전송 · 시작 시 적용' }
const design = { category: '호스트 · 디자인' }

function render(args: Settings, mode: Mode) {
  const config = settings(args, mode)
  const { title, options, width, color, receipt, columns, sample } = config
  const style = { maxWidth: width + 'rem', ...(mode === 'custom' && { '--sc-upload-accent': color }) }
  return <section className="press-upload" style={style as CSSProperties}>
    <header>
      <h1>{title}</h1>
      <p>{note(config)}</p>
      {sample && <a href={sample} download="포구.txt">예시 원고 받기 · TXT</a>}
    </header>
    {mode === 'headless' ? <Queue options={options} columns={columns} /> :
      <div className="press-sheet">
        {mode === 'custom'
          ? <FileUpload {...options} className="press-batch" renderFile={row => details(row, receipt)} />
          : <FileUpload {...options} />}
      </div>}
  </section>
}

const meta = {
  id: 'file-upload', title: '파일/File Upload',
  args: defaults,
  render: (args, context) => render(args, context.id === 'file-upload--headless' ? 'headless' :
    context.id === 'file-upload--custom' ? 'custom' : 'default'),
  argTypes: {
    multiple: { control: 'boolean', table: props, description: '여러 파일 추가. 끄면 다음 승인 시 교체합니다.' },
    maxFiles: {
      if: { arg: 'multiple' }, table: props, description: '완료·취소·실패를 포함한 보유 개수',
      control: { type: 'range', min: 1, max: 20, step: 1 },
    },
    maxBytes: {
      type: 'number', control: { type: 'number', min: 0, step: 1 }, table: props,
      description: '파일당 바이트 상한(0 이상 정수). 빈칸은 이전 값이 남을 수 있습니다. Reset controls로 초기화하세요.',
    },
    accept: {
      table: props, options: ['all', 'notes', 'images'], description: '허용 형식',
      control: { type: 'inline-radio', labels: { all: '모두', notes: 'TXT·MD', images: '이미지' } },
    },
    concurrency: {
      if: { arg: 'multiple' }, table: { category: '공개 Props · 대기열' },
      description: '동시 전송 수. 이미 시작한 전송은 유지합니다.',
      control: { type: 'range', min: 1, max: 6, step: 1 },
    },
    seconds: {
      table: simulation, description: '시도당 소요 시간(초)',
      control: { type: 'range', min: 1, max: 12, step: 1 },
    },
    failFirst: { table: simulation, control: 'boolean', description: '각 파일의 첫 시도만 실패합니다.' },
    title: { table: design, control: 'text', description: '접수 제목(최대 40자)' },
    width: { table: design, control: { type: 'range', min: 24, max: 68, step: 1 }, description: '최대 폭(rem)' },
    tone: { table: { disable: true } },
    details: { table: { disable: true } },
    columns: { table: { disable: true } },
  },
} satisfies Meta<Settings>
export default meta
type Story = StoryObj<typeof meta>

function parameters(mode: Mode, hint: string) {
  return example<Settings>('file_upload', hint + ' 파일 내용은 읽거나 전송하지 않습니다.', args => source(args, mode))
}

export const Default: Story = {
  name: '기본 · 원고 교체',
  parameters: parameters('default', '예시 원고나 테스트 파일을 선택하고 새 파일로 교체하세요.'),
}

export const Custom: Story = {
  name: '맞춤 · 접수 내역',
  args: { multiple: true, title: '기고 원고 접수', width: 64, maxFiles: 4, maxBytes: 2000000, failFirst: true },
  argTypes: {
    tone: {
      table: { ...design, disable: false }, description: '선택 영역과 접수 행의 강조색(--sc-upload-accent)',
      options: ['teal', 'plum'], control: { type: 'inline-radio', labels: { teal: '청록', plum: '자두' } },
    },
    details: {
      table: { category: '공개 Props · renderFile', disable: false }, description: '파일명 아래 보충 정보',
      options: ['receipt', 'format'], control: { type: 'inline-radio', labels: { receipt: '접수 내역', format: '파일 형식' } },
    },
  },
  parameters: parameters('custom', '원고를 선택하고 실패한 파일을 재시도하세요.'),
}

export const Headless: Story = {
  name: 'Headless · 전송 대기열',
  args: { multiple: true, title: '편집부 전송 대기열', width: 60, maxFiles: 6, maxBytes: 4096 },
  argTypes: {
    columns: { if: { arg: 'multiple' }, table: { ...design, disable: false }, control: 'boolean', description: '폭에 맞춰 여러 열로 배치' },
  },
  parameters: parameters('headless', '예시 원고를 추가하고 대기 중인 파일을 취소해 보세요.'),
}
