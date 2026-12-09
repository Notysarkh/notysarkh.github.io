import { describe, expect, it, vi } from 'vitest'
import type { Cd } from '../db/types'
import { HttpError } from '../lib/throttle'

// Valeur des disques (Discogs) : réponses de Discogs simulées, aucune vraie demande.

const dg = vi.hoisted(() => ({
  token: true,
  marketStats: vi.fn(),
  priceSuggestions: vi.fn(),
  searchByBarcode: vi.fn(),
}))
vi.mock('./discogs', () => ({
  hasDiscogsToken: () => dg.token,
  marketStats: dg.marketStats,
  priceSuggestions: dg.priceSuggestions,
  searchByBarcode: dg.searchByBarcode,
}))

import {
  canPrice,
  conditionShort,
  estimatedValue,
  needsPrice,
  isRateLimited,
  money,
  pickSuggestion,
  priceFor,
  totalValue,
  type PriceRun,
} from './prices'

const disc = (extra: Partial<Cd>) => ({ id: 'x', media: undefined, title: 'T', ...extra }) as Cd

describe('valeur des disques', () => {
  it('ma valeur, sinon le prix conseillé, sinon le plus bas', () => {
    expect(estimatedValue(disc({ myValue: 30, market: { suggested: 12, lowest: 3, at: 1 } }))).toMatchObject({ value: 30, source: 'moi' })
    expect(
      estimatedValue(disc({ market: { suggested: 12, suggestedCurrency: 'EUR', suggestedCondition: 'Good (G)', lowest: 3, at: 1 } })),
    ).toMatchObject({
      value: 12,
      source: 'conseille',
    })
    expect(estimatedValue(disc({ market: { lowest: 3, at: 1 } }))).toMatchObject({ value: 3, source: 'plus-bas' })
    // Ancien prix conseillé (état VG+, sans état noté) : ignoré, et à remettre à jour.
    const old = disc({ market: { suggested: 12, lowest: 3, at: 1 } })
    expect(estimatedValue(old)).toMatchObject({ value: 3, source: 'plus-bas' })
    expect(needsPrice(old)).toBe(true)
    // Prix G choisi avec l'ancienne règle (G seul) : toujours affiché, mais à remettre à jour (VG passe avant).
    expect(needsPrice(disc({ market: { suggested: 12, suggestedCondition: 'Good (G)', at: 1 } }))).toBe(true)
    expect(needsPrice(disc({ market: { suggested: 12, suggestedCondition: 'Good (G)', suggestedRule: 2, at: 1 } }))).toBe(false)
    expect(
      estimatedValue(disc({ market: { suggested: 15, suggestedCondition: 'Very Good (VG)', suggestedRule: 2, at: 1 } })),
    ).toMatchObject({
      value: 15,
      condition: 'VG',
    })
    expect(estimatedValue(disc({ market: { at: 1 } }))).toBeUndefined()
  })

  it('total en euros ; une autre monnaie est comptée à part', () => {
    const t = totalValue([
      disc({ myValue: 10 }),
      disc({ market: { lowest: 2.5, at: 1 } }),
      disc({ market: { suggested: 8, suggestedCurrency: 'USD', suggestedCondition: 'Good (G)', at: 1 } }),
      disc({}),
    ])
    expect(t).toEqual({ sum: 12.5, counted: 2, other: 1 })
    expect(money(12.5).replace(/\s/g, ' ')).toBe('12,50 €')
  })

  it('prix conseillé : VG, sinon G+, sinon G', () => {
    const e = { currency: 'EUR' }
    expect(pickSuggestion({ 'Very Good (VG)': { value: 9, ...e }, 'Good (G)': { value: 4, ...e } })?.condition).toBe('Very Good (VG)')
    expect(pickSuggestion({ 'Good Plus (G+)': { value: 6, ...e }, 'Good (G)': { value: 4, ...e } })?.condition).toBe('Good Plus (G+)')
    expect(pickSuggestion({ 'Very Good Plus (VG+)': { value: 20, ...e }, 'Good (G)': { value: 4, ...e } })?.condition).toBe('Good (G)')
    expect(pickSuggestion({ 'Mint (M)': { value: 30, ...e } })).toBeUndefined()
    expect(conditionShort('Good Plus (G+)')).toBe('G+')
  })

  it('prix conseillé (état Good faute de VG et G+) et prix le plus bas ; l’édition est retrouvée par le code-barres', async () => {
    dg.searchByBarcode.mockResolvedValue([{ id: 7, type: 'release' }])
    dg.marketStats.mockResolvedValue({ num_for_sale: 42, lowest_price: { value: 3.2, currency: 'EUR' } })
    dg.priceSuggestions.mockResolvedValue({
      'Very Good Plus (VG+)': { value: 25, currency: 'EUR' },
      'Good (G)': { value: 11.456, currency: 'EUR' },
      'Mint (M)': { value: 20, currency: 'EUR' },
    })
    const run: PriceRun = { suggestions: 'inconnu' }
    const c = await priceFor(disc({ barcode: '0077774644020' }), run)
    expect(c.discogsReleaseId).toBe(7)
    expect(c.market).toMatchObject({
      lowest: 3.2,
      forSale: 42,
      suggested: 11.46,
      suggestedCurrency: 'EUR',
      suggestedCondition: 'Good (G)',
      suggestedRule: 2,
    })
    expect(run.suggestions).toBe('ok')
  })

  it('paramètres de vendeur pas remplis : prix conseillé refusé une fois, puis plus demandé', async () => {
    dg.marketStats.mockResolvedValue({ num_for_sale: 0, lowest_price: null })
    dg.priceSuggestions.mockReset().mockRejectedValue(new HttpError(403, 'refus'))
    const run: PriceRun = { suggestions: 'inconnu' }
    const a = await priceFor(disc({ discogsReleaseId: 1 }), run)
    expect(run.suggestions).toBe('refuse')
    expect(a.market).toMatchObject({ lowest: undefined, forSale: 0 })
    await priceFor(disc({ discogsReleaseId: 2 }), run)
    expect(dg.priceSuggestions).toHaveBeenCalledTimes(1)
  })

  it('sans jeton : rien n’est demandé (Discogs refuse toute demande sans jeton)', async () => {
    dg.token = false
    dg.priceSuggestions.mockReset()
    dg.marketStats.mockReset()
    expect(canPrice(disc({ discogsReleaseId: 3 }))).toBe(false)
    const c = await priceFor(disc({ discogsReleaseId: 3 }), { suggestions: 'inconnu' })
    expect(c.market?.lowest).toBeUndefined()
    expect(dg.marketStats).not.toHaveBeenCalled()
    expect(dg.priceSuggestions).not.toHaveBeenCalled()
    dg.token = true
    expect(canPrice(disc({ discogsReleaseId: 3 }))).toBe(true)
  })
})

describe('limite de Discogs (25 demandes par minute)', () => {
  it('refus 429, ou « erreur réseau » en ligne (429 sans autorisation de lecture) : c’est la limite', () => {
    expect(isRateLimited(new HttpError(429, 'trop'))).toBe(true)
    expect(isRateLimited(new Error('Pas de réponse du service (connexion internet ?)'), true)).toBe(true)
    // Vraiment hors ligne, ou autre erreur : pas une limite.
    expect(isRateLimited(new Error('Pas de réponse du service (connexion internet ?)'), false)).toBe(false)
    expect(isRateLimited(new HttpError(404, 'absent'))).toBe(false)
  })
})
