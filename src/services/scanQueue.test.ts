import 'fake-indexeddb/auto'
import { beforeEach, describe, expect, it, vi } from 'vitest'
import { db } from '../db/database'
import type { Candidate, CdDraft, ScanItem } from '../db/types'
import { addScan, recoverQueue, setInclude, setScanPlatform, startProcessing, validateReady } from './scanQueue'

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

const found = (id: string, enriched: boolean): ScanItem => ({
  id,
  barcode: '5055060923825',
  media: 'jeu',
  scannedAt: 0,
  state: 'trouve',
  candidates: [{ ...candidate, enriched }],
  chosenKey: 'a',
  chosenByUser: false,
  duplicateOfIds: [],
  include: true,
  attempts: 0,
})

/** Réponse de la recherche en cours : le test décide quand elle arrive. */
const net = vi.hoisted(() => ({
  answer: undefined as ((v: unknown) => void) | undefined,
  fail: undefined as ((e: Error) => void) | undefined,
  later: () =>
    new Promise((resolve, reject) => {
      net.answer = resolve
      net.fail = reject
    }),
}))
vi.mock('./games', async (original) => ({ ...(await original<object>()), identifyGame: net.later }))
vi.mock('./identify', async (original) => ({ ...(await original<object>()), enrichCandidate: net.later }))

describe('file de scan : modifications pendant une recherche', () => {
  beforeEach(async () => {
    await db.scans.clear()
    await db.cds.clear()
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
    await db.scans.add(found('s', false))
    startProcessing()
    await vi.waitUntil(() => net.answer)
    await setScanPlatform('s', 'ps2')
    net.answer!({ ...candidate, enriched: true, draft: { ...draft, year: 2006 } })
    await vi.waitUntil(async () => (await db.scans.get('s'))?.candidates[0].enriched)
    expect((await db.scans.get('s'))!.candidates[0].draft).toMatchObject({ platform: 'ps2', heightCm: 19, year: 2006 })
  })

  it('détails impossibles à récupérer (réseau) : la fiche le dit', async () => {
    await db.scans.add(found('s', false))
    startProcessing()
    await vi.waitUntil(() => net.answer)
    net.fail!(new Error('réseau'))
    await vi.waitUntil(async () => (await db.scans.get('s'))?.candidates[0].enriched)
    expect((await db.scans.get('s'))!.candidates[0].draft.confidenceReasons).toEqual(['Détails incomplets (réseau)'])
  })

  it('deux appuis sur « Valider » : l’objet n’est ajouté qu’une fois', async () => {
    await db.scans.add(found('s', true))
    const [first, second] = await Promise.all([validateReady(), validateReady()])
    expect([...first, ...second]).toHaveLength(1)
    expect(await db.cds.count()).toBe(1)
  })
})

describe('file de scan : ce qui entre dans la collection', () => {
  beforeEach(async () => {
    await db.scans.clear()
    await db.cds.clear()
    net.answer = undefined
    vi.stubGlobal('navigator', { onLine: false })
  })

  it('une case décochée n’est jamais ajoutée, et reste dans la file', async () => {
    await db.scans.bulkAdd([found('oui', true), { ...found('non', true), include: false }])
    expect(await validateReady()).toHaveLength(1)
    expect(await db.cds.count()).toBe(1)
    expect(await db.scans.toCollection().primaryKeys()).toEqual(['non'])
  })

  it('un code déjà dans la collection arrive décoché ; un code nouveau, coché', async () => {
    await db.cds.add({ ...draft, id: 'TEST-a', barcode: '5055060923825', createdAt: 1, updatedAt: 1 })
    await addScan('5055060923825', 'jeu')
    await addScan('0077774644020', 'cd')
    const byCode = async (code: string) => db.scans.where('barcode').equals(code).first()
    expect(await byCode('5055060923825')).toMatchObject({ include: false, duplicateOfIds: ['TEST-a'] })
    expect(await byCode('0077774644020')).toMatchObject({ include: true, duplicateOfIds: [] })
  })

  it('appli fermée pendant une recherche : elle reprend à la réouverture', async () => {
    vi.stubGlobal('navigator', { onLine: true })
    await db.scans.add({ ...found('s', false), state: 'recherche', candidates: [], chosenKey: undefined })
    await recoverQueue()
    await vi.waitUntil(() => net.answer)
    net.answer!({ state: 'a_choisir', candidates: [candidate] })
    await vi.waitUntil(async () => (await db.scans.get('s'))?.state === 'a_choisir')
  })
})
