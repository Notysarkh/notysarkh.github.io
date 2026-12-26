import 'fake-indexeddb/auto'
import { afterEach, beforeEach, describe, expect, it } from 'vitest'
import { buildPlan } from '../classification/engine'
import { defaultRules } from '../classification/themes'
import { db } from '../db/database'
import type { Cd, ScanItem } from '../db/types'
import type { Furniture } from '../layout/furniture'
import { lastSnapshot, levelSlots, nextPosition, placeHere, removeFromShelf, scanOnShelf, startLevel, undoLevel } from './freeShelving'
import { applyLayout, computeLayout, countMoves, inFreeShelving, releasePlacement } from './layout'
import { sendUnknownToReview, validateReady } from './scanQueue'
import { settings } from './settings'

// Rangement sur place : le calcul du rangement n'y touche jamais, le scan d'un niveau note les places.

let n = 0
const item = (extra: Partial<Cd> = {}): Cd =>
  ({
    id: `c${++n}`,
    artist: `Artiste ${n}`,
    artistSort: `Artiste ${n}`,
    title: `Album ${n}`,
    genres: [],
    styles: ['Grunge'],
    format: 'standard',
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
const shelf = (id: string, extra: Partial<Furniture> = {}): Furniture => ({
  id,
  name: id === 'libre' ? 'Kallax' : 'Billy',
  model: 'test',
  levels: 3,
  columns: 1,
  innerWidthCm: 30,
  innerHeightCm: 30,
  depthCm: 25,
  depthRows: 1,
  layers: 1,
  reserved: [],
  ...extra,
})
const THEMED = shelf('theme')
const FREE = shelf('libre', { freeShelving: true, columns: 2 })
const at = (f: Furniture, level: number, column: number, position: number) => ({
  furnitureId: f.id,
  slotId: `${f.id}:${level}-${column}-1-1`,
  position,
})
const get = async (id: string) => (await db.cds.get(id))!

let saved: Furniture[]
beforeEach(() => {
  saved = settings.furniture
  settings.furniture = [THEMED, FREE]
})
afterEach(async () => {
  settings.furniture = saved
  await db.cds.clear()
  await db.scans.clear()
})

describe('le calcul du rangement ignore les meubles rangés sur place', () => {
  it('Appliquer ne touche pas aux objets posés sur place, et ne leur donne pas une 2e place', async () => {
    const onPlace = item({ location: at(FREE, 1, 2, 1), shelvedAt: 5 })
    const others = [item(), item()]
    await db.cds.bulkAdd([onPlace, ...others])
    const all = await db.cds.toArray()
    expect(inFreeShelving(onPlace)).toBe(true)
    const plan = buildPlan(all, { ...defaultRules(), minCdsPerTheme: 0, maxThemes: 99 })
    const layout = computeLayout(plan, 'cd')
    expect(layout.placement.has(onPlace.id)).toBe(false)
    expect(layout.placement.size).toBe(2)
    expect(countMoves(layout, all).removed).toBe(0)
    await applyLayout(plan, layout, 'cd')
    expect((await get(onPlace.id)).location).toEqual(onPlace.location)
    expect((await get(onPlace.id)).shelvedAt).toBe(5)
    expect((await get(others[0].id)).location?.furnitureId).toBe('theme')
  })
  it('un changement de thème ne retire pas un objet posé sur place', async () => {
    const onPlace = item({ location: at(FREE, 1, 1, 1) })
    await db.cds.add(onPlace)
    expect(await releasePlacement(onPlace, true)).toBe(0)
    expect((await get(onPlace.id)).location).toEqual(onPlace.location)
  })
})

describe('scan d’un niveau', () => {
  it('recommencer : ce qui était noté passe sans place ; les scans se posent de gauche à droite', async () => {
    const old = item({ barcode: '111', location: at(FREE, 2, 1, 1) })
    const a = item({ barcode: '0000000000017' })
    const b = item({ media: 'livre', barcode: '0000000000024' })
    await db.cds.bulkAdd([old, a, b])
    const slots = levelSlots(FREE, 2)
    expect(slots.map((s) => s.id)).toEqual(['libre:2-1-1-1', 'libre:2-2-1-1'])
    const removed = await startLevel(slots)
    expect(removed.map((c) => c.id)).toEqual([old.id])
    expect((await get(old.id)).location).toBeUndefined()
    const r1 = await scanOnShelf('0000000000017', slots[0], slots, settings.furniture, 'cd')
    const r2 = await scanOnShelf('0000000000024', slots[0], slots, settings.furniture, 'cd')
    expect([r1.kind, r2.kind]).toEqual(['pose', 'pose'])
    expect((await get(a.id)).location?.position).toBe(1)
    expect((await get(b.id)).location?.position).toBe(2)
    // Relu : déjà noté, rien ne bouge.
    const again = await scanOnShelf('0000000000017', slots[1], slots, settings.furniture, 'cd')
    expect(again.kind).toBe('deja')
    expect((await get(a.id)).location?.slotId).toBe(slots[0].id)
  })
  it('noté ailleurs : déplacé ici, d’où il vient est dit ; sur place, ses voisins se resserrent', async () => {
    const x = item({ location: at(FREE, 1, 1, 1) })
    const y = item({ location: at(FREE, 1, 1, 2) })
    const z = item({ location: at(THEMED, 1, 1, 4) })
    await db.cds.bulkAdd([x, y, z])
    const slot = levelSlots(FREE, 3)[0]
    const moved = await placeHere(await get(x.id), slot, settings.furniture)
    expect(moved.movedFrom).toContain('Kallax')
    expect((await get(y.id)).location?.position).toBe(1)
    const fromTheme = await placeHere(await get(z.id), slot, settings.furniture)
    expect(fromTheme.position).toBe(2)
    expect(fromTheme.movedFrom).toContain('Billy')
    const undo = await removeFromShelf(await get(x.id), settings.furniture)
    expect((await get(x.id)).location).toBeUndefined()
    expect((await get(z.id)).location?.position).toBe(1)
    // « Annuler » : il reprend sa place et son voisin se décale.
    await undo()
    expect((await get(x.id)).location?.position).toBe(1)
    expect((await get(z.id)).location?.position).toBe(2)
  })
  it('code inconnu : il part dans la file avec sa place gardée, et la place suivante en tient compte', async () => {
    const slot = levelSlots(FREE, 1)[0]
    const r = await scanOnShelf('9780000000002', slot, [slot], settings.furniture, 'cd')
    expect(r).toMatchObject({ kind: 'file', position: 1 })
    const scan = (await db.scans.toArray())[0]
    expect(scan.media).toBe('livre')
    expect(scan.placeAt).toEqual({ furnitureId: 'libre', slotId: slot.id, position: 1 })
    expect(await nextPosition(slot.id)).toBe(2)
  })
  it('code en attente rescanné plus loin : pas de trou dans la rangée', async () => {
    const slot = levelSlots(FREE, 1)[0]
    const a = item({ barcode: '0000000000017' })
    await db.cds.add(a)
    await scanOnShelf('9780000000002', slot, [slot], settings.furniture, 'cd') // n° 1, en attente
    await scanOnShelf('0000000000017', slot, [slot], settings.furniture, 'cd') // n° 2
    const again = await scanOnShelf('9780000000002', slot, [slot], settings.furniture, 'cd')
    expect(again).toMatchObject({ kind: 'file', position: 2 })
    expect((await get(a.id)).location?.position).toBe(1)
    expect(await nextPosition(slot.id)).toBe(3)
  })
})

describe('annuler un niveau recommencé', () => {
  it('tout revient comme avant : contenu du niveau, objets déplacés et leurs voisins, file du Scanner', async () => {
    const kept = item({ barcode: '0000000000017', location: at(FREE, 2, 1, 1), shelvedAt: 3 })
    const other = item({ location: at(FREE, 1, 1, 1), shelvedAt: 4 })
    const neighbour = item({ location: at(FREE, 1, 1, 2), shelvedAt: 4 })
    const themed = item({ location: at(THEMED, 1, 1, 7) })
    await db.cds.bulkAdd([kept, other, neighbour, themed])
    const slots = levelSlots(FREE, 2)
    await startLevel(slots, 2)
    await placeHere(await get(other.id), slots[0], settings.furniture)
    await placeHere(await get(themed.id), slots[0], settings.furniture)
    await scanOnShelf('4006381333931', slots[0], slots, settings.furniture, 'cd')
    // Un objet ajouté depuis (identifié par le Scanner) et posé dans le niveau
    const added = item({ location: at(FREE, 2, 1, 4) })
    await db.cds.add(added)
    expect((await get(neighbour.id)).location?.position).toBe(1)
    const snap = lastSnapshot()!
    expect(snap.level).toBe(2)
    // Rangé ✓ sur un meuble par thème entre-temps : pas défait par l'annulation.
    const elsewhere = item({ location: at(THEMED, 2, 1, 1) })
    await db.cds.add(elsewhere)
    const snapOk = { ...snap, known: [...snap.known, elsewhere.id] }
    await db.cds.update(elsewhere.id, { shelvedAt: 99 })
    expect(await undoLevel(snapOk, settings.furniture)).toBe(1)
    expect((await get(elsewhere.id)).shelvedAt).toBe(99)
    expect((await get(kept.id)).location).toEqual(kept.location)
    expect((await get(kept.id)).shelvedAt).toBe(3)
    expect((await get(other.id)).location).toEqual(other.location)
    expect((await get(neighbour.id)).location).toEqual(neighbour.location)
    expect((await get(themed.id)).location).toEqual(themed.location)
    expect((await get(added.id)).location).toBeUndefined()
    expect((await db.scans.toArray())[0].placeAt).toBeUndefined()
    expect(lastSnapshot()).toBeNull()
  })
})

describe('la place gardée est respectée à l’ajout', () => {
  const scan = (extra: Partial<ScanItem>): ScanItem => ({
    id: `s${++n}`,
    barcode: `00000000${n}`,
    scannedAt: 0,
    state: 'introuvable',
    candidates: [],
    chosenByUser: false,
    duplicateOfIds: [],
    include: true,
    attempts: 0,
    placeAt: at(FREE, 1, 2, 3),
    ...extra,
  })
  it('introuvable envoyé « à vérifier »', async () => {
    await db.scans.add(scan({}))
    await sendUnknownToReview()
    const [cd] = await db.cds.toArray()
    expect(cd.location).toEqual(at(FREE, 1, 2, 3))
    expect(cd.shelvedAt).toBeTruthy()
  })
  it('validation groupée', async () => {
    const { id: _id, createdAt: _c, updatedAt: _u, ...draft } = item()
    await db.scans.add(scan({ state: 'trouve', chosenKey: 'k', candidates: [{ key: 'k', draft, enriched: true }] }))
    expect(await validateReady()).toHaveLength(1)
    const [cd] = await db.cds.toArray()
    expect(cd.location).toEqual(at(FREE, 1, 2, 3))
  })
})
