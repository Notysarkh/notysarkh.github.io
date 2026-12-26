import 'fake-indexeddb/auto'
import { beforeEach, describe, expect, it, vi } from 'vitest'
import { db } from '../db/database'
import type { Candidate, CdDraft } from '../db/types'
import { addScan, setInclude, setScanPlatform, startProcessing } from './scanQueue'

// Ce que tu changes dans la file PENDANT qu'un code est cherché en ligne n'est pas effacé par la réponse.

const draft: CdDraft = {
  media: 'jeu',
  title: 'TEST Okami',
  artist: 'Éditeur TEST',
  artistSort: 'Éditeur TEST',
  genres: [],
  styles: [],
  format: 'autre',
  discCount: 1,
  thicknessMm: 15,
  coverUrls: [],
  isCompilation: false,
  status: 'identifie',
  confidence: 90,
  confidenceReasons: [],
  source: 'manuel',
}
const candidate: Candidate = { key: 'a', draft, enriched: false }

/** Réponse de la recherche en cours : le test décide quand elle arrive. */
const net = vi.hoisted(() => ({
  answer: undefined as ((v: unknown) => void) | undefined,
  later: () => new Promise((resolve) => (net.answer = resolve)),
}))
vi.mock('./games', async (original) => ({ ...(await original<object>()), identifyGame: net.later }))
vi.mock('./identify', async (original) => ({ ...(await original<object>()), enrichCandidate: net.later }))

describe('file de scan : modifications pendant une recherche', () => {
  beforeEach(async () => {
    await db.scans.clear()
    net.answer = undefined
    vi.stubGlobal('navigator', { onLine: true })
  })

  it('garde la place sur l’étagère et la case décochée', async () => {
    await addScan('5055060923825', 'jeu')
    await vi.waitUntil(() => net.answer)
    const { id } = (await db.scans.toArray())[0]
    await setInclude(id, false)
    await db.scans.update(id, { placeAt: { furnitureId: 'TEST', slotId: 'TEST', position: 3 } })
    net.answer!({ state: 'a_choisir', candidates: [candidate] })
    await vi.waitUntil(async () => (await db.scans.get(id))?.state === 'a_choisir')
    expect(await db.scans.get(id)).toMatchObject({ include: false, placeAt: { slotId: 'TEST', position: 3 } })
  })

  it('garde la console choisie pendant que les détails arrivent', async () => {
    await db.scans.add({
      id: 's',
      barcode: '5055060923825',
      media: 'jeu',
      scannedAt: 0,
      state: 'trouve',
      candidates: [candidate],
      chosenKey: 'a',
      chosenByUser: false,
      duplicateOfIds: [],
      include: true,
      attempts: 0,
    })
    startProcessing()
    await vi.waitUntil(() => net.answer)
    await setScanPlatform('s', 'ps2')
    net.answer!({ ...candidate, enriched: true, draft: { ...draft, year: 2006 } })
    await vi.waitUntil(async () => (await db.scans.get('s'))?.candidates[0].enriched)
    expect((await db.scans.get('s'))!.candidates[0].draft).toMatchObject({ platform: 'ps2', heightCm: 19, year: 2006 })
  })
})
