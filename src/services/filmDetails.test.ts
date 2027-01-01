import 'fake-indexeddb/auto'
import { afterEach, describe, expect, it, vi } from 'vitest'
import type { Cd } from '../db/types'

// Acteurs, synopsis et durée des films : bases simulées, aucune vraie demande.
const m = vi.hoisted(() => ({ key: false, tmdb: vi.fn(), search: vi.fn(), wikidata: vi.fn() }))
vi.mock('./tmdb', async (orig) => ({ ...(await orig<object>()), hasTmdbKey: () => m.key, tmdbDetails: m.tmdb, searchTmdb: m.search }))
vi.mock('./wikidata', async (orig) => ({ ...(await orig<object>()), wikidataFilmDetails: m.wikidata }))

import { db } from '../db/database'
import { buildCsv, importCsv } from './csvExport'
import { needsFilmDetails, refreshFilmDetails } from './filmDetails'
import { searchText } from './globalSearch'

const film = (over: Partial<Cd> = {}): Cd => ({
  id: 'test-film',
  media: 'video',
  title: 'Le Phare',
  artist: 'Hugo Blanc',
  artistSort: 'Blanc, Hugo',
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
  source: 'manuel',
  createdAt: 1,
  updatedAt: 1,
  ...over,
})
const stored = async () => (await db.cds.get('test-film'))!
const run = () => refreshFilmDetails(() => {})

afterEach(async () => {
  vi.resetAllMocks()
  m.key = false
  await db.cds.clear()
})

describe('acteurs, synopsis et durée', () => {
  it('sans clé : acteurs et durée, une seule fois ; la clé ajoutée ensuite fait chercher le synopsis', async () => {
    m.wikidata.mockResolvedValue({ actors: ['Ana Ruiz'], durationMin: 95 })
    await db.cds.add(film())
    expect(await run()).toMatchObject({ total: 1, found: 1 })
    expect(await stored()).toMatchObject({ actors: ['Ana Ruiz'], durationMin: 95, detailsAt: { key: false } })
    expect((await stored()).updatedAt).toBeGreaterThan(1)
    expect(await run()).toMatchObject({ total: 0 })

    m.key = true
    m.search.mockResolvedValue([{ id: 7, kind: 'movie', title: 'Le Phare', year: 1984, genres: [] }])
    m.tmdb.mockResolvedValue({ actors: ['Autre Nom'], synopsis: 'Une tempête.', durationMin: 99 })
    await run()
    // Ce qui est déjà écrit ne bouge pas.
    expect(await stored()).toMatchObject({ actors: ['Ana Ruiz'], durationMin: 95, synopsis: 'Une tempête.', tmdbId: 'movie:7' })
  })
  it('un film au titre voisin n’est pas pris', async () => {
    m.key = true
    m.search.mockResolvedValue([{ id: 8, kind: 'movie', title: 'Le Phare du bout du monde', genres: [] }])
    m.wikidata.mockResolvedValue(undefined)
    await db.cds.add(film())
    await run()
    expect(m.tmdb).not.toHaveBeenCalled()
    expect((await stored()).tmdbId).toBeUndefined()
  })
  it('synopsis effacé à la main : il ne revient pas ; panne : à refaire', async () => {
    m.key = true
    expect(needsFilmDetails(film({ actors: ['A'], durationMin: 90, detailsAt: { at: 1, key: true } }))).toBe(false)
    m.tmdb.mockRejectedValue(new Error('panne'))
    await db.cds.add(film({ tmdbId: 'movie:7' }))
    await run()
    expect(needsFilmDetails(await stored())).toBe(true)
  })
  it('pas pour un coffret, une fiche à vérifier ou un autre univers', () => {
    expect(needsFilmDetails(film({ boxSet: true }))).toBe(false)
    expect(needsFilmDetails(film({ status: 'a_verifier' }))).toBe(false)
    expect(needsFilmDetails(film({ media: 'livre' }))).toBe(false)
  })
  it('la recherche trouve un acteur, et le CSV garde acteurs et synopsis', async () => {
    const synopsis = 'Une tempête ; un « nom ».\nPuis "rien", sauf la mer.'
    await db.cds.add(film({ actors: ['Ana Ruiz', 'Paul Arzel'], synopsis }))
    expect(searchText(await stored())).toContain('paul arzel')
    const csv = await buildCsv()
    await db.cds.clear()
    await importCsv(csv)
    expect((await db.cds.toArray())[0]).toMatchObject({ actors: ['Ana Ruiz', 'Paul Arzel'], synopsis })
  })
})
