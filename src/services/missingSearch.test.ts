import 'fake-indexeddb/auto'
import { afterEach, describe, expect, it, vi } from 'vitest'
import type { Candidate, Cd, CdDraft } from '../db/types'

// Recherche automatique des infos manquantes : bases simulées, aucune vraie demande.
const m = vi.hoisted(() => ({ code: vi.fn(), title: vi.fn(), wikidata: vi.fn(), filmYear: vi.fn(), key: false }))
vi.mock('./completeItem', async (orig) => ({ ...(await orig<object>()), searchByCode: m.code, searchByTitle: m.title }))
vi.mock('./wikidata', async (orig) => ({ ...(await orig<object>()), searchWikidataGames: m.wikidata, wikidataFilmYear: m.filmYear }))
vi.mock('./rawg', async (orig) => ({ ...(await orig<object>()), hasRawgKey: () => m.key }))

import { db } from '../db/database'
import { findInfo, needsInfo, refreshInfo, searchTermsChanged, sureTitleMatches } from './missingSearch'

const cd = (over: Partial<Cd> = {}): Cd => ({
  id: 'test-info',
  media: 'jeu',
  title: 'Star harbor - lost crew',
  artist: 'Éditeur inconnu',
  artistSort: 'Inconnu',
  genres: [],
  styles: [],
  platform: 'switch',
  format: 'autre',
  discCount: 1,
  thicknessMm: 11,
  coverUrls: [],
  isCompilation: false,
  status: 'manuel',
  confidence: 100,
  confidenceReasons: [],
  source: 'manuel',
  createdAt: 1,
  updatedAt: 1,
  ...over,
})
const cand = (key: string, over: Partial<CdDraft> = {}): Candidate => ({
  key,
  enriched: true,
  draft: { ...cd(), title: 'Star Harbor: Lost Crew', ...over } as CdDraft,
})
const yes = async () => true

afterEach(async () => {
  vi.resetAllMocks()
  m.key = false
  await db.cds.delete('test-info')
})

describe('needsInfo', () => {
  it('fiche incomplète : oui ; déjà cherchée : non, sauf si la clé a été ajoutée depuis ou « tout remettre à jour »', () => {
    expect(needsInfo(cd())).toBe(true)
    const searched = cd({ infoSearched: { at: 1, key: false } })
    expect(needsInfo(searched)).toBe(false)
    expect(needsInfo(searched, true)).toBe(true)
    m.key = true
    expect(needsInfo(searched)).toBe(true)
  })
  it('complète, à vérifier ou coffret : non', () => {
    expect(needsInfo(cd({ coverUrls: ['x'], genres: ['RPG'], year: 2024, artist: 'Nova' }))).toBe(false)
    expect(needsInfo(cd({ status: 'a_verifier' }))).toBe(false)
    expect(needsInfo(cd({ boxSet: true }))).toBe(false)
  })
})

describe('sureTitleMatches', () => {
  const film = (over: Partial<Cd> = {}) => cd({ media: 'video', title: 'Le Phare', artist: 'Réalisateur inconnu', ...over })
  const f = (key: string, year: number, artist = 'Réalisateur inconnu') => cand(key, { media: 'video', title: 'Le Phare', year, artist })
  it('deux films du même titre : rien, sauf si l’année ou le réalisateur départage', () => {
    const both = [f('tmdb:1', 1984, 'Hugo Blanc'), f('tmdb:2', 2021, 'Ana Ruiz')]
    expect(sureTitleMatches(both, film())).toEqual([])
    expect(sureTitleMatches(both, film({ year: 2021 })).map((c) => c.key)).toEqual(['tmdb:2'])
    expect(sureTitleMatches(both, film({ artist: 'Hugo Blanc' })).map((c) => c.key)).toEqual(['tmdb:1'])
  })
  it('livre : pas un autre tome', () => {
    const book = cd({ media: 'livre', title: 'Kumo no Michi', artist: 'Mia Sato', volume: 3 })
    const b = (volume?: number) => cand(`ol:${volume}`, { media: 'livre', title: 'Kumo no Michi', artist: 'Mia Sato', volume })
    expect(sureTitleMatches([b(1), b(3), b()], book).map((c) => c.key)).toEqual(['ol:3'])
  })
})

