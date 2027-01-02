import { describe, expect, it } from 'vitest'
import type { Cd } from '../db/types'
import type { JellyfinItem } from './jellyfin'
import { compareWithJellyfin } from './jellyfinCompare'

const cd = (id: string, o: Partial<Cd> = {}) => ({ id, title: 'TEST Film', artist: 'Artiste TEST', media: 'video', genres: [], ...o }) as Cd
const film = (Id: string, Name: string, ProductionYear?: number, o: Partial<JellyfinItem> = {}): JellyfinItem => ({
  Id,
  Name,
  ProductionYear,
  Type: 'Movie',
  ...o,
})
const season = (SeriesId: string, IndexNumber: number, LocationType = 'FileSystem'): JellyfinItem => ({
  Id: `${SeriesId}-${IndexNumber}`,
  Type: 'Season',
  SeriesId,
  IndexNumber,
  LocationType,
})
/** Ce que dit la comparaison, en identifiants. */
function told(...args: Parameters<typeof compareWithJellyfin>) {
  const c = compareWithJellyfin(...args)
  return {
    both: c.both.map((x) => x.id),
    doubt: c.doubt.map((x) => [x.cd.id, ...x.candidates.map((i) => i.Id)]),
    mine: c.mineOnly.map((x) => [x.cd.id, ...(x.part ? [x.part.found, x.part.total] : [])]),
    server: c.serverOnly.map((x) => [x.item.Id, ...(x.seasons ?? [])]),
  }
}

describe('comparer ma collection et Jellyfin', () => {
  it('range chaque film d’un côté, de l’autre ou des deux', () => {
    const cds = [cd('a', { title: 'TEST Bleu', year: 2001 }), cd('b', { title: 'TEST Vert', year: 2001 })]
    const items = [film('1', 'TEST Bleu', 2001), film('2', 'TEST Rouge', 2001), film('3', 'TEST Collection', 0, { Type: 'BoxSet' })]
    expect(told(cds, items)).toEqual({ both: ['a'], doubt: [], mine: [['b']], server: [['2']] })
  })
  it('même titre, autre année : une question, et le film reste proposé tant qu’on n’a pas répondu', () => {
    const items = [film('1', 'TEST Film', 2015)]
    expect(told([cd('a', { year: 2010 })], items)).toEqual({ both: [], doubt: [['a', '1']], mine: [], server: [['1']] })
    expect(told([cd('a', { year: 2010 })], items, [], { a: '1' }).server).toEqual([])
    // Marquée : elle a répondu.
    expect(told([cd('a', { year: 2010, digital: { stores: ['Jellyfin'] } })], items)).toMatchObject({ both: ['a'], doubt: [], server: [] })
  })
  it('plus de question quand ce film est déjà une autre de mes fiches', () => {
    const cds = [cd('a', { year: 2010 }), cd('b', { year: 2015 })]
    expect(told(cds, [film('1', 'TEST Film', 2015)])).toEqual({ both: ['b'], doubt: [], mine: [['a']], server: [] })
  })
  it('un numéro TMDB différent : un autre film, sans question', () => {
    const items = [film('1', 'TEST Film', 2015, { ProviderIds: { Tmdb: '2' } })]
    expect(told([cd('a', { year: 2010, tmdbId: 'movie:1' })], items)).toMatchObject({ doubt: [], mine: [['a']], server: [['1']] })
  })
  it('deux versions du même film : les deux sont les miennes ; deux films du même nom : une question', () => {
    expect(told([cd('a', { year: 2001 })], [film('1', 'TEST Film', 2001), film('2', 'TEST Film', 2001)])).toMatchObject({
      both: ['a'],
      server: [],
    })
    expect(told([cd('a')], [film('1', 'TEST Film', 1984), film('2', 'TEST Film', 2021)]).doubt).toEqual([['a', '1', '2']])
  })
  it('coffret de films : complet, en partie, ou collection à confirmer', () => {
    const box = cd('a', { title: 'TEST Saga, la trilogie', boxSet: true, contents: ['TEST Un', 'TEST Deux', 'TEST Trois'] })
    const all = [film('1', 'TEST Un'), film('2', 'TEST Deux'), film('3', 'TEST Trois')]
    expect(told([box], all)).toEqual({ both: ['a'], doubt: [], mine: [], server: [] })
    expect(told([box], [all[0]])).toMatchObject({ both: [], mine: [['a', 1, 3]], server: [] })
    const set = film('c', 'TEST Saga', 0, { Type: 'BoxSet' })
    expect(told([cd('b', { title: 'TEST Saga, la trilogie', boxSet: true })], [set]).doubt).toEqual([['b', 'c']])
  })
  it('série : seules les saisons que je n’ai pas sont proposées', () => {
    const items = [film('s', 'TEST Série', 2010, { Type: 'Series' })]
    const seasons = [season('s', 0), season('s', 1), season('s', 2), season('s', 3, 'Virtual')]
    const mine = (n: number[]) => cd('a', { title: 'TEST Série', series: 'TEST Série', seasons: n })
    expect(told([], items, seasons).server).toEqual([['s', 1, 2]])
    expect(told([mine([1])], items, seasons)).toMatchObject({ both: ['a'], server: [['s', 2]] })
    expect(told([mine([1, 2])], items, seasons)).toMatchObject({ both: ['a'], server: [] })
    // Saison annoncée, sans fichier : elle n'est pas chez moi.
    expect(told([mine([2, 3])], items, seasons)).toMatchObject({ both: [], mine: [['a', 1, 2]], server: [['s', 1]] })
    expect(told([mine([3])], items, seasons)).toMatchObject({ both: [], mine: [['a']], server: [['s', 1, 2]] })
  })
  it('musique : même artiste, sinon une question', () => {
    const album = (o: Partial<JellyfinItem>) => film('1', 'TEST Album', 1999, { Type: 'MusicAlbum', ...o })
    const disc = cd('a', { title: 'TEST Album', artist: 'Les Testeurs', media: undefined })
    expect(told([disc], [album({ AlbumArtist: 'Les testeurs' })]).both).toEqual(['a'])
    expect(told([disc], [album({ AlbumArtist: 'Testeurs' })]).doubt).toEqual([['a', '1']])
    expect(told([disc], [album({ AlbumArtist: 'Quelqu’un d’autre' })])).toMatchObject({ doubt: [], mine: [['a']], server: [['1']] })
  })
  it('retrouve une fiche par son numéro, sa série ou la fin d’un titre, parmi toutes les autres', () => {
    const others = Array.from({ length: 50 }, (_, i) => film(`x${i}`, `TEST Autre ${i}`, 2000))
    const items = [
      ...others,
      film('1', 'Nom anglais', 2001, { ProviderIds: { Imdb: 'tt1' } }),
      film('2', 'TEST Saga : le retour', 2003),
      film('3', 'TEST Série', 2010, { Type: 'Series' }),
    ]
    const cds = [
      cd('a', { title: 'TEST Bleu', imdbId: 'tt1' }),
      cd('b', { title: 'Le retour', series: 'TEST Saga', year: 2003 }),
      cd('c', { title: 'TEST Série, saison 2' }),
    ]
    expect(told(cds, items).both).toEqual(['a', 'b', 'c'])
  })
})
