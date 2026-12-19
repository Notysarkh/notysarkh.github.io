import 'fake-indexeddb/auto'
import { beforeEach, describe, expect, it, vi } from 'vitest'
import type { Cd } from '../db/types'

// « Chercher en ligne » : Wikidata et MusicBrainz en même temps, musique artiste par artiste, sans redemander
// un artiste vérifié depuis moins de 30 jours.

const searchArtistAlbums = vi.fn()
vi.mock('./musicbrainz', () => ({ searchArtistAlbums: (name: string) => searchArtistAlbums(name) }))

const { refreshOnlineGaps, ARTIST_RECHECK_MS, onlineProgress } = await import('./gapsOnline')
const { settings, saveSetting } = await import('./settings')

let n = 0
const cd = (artist: string, title: string): Cd =>
  ({
    id: `m${++n}`,
    artist,
    artistSort: artist,
    title,
    genres: [],
    styles: [],
    format: 'autre',
    discCount: 1,
    thicknessMm: 10,
    coverUrls: [],
    isCompilation: false,
    status: 'identifie',
    confidence: 90,
    confidenceReasons: [],
    source: 'manuel',
    createdAt: 0,
    updatedAt: 0,
  }) as Cd
const album = (id: string, title: string, date: string, artist = 'Nightwish') => ({
  id,
  title,
  'first-release-date': date,
  'primary-type': 'Album',
  'artist-credit': [{ name: artist, artist: { id: artist.toLowerCase(), name: artist } }],
})

describe('chercher en ligne', () => {
  beforeEach(async () => {
    searchArtistAlbums.mockReset()
    // Wikidata : aucune réponse utile (pas de livres ni de jeux dans ces tests).
    vi.stubGlobal(
      'fetch',
      vi.fn(async () => new Response(JSON.stringify({ results: { bindings: [] } }), { status: 200 })),
    )
    await saveSetting('gapsOnline', { at: 0, totals: {}, lists: [] })
  })

  it('une demande par artiste, résultat enregistré, puis pas de nouvelle demande pendant 30 jours', async () => {
    searchArtistAlbums.mockImplementation(async (name: string) =>
      name === 'Nightwish'
        ? [album('r1', 'Angels Fall First', '1997-11-01'), album('r2', 'Once', '2004-06-07'), album('r3', 'Oceanborn', '1998-12-07')]
        : [],
    )
    const all = [cd('Nightwish', 'Once'), cd('Nightwish', 'Oceanborn'), cd('Epica', 'A'), cd('Epica', 'B')]
    const steps: string[] = []
    const now = Date.UTC(2026, 11, 19)
    expect(await refreshOnlineGaps(all, (p) => steps.push(`${p.done}/${p.total}`), now)).toBeUndefined()
    expect(searchArtistAlbums).toHaveBeenCalledTimes(2)
    expect(steps).toContain('2/2')
    expect(settings.gapsOnline.lists).toHaveLength(1)
    expect(settings.gapsOnline.lists[0]).toMatchObject({ key: 'cd:nightwish', name: 'Nightwish' })
    expect(Object.keys(settings.gapsOnline.checked ?? {})).toEqual(['nightwish', 'epica'])

    await refreshOnlineGaps(all, () => {}, now + 86_400_000)
    expect(searchArtistAlbums).toHaveBeenCalledTimes(2)
    // 30 jours plus tard : redemandé, et l'ancienne liste remplacée (pas en double).
    await refreshOnlineGaps(all, () => {}, now + ARTIST_RECHECK_MS + 1)
    expect(searchArtistAlbums).toHaveBeenCalledTimes(4)
    expect(settings.gapsOnline.lists).toHaveLength(1)
  })

  it('MusicBrainz en panne : 3 échecs de suite, on s’arrête ; le reste sera demandé la prochaine fois', async () => {
    searchArtistAlbums.mockRejectedValue(new Error('Le service a répondu 503'))
    const names = ['Nightwish', 'Epica', 'Delain', 'Amaranthe', 'Xandria']
    const all = names.flatMap((a) => [cd(a, 'A'), cd(a, 'B')])
    expect(await refreshOnlineGaps(all, () => {}, Date.UTC(2026, 11, 19))).toBe('Le service a répondu 503')
    expect(searchArtistAlbums).toHaveBeenCalledTimes(3)
    expect(settings.gapsOnline.checked ?? {}).toEqual({})
  })

  it('un artiste en échec est sauté, la recherche continue avec les suivants', async () => {
    searchArtistAlbums.mockImplementation(async (name: string) => {
      if (name === 'Nightwish') throw new Error('Le service a répondu 503')
      return []
    })
    const all = [cd('Nightwish', 'Once'), cd('Nightwish', 'Oceanborn'), cd('Epica', 'A'), cd('Epica', 'B')]
    expect(await refreshOnlineGaps(all, () => {}, Date.UTC(2026, 11, 19))).toBe('Le service a répondu 503')
    expect(searchArtistAlbums).toHaveBeenCalledTimes(2)
    // Nightwish n'est pas noté vérifié : redemandé la prochaine fois.
    expect(Object.keys(settings.gapsOnline.checked ?? {})).toEqual(['epica'])
  })

  it('un 2e appui pendant une recherche ne lance pas une 2e recherche (écran quitté puis rouvert)', async () => {
    searchArtistAlbums.mockResolvedValue([])
    const all = [cd('Nightwish', 'Once'), cd('Nightwish', 'Oceanborn')]
    const now = Date.UTC(2026, 11, 19)
    const first = refreshOnlineGaps(all, () => {}, now)
    expect(onlineProgress.value).toBeDefined()
    const second = refreshOnlineGaps(all, () => {}, now)
    expect(second).toBe(first)
    await first
    expect(searchArtistAlbums).toHaveBeenCalledTimes(1)
    expect(onlineProgress.value).toBeUndefined()
  })
})
