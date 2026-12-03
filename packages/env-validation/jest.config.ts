import type { Config } from 'jest';
import { jestCacheDirectory } from '../../scripts/jest-cache-directory.cjs';

const config: Config = {
  rootDir: 'src',
  cacheDirectory: jestCacheDirectory('env-validation'),
  testEnvironment: 'node',
  testRegex: '.*\\.spec\\.ts$',
  moduleFileExtensions: ['js', 'json', 'ts'],
  transform: {
    '^.+\\.ts$': ['ts-jest', { tsconfig: '<rootDir>/../tsconfig.json' }],
  },
  collectCoverageFrom: ['**/*.{ts,js}', '!**/*.spec.ts'],
  coverageDirectory: '../coverage',
  coverageReporters: ['lcov', 'text-summary'],
};

export default config;
