import './testEnvironment.js'

// Runs once before the suite: the app's role must exist before any test file opens a connection (#168).
export default async function globalSetup() {
  const { prepareTestDatabase, closeTestDatabase } = await import('./databaseTestHelper.js')
  await prepareTestDatabase()
  await closeTestDatabase()
}
