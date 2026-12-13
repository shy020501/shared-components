import { useLayoutEffect } from 'react'
import type { Preview, StoryContext } from '@storybook/react-vite'
import { emitTransformCode, useChannel, useState } from 'storybook/preview-api'
import { Frame } from '../shared/Frame'

// The default snippet waits for animations. Send the current example at the
// same commit as its canvas, before the previous values can be copied.
function CurrentCode({ context }: { context: StoryContext }) {
  useLayoutEffect(() => {
    const source = context.parameters.exampleSource
    if (source) void emitTransformCode(source(context.args), context)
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
