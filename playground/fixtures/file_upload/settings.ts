import { limitText } from '../../shared/text'
import { simulate } from './transfer'

export type Mode = 'default' | 'custom' | 'headless'
export type Settings = {
  multiple: boolean
  maxFiles: number
  maxBytes?: number
  concurrency: number
  accept: 'all' | 'notes' | 'images'
  seconds: number
  failFirst: boolean
  title: string
  width: number
  tone: 'teal' | 'plum'
  details: 'receipt' | 'format'
  columns: boolean
}

export const defaults: Settings = {
  multiple: false, maxFiles: 10, maxBytes: undefined, concurrency: 2, accept: 'all',
  seconds: 4, failFirst: false, title: '여름호 원고 첨부', width: 46,
  tone: 'teal', details: 'receipt', columns: true,
}

const manuscript = '등대가 보이는 포구\n\n해가 오르면 첫 배가 방파제를 돌아 나간다.\n'
const bytes = new TextEncoder().encode(manuscript).length

function integer(value: number, low: number, high: number, fallback: number) {
  return Number.isSafeInteger(value) && value >= low && value <= high ? value : fallback
}

export function settings(args: Settings, mode: Mode) {
  const multiple = typeof args.multiple === 'boolean' ? args.multiple : mode !== 'default'
  const maxBytes = args.maxBytes
  const policy = {
    ...(multiple && {
      multiple,
      maxFiles: integer(args.maxFiles, 1, 20, defaults.maxFiles),
      concurrency: integer(args.concurrency, 1, 6, defaults.concurrency),
    }),
    ...(maxBytes !== undefined && Number.isSafeInteger(maxBytes) && maxBytes >= 0 && { maxBytes }),
    ...(args.accept === 'notes' && { accept: '.txt,.md' }),
    ...(args.accept === 'images' && { accept: 'image/*' }),
  }
  const seconds = integer(args.seconds, 1, 12, defaults.seconds)
  const failFirst = args.failFirst === true
  const title = typeof args.title === 'string' ? args.title.trim() : ''
  return {
    policy, seconds, failFirst,
    sample: mode !== 'headless' && args.accept !== 'images' && (policy.maxBytes ?? Infinity) >= bytes
      ? 'data:text/plain;charset=utf-8,' + encodeURIComponent(manuscript) : undefined,
    options: { ...policy, upload: simulate(seconds, failFirst) },
    width: integer(args.width, 24, 68, defaults.width),
    title: limitText(title, 40) || defaults.title,
    color: args.tone === 'plum' ? '#823960' : '#08655b',
    receipt: args.details !== 'format',
    columns: args.columns !== false,
  }
}
