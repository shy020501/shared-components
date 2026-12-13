import type { FilePreviewProps } from '@shared-components/file-preview'

export function proofLayout(above: boolean, description: string, labels: NonNullable<FilePreviewProps['labels']>):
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
      const hint = reason === 'unsupported' ? labels.pdfUnavailable ?? labels.unsupported : labels[reason]
      return <div className="coast-message">
        <strong>{name}</strong>
        <span>{hint}</span>
      </div>
    },
  }
}
