import type { FilePreviewProps } from '@shared-components/file-preview'

export function proofLayout(above: boolean, description: string, pdf: boolean):
  Pick<FilePreviewProps, 'className' | 'renderPreview' | 'renderFallback'> {
  return {
    className: 'coast-proof',
    renderPreview({ name, kind, content }) {
      const format = { image: '삽화', video: '영상', audio: '오디오', pdf: '인쇄물' }[kind]
      const caption = <figcaption>
        <strong>{format} · {name}</strong>
        <span>{description}</span>
      </figcaption>
      return <figure>
        {above && caption}
        {content}
        {!above && caption}
      </figure>
    },
    renderFallback({ name, reason }) {
      const hint = {
        blocked: '검증한 원본만 열 수 있습니다. 원본 PDF를 선택하세요.',
        unsupported: pdf ? '이 브라우저에서는 PDF 뷰어를 사용할 수 없습니다. 별도 리더로 열어 주세요.'
          : '텍스트 파일은 편집기에서 확인하세요.',
        error: '파일을 읽지 못했습니다. 다른 원본을 선택하세요.',
      }[reason]
      return <div className="coast-message">
        <strong>{name}</strong>
        <span>{hint}</span>
      </div>
    },
  }
}
