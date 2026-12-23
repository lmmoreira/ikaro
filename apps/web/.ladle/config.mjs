export default {
  stories: 'spike/ladle/**/*.stories.tsx',
  viteConfig: 'spike/ladle/vite.config.ts',
  outDir: 'spike/ladle/build',
  addons: { a11y: { enabled: true }, width: { enabled: true } },
};
