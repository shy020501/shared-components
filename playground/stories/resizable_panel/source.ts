import { settings, type Settings } from '../../fixtures/resizable_panel/studio'

const files = import.meta.glob<string>(['./Studio.tsx', './studio.css'], {
  eager: true, query: '?raw', import: 'default',
})

// Share the complete host (including the saved layout and local drafts) with Code.
export function source(args: Settings, custom: boolean) {
  const options = settings(args, custom)
  return `${files['./Studio.tsx'].replace('export function Studio', 'function Studio')}
export function StudioExample() {
  return <>
    <Studio {...options} />
    <style>{styles}</style>
  </>
}

const options: Options = ${JSON.stringify(options, null, 2)}

const styles = \`${files['./studio.css']}\``
}
