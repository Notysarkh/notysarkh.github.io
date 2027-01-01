import 'fake-indexeddb/auto'
import { describe, expect, it } from 'vitest'
import type { Cd } from '../db/types'
import { settings } from './settings'
import {
  activeWishes,
  addWish,
  addWishes,
  matchWish,
  mergeWishlists,
  ownedForWish,
  removeWish,
  starWish,
  wishFromDraft,
  type Wish,
} from './wishlist'

// Liste d'envies (mode Brocante, étape 3).

const wish = (extra: Partial<Wish>): Wish => ({ id: 'w', media: 'cd', title: 'Abbey Road', addedAt: 0, updatedAt: 0, ...extra })

describe('liste d’envies', () => {
  it('correspondance : même album, même œuvre (titre + artiste), jeu sur la console voulue', () => {
    const list = [
      wish({ id: 'a', title: 'Abbey Road', creator: 'The Beatles' }),
      wish({ id: 'o', media: 'jeu', title: 'Okami', platform: 'ps2' }),
      wish({ id: 'r', title: 'Revolver', mbReleaseGroupId: 'rg-rev' }),
    ]
    expect(matchWish({ title: 'Abbey Road (Remastered)', artist: 'Beatles' }, list)?.id).toBe('a')
    expect(matchWish({ title: 'Abbey Road', artist: 'Tribute Band' }, list)).toBeUndefined()
    expect(matchWish({ media: 'jeu', title: 'Ōkami', artist: 'Capcom', platform: 'ps2' }, list)?.id).toBe('o')
    // Okami HD sur Switch : pas la console voulue.
    expect(matchWish({ media: 'jeu', title: 'Okami HD', artist: 'Capcom', platform: 'switch' }, list)).toBeUndefined()
    expect(matchWish({ title: 'Revolver (Deluxe)', artist: 'X', mbReleaseGroupId: 'rg-rev' }, list)?.id).toBe('r')
    // Une envie retirée ne compte plus.
    expect(matchWish({ title: 'Abbey Road', artist: 'The Beatles' }, [wish({ creator: 'The Beatles', removedAt: 1 })])).toBeUndefined()
  })

  it('une édition retenue pour l’achat ne restreint pas l’envie : une autre édition est reconnue aussi', () => {
    const list = [wish({ id: 'd', media: 'livre', title: 'Dune', creator: 'Frank Herbert', barcode: '9782266320481' })]
    const dune = { media: 'livre' as const, title: 'Dune', artist: 'Frank Herbert' }
    expect(matchWish({ ...dune, barcode: '9782221252055' }, list)?.id).toBe('d')
    // Même code, titre écrit autrement.
    expect(matchWish({ ...dune, title: 'Cycle de Dune 1', barcode: '9782266320481' }, list)?.id).toBe('d')
    expect(matchWish({ ...dune, title: 'Le Messie de Dune', barcode: '9782266320500' }, list)).toBeUndefined()
  })

  it('un tome ou une saison choisi dans Mes manques : reconnu par sa série et son numéro, même sous son vrai titre', async () => {
    const list = [
      wish({ id: 't2', media: 'livre', title: 'XIII, tome 2', series: 'XIII', volume: 2, creator: 'Van Hamme' }),
      wish({ id: 's3', media: 'video', title: 'Friends, saison 3', series: 'Friends', volume: 3 }),
    ]
    const indien = { media: 'livre' as const, title: 'Là où va l’Indien', artist: 'Vance', series: 'XIII' }
    expect(matchWish({ ...indien, volume: 2 }, list)?.id).toBe('t2')
    expect(matchWish({ ...indien, volume: 3 }, list)).toBeUndefined()
    expect(matchWish({ ...indien, series: 'XIII Mystery', volume: 2 }, list)).toBeUndefined()
    // Un coffret qui contient la saison voulue.
    expect(matchWish({ media: 'video', title: 'Friends, coffret', artist: '', series: 'Friends', seasons: [3, 4] }, list)?.id).toBe('s3')
    // Deux tomes de la même série : deux envies.
    settings.wishlist = []
    await addWish({ media: 'livre', title: 'XIII, tome 2', series: 'XIII', volume: 2 })
    await addWish({ media: 'livre', title: 'XIII, tome 3', series: 'XIII', volume: 3 })
    expect(activeWishes()).toHaveLength(2)
    settings.wishlist = []
  })

  it('fusion à l’import : chaque envie garde sa version la plus récente (une envie retirée ne revient pas)', () => {
    const local = [wish({ id: 'x', removedAt: 5, updatedAt: 5 }), wish({ id: 'y', updatedAt: 1, maxPrice: 3 })]
    const incoming = [wish({ id: 'x', updatedAt: 2 }), wish({ id: 'y', updatedAt: 4, maxPrice: 8 }), wish({ id: 'z', updatedAt: 1 })]
    const merged = mergeWishlists(local, incoming)
    expect(merged.find((w) => w.id === 'x')?.removedAt).toBe(5)
    expect(merged.find((w) => w.id === 'y')?.maxPrice).toBe(8)
    expect(
      activeWishes(merged)
        .map((w) => w.id)
        .sort(),
    ).toEqual(['y', 'z'])
  })

  it('ajout, doublon fusionné, retrait « trouvée »', async () => {
    settings.wishlist = []
    const a = await addWish({ media: 'livre', title: 'Le Horla', creator: 'Maupassant', maxPrice: 2 }, 10)
    const again = await addWish({ media: 'livre', title: 'le horla', creator: 'Guy de Maupassant', maxPrice: 3 }, 20)
    expect(again.id).toBe(a.id)
    expect(activeWishes()).toHaveLength(1)
    expect(activeWishes()[0].maxPrice).toBe(3)
    await removeWish(a.id, true, 30)
    expect(activeWishes()).toEqual([])
    expect(settings.wishlist[0]).toMatchObject({ removedAt: 30, foundAt: 30 })
  })

  it('envie à partir d’un objet trouvé ; déjà dans la collection ?', () => {
    const w = wishFromDraft(
      {
        title: 'Okami',
        artist: 'Capcom',
        artistSort: 'Capcom',
        platform: 'ps2',
        genres: [],
        styles: [],
        format: 'autre',
        discCount: 1,
        thicknessMm: 14,
        coverUrls: ['x.jpg'],
        isCompilation: false,
        status: 'identifie',
        confidence: 90,
        confidenceReasons: [],
        source: 'rawg',
        media: 'jeu',
      },
      'jeu',
      { maxPrice: 10 },
    )
    expect(w).toEqual({ media: 'jeu', title: 'Okami', platform: 'ps2', coverUrl: 'x.jpg', maxPrice: 10 })
    const all = [{ id: 'c', media: 'jeu', title: 'Okami', artist: 'Capcom', platform: 'ps2' }] as Cd[]
    expect(ownedForWish({ ...w, id: 'w', addedAt: 0, updatedAt: 0 }, all).map((c) => c.id)).toEqual(['c'])
  })
})

