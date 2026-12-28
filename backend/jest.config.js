// Two projects (#189):
//   unit         tests/unit/: pure code. Needs nothing, not even Postgres (npm run test:unit).
//   integration  the other files in tests/: a real PostgreSQL database (TEST_DATABASE_URL, saad_test).
// Mock providers stop both from calling the network.
export default {
  testTimeout: 15000,
  projects: [
    {
      displayName: 'unit',
      testEnvironment: 'node',
      testMatch: ['<rootDir>/tests/unit/**/*.test.js'],
      setupFiles: ['<rootDir>/tests/helpers/unitTestEnvironment.js'],
    },
    {
      displayName: 'integration',
      testEnvironment: 'node',
      testMatch: ['<rootDir>/tests/**/*.test.js'],
      testPathIgnorePatterns: ['/node_modules/', '<rootDir>/tests/unit/'],
      globalSetup: '<rootDir>/tests/helpers/globalSetup.js',
      setupFiles: ['<rootDir>/tests/helpers/testEnvironment.js'],
    },
  ],
  collectCoverageFrom: ['src/**/*.js'],
  // Checked by npm run test:coverage, which CI runs. Just under the level of 26/12/2026 (92 / 84 / 96 / 93):
  // raise it when coverage grows, never lower it to get a change through.
  coverageThreshold: { global: { statements: 90, branches: 81, functions: 93, lines: 90 } },
};
