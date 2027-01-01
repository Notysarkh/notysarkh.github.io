import 'fake-indexeddb/auto'
import { beforeEach, describe, expect, it, vi } from 'vitest'
import type { Cd } from '../db/types'
import type { OnlineList } from '../lib/gapsOnline'

// Sagas de films et séries TV dans Mes manques : vrais titres, coffrets comptés, deux séries du même nom séparées.
// Données fictives ; TMDB et TVmaze sont simulés.

vi.mock('../lib/metered', () => ({ onMeteredNetwork: () => false }))
vi.mock('./releases', () => ({ checkReleases: async () => {} }))

const { collectSeries, gapForItem, groupSeries, numbersOf } = await import('./gaps')
const { forgetOldSagas, missingInSaga, sagaGaps, withoutSagas } = await import('./sagas')
const { refreshOnlineGaps } = await import('./gapsOnline')
const { saveSetting, settings } = await import('./settings')
const { matchWish, wishFromDraft } = await import('./wishlist')
const { wishFromEntry } = await import('../lib/gapsOnline')

const DAY = 86_400_000
const NOW = Date.UTC(2027, 0, 1)
let n = 0
const item = (title: string, o: Partial<Cd> = {}): Cd =>
  ({
    id: `s${++n}`,
    media: 'video',
    title,
    artist: 'Réalisateur inconnu',
    artistSort: 'Inconnu',
    genres: [],
    styles: [],
    coverUrls: [],
    createdAt: n,
    updatedAt: n,
    ...o,
  }) as Cd
const film = (title: string, series: string, volume?: number, o: Partial<Cd> = {}) => item(title, { series, volume, ...o })

const list = (at = NOW): OnlineList => ({
  key: 'video:mages',
  media: 'video',
  name: 'Mages',
  at,
  entries: [
    { id: '11', title: 'L’École des mages', alt: ['Wizard School'], year: 2001 },
    { id: '12', title: 'La Chambre noire', year: 2002 },
    { id: '13', title: 'Le Prisonnier', year: 2004 },
    { id: '14', title: 'La Coupe d’argent', year: 2005 },
  ],
})
const gaps = (all: Cd[], lists = [list()], ignored: string[] = []) => sagaGaps(all, lists, ignored, NOW)
const missing = (all: Cd[]) => gaps(all)[0]?.missing.map((e) => e.id)

describe('films d’une saga que tu as', () => {
  it('reconnus par identifiant, titre, fin de titre, autre nom ou année', () => {
    expect(missing([film('Autre titre', 'Mages', 1, { tmdbId: 'movie:11' }), film('La chambre noire', 'Mages', 2)])).toEqual(['13', '14'])
    expect(missing([film('Mages : Le Prisonnier', 'Mages')])).toEqual(['11', '12', '14'])
    expect(missing([film('Wizard School', 'Mages')])).toEqual(['12', '13', '14'])
    expect(missing([film('Mages 4', 'Mages', undefined, { year: 2005 })])).toEqual(['11', '12', '13'])
  })

  it('le numéro ne sert que s’il suit l’ordre de sortie', () => {
    expect(missing([film('Inconnu au bataillon', 'Mages', 3), film('La Chambre noire', 'Mages', 2)])).toEqual(['11', '14'])
    // Numérotation de l'histoire : la fiche « 4 » est le premier film sorti, l'autre numéro ne dit donc rien.
    expect(missing([film('L’École des mages', 'Mages', 4), film('Titre illisible', 'Mages', 2)])).toEqual(['12', '13', '14'])
  })

  it('un coffret compte pour tous ses films', () => {
    const box = film('Mages : coffret', 'Mages', undefined, { boxSet: true, contents: ['L’École des mages', 'La Chambre noire'] })
    expect(missing([box])).toEqual(['13', '14'])
    expect(gaps([box])[0]).toMatchObject({ owned: 2, total: 4 })
  })

  it('un titre écarté ne revient pas, une liste de plus de 6 mois ne sert plus', () => {
    const all = [film('La Chambre noire', 'Mages', 2)]
    expect(gaps(all, [list()], ['video:mages/14'])[0].missing.map((e) => e.id)).toEqual(['11', '13'])
    expect(gaps(all, [list(NOW - 181 * DAY)])).toEqual([])
  })

  it('remplace la carte à numéros ; une saga complète reste dans les séries sans trou', () => {
    const some = [film('La Chambre noire', 'Mages', 2)]
    expect(withoutSagas(collectSeries(some, {}, {}), gaps(some))).toEqual([])
    const every = list().entries.map((e, i) => film(e.title, 'Mages', i + 1))
    expect(withoutSagas(collectSeries(every, {}, {}), gaps(every))[0]).toMatchObject({ missing: [], total: 4 })
  })
})

