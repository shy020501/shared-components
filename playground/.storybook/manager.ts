import { createElement, startTransition, useEffect, useState } from 'react'
import { flushSync } from 'react-dom'
import { addons, types, useStorybookState } from 'storybook/manager-api'
import { create } from 'storybook/theming/create'
import { codePanel, type CodeSnapshot } from '../shared/example'
import { mark } from './mark'

// Controls use primitives and ordered lists of primitives. A reset may omit
// an undefined value or restore a field in a different insertion order.
function sameArgs(current: CodeSnapshot['args'], rendered: CodeSnapshot['args']) {
  return Object.keys({ ...current, ...rendered }).every(key => {
    const a = current[key]
    const b = rendered[key]
    return Object.is(a, b) || (Array.isArray(a) && Array.isArray(b)
      && a.length === b.length && a.every((item, index) => Object.is(item, b[index])))
  })
}

// Storybook 11.0.5 replies once per update/reset with a full snapshot, without a request ID.
// An earlier reply can contain the same text as the last edit (A → AB → A).
const controlsSync = 'shared-components/controls-sync'
addons.register(controlsSync, api => {
  const pending = new Map<string, { count: number; text: Map<string, string> }>()
  const refresh = () => void api.setAddonState<number>(controlsSync, (revision = 0) => revision + 1)

  // Keep addon-docs' renderer, highlighting and Copy. Its own panel accepts
  // every snippet with the same story ID, including intermediate IME edits.
  const docsId = 'storybook/docs/panel'
  let latest: CodeSnapshot | undefined
  api.on(codePanel, (snapshot: CodeSnapshot) => {
    const current = api.getCurrentStoryData()
    if (current?.type !== 'story' || current.id !== snapshot.id || !current.parameters) return
    if (latest && latest.id === snapshot.id && latest.revision >= snapshot.revision) return
    latest = snapshot
    const { parameters } = current
    const { docs } = parameters
    void api.updateStory(current.id, {
      parameters: { ...parameters, docs: { ...docs, source: { ...docs.source, code: snapshot.code } } },
    })
    refresh()
  })
  api.on('storyPrepared', ({ id }: { id: string }) => {
    if (api.getCurrentStoryData()?.id !== id) return
    // A new preview supplies its full args, even if the old one was unloaded
    // before it could acknowledge an edit.
    pending.delete(id)
    latest = undefined
    // Preserve links and sessions that selected the original docs panel.
    if (api.getSelectedPanel() === docsId) api.setSelectedPanel(codePanel)
  })

  function HighlightedCode() {
    // Storybook 11.0.5 starts with an empty highlighter. Reveal this fresh
    // instance at transition priority, after its mount effects.
    const [ready, setReady] = useState(false)
    useEffect(() => {
      startTransition(() => setReady(true))
    }, [])
    const panel = api.getElements(types.PANEL)[docsId]
    return createElement('div', { hidden: !ready, style: { height: '100%' } }, panel.render({ active: true }))
  }
  function CurrentCode() {
    const { storyId } = useStorybookState()
    const current = api.getCurrentStoryData()
    // Acknowledgements and canvas commits can arrive in either order.
    if (current?.type !== 'story' || current.id !== storyId || latest?.id !== storyId
        || pending.has(storyId) || !sameArgs(current.args ?? {}, latest.args)) {
      return createElement('p', { role: 'status' }, '예제 코드 준비 중…')
    }
    return createElement(HighlightedCode, { key: latest.revision })
  }
  addons.add(codePanel, {
    type: types.PANEL,
    title: 'Code',
    disabled: parameters => parameters?.docs?.codePanel !== false,
    render: ({ active }) => active ? createElement(CurrentCode) : null,
  })

  type Change = { storyId: string; updatedArgs?: Record<string, unknown>; argNames?: string[] }
  function begin({ storyId, updatedArgs, argNames }: Change) {
    const edits = pending.get(storyId) ?? { count: 0, text: new Map<string, string>() }
    edits.count++
    pending.set(storyId, edits)

    const current = api.getCurrentStoryData()
    if (current?.type !== 'story' || current.id !== storyId) return

    // Reset has no updatedArgs. Restore initial text before the user can type again.
    if (!updatedArgs && !argNames) edits.text.clear()
    const values = updatedArgs ?? current.initialArgs ?? {}
    for (const key of argNames ?? Object.keys(values)) {
      if (current.argTypes?.[key]?.control?.type !== 'text') continue
      const value = values[key]
      if (typeof value === 'string') edits.text.set(key, value)
      else edits.text.delete(key)
    }
    if (edits.text.size) {
      void api.updateStory(storyId, { args: { ...current.args, ...Object.fromEntries(edits.text) } })
    }
    refresh()
  }

  api.on('updateStoryArgs', begin)
  api.on('resetStoryArgs', (change: Change) => {
    const current = api.getCurrentStoryData()
    if (current?.type !== 'story' || current.id !== change.storyId || !current.argTypes) return begin(change)

    // In 11.0.5 a text row copies its arg in an effect, which immediate refocus can skip.
    // Regroup only the reset rows until the second commit, before paint. Removing them
    // would shrink the table and change the scroll position in a narrow Controls panel.
    const { id, argTypes } = current
    const targets = (change.argNames ?? Object.keys(argTypes)).filter(key => argTypes[key]?.control?.type === 'text')
    if (!targets.length) return begin(change)
    const regrouped = { ...argTypes }
    for (const key of targets) {
      const row = argTypes[key]
      regrouped[key] = { ...row, table: { ...row.table, subcategory: controlsSync } }
    }
    try {
      flushSync(() => {
        void api.updateStory(id, { argTypes: regrouped })
        refresh()
      })
    } finally {
      flushSync(() => {
        void api.updateStory(id, { argTypes })
        begin(change)
      })
    }
  })
  // Retain counts until replies arrive or a fresh preview is prepared.
  api.on('setCurrentStory', ({ storyId }: { storyId: string }) => {
    if (latest?.id !== storyId) latest = undefined
    for (const [id, edits] of pending) if (id !== storyId) edits.text.clear()
  })

  // Keep newer edits visible across blur/refocus, but accept all other fields from the preview.
  api.on('storyArgsUpdated', ({ storyId, args }: { storyId: string; args: Record<string, unknown> }) => {
    const edits = pending.get(storyId)
    if (edits && --edits.count === 0) pending.delete(storyId)
    const current = api.getCurrentStoryData()
    if (current?.type !== 'story' || current.id !== storyId) return
    const text = pending.get(storyId)?.text
    if (text?.size) void api.updateStory(storyId, { args: { ...args, ...Object.fromEntries(text) } })
    // Controls also need a refresh when the URL is unchanged.
    refresh()
  })
})

const logo = `<svg xmlns="http://www.w3.org/2000/svg" width="202" height="32" viewBox="0 0 202 32">
  ${mark}
  <text x="39" y="21" font-family="system-ui,sans-serif" font-weight="700" font-size="15" letter-spacing="-.45" fill="#1c253f">Shared Components</text>
</svg>`

addons.setConfig({
  theme: create({
    base: 'light',
    brandTitle: 'Shared Components',
    brandUrl: './?path=/story/app-layout--default',
    brandTarget: '_self',
    brandImage: `data:image/svg+xml,${encodeURIComponent(logo)}`,
    fontBase: 'system-ui, "Apple SD Gothic Neo", "Malgun Gothic", "Noto Sans CJK KR", sans-serif',
    colorPrimary: '#434bd2',
    colorSecondary: '#434bd2',
    appBg: '#f6f7fb',
    appBorderColor: '#dfe2ed',
    appBorderRadius: 8,
    textColor: '#1c253f',
    textMutedColor: '#57627a',
    barSelectedColor: '#373fbc',
    barTextColor: '#505b72',
  }),
})
