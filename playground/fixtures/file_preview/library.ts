import { limitText } from '../../shared/text'
import coast from './coast.png?inline'
import sail from './sail.webm?inline'
import { colorProof } from './chart'
import { chime } from './chime'

// 직접 그린 해안과 같은 장면을 움직인 무음 영상이다. 두 원본은 빌드에 포함된다.
function media(data: string, type: string) {
  const bytes = Uint8Array.from(atob(data.split(',')[1]), char => char.charCodeAt(0))
  return new Blob([bytes], { type })
}

export const proof = colorProof()
export const library = {
  image: { label: '표지', name: '등대가 보이는 포구.png', description: '붉은 해 아래 돛단배와 줄무늬 등대', blob: media(coast, 'image/png') },
  video: { label: '영상', name: '출항.webm', description: '3초 · 무음 · 해가 뜨고 돛단배가 오른쪽으로 이동합니다.', blob: media(sail, 'video/webm') },
  audio: { label: '음성', name: '시작 알림.wav', description: '3초 · 솔, 시, 레 순으로 높아지는 세 음', blob: chime() },
  pdf: { label: 'PDF', name: '인쇄 색상표.pdf', description: '검증된 1쪽 문서 · 남색 띠와 세 가지 색면', blob: proof },
  blocked: { label: '차단', name: '색상표 사본.pdf', description: '같은 내용이지만 검증 대상과 다른 Blob', blob: proof.slice(0, proof.size, proof.type) },
  unsupported: { label: '미지원', name: '촬영 메모.txt', description: '미리보기 대상이 아닌 텍스트', blob: new Blob(['새벽 촬영'], { type: 'text/plain' }) },
  broken: { label: '로드 실패', name: '손상된 표지.png', description: '이미지 디코딩에 실패하는 예시', blob: new Blob(['invalid'], { type: 'image/png' }) },
}

export type Key = keyof typeof library
export const keys = Object.keys(library) as Key[]

export type Settings = {
  asset: Key
  download: boolean
  width: number
  title: string
  height: number
  gap: number
  tone: 'ocean' | 'paper'
  placement: 'above' | 'below'
}

export const defaults: Settings = {
  asset: 'image', download: false, width: 48, title: '여름호 표지와 부록',
  height: 360, gap: 16, tone: 'ocean', placement: 'below',
}

function range(value: number, min: number, max: number, fallback: number) {
  return Number.isSafeInteger(value) && value >= min && value <= max ? value : fallback
}

export function settings(args: Settings, custom: boolean) {
  const asset = keys.includes(args.asset) ? args.asset : 'image'
  const file = library[asset]
  const verified = file.blob === proof
  const downloadable = verified || asset === 'image' || asset === 'audio' || asset === 'video'
  const title = typeof args.title === 'string' ? args.title.trim() : ''
  const ocean = args.tone !== 'paper'
  const style = {
    maxWidth: range(args.width, 24, 70, defaults.width) + 'rem',
    ...(custom && {
      '--sc-file-preview-height': range(args.height, 180, 560, defaults.height) + 'px',
      '--sc-file-preview-gap': range(args.gap, 8, 32, defaults.gap) + 'px',
      '--sc-file-preview-background': ocean ? '#103747' : '#fff5e1',
      '--sc-file-preview-color': ocean ? '#effbff' : '#442615',
      '--sc-file-preview-focus': ocean ? '#ffd28f' : '#824100',
    }),
  }
  return {
    asset, file, verified, style,
    labels: verified ? {
      pdfUnavailable: '이 브라우저에서 PDF를 열 수 없습니다. 아래에서 색상값을 펼쳐 보세요.',
      pdfHelp: '문서가 보이지 않으면 아래에서 색상값을 펼쳐 보세요.',
      error: '문서를 불러오지 못했습니다. 아래에서 색상값을 펼쳐 보세요.',
    } : {
      blocked: '검증한 원본과 다른 사본이라 미리보기가 허용되지 않았습니다.',
      unsupported: '텍스트 파일은 미리보기를 지원하지 않습니다.',
      error: '파일을 불러오지 못했습니다. 파일 형식과 손상 여부를 확인하세요.',
    },
    download: args.download === true && downloadable,
    above: args.placement === 'above',
    title: limitText(title, 40) || defaults.title,
  }
}