it('ajouter de nouveau la même envie, sans prix ni note : ceux d’avant restent', async () => {
  await addWish({ media: 'cd', title: 'TEST Doublon', creator: 'Artiste TEST', maxPrice: 12, note: 'édition noire' })
  const again = await addWish({ media: 'cd', title: 'TEST Doublon', creator: undefined, maxPrice: undefined, note: undefined })
  expect(again).toMatchObject({ creator: 'Artiste TEST', maxPrice: 12, note: 'édition noire' })
})

it('étoile éteinte puis rallumée : la même envie revient, avec son prix et sa note', async () => {
  settings.wishlist = []
  const w = await addWish({ media: 'livre', title: 'XIII, tome 2', series: 'XIII', volume: 2, maxPrice: 4, note: 'TEST' })
  await removeWish(w.id)
  const again = await starWish({ media: 'livre', title: 'XIII, tome 2', series: 'XIII', volume: 2 })
  expect(again).toMatchObject({ id: w.id, maxPrice: 4, note: 'TEST' })
  expect(activeWishes().map((x) => x.id)).toEqual([w.id])
  expect(settings.wishlist).toHaveLength(1)
  // Trouvée et achetée : une nouvelle envie repart de zéro.
  await removeWish(w.id, true)
  const fresh = await starWish({ media: 'livre', title: 'XIII, tome 2', series: 'XIII', volume: 2 })
  expect(fresh.id).not.toBe(w.id)
  expect(fresh.maxPrice).toBeUndefined()
  settings.wishlist = []
})

describe('plusieurs envies d’un coup', () => {
  it('une envie déjà notée garde son prix ; le tome 1 d’un autre auteur est une autre envie', async () => {
    settings.wishlist = []
    const tome = (title: string, creator: string) => ({ media: 'livre' as const, title, creator, series: 'TEST Saga', volume: 1 })
    await addWish({ ...tome('TEST Roman', 'Ann Autrice'), maxPrice: 5 })
    const ids = await addWishes([tome('TEST Roman', 'Ann Autrice'), tome('TEST Comics', 'Bob Dessin')])
    expect(ids).toHaveLength(1)
    expect(activeWishes().map((w) => [w.title, w.maxPrice])).toEqual([
      ['TEST Roman', 5],
      ['TEST Comics', undefined],
    ])
  })
})

it('saison d’une série TV : reconnue en brocante sous un autre titre, pas une autre saison', () => {
  const draft = {
    title: 'TEST Feuilleton, saison 2',
    artist: 'Ana Ruiz',
    series: 'TEST Feuilleton',
    volume: 2,
    genres: ['Série TV'],
    coverUrls: [],
  }
  const w = wish(wishFromDraft(draft as unknown as Parameters<typeof wishFromDraft>[0], 'video'))
  const seen = (seasons: number[]) =>
    matchWish({ media: 'video', title: 'TEST Coffret', artist: '', series: 'TEST Feuilleton', seasons }, [w])
  expect(seen([1, 2])).toBeDefined()
  expect(seen([1, 3])).toBeUndefined()
})
