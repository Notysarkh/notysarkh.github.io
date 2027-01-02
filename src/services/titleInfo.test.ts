import 'fake-indexeddb/auto'
import { afterEach, describe, expect, it, vi } from 'vitest'
import type { Cd } from '../db/types'

// Films et saisons d'un coffret : bases simulées, aucune vraie demande.
const m = vi.hoisted(() => ({
  key: true,
  saga: vi.fn(),
  search: vi.fn(),
  movie: vi.fn(),
  show: vi.fn(),
  season: vi.fn(),
  tvmaze: vi.fn(),
  wikidata: vi.fn(),
}))
vi.mock('./tmdb', async (orig) => ({
  ...(await orig<object>()),
  hasTmdbKey: () => m.key,
  searchTmdbSaga: m.saga,
  searchTmdb: m.search,
  tmdbMovieDetails: m.movie,
  tmdbShow: m.show,
  tmdbSeason: m.season,
}))
vi.mock('./tvmaze', async (orig) => ({ ...(await orig<object>()), tvmazeEpisodes: m.tvmaze }))
vi.mock('./wikidata', async (orig) => ({ ...(await orig<object>()), wikidataFilmInfo: m.wikidata }))

import { db } from '../db/database'
import { boxTitles, singleSeason } from '../lib/boxTitles'
import { ERASE_AFTER, REFRESH_AFTER } from '../lib/tmdbAge'
import { saveItem } from './itemEdit'
import { setPileStatus, setTitleStatus, titleStatusOf } from './pile'
import { titleDb } from './titleDb'
import { forgetOldTitles, loadEpisodes, refreshTitles, titleInfos } from './titleInfo'

const box = (over: Partial<Cd> = {}): Cd => ({
  id: 'test-box',
  media: 'video',
  title: 'Orbite, coffret 2 films',
  series: 'Orbite',
  boxSet: true,
  contents: ['Orbite', 'Orbite : le retour'],
  releaseYear: 2011,
  artist: 'Réalisateurs divers',
  artistSort: 'Réalisateurs divers',
  genres: [],
  styles: [],
  format: 'autre',
  discCount: 2,
  thicknessMm: 14,
  coverUrls: [],
  isCompilation: false,
  status: 'identifie',
  confidence: 90,
  confidenceReasons: [],
  source: 'manuel',
  createdAt: 1,
  updatedAt: 1,
  ...over,
})
const movie = (id: number, title: string, year: number) => ({ id, kind: 'movie', title, year, genres: [] })
const get = async (cd: Cd, i: number) => (await titleInfos(cd)).get((boxTitles(cd)[i] ?? singleSeason(cd)!).key)
const stored = async () => (await db.cds.get('test-box'))!

afterEach(async () => {
  vi.resetAllMocks()
  m.key = true
  await titleDb.infos.clear()
  await db.cds.clear()
})

describe('infos des films d’un coffret', () => {
  it('chaque film reçoit les siennes, une seule fois, redemandées à 5 mois et effacées à 6', async () => {
    m.saga.mockResolvedValue({ id: 1, name: 'Orbite', parts: [movie(1, 'Orbite', 2001), movie(2, 'Orbite : le retour', 2005)] })
    m.movie.mockImplementation((id: number) => Promise.resolve({ runtime: 90 + id, overview: `Histoire ${id}` }))
    const now = Date.now()
    await refreshTitles(box(), now)
    expect(await get(box(), 0)).toMatchObject({ year: 2001, durationMin: 91, synopsis: 'Histoire 1' })
    expect(await get(box(), 1)).toMatchObject({ year: 2005, durationMin: 92, synopsis: 'Histoire 2' })
    await refreshTitles(box(), now)
    expect(m.movie).toHaveBeenCalledTimes(2)
    await refreshTitles(box(), now + REFRESH_AFTER)
    expect(m.movie).toHaveBeenCalledTimes(4)
    await forgetOldTitles(now + REFRESH_AFTER + ERASE_AFTER)
    expect(await titleDb.infos.count()).toBe(0)
  })

  it('deux films du même nom : aucun n’est pris au hasard', async () => {
    m.search.mockResolvedValue([movie(1, 'Orbite', 1980), movie(2, 'Orbite', 2001)])
    m.movie.mockResolvedValue({})
    await refreshTitles(box({ contents: ['Orbite'] }))
    expect((await get(box({ contents: ['Orbite'] }), 0))?.source).toBeUndefined()
  })

  it('une panne n’est pas retenue ; la clé ajoutée ensuite fait chercher à nouveau', async () => {
    m.key = false
    m.wikidata.mockRejectedValueOnce(new Error('panne')).mockResolvedValue({ year: 2001 })
    const one = box({ contents: ['Orbite'] })
    await refreshTitles(one)
    expect(await get(one, 0)).toBeUndefined()
    await refreshTitles(one)
    expect(await get(one, 0)).toMatchObject({ year: 2001, source: 'Wikidata' })
    m.key = true
    m.saga.mockResolvedValue({ id: 1, name: 'Orbite', parts: [movie(1, 'Orbite', 2002)] })
    m.movie.mockResolvedValue({ overview: 'Histoire' })
    await refreshTitles(one)
    expect(await get(one, 0)).toMatchObject({ year: 2002, synopsis: 'Histoire' })
  })
})

