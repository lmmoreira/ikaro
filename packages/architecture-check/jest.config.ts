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
  },
};

export default config;
