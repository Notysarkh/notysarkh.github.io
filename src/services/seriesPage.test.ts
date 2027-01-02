import 'fake-indexeddb/auto'
import { afterEach, describe, expect, it, vi } from 'vitest'
import type { Cd } from '../db/types'

// La page d'une saga : bases simulées, aucune vraie demande.
const m = vi.hoisted(() => ({ key: true, saga: vi.fn(), show: vi.fn(), bnf: vi.fn(), ean: vi.fn() }))
vi.mock('./tmdb', async (orig) => ({ ...(await orig<object>()), hasTmdbKey: () => m.key }))
vi.mock('./sagas', async (orig) => ({ ...(await orig<object>()), fetchSaga: m.saga }))
vi.mock('./tvmaze', async (orig) => ({ ...(await orig<object>()), tvmazeEpisodes: m.show }))
vi.mock('./books', async (orig) => ({ ...(await orig<object>()), bnfRecords: m.bnf, bnfByEan: m.ean }))

import type { BnfRecord } from './books'
import { bookSummary, refreshBookSummary, refreshSeries, seriesInfo, seriesTitles, volumesIn } from './seriesInfo'
import { findSeries, seriesLink, seriesPage } from './seriesPage'
import { settings } from './settings'
import { titleDb } from './titleDb'

const cd = (id: string, title: string, o: Partial<Cd> = {}): Cd => ({
  id,
  title,
  media: 'video',
  series: 'Orbite',
  artist: 'Léa Nord',
  artistSort: 'Nord, Léa',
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
  ...o,
})
/** La page d'une série telle qu'affichée après sa recherche. */
async function open(all: Cd[], from = all[0], search = true) {
  const g = findSeries(all, seriesLink(from).params.cle, from.id)!
  const show = async () => seriesPage(g, { info: await seriesInfo(g), titles: await seriesTitles(g.key), boxes: new Map() })
  if (search) await refreshSeries(g, (await show()).missing)
  return show()
}
const names = (p: Awaited<ReturnType<typeof open>>) => p.rows.map((r) => `${r.name}${r.missing ? ' ?' : r.box ? ' (coffret)' : ''}`)

afterEach(async () => {
  vi.resetAllMocks()
  m.key = true
  settings.gapsIgnored = []
  settings.seriesTotals = {}
  await Promise.all([titleDb.infos.clear(), titleDb.series.clear()])
})

describe('saga de films', () => {
  const entries = ['Aube', 'Zénith', 'Crépuscule', 'Minuit'].map((x, i) => ({ id: `${i + 1}`, title: x, year: 2001 + i }))
  const all = [cd('seul', 'Minuit', { volume: 7 }), cd('box', 'Orbite, coffret', { boxSet: true, contents: ['Aube', 'Zénith'] })]

  it('réunit film seul, films du coffret et film manquant, dans l’ordre de sortie', async () => {
    m.saga.mockResolvedValue({ entries })
    const p = await open(all)
    expect(names(p)).toEqual(['1. Aube (coffret)', '2. Zénith (coffret)', '3. Crépuscule ?', '4. Minuit'])
    expect([p.owned, p.total]).toEqual([3, 4])
    expect(p.rows[2].missing?.wish).toMatchObject({ title: 'Crépuscule', series: 'Orbite', tmdbId: 'movie:3' })
    // Écarté dans Mes manques : il ne manque pas ici non plus.
    settings.gapsIgnored = ['video:orbite/3']
    expect((await open(all)).total).toBe(3)
  })

  it('sans clé : les numéros, comme dans Mes manques, et aucune demande', async () => {
    m.key = false
    const p = await open([cd('a', 'Aube', { volume: 1 }), cd('c', 'Crépuscule', { volume: 3 })])
    expect(names(p)).toEqual(['1. Aube', 'Film 2 ?', '3. Crépuscule'])
    expect(p.rows[1].missing?.opens).toBe(false)
    // Pas « film-2 » : ce serait le film d'identifiant 2 chez TMDB.
    expect(p.rows[1].missing?.title).toBe('numero-2')
    expect(m.saga).not.toHaveBeenCalled()
  })
})

