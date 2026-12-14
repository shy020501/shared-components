export const codePanel = 'shared-components/code'

export type CodeSnapshot = {
  id: string
  revision: number
  args: Record<string, unknown>
  code: string
}

export function example<Args>(
  registryId: string,
  hint: string,
  source: (args: Args) => string,
) {
  return {
    registryId,
    hint,
    exampleSource: source,
    docs: {
      codePanel: false,
      source: {
        type: 'code',
        language: 'tsx',
        format: false,
      },
    },
  }
}
