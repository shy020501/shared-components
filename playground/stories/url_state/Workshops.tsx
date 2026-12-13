import { useState, useSyncExternalStore, type CSSProperties } from 'react'
import {
  booleanCodec, numberCodec, stringArrayCodec, stringCodec, UrlStateProvider, useUrlState, type UrlStateAdapter,
} from '@shared-components/url-state'

export type WorkshopSettings = {
  areaKey: string
  area: string
  seats: number
  weekend: boolean
  mode: 'replace' | 'push'
  layout: 'beside' | 'below'
  accent: 'indigo' | 'pine'
  spacing: number
}

type Mode = WorkshopSettings['mode']

// 이 예제 안에서만 쓰는 동기식 라우터. URL은 요청하거나 브라우저에 적용하지 않는다.
function createRoute(areaKey: string) {
  const start = 'https://workshops.invalid/classes?lang=ko&ref=map&ref=week#sessions'
  const invalid = new URL(start)
  invalid.search += '&' + areaKey + '=east&' + areaKey + '=west&seats=no&weekend=yes&tag=ink&tag=clay'
  const events = new EventTarget()
  let entries = [start]
  let index = 0
  const initial = { entries, index, action: '시작' }
  let snapshot = initial

  function publish(action: string, external = true) {
    snapshot = { entries, index, action }
    if (external) events.dispatchEvent(new Event('workshop-route'))
    events.dispatchEvent(new Event('workshop-history'))
  }

  function listen(type: string, notify: () => void) {
    events.addEventListener(type, notify)
    return () => events.removeEventListener(type, notify)
  }

  const adapter: UrlStateAdapter = {
    read: () => new URL(entries[index]),
    write(url, mode) {
      if (mode === 'push') {
        entries = [...entries.slice(0, index + 1), url.href]
        index++
      } else {
        entries = [...entries]
        entries[index] = url.href
      }
      // Hook이 자체 쓰기를 통지하므로 이력 화면만 갱신한다.
      publish(mode, false)
    },
    subscribe: notify => listen('workshop-route', notify),
  }

  return {
    adapter,
    invalidHref: invalid.href,
    snapshot: () => snapshot,
    serverSnapshot: () => initial,
    subscribe: (notify: () => void) => listen('workshop-history', notify),
    move(delta: -1 | 1) {
      if (!entries[index + delta]) return
      index += delta
      publish(delta < 0 ? '뒤로' : '앞으로')
    },
    openInvalid() {
      entries = [...entries.slice(0, index + 1), invalid.href]
      index++
      publish('잘못된 링크')
    },
    reset() {
      entries = [start]
      index = 0
      publish('초기화')
    },
  }
}

type Route = ReturnType<typeof createRoute>

function useWorkshops(route: Route, config: WorkshopSettings) {
  const history = useSyncExternalStore(route.subscribe, route.snapshot, route.serverSnapshot)
  const [area, setArea] = useUrlState(config.areaKey, stringCodec, config.area)
  const [seats, setSeats] = useUrlState('seats', numberCodec, config.seats)
  const [weekend, setWeekend] = useUrlState('weekend', booleanCodec, config.weekend)
  const [tags, setTags] = useUrlState('tag', stringArrayCodec, [])
  const [mode, setMode] = useState<Mode>(config.mode)
  const [failed, setFailed] = useState(false)

  return {
    area, seats, weekend, tags, history, mode, setMode, failed,
    changeArea: (value: string) => setFailed(!setArea(value, mode)),
    changeSeats: (value: number) => setFailed(!setSeats(value, mode)),
    toggleWeekend: () => setFailed(!setWeekend(!weekend, mode)),
    toggleTag(value: string) {
      const next = tags.includes(value) ? tags.filter(tag => tag !== value) : [...tags, value]
      setFailed(!setTags(next, mode))
    },
    clear() {
      const results = [
        setArea(config.area), setSeats(config.seats), setWeekend(config.weekend), setTags([]),
      ]
      setFailed(results.includes(false))
    },
    reset() {
      route.reset()
      setFailed(false)
      setMode(config.mode)
    },
  }
}

export function Workshops(config: WorkshopSettings) {
  const { areaKey, area, seats, weekend, mode } = config
  return <Session key={JSON.stringify([areaKey, area, seats, weekend, mode])} {...config} />
}

function Session(config: WorkshopSettings) {
  const [route] = useState(() => createRoute(config.areaKey))
  return (
    <UrlStateProvider adapter={route.adapter}>
      <Finder route={route} config={config} />
    </UrlStateProvider>
  )
}

