import { SearchSelection } from '@shared-components/search-selection'
import type { FieldProps } from './Shelf'

export function Field({ config, settings }: FieldProps) {
  return <SearchSelection {...config} label={settings.label} items={settings.items} />
}
