import { addons } from 'storybook/manager-api'
import { create } from 'storybook/theming/create'

const logo = `<svg xmlns="http://www.w3.org/2000/svg" width="202" height="32" viewBox="0 0 202 32">
  <rect width="30" height="30" y="1" rx="9" fill="#434bd2"/>
  <path d="M7 8h7v7H7zm9 0h7v7h-7zM7 17h7v7H7z" fill="white"/>
  <circle cx="19.5" cy="20.5" r="3.5" fill="#92e7e0"/>
  <text x="39" y="21" font-family="system-ui,sans-serif" font-weight="700" font-size="15" letter-spacing="-.45" fill="#1c253f">Shared Components</text>
</svg>`

addons.setConfig({
  theme: create({
    base: 'light',
    brandTitle: 'Shared Components',
    brandUrl: './?path=/story/app-layout--default',
    brandTarget: '_self',
    brandImage: `data:image/svg+xml,${encodeURIComponent(logo)}`,
    fontBase: 'system-ui, "Apple SD Gothic Neo", "Malgun Gothic", "Noto Sans CJK KR", sans-serif',
    colorPrimary: '#434bd2',
    colorSecondary: '#434bd2',
    appBg: '#f6f7fb',
    appBorderColor: '#dfe2ed',
    appBorderRadius: 8,
    textColor: '#1c253f',
    textMutedColor: '#57627a',
    barSelectedColor: '#373fbc',
    barTextColor: '#505b72',
  }),
})
