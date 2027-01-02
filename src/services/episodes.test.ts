import 'fake-indexeddb/auto'
import { afterEach, describe, expect, it } from 'vitest'
import { db } from '../db/database'
import type { Cd } from '../db/types'
import { nextEpisode, seenIn, statusIn, tickEpisodes, toContinue } from './episodes'
import { setPileStatus } from './pile'
import { markEnjoyed } from './tonight'

const tv = (id: string, o: Partial<Cd> = {}) =>
  ({ id, title: 'TEST Halte', series: 'TEST Halte', artist: 'X', media: 'video', genres: ['Série TV'], updatedAt: 1, ...o }) as Cd
const ALL = [1, 2, 3, 4]
const s1 = 'saison-1'
const s2 = 'saison-2'
const get = async (id: string) => (await db.cds.get(id))!

afterEach(async () => {
  await db.cds.bulkDelete(['test-seul', 'test-coffret'])
})

describe('cocher les épisodes', () => {
  it('tous cochés : la saison est vue ; un de moins : en cours ; plus aucun : rien', async () => {
    await db.cds.add(tv('test-seul', { volume: 2 }))
    await tickEpisodes('test-seul', s2, [1], true, ALL)
    expect(await get('test-seul')).toMatchObject({ pileStatus: 'en_cours', episodesSeen: { [s2]: [1] } })
    expect((await get('test-seul')).updatedAt).toBeGreaterThan(1)
    await tickEpisodes('test-seul', s2, [2, 3, 4], true, ALL)
    expect((await get('test-seul')).pileStatus).toBe('fini')
    expect(seenIn(await get('test-seul'), s2, ALL).size).toBe(4)
    await tickEpisodes('test-seul', s2, [3], false, ALL)
    expect(await get('test-seul')).toMatchObject({ pileStatus: 'en_cours', episodesSeen: { [s2]: [1, 2, 4] } })
    await tickEpisodes('test-seul', s2, [1, 2, 4], false, ALL)
    expect((await get('test-seul')).pileStatus).toBeUndefined()
    expect((await get('test-seul')).episodesSeen).toBeUndefined()
  })
  it('dans un coffret : la saison seulement, jamais le coffret', async () => {
    await db.cds.add(tv('test-coffret', { boxSet: true, seasons: [1, 2] }))
    await tickEpisodes('test-coffret', s1, ALL, true, ALL)
    const cd = await get('test-coffret')
    expect([statusIn(cd, s1), statusIn(cd, s2), cd.pileStatus]).toEqual(['fini', undefined, undefined])
  })
  it('« Vu ce soir » ne finit pas une saison commencée, et une saison notée « Vu » à la main montre tout coché', async () => {
    await db.cds.add(tv('test-seul', { volume: 2 }))
    await tickEpisodes('test-seul', s2, [1], true, ALL)
    await markEnjoyed('test-seul')
    expect((await get('test-seul')).pileStatus).toBe('en_cours')
    await setPileStatus('test-seul', 'fini')
    expect(seenIn(await get('test-seul'), s2, ALL).size).toBe(4)
    await setPileStatus('test-seul', undefined)
    expect((await get('test-seul')).episodesSeen).toEqual({ [s2]: [1] })
  })
})

describe('à continuer', () => {
  const told = (...all: Cd[]) => toContinue(all).map((n) => [n.cd.id, n.season.season, n.started])
  it('la saison en cours, sinon la suivante d’une saison vue, même sur une autre fiche', () => {
    const one = tv('a', { title: 'TEST Halte, saison 1', volume: 1, pileStatus: 'fini' })
    const box = tv('b', { boxSet: true, seasons: [2, 3] })
    expect(told(one, box)).toEqual([['b', 2, false]])
    expect(told(one, { ...box, titleStatus: { 'saison-3': 'en_cours' } })).toEqual([['b', 3, true]])
    expect(told(one, { ...box, pileStatus: 'fini' })).toEqual([])
    expect(told({ ...one, pileStatus: undefined }, box)).toEqual([])
  })
  it('jamais un objet prêté ; les séries en cours avant les autres', () => {
    const late = tv('a', { series: 'TEST Autre', volume: 1, pileStatus: 'en_cours' })
    const box = tv('b', { boxSet: true, seasons: [1, 2], titleStatus: { [s1]: 'fini' }, updatedAt: 9 })
    expect(told(box, late)).toEqual([
      ['a', 1, true],
      ['b', 2, false],
    ])
    expect(told({ ...late, loan: { to: 'TEST', at: 0 } })).toEqual([])
  })
  it('l’épisode qui suit le dernier vu, sinon le premier sauté', () => {
    const at = (seen: number[], numbers = ALL) => nextEpisode(tv('a', { episodesSeen: { [s1]: seen } }), s1, numbers)
    expect([at([]), at([1, 2]), at([3]), at([2, 4]), at([1, 2, 3, 4]), at([5], [])]).toEqual([1, 3, 4, 1, undefined, 6])
  })
})
