import { limitText } from '../../shared/text'
import type { PrintSettings } from '../../stories/feedback/PrintDesk'

export type Args = Omit<PrintSettings, 'custom'>

export const defaults: Args = {
  tone: 'info', durationMs: 5000, delay: 850, message: '', layout: 'side',
  renderer: 'stack', radius: 6, accent: 'green', confirmLabel: '확인', emptyTitle: '아직 검사한 기록이 없습니다.',
}

function line(value: string, limit: number, fallback = '') {
  return typeof value === 'string' && value.trim()
    ? limitText(value.trim(), limit) : fallback
}

function integer(value: number, min: number, max: number, fallback: number) {
  return Number.isFinite(value) ? Math.min(max, Math.max(min, Math.round(value))) : fallback
}

export function settings(args: Args, custom: boolean): PrintSettings {
  return {
    custom,
    tone: ['success', 'warning', 'error'].includes(args.tone) ? args.tone : 'info',
    durationMs: integer(args.durationMs, 0, 10000, defaults.durationMs),
    message: line(args.message, 90),
    delay: integer(args.delay, 250, 3000, defaults.delay),
    layout: args.layout === 'top' ? 'top' : 'side',
    renderer: custom && args.renderer === 'row' ? 'row' : 'stack',
    radius: integer(args.radius, 0, 24, defaults.radius),
    accent: args.accent === 'blue' ? 'blue' : 'green',
    confirmLabel: line(args.confirmLabel, 16, defaults.confirmLabel),
    emptyTitle: line(args.emptyTitle, 60, defaults.emptyTitle),
  }
}
