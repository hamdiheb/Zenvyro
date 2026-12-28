import { createServer, request as httpRequest } from 'node:http'
import { createPublicLookup, isPublicAddress, normalizeWebhookUrl } from '../../src/integrations/webhooks/publicAddress.js'
import { sendWebhook, signWebhookBody } from '../../src/integrations/webhooks/webhookSender.js'
import { retryDelayMilliseconds } from '../../src/jobs/webhookDeliveryJob.js'

// Webhook addresses are chosen by customers (#240): the server must never reach its own network through one.

describe('isPublicAddress', () => {
  it.each(['8.8.8.8', '93.184.216.34', '172.15.0.1', '2606:4700::1111'])('allows %s', (address) => {
    expect(isPublicAddress(address)).toBe(true)
  })
  it.each([
    '127.0.0.1', '10.0.0.5', '172.16.0.1', '172.31.255.255', '192.168.1.1', '169.254.169.254', '100.64.0.1', '0.0.0.0', '224.0.0.1',
    '255.255.255.255', '::1', '::', 'fe80::1', 'fd00::1', '::ffff:127.0.0.1', '::ffff:7f00:1', '64:ff9b::7f00:1', '2002:7f00:1::', '2001:db8::1',
    'localhost', '',
  ])('refuses %s', (address) => {
    expect(isPublicAddress(address)).toBe(false)
  })
})

describe('normalizeWebhookUrl', () => {
  it('keeps a normal address, without the part after #', () => {
    expect(normalizeWebhookUrl(' https://Shop.Example/hooks?team=1#top ')).toBe('https://shop.example/hooks?team=1')
  })
  it.each([
    'http://shop.example/hook', 'https://localhost/hook', 'https://127.0.0.1/', 'https://0x7f.1/', 'https://2130706433/', 'https://[::1]/',
    'https://127.0.0.1./', 'https://shop.example:8443/', 'https://user:pass@shop.example/', 'ftp://shop.example/', 'shop.example', '',
  ])('refuses %s', (text) => {
    expect(normalizeWebhookUrl(text)).toBeNull()
  })
})

describe('createPublicLookup', () => {
  const lookUp = (addresses, options = { all: true }) =>
    new Promise((resolve) => {
      const resolveName = (_hostname, _options, callback) => callback(null, addresses)
      createPublicLookup(resolveName)('shop.example', options, (error, ...answer) => resolve(error ? error.code : answer))
    })

  it('hands on the checked addresses', async () => {
    const addresses = [{ address: '93.184.216.34', family: 4 }]
    expect(await lookUp(addresses)).toEqual([addresses])
    expect(await lookUp(addresses, {})).toEqual(['93.184.216.34', 4])
  })

  it('refuses a name as soon as one of its addresses is not public', async () => {
    expect(await lookUp([{ address: '93.184.216.34', family: 4 }, { address: '10.0.0.5', family: 4 }])).toBe('NOT_PUBLIC_ADDRESS')
    expect(await lookUp([])).toBe('NOT_PUBLIC_ADDRESS')
  })
})

describe('sendWebhook', () => {
  let server
  let received
  let answer
  beforeEach(async () => {
    received = []
    answer = (response) => response.writeHead(204).end()
    server = createServer((incoming, response) => {
      let body = ''
      incoming.on('data', (chunk) => (body += chunk))
      incoming.on('end', () => {
        received.push({ body, headers: incoming.headers, method: incoming.method })
        answer(response)
      })
    })
    await new Promise((resolve) => server.listen(0, '127.0.0.1', resolve))
  })
  afterEach(() => new Promise((resolve) => {
    server.closeAllConnections()
    server.close(resolve)
  }))

  // http and an open lookup, only so that the test can receive it on this computer.
  const localLookup = (_hostname, options, callback) =>
    options.all ? callback(null, [{ address: '127.0.0.1', family: 4 }]) : callback(null, '127.0.0.1', 4)
  const send = (options) =>
    sendWebhook(
      { url: `http://shop.example:${server.address().port}/hook`, body: '{"a":"é"}', headers: { 'Zenvyro-Event': 'ping' } },
      { request: httpRequest, lookup: localLookup, ...options },
    )

  it('posts the body and returns the status', async () => {
    expect(await send()).toBe(204)
    expect(received[0]).toMatchObject({ method: 'POST', body: '{"a":"é"}' })
    expect(received[0].headers).toMatchObject({ 'zenvyro-event': 'ping', 'content-type': 'application/json' })
  })

  it('does not follow a redirect', async () => {
    answer = (response) => response.writeHead(302, { Location: '/elsewhere' }).end()
    expect(await send()).toBe(302)
    expect(received).toHaveLength(1)
  })

  it('never connects to a name that points at this computer', async () => {
    const lookup = createPublicLookup((_hostname, _options, callback) => callback(null, [{ address: '127.0.0.1', family: 4 }]))
    await expect(send({ lookup })).rejects.toMatchObject({ code: 'NOT_PUBLIC_ADDRESS' })
    expect(received).toHaveLength(0)
  })

  it('gives up on a server that does not answer', async () => {
    answer = () => {}
    await expect(send({ timeoutMilliseconds: 50 })).rejects.toMatchObject({ cause: { name: 'TimeoutError' } })
  })
})

it('signs the time and the body', () => {
  const signed = signWebhookBody({ secret: 'whsec_test', body: '{"a":1}', timestamp: 1_800_000_000 })
  expect(signed).toMatch(/^t=1800000000,v1=[0-9a-f]{64}$/)
  expect(signWebhookBody({ secret: 'whsec_test', body: '{"a":1}', timestamp: 1_800_000_001 }).split('v1=')[1]).not.toBe(signed.split('v1=')[1])
})

it('waits twice as long after each try', () => {
  expect([1, 2, 7].map(retryDelayMilliseconds)).toEqual([30_000, 60_000, 32 * 60_000])
})
