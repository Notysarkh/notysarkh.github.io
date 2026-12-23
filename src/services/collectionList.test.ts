import { describe, expect, it } from 'vitest'
import type { Cd } from '../db/types'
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
