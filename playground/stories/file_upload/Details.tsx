import type { UploadItem } from '@shared-components/file-upload'

export function details(row: UploadItem<string>, receipt: boolean) {
  const next = {
    uploading: '전송 중', queued: '차례 대기', failed: '다시 보내세요',
    cancelled: '전송 중단', success: '접수 완료',
  }[row.status]
  return <div className="press-details">
    <span>{receipt ? '접수 내역' : '파일 형식'}</span>
    <strong>{receipt ? (row.status === 'success' ? row.value : next) :
      (row.file.type || '형식 미상')}</strong>
    <span>{row.attempt}차 시도</span>
  </div>
}