describe('coffret de films sans liste en ligne', () => {
  it('coffret de 4 et film 5 : rien ne manque', () => {
    const box = film('Mages : coffret 4 films', 'Mages', undefined, { boxSet: true, contents: ['A', 'B', 'C', 'D'] })
    expect(collectSeries([box, film('E', 'Mages', 5)], {}, {})[0]).toMatchObject({ owned: [1, 2, 3, 4, 5], missing: [] })
  })
  it('numéros écrits dans les titres du coffret', () => {
    const contents = ['Étoiles, épisode IV : un', 'Étoiles, épisode V : deux', 'Étoiles, épisode VI : trois']
    expect(numbersOf({ volume: undefined, boxSet: true, contents })).toEqual([4, 5, 6])
  })
})

describe('deux séries du même nom', () => {
  const tv = { genres: ['Série TV'] }
  it('films et série TV', () => {
    const all = [
      film('Cosmos', 'Cosmos', 1, { tmdbId: 'movie:1' }),
      film('Cosmos 3', 'Cosmos', 3, { tmdbId: 'movie:3' }),
      film('Cosmos, saison 2', 'Cosmos', 2, tv),
    ]
    const s = collectSeries(all, {}, {})
    // La première arrivée garde sa clé, donc ses réglages.
    expect(s.map((x) => [x.key, x.owned, x.missing])).toEqual([
      ['video:cosmos', [1, 3], [2]],
      ['video:cosmos|tv', [2], [1]],
    ])
    expect(gapForItem(all, { series: 'Cosmos', volume: 2, title: 'Cosmos 2', genres: [] }, 'video')?.completes).toBe(true)
    expect(gapForItem(all, { series: 'Cosmos', volume: 2, title: 'Cosmos', genres: ['Série TV'] }, 'video')?.completes).toBe(false)
  })
  it('une saison saisie sans genre reste avec sa série', () => {
    expect(groupSeries([film('Cosmos, saison 2', 'Cosmos', 2, tv), film('Cosmos', 'Cosmos', 3)])).toHaveLength(1)
  })
  it('romans et BD seulement si aucun auteur n’est commun', () => {
    const book = (artistSort: string, bookKind: Cd['bookKind'], volume: number) =>
      film('T', 'Sorceleur', volume, { media: 'livre', artist: artistSort, artistSort, bookKind })
    expect(groupSeries([book('Roman, A', 'livre', 1), book('Dessin, B', 'comics', 1)])).toHaveLength(2)
    // Tome mal classé par une base : même auteur, même série.
    expect(groupSeries([book('Dessin, B', 'livre', 1), book('Dessin, B', 'bd', 2)])).toHaveLength(1)
  })
})

