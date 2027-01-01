import { describe, expect, it } from 'vitest'
import { parseSru } from '../services/books'
import { filmDraftFromBnf, isSeries, seasonsOf } from '../services/films'
import { toShow } from '../services/tmdb'
import { seasonContent, seasonsLabel, seasonsText } from './seasons'
// Vraie notice BnF (enregistrée le 17/11/2026) : « Sissi : l'intégrale des saisons 1 à 3 », 6 BD vidéo.
import sissi from '../services/fixtures/bnf-coffret-3545020090053.xml?raw'

describe('coffrets de séries', () => {
  it('écrit les saisons en suites', () => {
    expect(seasonsText([1, 2, 3, 5])).toBe('1 à 3, 5')
    expect(seasonsText([2, 1])).toBe('1, 2')
    expect(seasonsLabel([4])).toBe('saison 4')
    expect(seasonsLabel([1, 2, 3])).toBe('saisons 1 à 3')
    expect(seasonContent('Friends', 3)).toBe('Friends — saison 3')
  })

  it('lit les saisons dans le titre', () => {
    expect(seasonsOf("l'intégrale des saisons 1 à 3").seasons).toEqual([1, 2, 3])
    expect(seasonsOf('intégrale saisons 1 et 2').seasons).toEqual([1, 2])
    expect(seasonsOf('Shetland Intégrale saisons 1 à 4').seasons).toEqual([1, 2, 3, 4])
    expect(seasonsOf("l'intégrale de la série").seasons).toBeUndefined()
  })

  it('BnF : un coffret de série avec ses saisons, rangé à la place de sa première saison', () => {
    const d = filmDraftFromBnf(parseSru(sissi).records[0], '3545020090053')
    expect(d.boxSet).toBe(true)
    expect(d.seasons).toEqual([1, 2, 3])
    expect(d.volume).toBe(1)
    expect(d.series).toBe('Sissi')
    expect(d.contents).toEqual(['Sissi — saison 1', 'Sissi — saison 2', 'Sissi — saison 3'])
  })

  it('TMDB : une série et ses saisons, dans l’ordre', () => {
    const s = toShow({
      id: 1668,
      name: 'Friends',
      first_air_date: '1994-09-22',
      created_by: [{ name: 'David Crane' }],
      genres: [{ name: 'Comédie' }],
      seasons: [
        { season_number: 2, name: 'Saison 2', air_date: '1995-09-21', episode_count: 24 },
        { season_number: 0, name: 'Épisodes spéciaux', air_date: null },
        { season_number: 1, name: 'Saison 1', air_date: '1994-09-22', episode_count: 24 },
      ],
    })
    expect(s.seasons.map((x) => x.number)).toEqual([0, 1, 2])
    expect(s).toMatchObject({ year: 1994, creator: 'David Crane', genres: ['Comédie'] })
  })
})

// Libellés relevés dans le catalogue de la BnF le 01/01/2027 (Game of Thrones, Buffy, Kaamelott, Kill Bill…).
describe('BnF : la saison, selon les façons de l’écrire', () => {
  const draft = (a: string, sub: Record<string, string[]>, genre = 'séries télévisées', discs = 5) =>
    filmDraftFromBnf({
      fields: [
        { tag: '200', sub: { a: [a], ...sub } },
        { tag: '215', sub: { a: [`${discs} DVD vidéo`] } },
        { tag: '608', sub: { a: [genre === 'film' ? 'film policier' : 'série'] } },
      ],
    })
  it.each([
    ['Game of thrones', { h: ["L'intégrale de la sixième saison"] }, 6],
    ['Game of thrones', { h: ["L'intégrale de la seconde saison"] }, 2],
    ['Desperate housewives', { h: ["L'intégrale de la 8ème et dernière saison"] }, 8],
    ['Buffy contre les vampires', { i: ['Intégrale saison 7'] }, 7],
    ['Buffy contre les vampires', { e: ['saison 2', 'épisodes 1-11'] }, 2],
    ['Dexter', { h: ['Saison 5'] }, 5],
  ])('%s %j : une saison, pas un coffret', (a, sub, n) => {
    const d = draft(a, sub as Record<string, string[]>)
    expect(d).toMatchObject({ title: `${a}, saison ${n}`, series: a, volume: n })
    expect(d.boxSet).toBeUndefined()
  })
  it('Kaamelott, Livre II : chiffres romains', () => {
    expect(draft('Kaamelott', { h: ['Livre II'] })).toMatchObject({ series: 'Kaamelott', volume: 2 })
  })
  it('plusieurs saisons : un coffret, et non la saison 1', () => {
    const d = draft('Game of thrones', { h: ["L'intégrale des saisons 1 à 4"] }, undefined, 20)
    expect(d).toMatchObject({ boxSet: true, seasons: [1, 2, 3, 4], volume: 1, title: "Game of thrones : L'intégrale des saisons 1 à 4" })
    expect(draft('Game of thrones', { h: ["L'intégrale des saisons 1 & 2"] }).seasons).toEqual([1, 2])
    expect(seasonsOf('saisons 1 et 3').seasons).toEqual([1, 3])
  })
  it('un film en deux volumes n’est pas une saison', () => {
    const d = draft('Kill Bill', { h: ['Volume II'] }, 'film', 1)
    expect(d).toMatchObject({ title: 'Kill Bill, volume II', series: 'Kill Bill', volume: 2 })
    expect(isSeries(d)).toBe(false)
  })
})
