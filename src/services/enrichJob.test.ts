import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'

// « À remplir » : deux files en même temps, reprise automatique après une interruption.

const calls: string[] = []
let releaseInfo: () => void = () => {}
let releasePrices: () => void = () => {}
const pricesOptions: unknown[] = []
const infoMedia: unknown[] = []

/** Fiches de la collection, et réseau, vus par le remplissage à l'ouverture. */
const world = vi.hoisted(() => ({ items: [] as { missing: boolean }[], metered: false }))
vi.mock('./allItems', () => ({ allItemsNow: async () => world.items }))
vi.mock('../lib/metered', () => ({ onMeteredNetwork: () => world.metered }))

vi.mock('./classification', () => ({
  artistsToCheckSortName: async () => [],
  cdsWithoutDiscogs: async () => [],
  cdsWithoutReleaseDetails: async () => [],
  missingArtistIds: async () => [],
  completion: { running: false, done: 0, total: 0 },
  completeCollection: async (shouldStop: () => boolean) => {
    calls.push('genres:début')
    await new Promise<void>((r) => (releaseInfo = r))
    if (shouldStop()) calls.push('genres:arrêt')
    calls.push('genres:fin')
  },
}))
vi.mock('./missingSearch', () => ({
  needsInfo: (c: { missing: boolean }) => c.missing,
  refreshInfo: async (_p: unknown, o: { media?: string }) => {
    infoMedia.push(o.media)
    return { found: 3 }
  },
}))
vi.mock('./scores', () => ({ scoresAvailable: () => false, needsScores: () => false, refreshScores: async () => ({ found: 0 }) }))
vi.mock('./filmDetails', () => ({ needsFilmDetails: () => false, refreshFilmDetails: async () => ({ found: 0 }) }))
vi.mock('./durations', () => ({ needsDuration: () => false, refreshDurations: async () => ({ found: 2 }) }))
vi.mock('./discogs', () => ({ hasDiscogsToken: () => true }))
vi.mock('./prices', () => ({
  canPrice: () => false,
  needsPrice: () => false,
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
  world.items = []
  world.metered = false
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

describe('À remplir', () => {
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

describe('Remplissage à l’ouverture', () => {
  const open = async () => {
    vi.useFakeTimers()
    const { startEnrichAtOpening, enrichJob } = await import('./enrichJob')
    startEnrichAtOpening(10)
    await vi.advanceTimersByTimeAsync(20)
    return enrichJob
  }
  it('une fiche jamais cherchée : la recherche part seule, sur tous les univers, sans reprise à prévoir', async () => {
    world.items = [{ missing: false }, { missing: true }]
    const job = await open()
    expect(job).toMatchObject({ running: true, auto: true, everything: false, media: undefined })
    expect(infoMedia).toEqual([undefined])
    expect(store.size).toBe(0)
    releasePrices()
    releaseInfo()
    await vi.advanceTimersByTimeAsync(10)
    expect(job.running).toBe(false)
  })
  it('demandée ensuite par la personne : elle devient la sienne (notification, reprise), sans repartir de zéro', async () => {
    world.items = [{ missing: true }]
    const job = await open()
    const { startEnrich } = await import('./enrichJob')
    await startEnrich(false)
    expect(job).toMatchObject({ running: true, auto: false })
    expect(store.size).toBe(1)
    expect(infoMedia).toHaveLength(1)
    // « Tout remettre à jour » prend la suite d'une recherche lancée par l'appli.
    job.auto = true
    void startEnrich(true)
    releasePrices()
    releaseInfo()
    await vi.advanceTimersByTimeAsync(10)
    expect(job).toMatchObject({ running: true, auto: false, everything: true })
    expect(infoMedia).toHaveLength(2)
    releasePrices()
    releaseInfo()
    await vi.advanceTimersByTimeAsync(10)
    expect(job.running).toBe(false)
  })
  it('tout est rempli ou déjà cherché : rien ne part', async () => {
    world.items = [{ missing: false }]
    await open()
    expect(infoMedia).toEqual([])
  })
  it('réseau mobile, ou hors connexion : rien ne part', async () => {
    world.items = [{ missing: true }]
    world.metered = true
    await open()
    world.metered = false
    vi.stubGlobal('navigator', { onLine: false })
    await open()
    expect(infoMedia).toEqual([])
  })
  it('Wi-Fi quitté en route : ce que l’appli a lancé seule s’arrête, ce que tu as demandé continue', async () => {
    world.items = [{ missing: true }]
    const job = await open()
    world.metered = true
    releasePrices()
    releaseInfo()
    await vi.advanceTimersByTimeAsync(10)
    expect(job.running).toBe(false)
    expect(calls).toContain('genres:arrêt')

    calls.length = 0
    const { startEnrich } = await import('./enrichJob')
    const asked = startEnrich(false)
    await vi.advanceTimersByTimeAsync(10)
    releasePrices()
    releaseInfo()
    await asked
    expect(calls).not.toContain('genres:arrêt')
  })
})
