// Live AI tests (npm run test:ai-live): real models, no database. Never part of `npm test` or CI.
export default {
  testEnvironment: 'node',
  testMatch: ['<rootDir>/tests-live/**/*.live.test.js'],
  // The MCP live tests have their own script (npm run test:mcp-live).
  testPathIgnorePatterns: ['/node_modules/', 'zenvyroMcp'],
  testTimeout: 120000,
}
