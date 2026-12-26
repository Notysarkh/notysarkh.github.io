import 'fake-indexeddb/auto'
import { afterEach, describe, expect, it } from 'vitest'
import { db } from '../db/database'
import type { Cd, SoldItem } from '../db/types'
import { cancelSale, lendItem, mergeSales, saleProfit, salesSummary, sellItem } from './sales'
import { settings } from './settings'

// Ventes et prêts.

const cd = (extra: Partial<Cd>): Cd =>
  ({
    id: 'g1',
    media: 'jeu',
    artist: 'Nintendo',
    artistSort: 'Nintendo',
    title: 'Zelda',
    platform: 'snes',
    genres: [],
    styles: [],
    format: 'autre',
    discCount: 1,
    thicknessMm: 20,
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
const sold = (id: string, soldAt: number, price?: number, paid?: number): SoldItem => ({
  item: cd({ id, purchase: paid != null ? { price: paid } : undefined }),
  price,
  soldAt,
})

afterEach(async () => {
  await db.cds.clear()
  // Uniquement la clé créée par ces tests.
  await db.settings.delete('soldItems')
  settings.soldItems = []
})

describe('ventes', () => {
  it('bénéfice = vendu − payé, seulement si les deux sont connus', () => {
    expect(saleProfit(sold('a', 0, 30, 12.5))).toBe(17.5)
    expect(saleProfit(sold('a', 0, 30))).toBeUndefined()
    expect(saleProfit(sold('a', 0, undefined, 10))).toBeUndefined()
  })

  it('récapitulatif : total, bénéfice, année en cours', () => {
    const now = new Date(2026, 11, 6).getTime()
    const s = salesSummary([sold('a', now, 30, 10), sold('b', new Date(2025, 5, 1).getTime(), 15), sold('c', now, 5, 8)], now)
    expect(s).toMatchObject({ count: 3, revenue: 50, withBoth: 2, profit: 17 })
    expect(s.thisYear).toEqual({ count: 2, revenue: 35, profit: 17 })
  })

  it('fusion à l’import : un objet vendu une seule fois, la vente la plus récente', () => {
    const merged = mergeSales([sold('a', 1, 10), sold('b', 5)], [sold('a', 3, 20), sold('c', 2)])
    expect(merged.map((s) => s.item.id)).toEqual(['b', 'a', 'c'])
    expect(merged.find((s) => s.item.id === 'a')?.price).toBe(20)
  })

  it('vendre retire l’objet de la collection (sans sa place ni son prêt) ; annuler le remet', async () => {
    await db.cds.add(
      cd({
        location: { furnitureId: 'm', slotId: 's', position: 2 },
        loan: { to: 'Paul', at: 1 },
        forTrade: true,
        coverPhoto: 'data:photo',
      }),
    )
    const rec = await sellItem('g1', { price: 25, to: '  Vinted ' })
    expect(await db.cds.get('g1')).toBeUndefined()
    expect(rec).toMatchObject({ price: 25, to: 'Vinted' })
    expect(rec?.item.location).toBeUndefined()
    expect(rec?.item.loan).toBeUndefined()
    expect(rec?.item.forTrade).toBeUndefined()
    expect(settings.soldItems.map((s) => s.item.id)).toEqual(['g1'])

    const redo = await cancelSale('g1')
    expect((await db.cds.get('g1'))?.title).toBe('Zelda')
    // Ta photo revient avec l'objet.
    expect((await db.cds.get('g1'))?.coverPhoto).toBe('data:photo')
    expect(settings.soldItems).toEqual([])
    // « Annuler » : la vente revient, avec son prix et l'acheteur.
    await redo!()
    expect(await db.cds.get('g1')).toBeUndefined()
    expect(settings.soldItems).toMatchObject([{ price: 25, to: 'Vinted', item: { id: 'g1' } }])
  })

  it('prêter', async () => {
    await db.cds.add(cd({}))
    await lendItem('g1', ' Julie ', 123)
    expect((await db.cds.get('g1'))?.loan).toEqual({ to: 'Julie', at: 123 })
  })
})