function Finder({ route, config }: { route: Route; config: WorkshopSettings }) {
  const filters = useWorkshops(route, config)
  const { area, seats, weekend, tags, history, mode } = filters
  const { entries, index, action } = history
  const current = new URL(entries[index])
  const classes = sessions.filter(item =>
    (area === 'all' || item.area === area) && item.seats >= seats &&
    (!weekend || item.weekend) && (!tags.length || tags.includes(item.tag)))
  const rows = [
    [config.areaKey, '문자열', config.area, area],
    ['seats', '수', config.seats, seats],
    ['weekend', '불리언', config.weekend, weekend],
    ['tag', '문자열 배열', [], tags],
  ] as const
  const style = {
    '--workshop-gap': config.spacing + 'px',
    '--workshop-accent': config.accent === 'pine' ? '#09614f' : '#4148c6',
  } as CSSProperties

  return (
    <main className="workshops" style={style} data-monitor={config.layout}>
      <section className="workshop-list" aria-label="공방 수업 찾기">
        <div className="workshop-bar">
          <h1>공방 수업 찾기</h1>
          <button type="button" onClick={filters.clear}>기본값으로 교체</button>
        </div>
        <fieldset>
          <legend>이력 쓰기</legend>
          <div className="workshop-line">
            {(['replace', 'push'] as const).map(value =>
              <button key={value} type="button" aria-pressed={mode === value}
                onClick={() => filters.setMode(value)}>
                {value} · {value === 'push' ? '추가' : '교체'}
              </button>)}
          </div>
        </fieldset>
        <div className="workshop-line">
          <label>지역
            <select value={area} onChange={event => filters.changeArea(event.target.value)}>
              <option value="all">전체</option>
              <option value="east">동쪽</option>
              <option value="west">서쪽</option>
            </select>
          </label>
          <label>인원
            <select value={seats} onChange={event => filters.changeSeats(Number(event.target.value))}>
              {[1, 2, 3, 4].map(n => <option key={n} value={n}>{n}명</option>)}
            </select>
          </label>
          <label><input type="checkbox" checked={weekend} onChange={filters.toggleWeekend} /> 주말만</label>
        </div>
        <fieldset>
          <legend>분야 · 하나 이상 일치</legend>
          <div className="workshop-line">
            {Object.entries(crafts).map(([value, name]) =>
              <button key={value} type="button" aria-pressed={tags.includes(value)}
                onClick={() => filters.toggleTag(value)}>{name}</button>)}
          </div>
        </fieldset>
        {filters.failed && <p role="alert">조건을 저장하지 못했습니다. 다시 선택해 주세요.</p>}
        <h2><span role="status">예약 가능 {classes.length}건</span></h2>
        {classes.length === 0 && <p>인원을 줄이거나 분야 선택을 해제해 보세요.</p>}
        <ul className="workshop-results">
          {classes.map(item => (
            <li key={item.name}>
              <div>
                <b>{item.name}</b>
                <small>{item.area === 'east' ? '동쪽' : '서쪽'} · {crafts[item.tag]} · {item.when}</small>
              </div>
              <span>잔여 {item.seats}석</span>
            </li>
          ))}
        </ul>
      </section>

      <section className="workshop-monitor" aria-label="격리한 이력">
        <div className="workshop-bar">
          <h2>예제 이력</h2>
          <button type="button" onClick={filters.reset}>이력 초기화</button>
        </div>
        <div className="workshop-line">
          <button type="button" aria-disabled={!index} onClick={() => route.move(-1)}>← 뒤로</button>
          <button type="button" aria-disabled={index === entries.length - 1}
            onClick={() => route.move(1)}>앞으로 →</button>
          <button type="button" onClick={route.openInvalid}>잘못된 링크 열기</button>
        </div>
        <p role="status">{index + 1} / {entries.length} · {action}</p>
        <code className="workshop-address">{current.pathname}{current.search}{current.hash}</code>
        {current.href === route.invalidHref &&
          <p>중복 지역과 잘못된 수·불리언은 기본값으로 읽습니다. 반복된 tag는 배열로 유지합니다.</p>}
        {entries.length > 1 && (
          <details>
            <summary>이력 {entries.length}개 비교</summary>
            <ol>
              {entries.map((href, i) =>
                <li key={i} aria-current={i === index ? 'step' : undefined}>
                  {i === index && <b>현재 · </b>}{new URL(href).search}
                </li>)}
            </ol>
          </details>
        )}
        <table>
          <caption>useUrlState 반환값</caption>
          <thead><tr><th>쿼리 키</th><th>기본값</th><th>현재 값</th></tr></thead>
          <tbody>
            {rows.map(([key, type, fallback, value]) => (
              <tr key={key}>
                <th scope="row">{key}<small>{type}</small></th>
                <td>{JSON.stringify(fallback)}</td>
                <td>{JSON.stringify(value)}</td>
              </tr>
            ))}
          </tbody>
        </table>
        <small>기본값으로 교체하면 필터 키만 빠집니다. API 키·토큰·개인정보를 주소에 넣지 마세요.</small>
      </section>
    </main>
  )
}

const crafts = { clay: '도예', ink: '판화', wood: '목공' }
const sessions = [
  { name: '백자 찻잔 빚기', area: 'east', tag: 'clay', weekend: true, when: '토 11:00', seats: 4 },
  { name: '자작나무 트레이', area: 'west', tag: 'wood', weekend: false, when: '금 14:00', seats: 2 },
  { name: '두 색으로 찍는 엽서', area: 'east', tag: 'ink', weekend: false, when: '수 16:00', seats: 3 },
  { name: '작은 화병 물레 수업', area: 'west', tag: 'clay', weekend: false, when: '목 18:00', seats: 1 },
  { name: '풍경 고무판화', area: 'west', tag: 'ink', weekend: true, when: '일 10:00', seats: 3 },
] as const
