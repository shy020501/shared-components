import { useCallback, useId, useRef } from 'react'
import { useFileUpload, type UploadOptions } from '@shared-components/file-upload'

const reasons: Record<string, string> = {
  count: '파일 개수 초과', size: '파일 크기 초과', duplicate: '이미 추가된 파일', type: '허용되지 않은 형식',
}

export function Queue({ options, columns }: { options: UploadOptions<string>, columns: boolean }) {
  const queue = useFileUpload(options)
  const picker = useRef<HTMLInputElement>(null)
  const hint = useId()
  const restore = useCallback((button: HTMLButtonElement | null) => {
    if (!button) return
    return () => {
      if (document.activeElement === button) picker.current?.focus()
    }
  }, [])
  const complete = queue.items.filter(row => row.status === 'success').length
  const samples = options.multiple ? ['목차', '서문', '작가 소개'] : ['목차']
  function addNotes() {
    queue.add(samples.map(name => new File(['여름호 · ' + name], name + '.txt',
      { type: 'text/plain', lastModified: 0 })))
  }

  return <div className="press-queue" {...queue.dropProps}>
    <div className="press-picker">
      <label>원고 선택<input {...queue.inputProps} ref={picker} aria-describedby={hint} /></label>
      {!options.accept?.includes('image') &&
        <button type="button" onClick={addNotes}>예시 원고 {samples.length}개 추가</button>}
      <small id={hint}>
        여기에 파일 놓기 · {options.multiple ? '최대 ' + options.maxFiles + '개' : '1개, 새 파일로 교체'}
        {options.maxBytes !== undefined && ' · 파일당 최대 ' + options.maxBytes + ' B'}
        {options.accept && ' · ' + options.accept}
      </small>
    </div>
    <div role="alert">{queue.rejections.map(({ id, name, code }) =>
      <p key={id}><bdi>{name}</bdi> · {reasons[code] ?? '검사 실패'}</p>)}</div>
    <h2>접수 완료 {complete} / {queue.items.length}</h2>
    <ul aria-label="파일 대기열" className={columns ? 'press-grid' : ''}>
      {queue.items.map(({ id, file, status, progress, attempt }) => {
        const active = status === 'queued' || status === 'uploading'
        const action = active ? '취소' : '재시도'
        const name = file.name + ' (파일 ' + id + ')'
        const label = {
          queued: '대기 중', failed: '전송 실패', cancelled: '취소됨', success: '완료',
          uploading: progress === null ? '전송 중' : '전송 중 · ' + progress + '%',
        }[status]
        return <li key={id}>
          <strong><bdi>{file.name}</bdi></strong>
          <small>파일 {id} · {file.size} B · {attempt}차</small>
          <div role="status" aria-atomic="true"><span>{name} </span>{label}</div>
          {status === 'uploading' &&
            <progress aria-label={name + ' 진행률'} value={progress ?? undefined} max={100} />}
          <div className="press-actions">
            {status !== 'success' && <button type="button" ref={restore}
              aria-label={action + ' ' + name}
              onClick={() => active ? queue.cancel(id) : queue.retry(id)}>{action}</button>}
            <button type="button" ref={restore} aria-label={'제거 ' + name}
              onClick={() => queue.remove(id)}>제거</button>
          </div>
        </li>
      })}
    </ul>
  </div>
}
