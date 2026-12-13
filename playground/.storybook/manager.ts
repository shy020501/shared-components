import { flushSync } from 'react-dom'
import { addons } from 'storybook/manager-api'
import { create } from 'storybook/theming/create'
import { mark } from './mark'

// Storybook 11.0.5 replies once per update/reset with a full snapshot, without a request ID.
// An earlier reply can contain the same text as the last edit (A → AB → A).
const controlsSync = 'shared-components/controls-sync'
addons.register(controlsSync, api => {
  const pending = new Map<string, { count: number; text: Map<string, string> }>()
  const refresh = () => void api.setAddonState<number>(controlsSync, (revision = 0) => revision + 1)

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
    if (!edits.text.size) return
    void api.updateStory(storyId, { args: { ...current.args, ...Object.fromEntries(edits.text) } })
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
  // Retain only outstanding counts for a quick round trip to the same story.
  api.on('setCurrentStory', ({ storyId }: { storyId: string }) => {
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
