import type { WorkshopSettings } from '../../stories/url_state/Workshops'

export const defaults: WorkshopSettings = {
  areaKey: 'area', area: 'all', seats: 1, weekend: false, mode: 'replace',
  layout: 'beside', accent: 'indigo', spacing: 14,
}

function clamp(value: number, min: number, max: number, fallback: number) {
  return Number.isFinite(value) ? Math.min(max, Math.max(min, Math.round(value))) : fallback
}

export function settings(args: WorkshopSettings): WorkshopSettings {
  const key = typeof args.areaKey === 'string' ? args.areaKey.trim() : ''
  const valid = /^[a-zA-Z][a-zA-Z0-9_-]{0,17}$/.test(key)
    && !['lang', 'ref', 'seats', 'weekend', 'tag'].includes(key)
  return {
    areaKey: valid ? key : 'area',
    area: ['east', 'west'].includes(args.area) ? args.area : 'all',
    seats: clamp(args.seats, 1, 4, defaults.seats),
    weekend: args.weekend === true,
    mode: args.mode === 'push' ? 'push' : 'replace',
    layout: args.layout === 'below' ? 'below' : 'beside',
    accent: args.accent === 'pine' ? 'pine' : 'indigo',
    spacing: clamp(args.spacing, 8, 24, defaults.spacing),
  }
}
