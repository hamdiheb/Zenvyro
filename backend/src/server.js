import { createServer } from 'node:http'
import { createApp } from './app.js'
import { environmentConfig } from './config/environmentConfig.js'
import { createSocketGateway } from './realtime/socketGateway.js'
import { createSocketRealtimePublisher } from './realtime/realtimePublisher.js'

// Express and Socket.IO share one HTTP server. The HTTP server needs a request listener before Socket.IO
// attaches to it, so the listener forwards to the app, which is built once the gateway exists.
// The listener only runs on a request, which is after app is initialised, so the forward reference is safe.
const httpServer = createServer((request, response) => app(request, response))
const socketServer = createSocketGateway(httpServer)
const app = createApp({ realtimePublisher: createSocketRealtimePublisher(socketServer) })

const server = httpServer.listen(environmentConfig.port, () => {
  console.log(`API listening on port ${environmentConfig.port}`)
})

export { server }
