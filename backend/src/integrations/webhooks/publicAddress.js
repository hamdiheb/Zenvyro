import { lookup as resolveHostname } from 'node:dns'
import { BlockList, isIP } from 'node:net'

// Webhook addresses come from customers (#240), so the server must never reach its own network through one. The name is
// checked when it is saved, and every address it resolves to is checked again while connecting: the name can change later.

// Everything that is not a normal address on the public internet (IANA special-purpose registries).
const BLOCKED_IPV4_RANGES = [
  ['0.0.0.0', 8], ['10.0.0.0', 8], ['100.64.0.0', 10], ['127.0.0.0', 8], ['169.254.0.0', 16], ['172.16.0.0', 12],
  ['192.0.0.0', 24], ['192.0.2.0', 24], ['192.88.99.0', 24], ['192.168.0.0', 16], ['198.18.0.0', 15], ['198.51.100.0', 24],
  ['203.0.113.0', 24], ['224.0.0.0', 4], ['240.0.0.0', 4],
]
// Of IPv6 only global unicast (2000::/3) is allowed, without these parts. 2002::/16 and 64:ff9b::/96 can hide an IPv4 address.
const BLOCKED_IPV6_RANGES = [['2001::', 23], ['2001:db8::', 32], ['2002::', 16], ['3fff::', 20]]

const blockedAddresses = new BlockList()
BLOCKED_IPV4_RANGES.forEach(([network, prefix]) => blockedAddresses.addSubnet(network, prefix, 'ipv4'))
BLOCKED_IPV6_RANGES.forEach(([network, prefix]) => blockedAddresses.addSubnet(network, prefix, 'ipv6'))
const globalIpv6Addresses = new BlockList()
globalIpv6Addresses.addSubnet('2000::', 3, 'ipv6')

export function isPublicAddress(address) {
  const family = isIP(address)
  if (family === 4) {
    return !blockedAddresses.check(address, 'ipv4')
  }
  return family === 6 && globalIpv6Addresses.check(address, 'ipv6') && !blockedAddresses.check(address, 'ipv6')
}

export class NotPublicAddressError extends Error {
  constructor() {
    super('The address is not on the public internet.')
    this.code = 'NOT_PUBLIC_ADDRESS'
  }
}

// A lookup for http.request: refuses the name when any of its addresses is not public. The connection then goes to the
// addresses checked here, so a second answer of the name server cannot slip in.
export function createPublicLookup(resolve = resolveHostname) {
  return function publicLookup(hostname, options, callback) {
    resolve(hostname, { ...options, all: true }, (error, addresses) => {
      if (error) {
        callback(error)
      } else if (addresses.length === 0 || !addresses.every(({ address }) => isPublicAddress(address))) {
        callback(new NotPublicAddressError())
      } else if (options.all) {
        callback(null, addresses)
      } else {
        callback(null, addresses[0].address, addresses[0].family)
      }
    })
  }
}

// The clean address, or null: https on the normal port, a real domain name, no sign-in details in it.
export function normalizeWebhookUrl(text) {
  let url
  try {
    url = new URL(String(text ?? '').trim())
  } catch {
    return null
  }
  // URL() turns every way to write an IPv4 address (0x7f.1, 2130706433) into the normal one, so isIP finds them all.
  const hostname = url.hostname.replace(/\.$/, '')
  const isNamedHost = hostname.includes('.') && !hostname.startsWith('[') && isIP(hostname) === 0
  if (url.protocol !== 'https:' || url.port !== '' || url.username || url.password || !isNamedHost) {
    return null
  }
  url.hash = ''
  return url.toString()
}
