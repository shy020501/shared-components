export function documentUrl(href: string, readme: string) {
  const link = new URL(href, readme)
  // Resolve relative paths before distinguishing GitHub directory and file views.
  if (link.href.startsWith('https://github.com/shy020501/shared-components/blob/main/') &&
      /\/(?:src|tests|examples)?$/.test(link.pathname)) {
    link.pathname = link.pathname.replace('/blob/', '/tree/')
  }
  return link.href
}
