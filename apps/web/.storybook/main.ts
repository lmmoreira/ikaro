import type { StorybookConfig } from '@storybook/nextjs-vite';
const config: StorybookConfig = {
  stories: ['../spike/storybook/**/*.stories.tsx'],
  addons: ['@storybook/addon-a11y'],
  framework: '@storybook/nextjs-vite',
};
export default config;
