import 'fake-indexeddb/auto'
import { beforeEach, describe, expect, it, vi } from 'vitest'
import { db } from '../db/database'
import type { Candidate, ScanItem } from '../db/types'
import { boardCandidate } from '../lib/boardGames'

// Jeu de société choisi pour un code incertain : renvoyé à GameUPC à l'ajout, seulement si c'est toi qui l'as choisi.

const share = vi.hoisted(() => vi.fn(async () => {}))
vi.mock('./gameUpc', async (original) => ({ ...(await original<object>()), shareChoice: share }))
import { chooseCandidate, useSearchResult, validateReady } from './scanQueue'

const CODE = '3770011651009'
const base = boardCandidate('TEST Pict')
const pict: Candidate = { ...base, key: 'gupc:274165', enriched: true, draft: { ...base.draft, bggId: '274165' } }
const scan = (over: Partial<ScanItem>): ScanItem => ({
  id: 'test-choix',
  barcode: CODE,
  media: 'societe',
  scannedAt: 0,
  state: 'introuvable',
  candidates: [],
  chosenByUser: false,
  duplicateOfIds: [],
  include: true,
  upcOpen: true,
  attempts: 0,
  ...over,
})

describe('file de scan : jeu renvoyé à GameUPC', () => {
  beforeEach(async () => {
    await db.scans.clear()
    await db.cds.clear()
    share.mockClear()
    vi.stubGlobal('navigator', { onLine: false })
  })

  it('choisi parmi les propositions : renvoyé à l’ajout, pas avant', async () => {
    await db.scans.add(scan({ state: 'a_choisir', candidates: [pict] }))
    await chooseCandidate('test-choix', pict.key)
    expect(share).not.toHaveBeenCalled()
    expect(await validateReady()).toHaveLength(1)
    expect(share.mock.calls).toEqual([[CODE, '274165', true]])
  })

  it('code inconnu, trouvé par le titre : renvoyé', async () => {
    await db.scans.add(scan({}))
    await useSearchResult('test-choix', pict)
    await validateReady()
    expect(share.mock.calls).toEqual([[CODE, '274165', true]])
  })

  it('lu sur une photo, ou trouvé tout seul : jamais renvoyé', async () => {
    await db.scans.add(scan({}))
    await useSearchResult('test-choix', pict, undefined, undefined, 'Code-barres inconnu : jeu reconnu sur la photo de sa boîte')
    await validateReady()
    await db.scans.add(scan({ state: 'trouve', candidates: [pict], chosenKey: pict.key }))
    await validateReady()
    expect(share).not.toHaveBeenCalled()
  })
})
