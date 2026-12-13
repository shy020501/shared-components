import { limitText } from '../../shared/text'
import type { Settings } from '../../stories/form_system/PrintOrder'

export type Args = Omit<Settings, 'custom'>

export const defaults: Args = {
  title: '', stock: false, minimum: 10, delay: 850, failFirst: true, columns: false, gap: 12,
}

function limit(value: number, min: number, max: number, fallback: number) {
  return Number.isFinite(value) ? Math.max(min, Math.min(Math.round(value), max)) : fallback
}

export function settings(args: Args, custom: boolean): Settings {
  return {
    custom,
    title: typeof args.title === 'string' ? limitText(args.title, 40) : '',
    stock: args.stock === true,
    columns: args.columns === true,
    minimum: limit(args.minimum, 1, 100, defaults.minimum),
    delay: limit(args.delay, 250, 3000, defaults.delay),
    failFirst: args.failFirst !== false,
    gap: limit(args.gap, 8, 32, defaults.gap),
  }
}
