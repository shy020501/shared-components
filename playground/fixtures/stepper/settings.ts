import { limitText } from '../../shared/text'
import type { Config } from '../../stories/stepper/Session'

export type Args = Omit<Config, 'view'>
export const defaults: Args = {
  count: 3, rehearsal: false, result: 'retry', delay: 850, finish: '완료',
  gap: 16, tone: 'pine', orientation: 'horizontal', labels: true,
}

function limit(value: number, min: number, max: number, fallback: number) {
  return Number.isFinite(value) ? Math.max(min, Math.min(Math.round(value), max)) : fallback
}

export function settings(args: Args, view: Config['view']): Config {
  const finish = typeof args.finish === 'string' ? args.finish.trim() : ''
  return {
    view,
    orientation: args.orientation === 'vertical' ? 'vertical' : 'horizontal',
    count: limit(args.count, 2, 4, defaults.count),
    rehearsal: args.rehearsal === true,
    result: args.result === 'pass' || args.result === 'block' ? args.result : 'retry',
    delay: limit(args.delay, 250, 3000, defaults.delay),
    finish: limitText(finish, 24) || defaults.finish,
    tone: args.tone === 'grape' ? 'grape' : 'pine',
    labels: args.labels !== false,
    gap: limit(args.gap, 8, 32, defaults.gap),
  }
}
