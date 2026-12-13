import { addons } from 'storybook/manager-api'
import { create } from 'storybook/theming/create'
import { mark } from './mark'

// Storybook 11.0.5 can blur and refocus a text control before the preview replies.
// Apply the edit to the active manager story now so the next keystroke keeps its prefix.
const controlsSync = 'shared-components/controls-sync'
addons.register(controlsSync, api => {
  const refresh = () => void api.setAddonState<number>(controlsSync, (revision = 0) => revision + 1)
  type Edit = { storyId: string; updatedArgs: Record<string, unknown> }
  api.on('updateStoryArgs', ({ storyId, updatedArgs }: Edit) => {
    const current = api.getCurrentStoryData()
    if (current?.type !== 'story' || current.id !== storyId) return
    const keys = Object.keys(updatedArgs)
    if (keys.length !== 1 || current.argTypes?.[keys[0]]?.control?.type !== 'text') return
    void api.updateStory(storyId, { args: { ...current.args, ...updatedArgs } })
    refresh()
  })

  // A confirmed edit or reset still needs a refresh when it leaves the URL unchanged.
  api.on('storyArgsUpdated', ({ storyId }: { storyId: string }) => {
    const current = api.getCurrentStoryData()
    if (current?.type !== 'story' || current.id !== storyId) return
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
