import { pool } from '../../src/db/databasePool.js'
import { runInTransaction } from '../../src/db/runInTransaction.js'
import {
  prepareTestDatabase,
  clearTestDatabase,
  closeTestDatabase,
} from '../helpers/databaseTestHelper.js'

beforeAll(async () => {
  await prepareTestDatabase()
})

beforeEach(async () => {
  await clearTestDatabase()
})

afterAll(async () => {
  await closeTestDatabase()
})

describe('runInTransaction', () => {
  describe('success path', () => {
    it('should commit a transaction and return the callback result', async () => {
      const result = await runInTransaction(async (client) => {
        // Insert a business inside the transaction
        const result = await client.query(
          `INSERT INTO businesses (name, slug, widget_key)
           VALUES ($1, $2, gen_random_uuid()::text)
           RETURNING id, name`,
          ['Test Business', 'test-business']
        )
        return result.rows[0]
      })

      expect(result.name).toBe('Test Business')

      // Verify the row was committed
      const checkResult = await pool.query(
        'SELECT name FROM businesses WHERE id = $1',
        [result.id]
      )
      expect(checkResult.rows).toHaveLength(1)
      expect(checkResult.rows[0].name).toBe('Test Business')
    })
  })

  describe('error handling', () => {
    it('should rollback and rethrow a normal error', async () => {
      const error = new Error('Intentional error')

      await expect(
        runInTransaction(async (client) => {
          // Insert a business
          await client.query(
            `INSERT INTO businesses (name, slug, widget_key)
             VALUES ($1, $2, gen_random_uuid()::text)`,
            ['Should Be Rolled Back', 'should-be-rolled-back']
          )
          // Throw an error
          throw error
        })
      ).rejects.toBe(error)

      // Verify the row was rolled back
      const result = await pool.query(
        'SELECT COUNT(*)::int AS count FROM businesses WHERE slug = $1',
        ['should-be-rolled-back']
      )
      expect(result.rows[0].count).toBe(0)
    })

    it('should handle ApplicationError and rethrow it unchanged', async () => {
      class ApplicationError extends Error {
        constructor(status, message) {
          super(message)
          this.status = status
        }
      }

      const error = new ApplicationError(404, 'Not found')

      await expect(
        runInTransaction(async (client) => {
          await client.query(
            `INSERT INTO businesses (name, slug, widget_key)
             VALUES ($1, $2, gen_random_uuid()::text)`,
            ['Should Be Rolled Back', 'should-be-rolled-back-app-error']
          )
          throw error
        })
      ).rejects.toBe(error)

      // Verify the row was rolled back
      const result = await pool.query(
        'SELECT COUNT(*)::int AS count FROM businesses WHERE slug = $1',
        ['should-be-rolled-back-app-error']
      )
      expect(result.rows[0].count).toBe(0)
    })

    it('should not leak connections when transaction fails', async () => {
      const countBefore = pool.idleCount

      try {
        await runInTransaction(async (client) => {
          throw new Error('Test error')
        })
      } catch (e) {
        // Expected
      }

      // The connection should be released back to the pool
      expect(pool.idleCount).toBe(countBefore)
    })
  })

  describe('multiple sequential transactions', () => {
    it('should handle sequential transactions correctly', async () => {
      const id1 = await runInTransaction(async (client) => {
        const result = await client.query(
          `INSERT INTO businesses (name, slug, widget_key)
           VALUES ($1, $2, gen_random_uuid()::text)
           RETURNING id`,
          ['Business 1', 'business-1']
        )
        return result.rows[0].id
      })

      const id2 = await runInTransaction(async (client) => {
        const result = await client.query(
          `INSERT INTO businesses (name, slug, widget_key)
           VALUES ($1, $2, gen_random_uuid()::text)
           RETURNING id`,
          ['Business 2', 'business-2']
        )
        return result.rows[0].id
      })

      expect(id1).not.toBe(id2)

      // Verify both rows exist
      const checkResult = await pool.query(
        'SELECT COUNT(*)::int AS count FROM businesses WHERE id IN ($1, $2)',
        [id1, id2]
      )
      expect(checkResult.rows[0].count).toBe(2)
    })
  })
})