it('série TV : les saisons diffusées et pas encore possédées manquent ; un film du même nom reste à part', async () => {
  m.key = false
  const episodes = [{ number: 1, title: 'Un' }]
  const seasons = [1, 2, 3].map((number) => ({ number, year: 2010 + number, episodes }))
  m.show.mockResolvedValue({ name: 'Orbite', seasons: [...seasons, { number: 4, year: 2011, episodes: [] }] })
  const tv = { genres: ['Série TV'], createdAt: 2 }
  const all = [
    cd('film', 'Orbite', { tmdbId: 'movie:9' }),
    cd('s1', 'Orbite, saison 1', { ...tv, volume: 1 }),
    cd('s2', 'Orbite, saison 2', { ...tv, volume: 2 }),
  ]
  const p = await open(all, all[1])
  expect(names(p)).toEqual(['Saison 1', 'Saison 2', 'Saison 3 ?'])
  expect(p.rows[2]).toMatchObject({ year: 2013, episodes: 1, missing: { opens: true } })
  expect([p.owned, p.total]).toEqual([2, 3])
  expect(names(await open(all, all[0], false))).toEqual(['Orbite'])
})

it('deux séries au nom japonais ne se mélangent pas', async () => {
  const all = [cd('a', '一', { series: '月光', media: 'livre', volume: 1 }), cd('b', '二', { series: '太陽', media: 'livre', volume: 1 })]
  expect((await open(all, all[1])).rows.map((r) => r.id)).toEqual(['b'])
})

describe('livres', () => {
  const record = (seriesId: string, n: number, title: string, summary?: string): BnfRecord => ({
    type: 'a',
    level: 'm',
    fields: [
      { tag: '101', sub: { a: ['fre'] } },
      { tag: '200', sub: { a: [title] } },
      { tag: '461', sub: { '0': [seriesId], t: ['Orbite'], v: [String(n)] } },
      ...(summary ? [{ tag: '330', sub: { a: [summary] } }] : []),
    ],
  })
  const book = (n: number, title: string, o: Partial<Cd> = {}) => cd(`t${n}`, title, { media: 'livre', bookKind: 'bd', volume: n, ...o })

  it('le tome qui manque prend son titre dans la numérotation de tes tomes, pas dans une autre du même nom', async () => {
    m.bnf.mockResolvedValue([
      record('bd', 1, 'Le Départ'),
      record('bd', 2, 'La Dérive', '<p>Un vaisseau se perd.</p>'),
      record('images', 2, 'Croquis'),
      record('images', 2, 'Croquis'),
    ])
    const p = await open([book(1, 'Le Départ'), book(3, 'Le Retour')])
    expect(names(p)).toEqual(['1. Le Départ', '2. La Dérive ?', '3. Le Retour'])
    expect((await seriesTitles('livre:orbite')).get('tome-2')?.synopsis).toBe('Un vaisseau se perd.')
    // Déjà cherché : pas de nouvelle demande à chaque ouverture.
    await open([book(1, 'Le Départ'), book(3, 'Le Retour')])
    expect(m.bnf).toHaveBeenCalledTimes(1)
  })

  it('numérotation incertaine, ou titres à égalité : le numéro seul', () => {
    const own = [book(1, 'Le Départ')]
    expect(volumesIn([record('images', 1, 'Croquis'), record('images', 2, 'Planches')], own).size).toBe(0)
    expect(volumesIn([record('bd', 1, 'Le Départ'), record('bd', 2, 'A'), record('bd', 2, 'B')], own).has(2)).toBe(false)
    const bare = [book(1, 'Orbite, tome 1')]
    expect(volumesIn([record('images', 1, 'Orbite, tome 1'), record('images', 2, 'Planches')], bare).size).toBe(0)
  })

  it('résumé d’un livre de la collection, demandé une fois ; une panne n’est pas retenue', async () => {
    const mine = book(1, 'Le Départ', { barcode: '9782070612758' })
    m.ean.mockRejectedValueOnce(new Error('panne')).mockResolvedValue([record('bd', 1, 'Le Départ', 'Tout commence.')])
    await refreshBookSummary(mine)
    expect(await bookSummary(mine)).toBeUndefined()
    await refreshBookSummary(mine)
    await refreshBookSummary(mine)
    expect(await bookSummary(mine)).toBe('Tout commence.')
    expect(m.ean).toHaveBeenCalledTimes(2)
  })
})
