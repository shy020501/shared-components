import type { Sizes } from '@shared-components/resizable-panel'

export type Settings = {
  orientation: 'horizontal' | 'vertical'
  panelCount: number
  initial: number
  min: number
  max: number
  collapsible: boolean
  height: number
  handle: 'ratio' | 'arrows'
  tone: 'indigo' | 'pine'
}

export const defaults: Settings = {
  orientation: 'horizontal', panelCount: 2, initial: 30, min: 15, max: 65, collapsible: false,
  height: 20, handle: 'ratio', tone: 'indigo',
}

export const studio: Settings = {
  ...defaults, orientation: 'vertical', panelCount: 3, initial: 25, collapsible: true, height: 34,
}

function integer(value: number, min: number, max: number, fallback: number) {
  return Number.isSafeInteger(value) && value >= min && value <= max ? value : fallback
}

export function settings(args: Settings, custom: boolean) {
  const fallback = custom ? studio : defaults
  // The other one or two panes each need 10%. Keep their combined allocation at least 20%.
  const count = integer(args.panelCount, 2, 3, fallback.panelCount)
  const min = integer(args.min, 5, 35, fallback.min)
  const max = integer(args.max, 40, 80, fallback.max)
  const requested = integer(args.initial, 5, 80, fallback.initial)
  const first = Math.min(max, Math.max(min, requested))
  const remaining = 100 - first
  const initial: Sizes = count === 2
    ? { index: first, script: remaining }
    : { index: first, script: remaining / 2, notes: remaining / 2 }
  const height = integer(args.height, 18, 42, fallback.height)
  const pine = args.tone === 'pine'
  return {
    initial, requested, min, max, custom,
    orientation: args.orientation === 'vertical' || args.orientation === 'horizontal'
      ? args.orientation : fallback.orientation,
    collapsible: typeof args.collapsible === 'boolean' ? args.collapsible : fallback.collapsible,
    arrows: custom && args.handle === 'arrows',
    style: {
      ...(height !== 20 && { '--sc-panel-height': height + 'rem' }),
      ...(custom && {
        '--sc-panel-track': pine ? '#ccefe4' : '#dee3ff',
        '--sc-panel-grip': pine ? '#12493f' : '#303572',
        '--sc-panel-focus': pine ? '#06705c' : '#464cc5',
      }),
    },
  }
}
