import { afterEach, describe, expect, it, vi } from 'vitest'
import { Throttle, throttledText } from './throttle'

// Rythme des appels : poids des envois (question préalable du navigateur) et pause de toute la file si le service sature.

afterEach(() => {
  vi.useRealTimers()
  vi.unstubAllGlobals()
})

describe('Throttle', () => {
  it('une demande « non simple » compte double quand le service compte la question préalable', () => {
    const dg = new Throttle(1000, { preflightCost: true })
    expect(dg.costOf({})).toBe(1)
    expect(dg.costOf({ method: 'POST' })).toBe(2)
    expect(dg.costOf({ headers: { Authorization: 'x' } })).toBe(2)
    expect(new Throttle(1000).costOf({ method: 'POST' })).toBe(1)
  })

  it('après un envoi, la demande suivante attend deux fois le délai', async () => {
    vi.useFakeTimers()
    const th = new Throttle(1000)
    const starts: number[] = []
    const t0 = Date.now()
    const job = () => (starts.push(Date.now() - t0), Promise.resolve())
    const a = th.run(job, 'normal', 2)
    const b = th.run(job)
    const c = th.run(job)
    await vi.runAllTimersAsync()
    await Promise.all([a, b, c])
    expect(starts).toEqual([0, 2000, 3000])
  })

  it('service saturé (429) : toute la file s’arrête la durée prévue, puis la demande repart', async () => {
    vi.useFakeTimers()
    const th = new Throttle(1000, { busyPauseMs: 30_000 })
    const t0 = Date.now()
    const calls: number[] = []
    vi.stubGlobal(
      'fetch',
      vi.fn(async () => {
        calls.push(Date.now() - t0)
        return calls.length === 1 ? new Response('', { status: 429 }) : new Response('ok')
      }),
    )
    const p = throttledText(th, 'https://example.test/a')
    await vi.runAllTimersAsync()
    expect(await p).toBe('ok')
    expect(calls).toEqual([0, 30_000])
  })

  it('« trop de demandes » sans en-tête CORS (vu comme une absence de réponse) : même pause, puis saturation signalée', async () => {
    vi.useFakeTimers()
    const th = new Throttle(1000, { busyPauseMs: 60_000 })
    const t0 = Date.now()
    const calls: number[] = []
    vi.stubGlobal(
      'fetch',
      vi.fn(async () => {
        calls.push(Date.now() - t0)
        throw new TypeError('Failed to fetch')
      }),
    )
    const p = throttledText(th, 'https://example.test/a', {}, 'normal', 1).catch((e: unknown) => e)
    await vi.runAllTimersAsync()
    expect(await p).toMatchObject({ status: 429 })
    expect(calls).toEqual([0, 60_000])
  })
})
