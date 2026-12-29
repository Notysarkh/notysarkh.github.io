import 'fake-indexeddb/auto'
import { afterEach, beforeEach, describe, expect, it } from 'vitest'
import { buildPlan } from '../classification/engine'
import { defaultRules } from '../classification/themes'
import { db } from '../db/database'
import type { Cd, ScanItem } from '../db/types'
import type { Furniture } from '../layout/furniture'
import { likelyMedia, removeFromShelf } from './freeShelving'
import { applyLayout, computeLayout, countMoves, inFreeShelving, releasePlacement } from './layout'
import { dropScan, sendUnknownToReview, validateReady } from './scanQueue'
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

describe('retirer un objet du niveau', () => {
  it('ses voisins se resserrent, et « Annuler » remet tout', async () => {
    const [x, y] = [item({ location: at(FREE, 1, 1, 1) }), item({ location: at(FREE, 1, 1, 2) })]
    await db.cds.bulkAdd([x, y])
    const undo = await removeFromShelf(x, settings.furniture)
    expect((await get(x.id)).location).toBeUndefined()
    expect((await get(y.id)).location?.position).toBe(1)
    await undo()
    expect((await get(x.id)).location?.position).toBe(1)
    expect((await get(y.id)).location?.position).toBe(2)
  })
})

describe('univers d’un code inconnu', () => {
  it('celui du niveau, sinon du meuble, sinon le réglage du meuble', () => {
    const items = [
      item({ media: 'jeu', location: at(FREE, 1, 1, 1) }),
      item({ media: 'jeu', location: at(FREE, 1, 1, 2) }),
      item({ location: at(FREE, 1, 2, 1) }),
      item({ media: 'livre', location: at(FREE, 2, 1, 1) }),
    ]
    expect(likelyMedia(items, FREE, 1)).toBe('jeu')
    expect(likelyMedia(items, FREE, 2)).toBe('livre')
    expect(likelyMedia(items, FREE, 3)).toBe('jeu')
    expect(likelyMedia([], { ...FREE, media: 'video' }, 1)).toBe('video')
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
  it('rien n’entre sans validation, et on peut ne valider que ce niveau', async () => {
    const { id: _id, createdAt: _c, updatedAt: _u, ...draft } = item()
    const found = { state: 'trouve' as const, chosenKey: 'k', candidates: [{ key: 'k', draft, enriched: true }] }
    const here = scan(found)
    await db.scans.bulkAdd([here, scan({ ...found, placeAt: undefined }), scan({})])
    expect(await db.cds.count()).toBe(0)
    expect(await validateReady(new Set([here.id]))).toHaveLength(1)
    expect((await db.cds.toArray())[0].location).toEqual(at(FREE, 1, 2, 3))
    expect(await db.scans.count()).toBe(2)
  })
  it('retiré de la file : ses voisins de droite se resserrent', async () => {
    const right = item({ location: at(FREE, 1, 2, 4) })
    const s = scan({})
    await db.cds.add(right)
    await db.scans.add(s)
    await dropScan(s.id)
    expect((await get(right.id)).location?.position).toBe(3)
  })
  it('validation groupée', async () => {
    const { id: _id, createdAt: _c, updatedAt: _u, ...draft } = item()
    await db.scans.add(scan({ state: 'trouve', chosenKey: 'k', candidates: [{ key: 'k', draft, enriched: true }] }))
    expect(await validateReady()).toHaveLength(1)
    const [cd] = await db.cds.toArray()
    expect(cd.location).toEqual(at(FREE, 1, 2, 3))
  })
})
