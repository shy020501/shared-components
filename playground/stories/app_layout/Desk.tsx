import { AppLayout } from '@shared-components/app-layout'
import type { CSSProperties } from 'react'
import { articles, menu, settings, variables, type Settings } from '../../fixtures/app_layout/desk'
import './desk.css'

function Cover({ art }: { art: string }) {
  return (
    <svg aria-hidden="true" viewBox="0 0 120 84" preserveAspectRatio="xMidYMid slice" className="desk-cover">
      {art === 'sea' ? <>
        <path fill="#9ed9dc" d="M0 0h120v84H0z"/>
        <circle fill="#ffe9a8" cx="81" cy="26" r="15"/>
        <path fill="#367f9b" d="M0 50Q45 38 120 44V84H0z"/>
        <path fill="#214e69" d="M0 27L69 55 0 70z"/>
        <path fill="#f6daae" d="M0 80Q28 58 120 56V84H0z"/>
        <path fill="#145260" d="M120 32Q85 54 64 84H120z"/>
      </> : art === 'city' ? <>
        <path fill="#f8d5af" d="M0 0h120v84H0z"/>
        <path fill="#cf6946" d="M0 50L70 8v76H0z"/>
        <path fill="#873538" d="M70 8l50 30v46H70z"/>
        <path fill="#ffefcd" d="M18 84V58a17 17 0 0 1 34 0v26z"/>
        <path fill="#512537" d="M30 84V58q0-14 9-16 13 3 13 16v26z"/>
      </> : <>
        <path fill="#f3df9f" d="M0 0h120v84H0z"/>
        <circle fill="#ec9836" cx="36" cy="54" r="28"/>
        <circle fill="#e75832" cx="78" cy="50" r="27"/>
        <path fill="#2c6345" d="M79 28Q72-6 34 6q9 25 45 22M78 28q3-27 38-21-9 20-38 21"/>
      </>}
    </svg>
  )
}

export function Desk({ args, custom, navigate }: {
  args: Settings
  custom: boolean
  navigate: (id: string) => void
}) {
  const options = settings(args, custom)
  const { publication, activeId, panelPlacement, breakpointPx, renderer } = options
  const items = articles.filter(article => article.id === activeId)
  const navigation = menu(options)
  const title = navigation.find(item => item.id === activeId)!.title
  const header = custom
    ? <div className="desk-mast"><strong>{publication}</strong><span>제12호 · 여름</span></div>
    : <div className="desk-bar"><strong>{publication}</strong><span>6월 18일 목요일</span></div>
  const sidebar = custom
    ? <div className="desk-note"><b>편집 메모</b>이번 호는 공간과 사람을 주제로 엮습니다.</div>
    : <div className="desk-deadline">다음 마감 <b>6월 19일 18:00</b></div>

  return (
    <div className="desk" style={variables(options, custom) as CSSProperties}>
      <AppLayout
        className={custom ? 'desk-edition' : undefined}
        header={options.header && header}
        sidebar={options.sidebar && sidebar}
        navigation={navigation}
        activeId={activeId}
        onNavigate={navigate}
        panelPlacement={panelPlacement}
        breakpointPx={breakpointPx}
        renderNavigationItem={renderer === 'label' ? undefined : ({ label }, current) => (
          <span className="desk-link" data-current={current}>
            {label.slice(0, label.lastIndexOf(' '))}{' '}
            <span>{label.slice(label.lastIndexOf(' ') + 1)}</span>
          </span>
        )}
      >
        <section aria-live="polite" className="desk-queue">
          <h1 id={activeId}>{title} <span>{items.length}</span></h1>
          {items.map(({ title, author, date, kind, lead, cover }, index) => {
            const featured = custom && index === 0
            return (
              <article key={title} className={featured ? 'desk-feature' : ''}>
                <Cover art={cover} />
                <div>
                  <h2>{title}</h2>
                  {featured && <p>{lead}</p>}
                  <span>{kind} · {author}</span>
                </div>
                <span>{date}</span>
              </article>
            )
          })}
        </section>
      </AppLayout>
    </div>
  )
}
