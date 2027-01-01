import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import type { CdDraft } from '../db/types'
import { enrichFilm } from './films'
import { settings } from './settings'

// Retrouver un film ou une saison sur TMDB (simulé) à partir d'une fiche qui a déjà sa saga ou sa série.

const draft = (o: Partial<CdDraft>): CdDraft => ({
  media: 'video',
  artist: 'X',
  artistSort: 'X',
  title: 'T',
  genres: [],
  styles: [],
  format: 'autre',
  discCount: 1,
  thicknessMm: 14,
  coverUrls: [],
  isCompilation: false,
  status: 'identifie',
  confidence: 90,
  confidenceReasons: [],
  source: 'bnf',
  videoFormat: 'dvd',
  ...o,
})
const movies = [
  { id: 1, title: 'TEST Héros à l’école', release_date: '2001-01-01' },
  { id: 2, title: 'TEST Héros et la chambre', release_date: '2002-01-01' },
  { id: 3, title: 'TEST Neige', release_date: '1996-01-01' },
]
const shows = [
  { id: 4, name: 'TEST Neige', first_air_date: '2014-01-01' },
  { id: 5, name: 'TEST Étoiles', first_air_date: '1966-01-01', poster_path: '/serie.jpg' },
]

beforeEach(() => {
  settings.tmdbKey = 'local-test-placeholder'
  vi.stubGlobal('fetch', async (input: unknown) => {
    const url = new URL(String(input))
    const path = url.pathname.slice(2)
    const q = (url.searchParams.get('query') ?? '').toLowerCase()
    const json = path.startsWith('/genre')
      ? { genres: [] }
      : path === '/search/movie'
        ? { results: movies.filter((m) => m.title.toLowerCase().includes(q)) }
        : path === '/search/tv'
          ? { results: shows.filter((s) => s.name.toLowerCase().includes(q)) }
          : path === '/search/collection'
            ? { results: [{ id: 9, name: 'TEST Étoiles - Saga' }] }
            : path === '/collection/9'
              ? { id: 9, name: 'TEST Étoiles - Saga', parts: [{ id: 7, title: 'TEST Étoiles, le film', release_date: '1979-01-01' }] }
              : {}
    return new Response(JSON.stringify(json), { headers: { 'content-type': 'application/json' } })
  })
})
afterEach(() => {
  settings.tmdbKey = ''
  vi.unstubAllGlobals()
})

describe('TMDB : fiche avec une saga ou une série', () => {
  it('un film de saga est cherché par son titre, pas par le nom de la saga', async () => {
    const d = await enrichFilm(draft({ title: 'TEST Héros et la chambre', series: 'TEST Héros', volume: 2, releaseYear: 2003 }))
    expect(d).toMatchObject({ tmdbId: 'movie:2', year: 2002, volume: 2 })
  })
  it('une saison n’est pas le film du même nom, et garde son année', async () => {
    const d = await enrichFilm(
      draft({ title: 'TEST Neige, saison 2', series: 'TEST Neige', volume: 2, genres: ['Série TV'], year: 2016, releaseYear: 2016 }),
    )
    expect(d).toMatchObject({ tmdbId: 'tv:4', year: 2016 })
  })
  it('un coffret de série ne reçoit pas les films de la saga du même nom', async () => {
    const d = await enrichFilm(draft({ title: 'TEST Étoiles : l’intégrale', series: 'TEST Étoiles', boxSet: true, genres: ['Série TV'] }))
    expect(d.contents).toBeUndefined()
    expect(d.coverUrls[0]).toContain('/serie.jpg')
  })
})
