import 'fake-indexeddb/auto'
import { describe, expect, it } from 'vitest'
import type { Candidate, ScanItem } from '../db/types'
import { needsAction } from './scanQueue'

// File de scan compacte : ce qui te demande quelque chose passe en haut, dépliée. Données fictives.

const cand = (confidence: number, extra: Record<string, unknown> = {}): Candidate =>
  ({
    key: 'k',
    enriched: true,
    draft: {
      title: 'Titre TEST',
      artist: 'Artiste TEST',
      genres: [],
      styles: [],
      confidence,
      confidenceReasons: [],
      coverUrls: [],
      ...extra,
    },
  }) as unknown as Candidate

const scan = (extra: Partial<ScanItem>): ScanItem => ({
  id: 'test-s',
  barcode: '0000000000000',
  scannedAt: 1,
  state: 'trouve',
  candidates: [cand(95)],
  chosenKey: 'k',
  chosenByUser: false,
  duplicateOfIds: [],
  include: true,
  attempts: 0,
  ...extra,
})

describe('needsAction', () => {
  it('trouvé sans souci : une ligne', () => {
    expect(needsAction(scan({}))).toBe(false)
  })
  it('à choisir, introuvable, erreur : à traiter', () => {
    for (const state of ['a_choisir', 'introuvable', 'erreur'] as const) expect(needsAction(scan({ state }))).toBe(true)
  })
  it('douteux, doublon, jeu sans console : à traiter', () => {
    expect(needsAction(scan({ candidates: [cand(40)] }))).toBe(true)
    expect(needsAction(scan({ duplicateOfIds: ['x'] }))).toBe(true)
    expect(needsAction(scan({ candidates: [cand(95, { media: 'jeu' })] }))).toBe(true)
  })
  it('en cours de recherche : pas encore', () => {
    expect(needsAction(scan({ state: 'recherche' }))).toBe(false)
  })
})
