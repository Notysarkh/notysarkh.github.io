import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'

// « Compléter mes fiches » : deux files en même temps, reprise automatique après une interruption.

const calls: string[] = []
let releaseInfo: () => void = () => {}
let releasePrices: () => void = () => {}
const pricesOptions: unknown[] = []
const infoMedia: unknown[] = []

vi.mock('./classification', () => ({
  completion: { running: false, done: 0, total: 0, cancelled: false },
  completeCollection: async () => {
    calls.push('genres:début')
    await new Promise<void>((r) => (releaseInfo = r))
    calls.push('genres:fin')
  },
}))
vi.mock('./missingSearch', () => ({
  refreshInfo: async (_p: unknown, o: { media?: string }) => {
    infoMedia.push(o.media)
    return { found: 3 }
  },
}))
vi.mock('./scores', () => ({ scoresAvailable: () => false, refreshScores: async () => ({ found: 0 }) }))
vi.mock('./durations', () => ({ refreshDurations: async () => ({ found: 2 }) }))
vi.mock('./discogs', () => ({ hasDiscogsToken: () => true }))
vi.mock('./prices', () => ({
  refreshPrices: async (_p: unknown, options: unknown) => {
    pricesOptions.push(options)
    calls.push('prix:début')
    await new Promise<void>((r) => (releasePrices = r))
    calls.push('prix:fin')
    return { found: 5 }
  },
}))

const store = new Map<string, string>()
beforeEach(() => {
  calls.length = 0
  pricesOptions.length = 0
  infoMedia.length = 0
  store.clear()
  vi.stubGlobal('localStorage', {
    getItem: (k: string) => store.get(k) ?? null,
    setItem: (k: string, v: string) => store.set(k, v),
    removeItem: (k: string) => store.delete(k),
  })
  vi.stubGlobal('navigator', { onLine: true })
})
afterEach(() => {
  vi.unstubAllGlobals()
  vi.useRealTimers()
})
const tick = () => new Promise((r) => setTimeout(r, 0))

describe('Compléter mes fiches', () => {
  it('les prix avancent en même temps que les genres ; la reprise est prévue tant que ce n’est pas fini', async () => {
    const { enrichJob, startEnrich } = await import('./enrichJob')
    const done = startEnrich(false)
    await tick()
    // (les genres partent juste après la recherche des infos : l'ordre des deux files ne compte pas)
    expect([...calls].sort()).toEqual(['genres:début', 'prix:début'])
    expect(enrichJob.running).toBe(true)
    expect(store.size).toBe(1)
    releasePrices()
    releaseInfo()
    await done
    expect(enrichJob.running).toBe(false)
    expect(enrichJob.result).toContain('5')
    expect(store.size).toBe(0)
  })
  it('à l’ouverture, un travail interrompu reprend, sans relire ce qui a été relu depuis son début', async () => {
    vi.useFakeTimers()
    const { resumeEnrichIfInterrupted, enrichJob } = await import('./enrichJob')
    const startedAt = Date.now() - 3600_000
    store.set('mediamwa-completer-en-cours', JSON.stringify({ everything: true, startedAt }))
    vi.stubGlobal('window', { addEventListener: () => {} })
    resumeEnrichIfInterrupted(10)
    await vi.advanceTimersByTimeAsync(20)
    expect(enrichJob.running).toBe(true)
    expect(enrichJob.resumed).toBe(true)
    expect(pricesOptions[0]).toMatchObject({ onlyMissing: false, since: startedAt })
    releasePrices()
    releaseInfo()
    await vi.advanceTimersByTimeAsync(10)
  })
  it('un seul univers : les jeux ne lancent ni les genres ni les prix de la musique', async () => {
    const { enrichJob, startEnrich } = await import('./enrichJob')
    await startEnrich(false, 'jeu')
    expect(infoMedia).toEqual(['jeu'])
    expect(calls).toEqual([])
    expect(enrichJob.media).toBe('jeu')
  })
  it('interrompu sur un univers : la reprise reste sur cet univers', async () => {
    vi.useFakeTimers()
    const { resumeEnrichIfInterrupted } = await import('./enrichJob')
    store.set('mediamwa-completer-en-cours', JSON.stringify({ everything: false, startedAt: Date.now(), media: 'livre' }))
    vi.stubGlobal('window', { addEventListener: () => {} })
    resumeEnrichIfInterrupted(10)
    await vi.advanceTimersByTimeAsync(20)
    expect(infoMedia).toEqual(['livre'])
    expect(calls).toEqual([])
  })
  it('un travail abandonné depuis plus d’une semaine ne reprend pas', async () => {
    const { resumeEnrichIfInterrupted } = await import('./enrichJob')
    store.set('mediamwa-completer-en-cours', JSON.stringify({ everything: false, startedAt: Date.now() - 8 * 24 * 3600_000 }))
    resumeEnrichIfInterrupted(0)
    expect(store.size).toBe(0)
  })
})
