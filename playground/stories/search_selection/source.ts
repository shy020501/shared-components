import { options, type Settings } from '../../fixtures/search_selection/books'

// 화면과 같은 소스를 사용해 슬롯, 이벤트, 스타일을 복사본에도 유지한다.
const files = import.meta.glob<string>(['./*.tsx', '!./*.stories.tsx', './shelf.css'], {
  query: '?raw', import: 'default', eager: true,
})

export function source(args: Settings, field: string) {
  const settings = options(args, field)
  const parts = [files['./' + field + '.tsx'], files['./Shelf.tsx']]
  const lines = parts.join('\n').split('\n')
  const imports = lines.filter(line => line.startsWith('import ') && !line.includes("from '."))
  const body = lines.filter(line => !line.startsWith('import ')).join('\n')
    .replace(/^export /gm, '').replace('ReturnType<typeof options>', 'typeof settings')
  return `${imports.join('\n')}

export function ReadingClub() {
  return <>
    <Shelf settings={settings} Field={Field} />
    <style>{styles}</style>
  </>
}
${body}
const settings = ${JSON.stringify(settings, null, 2)}

const styles = \`${files['./shelf.css']}\``
}
