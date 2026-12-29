import 'fake-indexeddb/auto'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { db } from '../db/database'
import type { Cd } from '../db/types'
import type { Furniture } from '../layout/furniture'
import { lastSnapshot, levelSlots, undoLevel } from './freeShelving'
import { addScan } from './scanQueue'
import { settings } from './settings'
import {
  addReads,
  applyDraft,
  dropDraft,
  linesOf,
  mergeRow,
  openDraft,
  readCode,
  rejectDoubt,
  searchSpines,
  shelfDrafts,
  type OwnedEntry,
  type SpineEntry,
} from './shelfCheck'
import type { SeenItem } from './vision'

// « Scanner une étagère » : rien ne change avant « Valider », et tout s'annule après.

const online = vi.hoisted(() => ({ title: '' }))
vi.mock('./photoItems', async (original) => ({
  ...(await original<typeof import('./photoItems')>()),
  resolveSeenItem: async (seen: SeenItem) => {
    if (!online.title) return { seen, candidates: [] }
    const { id: _id, createdAt: _c, updatedAt: _u, ...draft } = item({ media: 'jeu', title: online.title })
    const c = { key: 'k', draft, enriched: true }
    return { seen, candidates: [c], chosen: c }
  },
}))

let n = 0
const item = (extra: Partial<Cd> = {}): Cd =>
  ({
    id: `c${++n}`,
    media: 'jeu',
    artist: '',
    artistSort: '',
    title: `Jeu ${n}`,
    genres: [],
    styles: [],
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
const shelf = (id: string, freeShelving: boolean): Furniture => ({
  id,
  name: id,
  model: 'test',
  levels: 3,
  columns: 2,
  innerWidthCm: 30,
  innerHeightCm: 30,
  depthCm: 25,
  depthRows: 1,
  layers: 1,
  reserved: [],
  freeShelving,
})
const [THEMED, FREE] = [shelf('theme', false), shelf('libre', true)]
const at = (f: Furniture, level: number, position: number, column = 1) => ({
  furnitureId: f.id,
  slotId: `${f.id}:${level}-${column}-1-1`,
  position,
})
const spine = (title: string, extra: Partial<SeenItem> = {}) => ({ title, confidence: 'haute', ...extra }) as SeenItem
const get = async (id: string) => (await db.cds.get(id))!
const slots = levelSlots(FREE, 1)
/** Les titres d'une rangée, dans l'ordre ; vérifie qu'il n'y a ni trou ni doublon. */
async function row(slotId = slots[0].id) {
  const all = (await db.cds.toArray()).filter((c) => c.location?.slotId === slotId)
  all.sort((a, b) => a.location!.position - b.location!.position)
  expect(all.map((c) => c.location!.position)).toEqual(all.map((_, i) => i + 1))
  return all.map((c) => c.title)
}
const read = async (d: ReturnType<typeof openDraft>, ...titles: (string | SeenItem)[]) =>
  addReads(
    d,
    slots[0].id,
    slots,
    titles.map((t) => (typeof t === 'string' ? spine(t) : t)),
    'jeu',
    await db.cds.toArray(),
  )

let saved: Furniture[]
beforeEach(() => {
  saved = settings.furniture
  settings.furniture = [THEMED, FREE]
  online.title = ''
})
afterEach(async () => {
  settings.furniture = saved
  for (const k of Object.keys(shelfDrafts)) delete shelfDrafts[k]
  await db.cds.clear()
  await db.scans.clear()
})

describe('mergeRow', () => {
  it('des nouveautés se posent à la suite, sans rien déplacer', () => {
    expect(mergeRow(['a', 'b', 'c'], ['x', 'y'])).toEqual(['a', 'b', 'c', 'x', 'y'])
  })
  it('un objet pas vu reste à droite de son ancien voisin', () => {
    expect(mergeRow(['a', 'b', 'c'], ['a', 'x', 'c'])).toEqual(['a', 'b', 'x', 'c'])
    expect(mergeRow(['a', 'b', 'c'], ['c', 'b'])).toEqual(['a', 'c', 'b'])
    expect(mergeRow([], ['x'])).toEqual(['x'])
  })
})

describe('codes-barres', () => {
  it('rien ne bouge avant « Valider » ; ensuite l’ordre est celui du scan', async () => {
    const a = item({ title: 'A', barcode: '0000000000017', location: at(FREE, 1, 1) })
    const b = item({ title: 'B', location: at(FREE, 1, 2) })
    const c = item({ title: 'C', barcode: '0000000000024', location: at(THEMED, 1, 4) })
    await db.cds.bulkAdd([a, b, c])
    const d = openDraft('libre', 1)
    expect((await readCode(d, slots[0].id, slots, '0000000000024', 'jeu')).kind).toBe('vu')
    expect((await readCode(d, slots[0].id, slots, '0000000000017', 'jeu')).kind).toBe('vu')
    expect((await readCode(d, slots[0].id, slots, '0000000000017', 'jeu')).kind).toBe('deja')
    expect(await db.cds.toArray()).toEqual([a, b, c])
    await applyDraft(d, slots, settings.furniture)
    expect(await row()).toEqual(['C', 'A', 'B'])
    expect((await get(b.id)).shelvedAt).toBeUndefined()
    expect((await get(a.id)).shelvedAt).toBeTruthy()
    expect(shelfDrafts['libre:1']).toBeUndefined()
  })
  it('deux exemplaires : celui du niveau d’abord, puis l’autre', async () => {
    const other = item({ barcode: '0000000000017' })
    const here = item({ barcode: '0000000000017', location: at(FREE, 1, 1) })
    await db.cds.bulkAdd([other, here])
    const d = openDraft('libre', 1)
    await readCode(d, slots[0].id, slots, '0000000000017', 'jeu')
    await readCode(d, slots[0].id, slots, '0000000000017', 'jeu')
    expect(d.entries.map((e) => (e as OwnedEntry).cdId)).toEqual([here.id, other.id])
  })
  it('code inconnu : pas ajouté tant qu’il n’est pas identifié, mais sa place l’attend', async () => {
    const d = openDraft('libre', 1)
    expect((await readCode(d, slots[0].id, slots, '5030917298998', 'jeu')).kind).toBe('nouveau')
    await applyDraft(d, slots, settings.furniture)
    expect(await db.cds.count()).toBe(0)
    expect((await db.scans.toArray())[0].placeAt).toEqual(at(FREE, 1, 1))
  })
  it('code décoché : retiré de la file, sauf s’il y était déjà avant l’étagère', async () => {
    const d = openDraft(FREE.id, 1)
    await addScan('0000000000031', 'jeu')
    await readCode(d, slots[0].id, slots, '0000000000031', 'jeu')
    await readCode(d, slots[0].id, slots, '0000000000048', 'jeu')
    for (const e of d.entries) if (e.kind === 'code') e.skip = true
    await applyDraft(d, slots, settings.furniture)
    expect((await db.scans.toArray()).map((s) => s.barcode)).toEqual(['0000000000031'])
    expect(await db.cds.count()).toBe(0)
  })

  it('code identifié : ajouté à sa place, sauf s’il est décoché', async () => {
    const old = item({ title: 'Ancien', location: at(FREE, 1, 1) })
    await db.cds.add(old)
    const d = openDraft('libre', 1)
    await readCode(d, slots[0].id, slots, '5030917298998', 'jeu')
    await readCode(d, slots[0].id, slots, '4006381333931', 'jeu')
    for (const s of await db.scans.toArray()) {
      const { id: _id, createdAt: _c, updatedAt: _u, ...draft } = item({ title: `Neuf ${s.barcode}`, barcode: s.barcode })
      await db.scans.update(s.id, { state: 'trouve', chosenKey: 'k', candidates: [{ key: 'k', draft, enriched: true }] })
    }
    const skipped = d.entries[1]
    if (skipped.kind === 'code') skipped.skip = true
    expect(await applyDraft(d, slots, settings.furniture)).toHaveLength(1)
    expect(await row()).toEqual(['Ancien', 'Neuf 5030917298998'])
    expect(await db.scans.count()).toBe(0)
  })
  it('« Ne rien changer » : la file du Scanner est rendue telle quelle, et cela s’annule', async () => {
    const d = openDraft('libre', 1)
    await readCode(d, slots[0].id, slots, '5030917298998', 'jeu')
    const back = await dropDraft(d)
    expect([await db.scans.count(), Object.keys(shelfDrafts).length]).toEqual([0, 0])
    await back()
    expect(await db.scans.count()).toBe(1)
    expect(shelfDrafts['libre:1'].entries).toHaveLength(1)
  })
})

describe('photo des tranches', () => {
  it('retrouve les objets ; deux photos qui se recouvrent ne comptent pas deux fois', async () => {
    await db.cds.bulkAdd([item({ title: 'Halo 3' }), item({ title: 'Zelda : Twilight Princess' }), item({ title: 'Mass Effect' })])
    const d = openDraft('libre', 1)
    expect(await read(d, 'HALO 3', 'Mass Effect')).toBe(2)
    expect(await read(d, 'Mass Effect', 'Zelda Twilight Princess')).toBe(1)
    expect(d.entries.every((e) => e.kind === 'cd' && !e.doubt)).toBe(true)
    await applyDraft(d, slots, settings.furniture)
    expect(await row()).toEqual(['Halo 3', 'Mass Effect', 'Zelda : Twilight Princess'])
  })
  it('jamais un autre numéro de la série', async () => {
    await db.cds.bulkAdd([
      item({ title: 'One Piece T1', series: 'One Piece', volume: 1 }),
      item({ title: 'One Piece T2', series: 'One Piece', volume: 2 }),
    ])
    const d = openDraft('libre', 1)
    await read(d, spine('One Piece', { volume: 2 }), spine('One Piece', { volume: 3 }))
    expect(linesOf(d, await db.cds.toArray(), []).map((l) => l.cd?.title)).toEqual(['One Piece T2', undefined])
  })
  it('une série que je n’ai pas encore : chaque tome lu a sa ligne, la 2e photo n’en rajoute pas', async () => {
    const d = openDraft('libre', 1)
    const [one, two, three] = [1, 2, 3].map((volume) => spine('One Piece', { volume }))
    expect(await read(d, one, two, three)).toBe(3)
    expect(await read(d, two, three)).toBe(0)
  })
  it('un doute ne compte pas avant « C’est lui » ; « Autre » relance une recherche', async () => {
    const x = item({ title: 'Assassin’s Creed Brotherhood', location: at(FREE, 2, 1) })
    await db.cds.add(x)
    const d = openDraft('libre', 1)
    await read(d, 'Assasins Creed Brotherhod')
    expect((d.entries[0] as OwnedEntry).doubt).toBeTruthy()
    rejectDoubt(d, d.entries[0] as OwnedEntry)
    expect(d.entries[0]).toMatchObject({ kind: 'photo', searching: true })
    await read(openDraft('libre', 2), 'Assasins Creed Brotherhod')
    d.entries = JSON.parse(JSON.stringify(openDraft('libre', 2).entries))
    await applyDraft(d, slots, settings.furniture)
    expect((await get(x.id)).location).toEqual(x.location)
  })
  it('tranche inconnue : trouvée en ligne, elle est ajoutée à la validation ; introuvable, elle est décochée', async () => {
    const d = openDraft('libre', 1)
    await read(d, 'Jeu lu un')
    online.title = 'Le vrai titre'
    await searchSpines(d, slots, () => [])
    online.title = ''
    await read(d, 'Tranche illisible')
    await searchSpines(d, slots, () => [])
    expect(d.entries.map((e) => !!(e as SpineEntry).skip)).toEqual([false, true])
    expect(await db.cds.count()).toBe(0)
    expect(await applyDraft(d, slots, settings.furniture)).toHaveLength(1)
    expect(await row()).toEqual(['Le vrai titre'])
  })
  it('le titre trouvé en ligne est déjà dans la collection : pas de doublon', async () => {
    const owned = item({ title: 'Le vrai titre' })
    await db.cds.add(owned)
    const d = openDraft('libre', 1)
    await read(d, 'Vrai')
    online.title = 'Le vrai titre'
    await searchSpines(d, slots, () => [owned])
    expect(d.entries).toMatchObject([{ kind: 'cd', cdId: owned.id }])
  })
})

describe('valider puis annuler', () => {
  it('« Laisser là-bas », « Retirer » et les autres rangées du niveau', async () => {
    const stay = item({ title: 'Reste', location: at(FREE, 2, 1) })
    const come = item({ title: 'Vient', location: at(FREE, 2, 2) })
    const next = item({ title: 'Voisin', location: at(FREE, 2, 3) })
    const gone = item({ title: 'Parti', location: at(FREE, 1, 1), shelvedAt: 3 })
    const right = item({ title: 'Autre case', location: at(FREE, 1, 1, 2) })
    const before = [stay, come, next, gone, right]
    await db.cds.bulkAdd(before)
    const d = openDraft('libre', 1)
    await read(d, 'Reste', 'Vient', 'Autre case')
    ;(d.entries[0] as OwnedEntry).stay = true
    d.gone.push(gone.id)
    await applyDraft(d, slots, settings.furniture)
    expect(await row()).toEqual(['Vient', 'Autre case'])
    expect(await row(slots[1].id)).toEqual([])
    expect(await row('libre:2-1-1-1')).toEqual(['Reste', 'Voisin'])
    expect((await get(gone.id)).location).toBeUndefined()
    // « Annuler » : chacun reprend sa place d'avant.
    const added = item({ title: 'Ajouté depuis', location: at(FREE, 1, 3) })
    await db.cds.add(added)
    await undoLevel(lastSnapshot()!, settings.furniture)
    for (const c of before) expect((await get(c.id)).location).toEqual(c.location)
    expect((await get(gone.id)).shelvedAt).toBe(3)
    expect((await get(added.id)).location).toBeUndefined()
    expect(lastSnapshot()).toBeNull()
  })
})
