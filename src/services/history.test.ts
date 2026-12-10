import 'fake-indexeddb/auto'
import { afterEach, describe, expect, it } from 'vitest'
import { db } from '../db/database'
import type { Cd } from '../db/types'
import { addPastEnjoyment, enjoymentsOf, historyByYear, parsePast, removeEnjoyment, whenLabel } from './history'
import { affinities, candidates, favorites, lastEnjoyed, loved, neverEnjoyed, reasonsFor, type TonightFilters } from './tonight'

// Historique (fois exactes et fois passées) et envie « dans la veine de mes coups de cœur ».

const NOW = new Date(2026, 11, 10, 20).getTime()
const DAY = 24 * 3600 * 1000
let n = 0
const item = (extra: Partial<Cd>): Cd =>
  ({
    id: `h${++n}`,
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
const ANY: TonightFilters = { media: 'any', genre: '', time: 'any', mood: 'any', minRating: 0 }

afterEach(async () => {
  await db.cds.clear()
})

describe('fois passées', () => {
  it('lit « 2015 » et « 2021-03 », refuse le reste', () => {
    expect(parsePast('2015')).toEqual({ year: 2015, month: undefined })
    expect(parsePast('2021-03')).toEqual({ year: 2021, month: 3 })
    expect(parsePast('2021-13')).toBeUndefined()
    expect(parsePast('hier')).toBeUndefined()
  })

  it('mêle dates exactes et fois passées, de la plus ancienne à la plus récente', () => {
    const cd = item({ media: 'livre', enjoyedAt: [NOW - DAY], enjoyedPast: ['2021-03', '2015'] })
    const list = enjoymentsOf(cd, NOW)
    expect(list.map((e) => e.year)).toEqual([2015, 2021, 2026])
    expect(list.map((e) => e.kind)).toEqual(['past', 'past', 'exact'])
    expect(whenLabel(list[0])).toBe('en 2015')
    expect(whenLabel(list[1])).toBe('en mars 2021')
    expect(lastEnjoyed(cd, NOW)).toBe(NOW - DAY)
  })

  it('l’année en cours ne tombe jamais dans le futur', () => {
    const early = new Date(2026, 0, 5).getTime()
    expect(enjoymentsOf(item({ enjoyedPast: ['2026'] }), early)[0].at).toBe(early)
  })

  it('une fois passée suffit pour « déjà vu » et compte pour « déjà aimé »', () => {
    expect(neverEnjoyed(item({ media: 'livre', enjoyedPast: ['2015'] }))).toBe(false)
    expect(loved(item({ enjoyedAt: [NOW], enjoyedPast: ['2015'] }))).toBe(true)
    expect(candidates([item({ media: 'video', enjoyedPast: ['2010'] })], { ...ANY, mood: 'new' }).items).toHaveLength(0)
  })

  it('raison « Dernière fois en 2015 »', () => {
    expect(reasonsFor(item({ media: 'livre', enjoyedPast: ['2015'] }), NOW)).toContain('Dernière fois en 2015')
  })

  it('ajoute, puis efface une seule fois (même valeur deux fois)', async () => {
    const cd = item({ media: 'jeu', playStatus: 'jamais' })
    await db.cds.add(cd)
    await addPastEnjoyment(cd.id, 2015)
    await addPastEnjoyment(cd.id, 2015)
    await addPastEnjoyment(cd.id, 2021, 3)
    let saved = (await db.cds.get(cd.id))!
    expect(saved.enjoyedPast).toEqual(['2015', '2015', '2021-03'])
    expect(saved.playStatus).toBe('en_cours')
    await removeEnjoyment(cd.id, enjoymentsOf(saved, NOW)[0])
    saved = (await db.cds.get(cd.id))!
    expect(saved.enjoyedPast).toEqual(['2015', '2021-03'])
    await removeEnjoyment(cd.id, enjoymentsOf(saved, NOW)[0])
    await removeEnjoyment(cd.id, enjoymentsOf((await db.cds.get(cd.id))!, NOW)[0])
    expect((await db.cds.get(cd.id))!.enjoyedPast).toBeUndefined()
  })

  it('efface une date exacte', async () => {
    const cd = item({ enjoyedAt: [NOW - 2 * DAY, NOW - DAY] })
    await db.cds.add(cd)
    await removeEnjoyment(cd.id, enjoymentsOf(cd, NOW)[0])
    expect((await db.cds.get(cd.id))!.enjoyedAt).toEqual([NOW - DAY])
  })
})

describe('Mon historique', () => {
  it('par année, la plus récente d’abord ; l’année seule en fin d’année ; filtre par univers', () => {
    const a = item({ media: 'livre', title: 'Dune', enjoyedPast: ['2015'] })
    const b = item({ media: 'livre', title: 'Fondation', enjoyedPast: ['2015-06'] })
    const c = item({ media: 'video', title: 'Alien', enjoyedAt: [NOW], enjoyedPast: ['2015-02'] })
    const years = historyByYear([a, b, c], 'any', NOW)
    expect(years.map((y) => y.year)).toEqual([2026, 2015])
    expect(years[1].entries.map((x) => x.cd.title)).toEqual(['Fondation', 'Alien', 'Dune'])
    expect(years[1].byMedia.get('livre')).toBe(2)
    expect(historyByYear([a, b, c], 'video', NOW).map((y) => y.year)).toEqual([2026, 2015])
    expect(historyByYear([a, b], 'video', NOW)).toEqual([])
  })
})

describe('dans la veine de mes coups de cœur', () => {
  it('coups de cœur : déjà vus et aimés, le plus récent d’abord ; pas ceux que j’ai mal notés', () => {
    const old = item({ rating: 80, enjoyedPast: ['2015'] })
    const recent = item({ rating: 90, enjoyedAt: [NOW - DAY] })
    const disliked = item({ rating: 40, enjoyedAt: [NOW], scores: { metacritic: 90 } })
    const unseen = item({ rating: 95 })
    expect(favorites([old, recent, disliked, unseen]).map((c) => c.id)).toEqual([recent.id, old.id])
  })

  it('même auteur ou même série avant un genre ; un genre très répandu ne suffit pas', () => {
    const dune = item({ media: 'livre', artist: 'Frank Herbert', genres: ['Science-fiction', 'Roman'], rating: 90, enjoyedPast: ['2015'] })
    const sameAuthor = item({ media: 'livre', artist: 'Frank Herbert', genres: ['Roman'] })
    const sameRareGenre = item({ media: 'video', artist: 'Ridley Scott', genres: ['Science-fiction'] })
    const commonGenre = item({ media: 'livre', artist: 'Zola', genres: ['Roman'] })
    const filler = Array.from({ length: 12 }, () => item({ media: 'livre', artist: 'Y', genres: ['Roman'] }))
    const all = [dune, sameAuthor, sameRareGenre, commonGenre, ...filler]
    const aff = affinities(all, favorites(all))
    expect(aff.get(sameAuthor.id)?.why).toBe('creator')
    expect(aff.get(sameRareGenre.id)).toMatchObject({ why: 'genre', genre: 'Science-fiction' })
    expect(aff.has(commonGenre.id)).toBe(false)
    expect(aff.has(dune.id)).toBe(false)
    const found = candidates(all, { ...ANY, mood: 'similar' })
    expect(found.items.map((c) => c.id).sort()).toEqual([sameAuthor.id, sameRareGenre.id].sort())
    expect(found.noFavorites).toBe(false)
  })

  it('sans coup de cœur : rien, et on le dit', () => {
    const found = candidates([item({ genres: ['Rock'] })], { ...ANY, mood: 'similar' })
    expect(found.items).toHaveLength(0)
    expect(found.noFavorites).toBe(true)
  })

  it('compilations : « Various » n’est pas un artiste commun', () => {
    const fav = item({ artist: 'Various', isCompilation: true, rating: 90, enjoyedAt: [NOW] })
    const other = item({ artist: 'Various', isCompilation: true })
    expect(affinities([fav, other], [fav]).has(other.id)).toBe(false)
  })
})
