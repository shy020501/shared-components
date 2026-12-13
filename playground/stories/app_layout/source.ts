import { articles, menu, settings, variables, type Settings } from '../../fixtures/app_layout/desk'

export function source(args: Settings, custom: boolean) {
  const options = settings(args, custom)
  const { publication, activeId, panelPlacement, breakpointPx, renderer } = options
  const css = Object.entries(variables(options, custom))
  const lines = [
    custom && 'className="desk-edition"',
    `panelPlacement="${panelPlacement}"`,
    breakpointPx && `breakpointPx={${breakpointPx}}`,
    options.header && `header={<div className="${custom ? 'desk-mast' : 'desk-bar'}">
          <strong>{${JSON.stringify(publication)}}</strong>
          <span>${custom ? '제12호 · 여름' : '6월 18일 목요일'}</span>
        </div>}`,
    options.sidebar && (custom
      ? 'sidebar={<div className="desk-note"><b>편집 메모</b>이번 호는 공간과 사람을 주제로 엮습니다.</div>}'
      : 'sidebar={<div className="desk-deadline">다음 마감 <b>6월 19일 18:00</b></div>}'),
    'navigation={navigation}',
    'activeId={activeId}',
    'onNavigate={(id) => setActiveId(id)}',
    renderer !== 'label' && `renderNavigationItem={({ label }, current) => (
          <span className="desk-link" data-current={current}>
            {label.slice(0, label.lastIndexOf(" "))}{" "}
            <span>{label.slice(label.lastIndexOf(" ") + 1)}</span>
          </span>
        )}`,
  ]
  const navigation = menu(options)
  const data = articles.map(({ id, title, lead }) => custom ? { id, title, lead } : { id, title })
  const style = css.length ? ` style={{
${css.map(([name, value]) => `      "${name}": "${value}",`).join('\n')}
    } as CSSProperties}` : ''
  return `import { useState${css.length ? ', type CSSProperties' : ''} } from "react"
import { AppLayout } from "@shared-components/app-layout"

export function EditorialDesk() {
  const [activeId, setActiveId] = useState("${activeId}")
  const items = articles.filter(item => item.id === activeId)
  return (
    <div className="desk"${style}>
      <AppLayout
        ${lines.filter(Boolean).join('\n        ')}
      >
        <section aria-live="polite">
          <h1 id={activeId}>{navigation.find(item => item.id === activeId)?.title} {items.length}</h1>
          {items.map((item${custom ? ', index' : ''}) => (
            <article key={item.title}${custom ? ' className={index === 0 ? "desk-feature" : ""}' : ''}>
              <h2>{item.title}</h2>${custom ? '\n              {index === 0 && <p>{item.lead}</p>}' : ''}
            </article>
          ))}
        </section>
      </AppLayout>
    </div>
  )
}

const navigation = [
  ${navigation.map(item => JSON.stringify(item)).join(',\n  ')}
]
// 본문은 제목${custom ? '과 첫 원고 소개' : ''}만 표시한 예시
const articles = [
  ${data.map(item => JSON.stringify(item)).join(',\n  ')}
]`
}
