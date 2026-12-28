import { describe, expect, it } from '@jest/globals'
import { createTokenBucket } from '../../src/utils/tokenBucket.js'

describe('token bucket (#169)', () => {
  it('allows a burst, then refills with time and never above the capacity', () => {
    let now = 0
    const bucket = createTokenBucket({ capacity: 2, refillPerSecond: 1, readTime: () => now })

    expect([bucket.tryTake(), bucket.tryTake(), bucket.tryTake()]).toEqual([true, true, false])
    now = 1000
    expect([bucket.tryTake(), bucket.tryTake()]).toEqual([true, false])
    now = 60_000
    expect([bucket.tryTake(), bucket.tryTake(), bucket.tryTake()]).toEqual([true, true, false])
  })
})
