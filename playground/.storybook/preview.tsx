import { useLayoutEffect } from 'react'
import type { Preview, StoryContext } from '@storybook/react-vite'
import { addons, useChannel, useState } from 'storybook/preview-api'
import { codePanel, type CodeSnapshot } from '../shared/example'
import { Frame } from '../shared/Frame'

let codeRevision = 0

// Render with the same conditional args as the Story, but identify the complete
// Controls snapshot (including hidden inputs) when sending it to the manager.
function CurrentCode({ context }: { context: StoryContext }) {
  useLayoutEffect(() => {
    const source = context.parameters.exampleSource
    if (source) addons.getChannel().emit(codePanel, {
      id: context.id, revision: ++codeRevision,
      args: context.unmappedArgs, code: source(context.args),
    } satisfies CodeSnapshot)
  }, [context])
  return null
}

export default {
  parameters: {
    layout: 'fullscreen',
    options: { storySort: { order: ['화면 구성', ['Application Layout', 'Resizable Panel'], '탐색', '입력', '데이터', '파일', '피드백'] } },
    backgrounds: { disable: true },
    controls: { expanded: true, disableSaveFromUI: true },
    viewport: {
      options: {
        mobile: { name: '모바일', styles: { width: '390px', height: '844px' }, type: 'mobile' },
        tablet: { name: '태블릿', styles: { width: '768px', height: '1024px' }, type: 'tablet' },
        desktop: { name: '데스크톱', styles: { width: '1280px', height: '800px' }, type: 'desktop' },
      },
    },
  },
  globalTypes: {
    theme: {
      description: '예제 테마',
      toolbar: {
        icon: 'paintbrush',
        dynamicTitle: true,
        items: [{ value: 'light', title: '라이트' }, { value: 'dark', title: '다크' }],
      },
    },
  },
  initialGlobals: { theme: 'light' },
  decorators: [
    (Story, context) => {
      const { id, parameters, globals } = context
      const [revision, setRevision] = useState(0)
      useChannel({
        resetStoryArgs: ({ storyId, argNames }) => {
          if (storyId === id && !argNames) setRevision(previous => previous + 1)
        },
      })
      return (
        <Frame key={id} id={parameters.registryId} hint={parameters.hint}
               theme={globals.theme === 'dark' ? 'dark' : 'light'}>
          <CurrentCode context={context} />
          <Story key={revision} />
        </Frame>
      )
    },
  ],
} satisfies Preview
