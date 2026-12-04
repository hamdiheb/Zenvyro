import { createApp } from '../../src/app.js'
import { noopRealtimePublisher } from '../../src/realtime/realtimePublisher.js'

// The app that most tests call through supertest. Realtime publishing is switched off, so REST tests never
// touch Socket.IO. Tests that need live events build their own app (see realtime.test.js).
export const app = createApp({ realtimePublisher: noopRealtimePublisher })
