import { describe, expect, it } from 'vitest'
import type { Cd } from '../db/types'
import { alike } from './alike'

const item = (id: string, title: string, o: Partial<Cd> = {}) =>
  ({ id, title, artist: id, media: 'livre', genres: [], ...o }) as unknown as Cd
const ids = (all: Cd[], seed: Cd) => alike(all, seed).map((x) => x.cd.id)

describe('dans la même veine', () => {
  const seed = item('a', 'TEST Brume', { artist: 'Auteur TEST', series: 'TEST Brume', genres: ['Fantasy'] })
  it('même auteur et mêmes genres ; ni les autres tomes de la série, ni deux tomes d’une autre', () => {
    const all = [
      seed,
      item('tome', 'TEST Brume 2', { artist: 'Auteur TEST', series: 'TEST Brume', genres: ['Fantasy'] }),
      item('x1', 'TEST Sel 1', { artist: 'Auteur TEST', series: 'TEST Sel' }),
      item('x2', 'TEST Sel 2', { artist: 'Auteur TEST', series: 'TEST Sel' }),
      item('genre', 'TEST Forêt', { genres: ['Fantasy'] }),
      ...Array.from({ length: 9 }, (_, i) => item(`autre${i}`, `TEST Autre ${i}`, { genres: ['Cuisine'] })),
    ]
    expect(ids(all, seed)).toEqual(['x1', 'genre'])
  })
  it('un autre univers : la même saga seulement, dans les deux sens', () => {
    const film = item('film', 'TEST Brume, le film', { media: 'video', series: 'TEST Brume' })
    const game = item('jeu', 'TEST Brume : la tempête', { media: 'jeu', genres: ['Fantasy'] })
    const other = item('disque', 'TEST Brumes', { media: 'cd', genres: ['Fantasy'] })
    const all = [seed, film, game, other]
    expect(ids(all, seed)).toEqual(['film', 'jeu'])
    expect(ids(all, game)).toEqual(['a', 'film'])
    expect(ids(all, other)).toEqual([])
  })
})
