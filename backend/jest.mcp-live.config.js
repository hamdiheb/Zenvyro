// Live MCP tests (npm run test:mcp-live): the real zenvyro server on the VM. Read-only. Never part of `npm test` or CI.
export default {
  testEnvironment: 'node',
  testMatch: ['<rootDir>/tests-live/zenvyroMcp.live.test.js'],
  testTimeout: 30000,
}
