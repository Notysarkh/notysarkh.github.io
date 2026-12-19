import 'fake-indexeddb/auto'
import { afterEach, describe, expect, it } from 'vitest'
import { db } from '../db/database'
import type { Cd } from '../db/types'
import { inPile, pileCell, pileLabel, pileOf, pileStatusesFor, setPileStatus } from './pile'
import { candidates, markEnjoyed, weightOf, type TonightFilters } from './tonight'

// « Ma pile » (lot E) : où j'en suis des livres et des films, et son lien avec « Lu / Vu ce soir » et « Ce soir ? ».

let n = 0
const item = (extra: Partial<Cd>): Cd =>
  ({
    id: `p${++n}`,
    artist: 'X',
    artistSort: 'X',
    title: `T${n}`,
    genres: [],
    styles: [],
    format: 'autre',
    discCount: 1,
    thicknessMm: 10,
    coverUrls: [],
    isCompilation: false,
    status: 'identifie',
    confidence: 95,
    confidenceReasons: [],
    source: 'manuel',
    createdAt: 0,
    updatedAt: 0,
    ...extra,
  }) as Cd

const created: string[] = []
afterEach(async () => {
  await db.cds.bulkDelete(created.splice(0))
})
async function add(cd: Cd): Promise<Cd> {
  created.push(cd.id)
  await db.cds.add(cd)
  return cd
}

describe('choix et libellés', () => {
  it('trois choix pour un livre, deux pour un film, aucun ailleurs', () => {
    expect(pileStatusesFor('livre')).toEqual(['a_faire', 'en_cours', 'fini'])
    expect(pileStatusesFor('video')).toEqual(['a_faire', 'fini'])
    expect(pileStatusesFor('cd')).toEqual([])
    expect(pileLabel('livre', 'a_faire')).toBe('À lire')
    expect(pileLabel('video', 'a_faire')).toBe('À voir')
    expect(pileLabel('video', 'fini')).toBe('Vu')
  })

  it('rien de noté : hors de la pile ; déjà lu une fois : compte comme lu', () => {
    expect(pileOf(item({ media: 'livre' }))).toBeUndefined()
    expect(pileOf(item({ media: 'livre', enjoyedPast: ['2015'] }))).toBe('fini')
    expect(pileOf(item({ media: 'livre', pileStatus: 'a_faire', enjoyedAt: [1] }))).toBe('a_faire')
    expect(pileOf(item({ media: 'cd', enjoyedAt: [1] }))).toBeUndefined()
    expect(inPile(item({ media: 'video', pileStatus: 'a_faire' }))).toBe(true)
    expect(inPile(item({ media: 'video', pileStatus: 'fini' }))).toBe(false)
  })
})

describe('la pile', () => {
  it('« Lu ce soir » sort le livre de la pile ; un livre hors pile reste sans choix noté', async () => {
    const inside = await add(item({ media: 'livre', pileStatus: 'en_cours' }))
    const outside = await add(item({ media: 'livre' }))
    await markEnjoyed(inside.id, 100)
    await markEnjoyed(outside.id, 100)
    expect((await db.cds.get(inside.id))?.pileStatus).toBe('fini')
    expect((await db.cds.get(outside.id))?.pileStatus).toBeUndefined()
  })

  it('noter où j’en suis met la date de modification à jour (synchro du foyer)', async () => {
    const cd = await add(item({ media: 'video' }))
    await setPileStatus(cd.id, 'a_faire', 42)
    let saved = await db.cds.get(cd.id)
    expect(saved?.pileStatus).toBe('a_faire')
    expect(saved?.updatedAt).toBe(42)
    await setPileStatus(cd.id, undefined, 43)
    saved = await db.cds.get(cd.id)
    expect(saved?.pileStatus).toBeUndefined()
  })
})

describe('« Ce soir ? » : envie « Dans ma pile »', () => {
  const F: TonightFilters = { media: 'any', genre: '', time: 'any', mood: 'pile', minRating: 0 }
  it('ne propose que la pile, et plus souvent un livre commencé', () => {
    const todo = item({ media: 'livre', pileStatus: 'a_faire' })
    const doing = item({ media: 'livre', pileStatus: 'en_cours' })
    const done = item({ media: 'livre', pileStatus: 'fini' })
    const none = item({ media: 'video' })
    expect(candidates([todo, doing, done, none], F).items).toEqual([todo, doing])
    expect(weightOf(doing)).toBeGreaterThan(weightOf(todo) * 2)
  })
})

describe('tableur', () => {
  it('lit les libellés en français ou en anglais', () => {
    expect(pileCell('À lire')).toBe('a_faire')
    expect(pileCell('to watch')).toBe('a_faire')
    expect(pileCell('En cours')).toBe('en_cours')
    expect(pileCell('Vu')).toBe('fini')
    expect(pileCell('Watched')).toBe('fini')
    expect(pileCell('peut-être')).toBeUndefined()
  })
})
