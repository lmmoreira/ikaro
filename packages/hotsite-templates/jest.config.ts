import type { Config } from 'jest';
import { jestCacheDirectory } from '../../scripts/jest-cache-directory.cjs';

const config: Config = {
  rootDir: '.',
  cacheDirectory: jestCacheDirectory('hotsite-templates'),
  testEnvironment: 'node',
  testRegex: '(src|scripts)/.*\\.spec\\.ts$',
  moduleFileExtensions: ['js', 'json', 'ts'],
  transform: {
    '^.+\\.ts$': ['ts-jest', { tsconfig: '<rootDir>/tsconfig.json' }],
  },
  collectCoverageFrom: ['src/**/*.ts', 'scripts/**/*.ts', '!**/*.spec.ts'],
  coverageDirectory: 'coverage',
  coverageReporters: ['lcov', 'text-summary'],
};

export default config;
