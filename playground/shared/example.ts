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
      codePanel: true,
      source: {
        type: 'code',
        language: 'tsx',
        format: false,
      },
    },
  }
}
