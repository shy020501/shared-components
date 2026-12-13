import { join } from 'node:path'
import type { StorybookConfig } from '@storybook/react-vite'
import { mergeConfig } from 'vite'
import { entries, resolution, root } from './packages.ts'

export default {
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
