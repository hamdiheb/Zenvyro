import '../../src/config/loadProjectEnvironmentFile.js'

// Runs before every test file. Points the app at the real saad_test database
// before environmentConfig.js reads process.env.
if (!process.env.TEST_DATABASE_URL) {
  throw new Error('TEST_DATABASE_URL is not set. Tests must run against the saad_test database.')
}

process.env.NODE_ENV = 'test'
// The app under test runs with the rights of zenvyro_app, like production (#168), so a missing grant fails a test.
// TEST_DATABASE_URL is the owner: it applies the migrations (databaseTestHelper.js) and may switch to any role.
const optionsSeparator = process.env.TEST_DATABASE_URL.includes('?') ? '&' : '?'
process.env.DATABASE_URL = `${process.env.TEST_DATABASE_URL}${optionsSeparator}options=-c%20role%3Dzenvyro_app`
process.env.CORS_ALLOWED_ORIGINS = 'http://localhost:5173'
// Geo lookups must never reach the real internet from tests. Tests that need a lookup mock fetch instead.
process.env.GEO_IP_LOOKUP_BASE_URL = 'https://geo-lookup.test'
process.env.REST_COUNTRIES_BASE_URL = 'https://rest-countries.test/v3.1'
// One trusted proxy hop, so a test can give the visitor a public address with X-Forwarded-For.
process.env.TRUST_PROXY_HOP_COUNT = '1'
// The AI provider is always the deterministic mock in tests, whatever the root .env says.
process.env.AI_PROVIDER = 'mock'
// Fast password hashing in tests; production uses 12.
process.env.PASSWORD_HASH_COST = '4'
