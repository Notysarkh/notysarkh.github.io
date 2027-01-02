import 'fake-indexeddb/auto'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { db } from '../db/database'
import type { Cd } from '../db/types'
import type { JellyfinItem } from '../lib/jellyfin'
import { readSeen, setAuto, startedFilms, takeSeen, takeSeenAlone } from './jellyfinSeen'
import { saveSetting, settings } from './settings'

const m = vi.hoisted(() => ({
  played: [] as unknown[],
  library: [] as unknown[],
  seasons: [] as unknown[],
  started: [] as unknown[],
}))
vi.mock('./jellyfin', () => ({
  playedAtHome: async (limit?: number) => m.played.slice(0, limit),
  readLibrary: async () => ({ items: { video: m.library }, seasons: m.seasons, at: 0 }),
  seasonsNow: async () => m.seasons,
  startedAtHome: async () => m.started,
}))

const cd = (id: string, title: string, o: Partial<Cd> = {}) =>
  ({ id: `test-${id}`, title, artist: 'X', media: 'video', genres: [], coverUrls: [], updatedAt: 1, createdAt: 1, ...o }) as unknown as Cd
const film = (Id: string, Name: string, day?: string): JellyfinItem => ({
  Id,
  Name,
  Type: 'Movie',
  UserData: { Played: !!day, ...(day ? { LastPlayedDate: `${day}T20:00:00Z` } : {}) },
})
const episode = (n: number, day = '2026-12-20'): JellyfinItem => ({
  ...film(`e${n}`, 'TEST', day),
  Type: 'Episode',
  SeriesId: 's',
  ParentIndexNumber: 1,
  IndexNumber: n,
})
const SERIES: JellyfinItem = { Id: 's', Name: 'TEST Halte', Type: 'Series' }
const seasonOne = (Played: boolean): JellyfinItem => ({ Id: 's1', Type: 'Season', SeriesId: 's', IndexNumber: 1, UserData: { Played } })

const all = () => db.cds.where('id').startsWith('test-').toArray()
const get = async (id: string) => (await db.cds.get(`test-${id}`))!
beforeEach(() => Object.assign(m, { played: [], library: [], seasons: [], started: [] }))
afterEach(async () => {
  await db.cds.bulkDelete((await all()).map((c) => c.id))
  await saveSetting('jellyfinSeen', null)
  await saveSetting('jellyfin', null)
})

describe('« Vu » repris de Jellyfin', () => {
  it('note le film et sa date, une seule fois, et l’annule', async () => {
    await db.cds.bulkAdd([cd('a', 'TEST Bleu'), cd('b', 'TEST Vert', { pileStatus: 'fini' }), cd('c', 'TEST Rouge')])
    m.library = [film('1', 'TEST Bleu', '2026-12-12'), film('2', 'TEST Vert', '2026-12-13'), film('3', 'TEST Rouge')]
    m.played = m.library.slice(0, 2)
    const rows = await readSeen(await all())
    expect(rows.map((r) => r.id)).toEqual(['test-a'])
    const undo = await takeSeen(rows)
    const seen = await get('a')
    expect(seen).toMatchObject({ pileStatus: 'fini', enjoyedAt: [Date.parse('2026-12-12T20:00:00Z')] })
    expect(seen.updatedAt).toBeGreaterThan(1)
    expect(await readSeen(await all())).toEqual([])
    await undo()
    expect((await get('a')).pileStatus).toBeUndefined()
    expect((await get('a')).enjoyedAt).toBeUndefined()
    expect(await readSeen(await all())).toHaveLength(1)
  })

  it('une ligne écartée ne revient que si le film est regardé de nouveau ; décoché ici, il reste décoché', async () => {
    await db.cds.bulkAdd([cd('a', 'TEST Bleu'), cd('b', 'TEST Vert')])
    m.library = m.played = [film('1', 'TEST Bleu', '2026-12-12'), film('2', 'TEST Vert', '2026-12-12')]
    const rows = await readSeen(await all())
    await takeSeen(
      rows.filter((r) => r.id === 'test-a'),
      rows.filter((r) => r.id === 'test-b'),
    )
    await db.cds.update('test-a', { pileStatus: undefined, enjoyedAt: undefined })
    expect(await readSeen(await all())).toEqual([])
    m.played = [film('1', 'TEST Bleu', '2026-12-12'), film('2', 'TEST Vert', '2027-01-01')]
    expect((await readSeen(await all())).map((r) => r.id)).toEqual(['test-b'])
  })

  it('un coffret : chaque film à part, jamais le coffret', async () => {
    await db.cds.add(cd('b', 'TEST Coffret', { boxSet: true, contents: ['TEST Bleu', 'TEST Vert'] }))
    m.library = [film('1', 'TEST Bleu'), film('2', 'TEST Vert', '2026-12-12')]
    m.played = [m.library[1]]
    await takeSeen(await readSeen(await all()))
    expect((await get('b')).titleStatus).toEqual({ 'test-vert': 'fini' })
    expect((await get('b')).pileStatus).toBeUndefined()
    expect((await get('b')).enjoyedAt).toBeUndefined()
  })

  it('une série : ses épisodes, puis la saison quand ils y sont tous', async () => {
    await db.cds.add(cd('s', 'TEST Halte', { series: 'TEST Halte', genres: ['Série TV'], volume: 1, episodesSeen: { 'saison-1': [1] } }))
    m.library = [SERIES]
    m.seasons = [seasonOne(false)]
    m.played = [episode(1), { ...episode(2), IndexNumberEnd: 3 }]
    const rows = await readSeen(await all())
    expect(rows).toMatchObject([{ season: 1, episodes: [2, 3], done: false }])
    await takeSeen(rows)
    expect(await get('s')).toMatchObject({ pileStatus: 'en_cours', episodesSeen: { 'saison-1': [1, 2, 3] } })
    m.seasons = [seasonOne(true)]
    m.played.push(episode(4, '2026-12-21'))
    await takeSeen(await readSeen(await all()))
    expect((await get('s')).pileStatus).toBe('fini')
  })

  it('tout seul : seulement si c’est demandé, et pas deux fois de suite', async () => {
    await db.cds.add(cd('a', 'TEST Bleu'))
    m.library = m.played = [film('1', 'TEST Bleu', '2026-12-12')]
    await saveSetting('jellyfin', { url: 'http://test', token: 'local-test-placeholder', userId: 'u', server: '', user: '', device: '' })
    expect(await takeSeenAlone(1e12)).toBe(0)
    await setAuto(true)
    expect(await takeSeenAlone(1e12)).toBe(1)
    expect((await get('a')).pileStatus).toBe('fini')
    expect(settings.jellyfinSeen?.auto).toBe(true)
    expect(await takeSeenAlone(2e12)).toBe(0)
  })

  it('les films commencés là-bas, avec où ils en sont', async () => {
    const box = cd('b', 'TEST Coffret', { boxSet: true, contents: ['TEST Bleu', 'TEST Vert'] })
    m.started = [{ ...film('2', 'TEST Vert'), UserData: { PlaybackPositionTicks: 52 * 60 * 1e7 } }, film('9', 'TEST Ailleurs')]
    expect(await startedFilms([box])).toEqual([{ cd: box, key: 'test-vert', minutes: 52 }])
  })
})
