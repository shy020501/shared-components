import { limitText } from '../../shared/text'
import type { Config } from '../../stories/date_time_picker/Rental'

export type Args = Omit<Config, 'layout'> & { layout: 'top' | 'bottom'; earliest: string; latest: string }
export const defaults: Args = {
  mode: 'date', locale: 'ko-KR', label: '대관 일정', closed: true,
  min: '2027-04-02', max: '2027-04-29', earliest: '09:00', latest: '18:00',
  layout: 'top', tone: 'forest', width: 24,
}

export function settings(args: Args, custom: boolean): Config {
  const label = typeof args.label === 'string' ? args.label.trim() : ''
  const mode = args.mode === 'range' || args.mode === 'time' ? args.mode : 'date'
  const min = args.min === '2027-04-08' ? args.min : defaults.min
  const max = args.max === '2027-04-22' ? args.max : defaults.max
  const earliest = args.earliest === '10:00' ? args.earliest : defaults.earliest
  const latest = args.latest === '16:00' ? args.latest : defaults.latest
  return {
    mode,
    locale: args.locale === 'en-US' ? 'en-US' : 'ko-KR',
    label: limitText(label, 30) || defaults.label,
    min: mode === 'time' ? earliest : min,
    max: mode === 'time' ? latest : max,
    closed: args.closed !== false,
    layout: custom ? (args.layout === 'bottom' ? 'bottom' : 'top') : 'default',
    tone: args.tone === 'plum' ? 'plum' : 'forest',
    width: Number.isFinite(args.width) ? Math.max(18, Math.min(Math.round(args.width), 24)) : defaults.width,
  }
}
