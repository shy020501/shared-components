import { lazy, Suspense, useLayoutEffect, useRef, useState, type ReactNode } from 'react'
import './frame.css'

const Markdown = lazy(async () => ({ default: (await import('@storybook/addon-docs/blocks')).Markdown }))
const guides = import.meta.glob<string>('../../components/frontend/*/README.md', {
  query: '?raw', import: 'default',
})

export function Frame({ id, hint, theme, children }: {
  id: string
  hint: string
  theme: 'light' | 'dark'
  children: ReactNode
}) {
  const dialog = useRef<HTMLDialogElement>(null)
  const [guide, setGuide] = useState('')
  useLayoutEffect(() => {
    const root = document.documentElement
    const lang = root.getAttribute('lang')
    const previousTheme = root.getAttribute('data-pg-theme')
    root.lang = 'ko'
    root.dataset.pgTheme = theme
    return () => {
      if (lang === null) root.removeAttribute('lang')
      else root.lang = lang
      if (previousTheme === null) delete root.dataset.pgTheme
      else root.dataset.pgTheme = previousTheme
    }
  }, [theme])

  const url = `https://github.com/shy020501/shared-components/blob/main/components/frontend/${id}/README.md`
  function documentUrl(href: string) {
    const link = new URL(href, url)
    if (/^(src|tests)\/?$/.test(href)) link.pathname = link.pathname.replace('/blob/', '/tree/')
    return link.href
  }

  function openGuide() {
    dialog.current?.showModal()
    const load = guides[`../../components/frontend/${id}/README.md`]
    load().then(setGuide, () => setGuide('문서를 불러오지 못했습니다. 닫고 다시 열어 주세요.'))
  }

  return (
    <div className="pg-frame" data-component={id}>
      <div className="pg-guide">
        <span>{hint}</span>
        <button type="button" onClick={openGuide} aria-haspopup="dialog">
          <svg width="16" height="16" viewBox="0 0 16 16" fill="none" stroke="currentColor" aria-hidden="true">
            <path d="M8 4Q5 2 1 3v10q4-1 7 1 3-2 7-1V3q-4-1-7 1v10"/>
          </svg>
          사용 문서
        </button>
      </div>
      <dialog ref={dialog} className="pg-doc" aria-label="컴포넌트 사용 문서">
        <div>
          <a href={url}
             target="_blank" rel="noreferrer">GitHub 원문 ↗</a>
          <button type="button" onClick={() => dialog.current?.close()}>닫기</button>
        </div>
        <Suspense fallback="불러오는 중…">
          {guide && <Markdown options={{
            disableParsingRawHTML: true,
            overrides: {
              a: ({ href, children }: { href: string, children: ReactNode }) => (
                <a href={documentUrl(href)} target="_blank" rel="noreferrer">{children}</a>
              ),
              img: () => null,
            },
          }}>{guide}</Markdown>}
        </Suspense>
      </dialog>
      <div className="pg-example">{children}</div>
    </div>
  )
}
