export function example<Args>(
  registryId: string,
  hint: string,
  source: (args: Args) => string,
) {
  return {
    registryId,
    hint,
    docs: {
      codePanel: true,
      source: {
        type: 'dynamic',
        language: 'tsx',
        format: false,
        transform: (_code: string, context: { args: Args }) => source(context.args),
      },
    },
  }
}
