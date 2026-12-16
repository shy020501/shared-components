import { options, type Settings } from '../../fixtures/command_palette/trip'

const files = import.meta.glob<string>(['./Notebook.tsx', './notebook.css'], {
  query: '?raw', import: 'default', eager: true,
})

export function source(args: Settings, custom: boolean) {
  const { shortcut, ...settings } = options(args, custom)
  const code = files['./Notebook.tsx'].replace(/^import type .*from '\.\..*'$/m, '')
    .replace('type Settings = ReturnType<typeof options>', 'type Settings = typeof settings')
    .replace('export function Notebook', 'function Notebook')
  return `${code}
export function TripNotes() {
  return <>
    <Notebook settings={settings} />
    <style>{styles}</style>
  </>
}

const settings = {
  shortcut: ${JSON.stringify(shortcut)},
  ...${JSON.stringify(settings, null, 2).replaceAll('\n', '\n  ')}
} satisfies { shortcut: CommandPaletteProps['shortcut']; [key: string]: unknown }

const styles = \`${files['./notebook.css']}\``
}
