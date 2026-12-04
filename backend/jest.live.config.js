// Live AI tests (npm run test:ai-live): real models, no database. Never part of `npm test` or CI.
export default {
  testEnvironment: 'node',
  testMatch: ['<rootDir>/tests-live/**/*.live.test.js'],
  testTimeout: 120000,
}