describe('recherche en ligne', () => {
  const json = (body: unknown) => new Response(JSON.stringify(body), { status: 200 })
  const calls: string[] = []
  beforeEach(async () => {
    calls.length = 0
    vi.stubGlobal(
      'fetch',
      vi.fn(async (input: string) => {
        const url = new URL(input)
        calls.push(url.hostname + url.pathname)
        if (url.pathname.includes('/genre/')) return json({ genres: [] })
        if (url.pathname.endsWith('/movie/12')) return json({ belongs_to_collection: { id: 9 } })
        if (url.pathname.endsWith('/collection/9'))
          return json({
            id: 9,
            name: 'Mages - Saga',
            parts: [
              { id: 11, title: 'L’École des mages', release_date: '2001-11-16' },
              { id: 12, title: 'La Chambre noire', release_date: '2002-11-15' },
              { id: 15, title: 'Pas encore sorti', release_date: '2030-01-01' },
            ],
          })
        if (url.hostname === 'api.tvmaze.com')
          return json({
            id: 1,
            name: 'Cosmos',
            _embedded: {
              seasons: [
                { number: 1, premiereDate: '2020-01-01' },
                { number: 4, premiereDate: '2024-01-01' },
                { number: 5, premiereDate: '2031-01-01' },
              ],
            },
          })
        return json({ results: { bindings: [] } })
      }),
    )
    await saveSetting('gapsOnline', { at: 0, totals: { 'livre:x': 9 }, lists: [] })
    await saveSetting('tmdbKey', '')
  })
  const all = [
    film('La Chambre noire', 'Mages', 2, { tmdbId: 'movie:12' }),
    film('Cosmos, saison 1', 'Cosmos', 1, { genres: ['Série TV'] }),
  ]

  it('avec la clé : les films déjà sortis, et les saisons déjà diffusées', async () => {
    await saveSetting('tmdbKey', 'local-test-placeholder')
    expect(await refreshOnlineGaps(all, { scope: 'video', now: NOW, delays: [] })).toBeUndefined()
    const [l] = settings.gapsOnline.lists
    expect(l).toMatchObject({ key: 'video:mages', name: 'Mages', at: NOW })
    expect(l.entries.map((e) => e.id)).toEqual(['11', '12'])
    // Les totaux des livres restent.
    expect(settings.gapsOnline.totals).toEqual({ 'livre:x': 9, 'video:cosmos': 4 })
    expect(settings.gapsOnline.totalsFrom).toEqual({ 'video:cosmos': { source: 'TVmaze', at: NOW } })
    // Une recherche dans les livres ne touche ni aux films ni aux saisons.
    await refreshOnlineGaps(all, { scope: 'livre', now: NOW, delays: [] })
    expect(settings.gapsOnline.lists).toHaveLength(1)
  })

  it('sans clé : TMDB n’est jamais appelé, TVmaze oui', async () => {
    await refreshOnlineGaps(all, { scope: 'video', now: NOW, delays: [] })
    expect(calls.some((c) => c.startsWith('api.themoviedb.org'))).toBe(false)
    expect(settings.gapsOnline.totals['video:cosmos']).toBe(4)
    expect(settings.gapsOnline.lists).toEqual([])
  })

  it('ce qui vient de TMDB est oublié avant 6 mois, le reste est gardé', async () => {
    await saveSetting('gapsOnline', {
      at: 0,
      totals: { 'video:a': 3, 'video:b': 4, 'livre:x': 9 },
      totalsFrom: { 'video:a': { source: 'TMDB', at: NOW - 151 * DAY }, 'video:b': { source: 'TVmaze', at: NOW - 151 * DAY } },
      lists: [list(NOW - 151 * DAY), { key: 'jeu:Q1', media: 'jeu', name: 'J', entries: [] }],
    })
    await forgetOldSagas(NOW)
    expect(settings.gapsOnline.totals).toEqual({ 'video:b': 4, 'livre:x': 9 })
    expect(settings.gapsOnline.lists.map((l) => l.key)).toEqual(['jeu:Q1'])
  })
})

describe('envies et brocante', () => {
  it('le film voulu est reconnu par son identifiant, et jamais confondu par son numéro', () => {
    const g = gaps([film('La Chambre noire', 'Mages', 2)])[0]
    const wish = { ...wishFromEntry(g, g.missing[0]), id: 'w', addedAt: 0, updatedAt: 0 }
    expect(wish).toMatchObject({ title: 'L’École des mages', series: 'Mages', tmdbId: 'movie:11', year: 2001 })
    expect(matchWish(film('Autre nom', 'Mages', 4, { tmdbId: 'movie:11' }), [wish])).toBe(wish)
    expect(matchWish(film('La Coupe d’argent', 'Mages', 1, { tmdbId: 'movie:14' }), [wish])).toBeUndefined()
    // Même envie depuis la recherche par titre.
    expect(wishFromDraft(film('L’École des mages', 'Mages', 1, { tmdbId: 'movie:11', year: 2001 }), 'video')).toEqual({
      media: 'video',
      title: 'L’École des mages',
      series: 'Mages',
      tmdbId: 'movie:11',
      year: 2001,
    })
  })

  it('en brocante, le film compte, pas son numéro', async () => {
    const all = [film('L’École des mages', 'Mages', 4), film('La Chambre noire', 'Mages', 5)]
    await saveSetting('gapsOnline', { at: 0, totals: {}, lists: [list()] })
    const g = gaps(all)
    expect(missingInSaga('video:mages', { title: 'La Coupe d’argent' }, g)).toBe(true)
    expect(missingInSaga('video:mages', { title: 'La chambre noire' }, g)).toBe(false)
    expect(missingInSaga('video:mages', { title: 'Tout autre chose' }, g)).toBeUndefined()
  })
})
