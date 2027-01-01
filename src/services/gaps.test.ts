import { describe, expect, it } from 'vitest'
import type { Cd } from '../db/types'
import { collectSeries, gapForItem, numbersOf, seriesKeyOf, unitsOf } from './gaps'

// Manques (mode Brocante, étape 4).

let n = 0
const item = (extra: Partial<Cd>): Cd =>
  ({
    id: `i${++n}`,
    artist: 'Goscinny',
    artistSort: 'Goscinny',
    title: 'T',
    genres: [],
    styles: [],
    format: 'autre',
    discCount: 1,
    thicknessMm: 10,
    coverUrls: [],
    isCompilation: false,
    status: 'identifie',
    confidence: 90,
    confidenceReasons: [],
    source: 'manuel',
    createdAt: 0,
    updatedAt: 0,
    ...extra,
  }) as Cd

describe('manques', () => {
  const all = [
    item({ media: 'livre', series: 'Astérix', volume: 1 }),
    item({ media: 'livre', series: 'Astérix', volume: 2 }),
    item({ media: 'livre', series: 'asterix', volume: 5 }),
    item({ media: 'livre', series: 'Blacksad', volume: 1 }),
    item({ media: 'video', series: 'Friends', boxSet: true, seasons: [1, 2, 3], genres: ['Série TV'], artist: 'David Crane' }),
    item({ media: 'video', series: 'Friends', volume: 6, genres: ['Série TV'], artist: 'David Crane' }),
    item({ media: 'video', series: 'Star Wars', volume: 4, artist: 'George Lucas' }),
    item({ media: 'video', series: 'Star Wars', volume: 5, artist: 'Irvin Kershner' }),
    item({ media: 'cd', series: 'Pas de série en musique', volume: 3 }),
  ]

  it('trous entre 1 et le plus grand numéro ; coffrets de saisons compris ; pas de musique', () => {
    const s = collectSeries(all, {})
    const by = (name: string) => s.find((x) => x.name.toLowerCase() === name.toLowerCase())!
    expect(by('Astérix')).toMatchObject({ owned: [1, 2, 5], missing: [3, 4], media: 'livre' })
    expect(by('Friends')).toMatchObject({ owned: [1, 2, 3, 6], missing: [4, 5] })
    expect(by('Star Wars').missing).toEqual([1, 2, 3])
    expect(by('Blacksad').missing).toEqual([])
    expect(s.some((x) => x.media === 'cd')).toBe(false)
    // Les séries avec le plus de manques d'abord.
    expect(s[0].name).toBe('Star Wars')
  })

  it('nombre total indiqué : les numéros d’après manquent aussi', () => {
    const s = collectSeries(all, { [seriesKeyOf('livre', 'Blacksad')]: 3 })
    expect(s.find((x) => x.name === 'Blacksad')).toMatchObject({ total: 3, missing: [2, 3] })
  })

  it('total trouvé en ligne : suggéré, mais le tien l’emporte', () => {
    const key = seriesKeyOf('livre', 'Blacksad')
    expect(collectSeries(all, {}, { [key]: 3 }).find((x) => x.name === 'Blacksad')).toMatchObject({
      total: 3,
      suggested: true,
      missing: [2, 3],
    })
    const mine = collectSeries(all, { [key]: 2 }, { [key]: 7 }).find((x) => x.name === 'Blacksad')!
    expect(mine).toMatchObject({ total: 2, missing: [2] })
    expect(mine.suggested).toBeUndefined()
  })

  it('en brocante : ce tome complète la série, ou tu l’as déjà', () => {
    expect(gapForItem(all, { series: 'Asterix', volume: 3 }, 'livre')).toMatchObject({ completes: true, numbers: [3] })
    expect(gapForItem(all, { series: 'Astérix', volume: 2 }, 'livre')?.completes).toBe(false)
    expect(gapForItem(all, { series: 'Astérix', volume: 9 }, 'livre')?.completes).toBe(true)
    expect(gapForItem(all, { series: 'Friends', seasons: [4, 5] }, 'video')?.completes).toBe(true)
    // Nom de série un peu différent à la BnF.
    expect(gapForItem(all, { series: "Une aventure d'Astérix", volume: 8 }, 'livre')).toMatchObject({ completes: true, numbers: [8] })
    // Une série dérivée est une autre série, pas un tome qui manque.
    const xiii = [item({ media: 'livre', series: 'XIII', volume: 1 })]
    expect(gapForItem(xiii, { series: 'XIII Mystery', volume: 5 }, 'livre')).toBeUndefined()
    expect(gapForItem(all, { series: 'Inconnue', volume: 1 }, 'livre')).toBeUndefined()
    expect(gapForItem(all, { series: 'Astérix', volume: 3 }, 'video')).toBeUndefined()
  })

  it('mots : tomes, saisons, films', () => {
    const s = collectSeries(all, {})
    expect(unitsOf(s.find((x) => x.name === 'Astérix')!).many).toBe('tomes')
    expect(unitsOf(s.find((x) => x.name === 'Friends')!).many).toBe('saisons')
    expect(unitsOf(s.find((x) => x.name === 'Star Wars')!).one).toBe('film')
    expect(numbersOf({ volume: 2, seasons: [2, 3] })).toEqual([2, 3])
  })
})
