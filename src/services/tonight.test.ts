import 'fake-indexeddb/auto'
import { afterEach, describe, expect, it } from 'vitest'
import { db } from '../db/database'
import type { Cd } from '../db/types'
import { parseRuntime } from './omdb'
import { sumTrackMinutes } from './musicbrainz'
import { candidates, draw, knownRating, fmtMinutes, markEnjoyed, reasonsFor, undoEnjoyed, weightOf, type TonightFilters } from './tonight'

// « Ce soir ? » : filtres, tirage pondéré, raisons, bouton « Vu ce soir ».

const NOW = Date.UTC(2026, 11, 9)
const DAY = 24 * 3600 * 1000
let n = 0
const item = (extra: Partial<Cd>): Cd =>
  ({
    id: `i${++n}`,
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
/** Hasard reproductible. */
const seq = (...v: number[]) => {
  let i = 0
  return () => v[i++ % v.length]
}

afterEach(async () => {
  await db.cds.clear()
})

describe('filtres', () => {
  it('écarte les objets prêtés, filtre par univers et par genre', () => {
    const all = [
      item({ media: 'video', genres: ['Drame'] }),
      item({ media: 'video', genres: ['Comédie'] }),
      item({ media: 'video', genres: ['Drame'], loan: { to: 'Léa', at: 0 } }),
      item({ genres: ['Drame'] }),
    ]
    expect(candidates(all, ANY).items).toHaveLength(3)
    expect(candidates(all, { ...ANY, media: 'video', genre: 'drame' }).items.map((c) => c.id)).toEqual([all[0].id])
  })
  it('temps disponible : durée de l’univers ; durée inconnue écartée et comptée ; jeux jamais écartés', () => {
    const all = [
      item({ media: 'video', durationMin: 95 }),
      item({ media: 'video', durationMin: 150 }),
      item({ media: 'video' }),
      item({ media: 'livre', pages: 120 }),
      item({ durationMin: 55 }),
      item({ media: 'jeu' }),
    ]
    const court = candidates(all, { ...ANY, time: 'court' })
    expect(court.items.map((c) => c.id)).toEqual([all[0].id, all[3].id, all[5].id])
    expect(court.unknownLength).toBe(1)
    expect(candidates(all, { ...ANY, time: 'moyen' }).items).toContain(all[4])
  })
  it('envie : jamais vu / déjà aimé', () => {
    const all = [
      item({ media: 'video' }),
      item({ media: 'video', enjoyedAt: [NOW - DAY] }),
      item({ media: 'video', rating: 85, enjoyedAt: [NOW - DAY] }),
      item({ media: 'jeu', playStatus: 'termine' }),
    ]
    expect(candidates(all, { ...ANY, mood: 'new' }).items).toEqual([all[0]])
    expect(candidates(all, { ...ANY, mood: 'loved' }).items).toEqual([all[2]])
  })
})

describe('tirage', () => {
  it('pondéré : bien noté et oublié pèse plus que mal noté et vu la semaine dernière', () => {
    const good = item({ rating: 90, enjoyedAt: [NOW - 800 * DAY] })
    const seen = item({ rating: 40, enjoyedAt: [NOW - 3 * DAY] })
    expect(weightOf(good, NOW)).toBeGreaterThan(50 * weightOf(seen, NOW))
  })
  it('« Peu importe » : un univers différent par suggestion tant que possible', () => {
    const all = [...Array.from({ length: 50 }, () => item({})), item({ media: 'livre' }), item({ media: 'jeu' })]
    const d = draw(all, new Set(), 3, seq(0.1, 0.5, 0.9, 0.3), NOW)
    expect(new Set(d.picks.map((c) => c.media ?? 'cd')).size).toBe(3)
  })
  it('moins de 3 objets : autant de suggestions que d’objets ; tout vu : on recommence', () => {
    const all = [item({}), item({})]
    const first = draw(all, new Set(), 3, Math.random, NOW)
    expect(first.picks).toHaveLength(2)
    expect(first.restarted).toBe(false)
    const again = draw(all, new Set(all.map((c) => c.id)), 3, Math.random, NOW)
    expect(again.restarted).toBe(true)
    expect(again.picks).toHaveLength(2)
  })
  it('ne reprend pas ce qui vient d’être montré', () => {
    const all = [item({}), item({}), item({}), item({})]
    const d = draw(all, new Set([all[0].id, all[1].id]), 3, Math.random, NOW)
    expect(d.picks.map((c) => c.id).sort()).toEqual([all[2].id, all[3].id].sort())
  })
})

describe('raisons et durées', () => {
  it('raisons lisibles', () => {
    // Espaces insécables de la typographie française ramenées à des espaces ordinaires.
    const r = reasonsFor(item({ media: 'video', rating: 88, durationMin: 112, enjoyedAt: [NOW - 800 * DAY] }), NOW).map((x) =>
      x.replace(/\u00a0/g, ' '),
    )
    expect(r).toEqual(['Ta note : 88/100', 'Dernière fois il y a 2 ans', '1 h 52'])
    expect(reasonsFor(item({ media: 'livre', pages: 180 }), NOW)).toEqual(['Jamais lu ici', '180 pages'])
  })
  it('formats de durée', () => {
    expect(fmtMinutes(45)).toBe('45 min')
    expect(fmtMinutes(120)).toBe('2 h')
    expect(fmtMinutes(125)).toBe('2 h 05')
    expect(parseRuntime('136 min')).toBe(136)
    expect(parseRuntime('N/A')).toBeUndefined()
    expect(sumTrackMinutes([{ tracks: [{ length: 200_000 }, { length: 250_000 }] }, { tracks: [{ length: null }] }])).toBe(8)
    expect(sumTrackMinutes([{ tracks: [{ length: null }] }])).toBeUndefined()
  })
})

describe('« Vu ce soir »', () => {
  it('note la date, annule la dernière ; un jeu jamais commencé passe « en cours »', async () => {
    const g = item({ media: 'jeu', playStatus: 'jamais' })
    await db.cds.add(g)
    await markEnjoyed(g.id, NOW)
    let saved = await db.cds.get(g.id)
    expect(saved?.enjoyedAt).toEqual([NOW])
    expect(saved?.playStatus).toBe('en_cours')
    await undoEnjoyed(g.id, NOW + 1)
    saved = await db.cds.get(g.id)
    expect(saved?.enjoyedAt).toBeUndefined()
    // Un 2e appui remet aussi « Où j'en suis ».
    expect(saved?.playStatus).toBe('jamais')
    // Sauf si tu l'as changé entre-temps.
    await markEnjoyed(g.id, NOW)
    await db.cds.update(g.id, { playStatus: 'termine' })
    await undoEnjoyed(g.id, NOW + 1)
    expect((await db.cds.get(g.id))?.playStatus).toBe('termine')
  })
})

describe('filtre de note', () => {
  it('ma note, sinon la moyenne des avis ; sans aucune note : écarté et compté', () => {
    const mine = item({ rating: 85, scores: { metacritic: 40 } })
    const critics = item({ scores: { metacritic: 70, imdb: 8 } })
    const low = item({ rating: 55 })
    const none = item({})
    const r = candidates([mine, critics, low, none], { ...ANY, minRating: 70 })
    expect(r.items).toEqual([mine, critics])
    expect(r.unrated).toBe(1)
    expect(candidates([mine, critics, low, none], { ...ANY, minRating: 80 }).items).toEqual([mine])
    expect(knownRating(critics)).toBe(75)
    expect(candidates([none], ANY).items).toEqual([none])
  })
})