describe('findInfo', () => {
  it('additionne les bases : image et genre de RAWG, éditeur de Wikidata', async () => {
    m.key = true
    m.code.mockResolvedValue([])
    m.title.mockResolvedValue([cand('rawg:7', { year: 2024, genres: ['RPG'], coverUrls: ['a.jpg'], rawgId: 7 })])
    m.wikidata.mockResolvedValue([cand('wd:Q1', { year: 2024, artist: 'Nova', artistSort: 'Nova', label: 'Nova' })])
    const { changes, failed } = await findInfo(cd(), yes)
    expect(failed).toBe(false)
    expect(changes).toMatchObject({ year: 2024, genres: ['RPG'], coverUrls: ['a.jpg'], rawgId: 7, artist: 'Nova', label: 'Nova' })
    expect(changes.title).toBeUndefined()
  })
  it('ne remplace jamais une info écrite ; une image qui ne se charge pas n’est pas gardée', async () => {
    m.code.mockResolvedValue([])
    m.title.mockResolvedValue([cand('wd:Q1', { year: 2023, genres: ['RPG'], coverUrls: ['a.jpg'], barcode: '1' })])
    const { changes } = await findInfo(cd({ year: 2024 }), async () => false)
    expect(changes.year).toBeUndefined()
    expect(changes.coverUrls).toBeUndefined()
    expect(changes.barcode).toBeUndefined()
    expect(changes.genres).toEqual(['RPG'])
  })
  it('même code mais titre sans rapport (chiffre mal tapé) : ignoré', async () => {
    m.code.mockResolvedValue([cand('bnf:1', { title: 'Guide de jardinage', genres: ['Nature'] })])
    m.title.mockResolvedValue([])
    expect((await findInfo(cd(), yes)).changes).toEqual({})
  })
  it('livre trouvé par le titre : ni pages ni éditeur (autre édition possible)', async () => {
    const book = cd({ media: 'livre', title: 'Le Jardin', artist: 'Claire Fontaine' })
    m.code.mockResolvedValue([])
    m.title.mockResolvedValue([
      cand('ol:1', { media: 'livre', title: 'Le Jardin', artist: 'Claire Fontaine', year: 1990, pages: 96, label: 'X' }),
    ])
    const { changes } = await findInfo(book, yes)
    expect(changes.year).toBe(1990)
    expect(changes.pages).toBeUndefined()
    expect(changes.label).toBeUndefined()
  })
  it('déjà rangé : pas de série ajoutée (il changerait de place)', async () => {
    m.code.mockResolvedValue([])
    m.title.mockResolvedValue([cand('wd:Q1', { year: 2024, series: 'Star Harbor' })])
    expect((await findInfo(cd({ shelvedAt: 5 }), yes)).changes.series).toBeUndefined()
    expect((await findInfo(cd(), yes)).changes.series).toBe('Star Harbor')
  })
})

describe('refreshInfo', () => {
  it('écrit, note la recherche et ne la refait pas ; une base en panne laisse la fiche à refaire', async () => {
    m.code.mockRejectedValueOnce(new Error('panne')).mockResolvedValue([])
    m.title.mockResolvedValueOnce([]).mockResolvedValue([cand('wd:Q1', { year: 2024 })])
    await db.cds.add(cd())
    expect(await refreshInfo(() => {}, { loads: yes })).toMatchObject({ total: 1, found: 0 })
    expect((await db.cds.get('test-info'))!.infoSearched).toBeUndefined()

    expect(await refreshInfo(() => {}, { loads: yes })).toMatchObject({ total: 1, found: 1 })
    const after = (await db.cds.get('test-info'))!
    expect(after).toMatchObject({ year: 2024, status: 'manuel' })
    expect(after.updatedAt).toBeGreaterThan(1)
    expect((await refreshInfo(() => {}, { loads: yes })).total).toBe(0)
  })
  it('un seul univers : les autres fiches ne sont pas cherchées', async () => {
    await db.cds.add(cd())
    expect((await refreshInfo(() => {}, { loads: yes, media: 'livre' })).total).toBe(0)
    expect(m.title).not.toHaveBeenCalled()
  })
  it('une année tapée pendant la recherche est gardée', async () => {
    await db.cds.add(cd())
    m.code.mockResolvedValue([])
    m.title.mockImplementation(async () => {
      await db.cds.update('test-info', { year: 1999 })
      return [cand('wd:Q1', { year: 2024, genres: ['RPG'] })]
    })
    await refreshInfo(() => {}, { loads: yes })
    expect(await db.cds.get('test-info')).toMatchObject({ year: 1999, genres: ['RPG'] })
  })
  it('titre corrigé : nouvelle recherche permise ; simple ponctuation : non', () => {
    expect(searchTermsChanged(cd(), cd({ title: 'Autre' }))).toBe(true)
    expect(searchTermsChanged(cd(), cd({ title: 'Star harbor: lost crew' }))).toBe(false)
  })
})

describe('films dont l’année était celle du DVD', () => {
  const film = (over: Partial<Cd> = {}) =>
    cd({
      media: 'video',
      title: 'Le Phare',
      artist: 'Hugo Blanc',
      source: 'bnf',
      genres: ['drame'],
      coverUrls: ['a.jpg'],
      year: 2005,
      releaseYear: 2005,
      scoresAt: 3,
      infoSearched: { at: 1, key: false },
      ...over,
    })
  it('corrigée une fois, l’année du DVD gardée, et l’avis cherché à nouveau', async () => {
    m.code.mockResolvedValue([])
    m.title.mockResolvedValue([])
    m.filmYear.mockResolvedValue(1984)
    await db.cds.add(film())
    await refreshInfo(() => {}, { loads: yes })
    const after = (await db.cds.get('test-info'))!
    expect(after).toMatchObject({ year: 1984, releaseYear: 2005, infoSearched: { filmYear: true } })
    expect(after.scoresAt).toBeUndefined()
    expect(needsInfo(after)).toBe(false)
  })
  it('année tapée à la main : jamais touchée', async () => {
    await db.cds.add(film({ year: 1990 }))
    expect(await refreshInfo(() => {}, { loads: yes })).toMatchObject({ total: 0 })
    expect((await db.cds.get('test-info'))!.year).toBe(1990)
  })
  it('introuvable : l’année reste, sans nouvelle recherche ; en panne : à refaire', async () => {
    m.code.mockResolvedValue([])
    m.title.mockResolvedValue([])
    m.filmYear.mockRejectedValueOnce(new Error('panne')).mockResolvedValue(undefined)
    await db.cds.add(film())
    await refreshInfo(() => {}, { loads: yes })
    expect(needsInfo((await db.cds.get('test-info'))!)).toBe(true)
    await refreshInfo(() => {}, { loads: yes })
    const after = (await db.cds.get('test-info'))!
    expect(after.year).toBe(2005)
    expect(needsInfo(after)).toBe(false)
  })
})
