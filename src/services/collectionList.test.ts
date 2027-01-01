import 'fake-indexeddb/auto'
import { describe, expect, it } from 'vitest'
import type { Cd } from '../db/types'
import { db } from '../db/database'
import { platformsIn } from '../lib/platforms'
import { placementOf, setOverride } from './classification'
import { mediaOf } from '../lib/media'
import { settings } from './settings'
import { defaultSort, filterItems, sortItems } from './collectionList'

const cd = (title: string, o: Partial<Cd> = {}): Cd =>
  ({
    id: title + (o.platform ?? ''),
    title,
    artist: 'X',
    artistSort: 'X',
    genres: [],
    styles: [],
    status: 'identifie',
    barcode: '1',
    createdAt: 0,
    updatedAt: 0,
    ...o,
  }) as Cd
const titles = (list: Cd[]) => list.map((c) => c.title)

describe('tri de la Collection', () => {
  it('part du titre pour les films et les jeux, de l’artiste ou de l’auteur pour la musique et les livres', () => {
    expect((['cd', 'livre', 'video', 'jeu', 'societe'] as const).map(defaultSort)).toEqual([
      'artiste',
      'artiste',
      'titre',
      'titre',
      'titre',
    ])
  })
  it('titre : sans article ni accent, nombres dans l’ordre', () => {
    const list = ['Zelda', 'Final Fantasy 10', 'Le Parrain', 'Élite', 'Final Fantasy 2', 'The Matrix', 'alien'].map((t) => cd(t))
    expect(titles(sortItems(list, 'titre'))).toEqual([
      'alien',
      'Élite',
      'Final Fantasy 2',
      'Final Fantasy 10',
      'The Matrix',
      'Le Parrain',
      'Zelda',
    ])
  })
  it('titre identique : par année', () => {
    const list = [cd('Dune', { id: 'b', year: 2021 }), cd('Dune', { id: 'a', year: 1984 })]
    expect(sortItems(list, 'titre').map((c) => c.year)).toEqual([1984, 2021])
  })
  it('une série reste entière, dans l’ordre de ses numéros', () => {
    const tome = (volume: number, year: number, artistSort = 'B') =>
      cd(`Tome ${volume}`, { media: 'livre', series: 'Série', volume, year, artistSort })
    const book = (title: string, artistSort: string, year: number) => cd(title, { media: 'livre', artistSort, year })
    // Rééditions : les années ne suivent pas les numéros. Un tome d'un autre auteur reste avec les siens.
    const books = [tome(10, 1990), tome(2, 2020), tome(1, 2001), tome(3, 1995, 'Z'), book('Avant', 'A', 2000), book('Après', 'C', 2000)]
    expect(titles(sortItems(books, 'artiste'))).toEqual(['Avant', 'Tome 1', 'Tome 2', 'Tome 3', 'Tome 10', 'Après'])

    const film = (title: string, o: Partial<Cd> = {}) => cd(title, { media: 'video', ...o })
    const saga = (title: string, volume: number) => film(title, { series: 'Mages', volume })
    const films = [film('Nuit'), saga('Zéro', 1), film('Loup'), saga('Aube', 2), film('Seul', { series: 'Autre saga', volume: 1 })]
    expect(titles(sortItems(films, 'titre'))).toEqual(['Loup', 'Zéro', 'Aube', 'Nuit', 'Seul'])
  })

  it('note : la meilleure d’abord, sans note à la fin, par titre', () => {
    const list = [cd('B'), cd('C', { rating: 50 }), cd('A'), cd('D', { rating: 90 })]
    expect(titles(sortItems(list, 'note'))).toEqual(['D', 'C', 'A', 'B'])
  })
  it('ordre de rangement : les objets sans place à la fin', () => {
    const list = [cd('A'), cd('B', { shelfOrder: 2 }), cd('C', { shelfOrder: 1 })]
    expect(titles(sortItems(list, 'rangement'))).toEqual(['C', 'B', 'A'])
  })
})

