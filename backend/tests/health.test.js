import express from 'express'
import request from 'supertest'
import { app } from './helpers/testApp.js'
import { createHealthRoutes } from '../src/routes/healthRoutes.js'
import { pool } from '../src/db/databasePool.js'

afterAll(async () => {
  await pool.end()
})

describe('GET /health/live', () => {
  test('answers 200 without touching the database', async () => {
    const response = await request(app).get('/health/live')

    expect(response.status).toBe(200)
    expect(response.body).toEqual({ status: 'ok' })
  })
})

describe('GET /health/ready', () => {
  test('answers 200 when the database answers', async () => {
    const response = await request(app).get('/health/ready')

    expect(response.status).toBe(200)
    expect(response.body).toEqual({ status: 'ok', checks: { database: 'ok' } })
  })

  test('answers 503 when the database query fails', async () => {
    const failingPool = { query: async () => { throw new Error('connection refused') } }
    const healthApp = express()
    healthApp.use('/health', createHealthRoutes({ pool: failingPool }))

    const response = await request(healthApp).get('/health/ready')

    expect(response.status).toBe(503)
    expect(response.body).toEqual({ status: 'unavailable', checks: { database: 'failing' } })
  })
})
