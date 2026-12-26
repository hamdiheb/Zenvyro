// Runs before every file in tests/unit/. Nothing listens at this address, so a unit test that reaches for the
// database fails at once, on every machine (#189).
process.env.TEST_DATABASE_URL = 'postgres://unit-tests-have-no-database@127.0.0.1:1/none'
await import('./testEnvironment.js')