it('filtres de la Collection', () => {
  const list = [
    cd('statut', { status: 'a_verifier' }),
    cd('sans code', { barcode: undefined }),
    cd('rangé', { shelvedAt: 1 }),
    cd('prêté', { loan: { to: 'TEST', at: 1 } }),
    cd('en cours', { media: 'jeu', playStatus: 'en_cours' }),
    cd('étiqueté', { tags: ['Dédicacé'] }),
  ]
  expect(filterItems(list, 'tous')).toHaveLength(6)
  expect(titles(filterItems(list, 'a_verifier'))).toEqual(['statut'])
  expect(titles(filterItems(list, 'sansCode'))).toEqual(['sans code'])
  expect(titles(filterItems(list, 'ranges'))).toEqual(['rangé'])
  expect(titles(filterItems(list, 'pretes'))).toEqual(['prêté'])
  expect(titles(filterItems(list, 'jeu:en_cours'))).toEqual(['en cours'])
  expect(titles(filterItems(list, 'tag:dedicace'))).toEqual(['étiqueté'])
})

describe('le thème vient de la fiche, sans attendre Rangement', () => {
  const steam = cd('Portal 2', { media: 'jeu', platform: 'pc' })
  const added = cd('Shin Megami Tensei V', { media: 'jeu', platform: 'switch' })
  const old = cd('Zelda', { media: 'jeu', platform: 'switch', themeId: 'switch', shelfOrder: 0 })
  const chosen = cd('Okami', { media: 'jeu', platform: 'switch', themeOverride: 'ps2' })

  it('un jeu jamais classé a le thème de sa console, sauf si un thème est choisi sur sa fiche', () => {
    const p = placementOf([steam, added, old, chosen, cd('Album')], 'jeu')
    expect(p.get(added.id)?.themeId).toBe('switch')
    expect(p.get(chosen.id)?.themeId).toBe('ps2')
    // PC ne fait pas partie de « Mes consoles » de départ.
    expect(p.get(steam.id)?.themeId).toBe('autres')
    expect(p.has('Album')).toBe(false)
  })
  it('ordre de rangement : un nouveau jeu est avec ceux de sa console', () => {
    const list = [steam, old, added, chosen]
    const p = placementOf(list, 'jeu')
    expect(titles(sortItems(list, 'rangement', (c) => p.get(c.id)?.shelfOrder))).toEqual([
      'Okami',
      'Shin Megami Tensei V',
      'Zelda',
      'Portal 2',
    ])
  })
  it('musique, livres, films, jeux de société : d’après les genres ou le type, « À classer » sans genre', () => {
    const list = [
      cd('Disque', { genres: ['Jazz'] }),
      cd('Livre', { media: 'livre', genres: ['Fantasy'] }),
      cd('Film', { media: 'video', genres: ['Comédie'] }),
      cd('Plateau', { media: 'societe', genres: ['Coopératifs'] }),
      cd('Sans genre', { media: 'video' }),
    ]
    const rules = { ...settings.classification, minCdsPerTheme: 0 }
    settings.classification = rules
    const themeOf = (c: Cd) => placementOf(list, mediaOf(c)).get(c.id)?.themeId
    expect(list.map(themeOf)).toEqual(['jazz', 'sf', 'comedie', 'cooperatif', 'a_classer'])
  })
})

it('jeux vidéo : seules les consoles possédées, les miennes d’abord ; « Auto » efface l’ancien choix de la fiche', async () => {
  const games = [cd('A', { platform: 'pc' }), cd('B', { platform: 'switch' }), cd('C', { platform: 'ps2' }), cd('D')]
  expect(platformsIn(games, ['switch', 'ps1', 'ps2'])).toEqual(['switch', 'ps2', 'pc'])
  await db.cds.add(cd('Okami', { id: 'TEST', media: 'jeu', platform: 'switch', themeOverride: 'ps2' }))
  await setOverride('cd:TEST', true, null, 'jeu')
  expect((await db.cds.get('TEST'))?.themeOverride).toBeUndefined()
  await db.cds.delete('TEST')
})
