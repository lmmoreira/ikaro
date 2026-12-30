import type { Config } from 'jest';
import { jestCacheDirectory } from '../../scripts/jest-cache-directory.cjs';

const config: Config = {
  rootDir: 'src',
  cacheDirectory: jestCacheDirectory('architecture-check'),
  testEnvironment: 'node',
  testRegex: '.*\\.spec\\.ts$',
  moduleFileExtensions: ['js', 'json', 'ts'],
  transform: {
    '^.+\\.ts$': ['ts-jest', { tsconfig: '<rootDir>/../tsconfig.json' }],
    // parse5 and its `entities` dependency ship as ES modules only: compile them for Jest. Node
    // itself loads them with `require`.
    '^.+\\.js$': [
      'ts-jest',
      {
        tsconfig: { allowJs: true, module: 'CommonJS', ignoreDeprecations: '6.0' },
        diagnostics: false,
      },
    ],
  },
  transformIgnorePatterns: ['node_modules/(?!\\.pnpm/(parse5|entities)@)(?!(parse5|entities)/)'],
};

export default config;
