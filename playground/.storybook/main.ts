import { join } from 'node:path'
import type { StorybookConfig } from '@storybook/react-vite'
import { mergeConfig } from 'vite'
import { mark } from './mark.ts'
import { entries, resolution, root } from './packages.ts'

// Keep direct previews and manager navigations independent of the deployment root.
const icon = `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 32 32">${mark}</svg>`
const withIcon = (head = '') =>
  `${head}<link rel="icon" type="image/svg+xml" sizes="any" href="data:image/svg+xml,${encodeURIComponent(icon)}">`

export default {
  managerHead: withIcon,
  previewHead: withIcon,
  framework: { name: '@storybook/react-vite', options: { builder: { viteConfigPath: null } } },
  stories: ['../stories/*/*.stories.tsx'],
  addons: ['@storybook/addon-docs'],
  core: { disableTelemetry: true, disableWhatsNewNotifications: true },
  features: {
    sidebarOnboardingChecklist: false,
    menuOnboardingChecklist: false,
    docgenServer: false,
    componentsManifest: false,
  },
  typescript: { reactDocgen: false },
  viteFinal(config, { configType }) {
    const vite = mergeConfig(config, {
      resolve: resolution,
      ...(configType === 'PRODUCTION' && { base: './' }),
    })
    vite.server = {
      ...vite.server,
      fs: { ...vite.server?.fs, strict: true, allow: [root, ...entries.flatMap(e => [e.src, join(e.src, '..', 'README.md')])] },
    }
    return vite
  },
} satisfies StorybookConfig