describe('saisons', () => {
  const tv = box({ series: 'Halte 9', title: 'Halte 9, saisons 1 et 2', seasons: [1, 2], contents: undefined, genres: ['Série TV'] })
  it('avec la clé : les épisodes ne sont lus qu’à l’ouverture de la saison', async () => {
    m.search.mockResolvedValue([{ id: 5, kind: 'tv', title: 'Halte 9', genres: [] }])
    m.show.mockResolvedValue({ id: 5, name: 'Halte 9', genres: [], seasons: [{ number: 2, name: '', year: 2017, episodes: 8 }] })
    m.season.mockResolvedValue({ episodes: [{ number: 1, title: 'Un' }] })
    await refreshTitles(tv)
    expect(m.season).not.toHaveBeenCalled()
    expect((await get(tv, 0))?.source).toBeUndefined()
    await loadEpisodes((await get(tv, 1))!, 2)
    expect(await get(tv, 1)).toMatchObject({ year: 2017, episodeCount: 8, episodes: [{ title: 'Un' }] })
  })
  it('sans clé : TVmaze, seulement si c’est bien la même série ; une saison seule aussi', async () => {
    m.key = false
    const alone = box({ id: 'test-s2', series: 'Halte 9', title: 'Halte 9, saison 2', boxSet: false, contents: undefined, volume: 2 })
    const seasons = [{ number: 2, year: 2017, episodes: [{ number: 1, title: 'One' }] }]
    m.tvmaze.mockResolvedValueOnce({ name: 'Autre chose', seasons }).mockResolvedValue({ name: 'Halte 9', seasons })
    await refreshTitles(tv)
    expect((await get(tv, 1))?.source).toBeUndefined()
    await refreshTitles(alone)
    expect(await get(alone, 0)).toMatchObject({ source: 'TVmaze', episodes: [{ title: 'One' }] })
  })
})

describe('« Vu » par titre', () => {
  it('ne touche pas au coffret, passe à l’autre téléphone, et suit un titre corrigé', async () => {
    await db.cds.add(box())
    const [, second] = boxTitles(box())
    await setTitleStatus('test-box', second.key, 'fini')
    expect((await stored()).pileStatus).toBeUndefined()
    expect((await stored()).updatedAt).toBeGreaterThan(1)
    // Le formulaire était ouvert avant la coche : elle n'est pas perdue.
    await saveItem(box(), box({ contents: ['Orbite', 'Orbite 2'] }))
    const cd = await stored()
    expect(boxTitles(cd).map((x) => titleStatusOf(cd, x.key))).toEqual([undefined, 'fini'])
  })
  it('coffret déjà vu : ses films le sont, et on peut en décocher un', async () => {
    await db.cds.add(box())
    await setPileStatus('test-box', 'fini')
    const [first, second] = boxTitles(box())
    expect(titleStatusOf(await stored(), first.key)).toBe('fini')
    await setTitleStatus('test-box', first.key, undefined)
    expect(titleStatusOf(await stored(), first.key)).toBe('a_faire')
    expect(titleStatusOf(await stored(), second.key)).toBe('fini')
  })
})
