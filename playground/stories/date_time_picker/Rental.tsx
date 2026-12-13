import { useState, type CSSProperties } from 'react'
import { DateTimePicker, type DateTimePickerProps } from '@shared-components/date-time-picker'

export type Config = {
  mode: 'date' | 'time' | 'range'
  locale: 'ko-KR' | 'en-US'
  label: string
  min: string
  max: string
  closed: boolean
  layout: 'top' | 'bottom' | 'default'
  tone: 'forest' | 'plum'
  width: number
}

const holiday = '2027-04-14'
const unavailable = (value: string) => value === holiday || value.startsWith('12:')
const captions = {
  'ko-KR': { open: '수정', apply: '일정 저장', clear: '비우기', cancel: '돌아가기', previous: '이전', next: '다음' },
  'en-US': { open: 'Edit', apply: 'Save', clear: 'Remove', cancel: 'Back', previous: 'Prev', next: 'Next' },
}

export function Rental({ mode, locale, label, min, max, closed, layout, tone, width }: Config) {
  const time = mode === 'time'
  const [single, setSingle] = useState<string | null>(time ? '10:30' : '2027-04-10')
  const [period, setPeriod] = useState<{ start: string; end: string } | null>({
    start: '2027-04-10', end: '2027-04-11',
  })
  const [changes, setChanges] = useState(0)
  const value = mode === 'range' ? period && period.start + ' ~ ' + period.end : single
  const outside = mode === 'range'
    ? period && (period.start < min || period.end > max ||
        (closed && period.start <= holiday && holiday <= period.end))
    : single && (single < min || single > max || (closed && unavailable(single)))
  // 제약을 바꾸면 확정값은 보존하고 편집기만 교체해 외부 설정의 초점을 유지한다.
  const editorKey = JSON.stringify([min, max, closed])
  const custom = layout !== 'default'
  const slots: Pick<DateTimePickerProps, 'renderButton' | 'renderDay' | 'renderLayout'> = custom ? {
    renderButton: ({ action }) => <b>{captions[locale][action]}</b>,
    renderDay: ({ date, disabled, selected }) =>
      <span className="rental-day">
        {Number(date.slice(-2))}{locale === 'ko-KR' && '일'}
        <i aria-hidden="true">{disabled ? '×' : selected ? '✓' : ''}</i>
      </span>,
    renderLayout: ({ picker, actions }) => <div className="rental-editor">
      {layout === 'top' && actions}
      <div className="rental-input">{picker}</div>
      {layout === 'bottom' && actions}
    </div>,
  } : {}
  const options = { label, locale, min, max, isDisabled: closed ? unavailable : undefined, ...slots }
  const style = {
    maxWidth: width + 'rem',
    '--sc-dtp-accent': custom ? (tone === 'forest' ? '#126452' : '#783765') : undefined,
  } as CSSProperties

  return <section className="rental" style={style}>
    <h1>자연광 스튜디오 대관</h1>
    <p>{min} ~ {max}{closed && (time ? ' · 12:00~12:59 휴게' : ' · 4월 14일 휴무')}</p>
    {mode === 'range'
      ? <DateTimePicker key={editorKey} {...options} mode="range" value={period}
          format={custom ? range => range.start + ' → ' + range.end.slice(5) : undefined}
          onChange={next => { setPeriod(next); setChanges(n => n + 1) }} />
      : <DateTimePicker key={editorKey} {...options} mode={mode} value={single}
          onChange={next => { setSingle(next); setChanges(n => n + 1) }} />}
    <footer>
      <span>적용 {changes}회</span>
      <output aria-label={outside ? '마지막 적용 일정' : '확정 일정'}>
        {outside ? '마지막 적용값 ' + value + ' · 현재 조건에서 선택 불가' : value ?? '선택 없음'}
      </output>
    </footer>
  </section>
}
