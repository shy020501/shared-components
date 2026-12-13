import type { UploadContext } from '@shared-components/file-upload'

// 파일 본문은 읽지 않는다. 각 시도는 자신의 타이머와 중단 신호만 소유한다.
export function simulate(seconds: number, failFirst: boolean) {
  return (_: File, { id, attempt, signal, report }: UploadContext) => new Promise<string>((resolve, reject) => {
    signal.throwIfAborted()
    let percent = 0
    report(percent)
    const timer = window.setInterval(() => {
      percent += 5
      if (percent < 100) {
        report(percent)
        return
      }
      clearInterval(timer)
      signal.removeEventListener('abort', cancel)
      if (failFirst && attempt === 1) reject(new Error('모의 전송 실패'))
      else resolve('접수 ' + id.padStart(3, '0'))
    }, seconds * 50)

    function cancel() {
      clearInterval(timer)
      reject(signal.reason)
    }
    signal.addEventListener('abort', cancel, { once: true })
  })
}
