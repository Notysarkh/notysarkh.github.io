import 'fake-indexeddb/auto'
import { afterEach, describe, expect, it } from 'vitest'
import { db } from '../db/database'
import type { Cd } from '../db/types'
import { borrowersOf, deleteMany, lendMany, markShelved, setOwnerMany, toggleTagMany, toggleTrade } from './bulk'
import { saveSetting, settings } from './settings'
import { runUndo, undoOffer } from './undo'
import { searchAll, searchItems } from './globalSearch'

// Lot C : actions groupées (sélection par appui long) et recherche dans tous les univers.

let n = 0
const item = (extra: Partial<Cd>): Cd =>
  ({
    id: `bulk-test-${++n}`,
    artist: 'X',
    artistSort: 'X',
    title: `T${n}`,
    genres: [],
    styles: [],
    format: 'autre',
    discCount: 1,
    thicknessMm: 10,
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
const text = (k: number) => `${k} objets`

async function put(...items: Cd[]) {
  await db.cds.bulkPut(items)
  return items
}
const get = (id: string) => db.cds.get(id)

afterEach(async () => {
  await db.cds.where('id').startsWith('bulk-test-').delete()
  // Seulement la clé touchée par le test (jamais toute la table des réglages).
  await saveSetting(
    'deletedItems',
    settings.deletedItems.filter((d) => !d.id.startsWith('bulk-test-')),
  )
  undoOffer.value = null
})

describe('actions groupées', () => {
  it('« Rangé » ne touche que les objets qui ont une place, et « Annuler » remet comme avant', async () => {
    const [a, b] = await put(item({ location: { furnitureId: 'f', slotId: 's', position: 1 } }), item({}))
    expect(await markShelved([a, b], text)).toBe(1)
    expect((await get(a.id))!.shelvedAt).toBeGreaterThan(0)
    expect((await get(a.id))!.updatedAt).toBeGreaterThan(0)
    expect((await get(b.id))!.updatedAt).toBe(0)
    expect(undoOffer.value?.text).toBe('1 objets')
    await runUndo()
    expect((await get(a.id))!.shelvedAt).toBeUndefined()
  })

  it('« À qui » met le prénom, vide = commun, et met updatedAt à jour', async () => {
    const [a, b] = await put(item({ owner: 'Léa' }), item({}))
    expect(await setOwnerMany([a, b], ' Tom ', text)).toBe(2)
    expect((await get(a.id))!.owner).toBe('Tom')
    expect((await get(b.id))!.updatedAt).toBeGreaterThan(0)
    await runUndo()
    expect((await get(a.id))!.owner).toBe('Léa')
    expect((await get(b.id))!.owner).toBeUndefined()
    expect(await setOwnerMany([(await get(a.id))!], '', text)).toBe(1)
    expect((await get(a.id))!.owner).toBeUndefined()
  })

  it('« À échanger » : mis à tous, puis retiré quand tous le sont', async () => {
    const [a, b] = await put(item({ forTrade: true }), item({}))
    let on: boolean | undefined
    expect(await toggleTrade([a, b], (k, o) => ((on = o), text(k)))).toBe(1)
    expect(on).toBe(true)
    const both = [(await get(a.id))!, (await get(b.id))!]
    expect(both.every((c) => c.forTrade)).toBe(true)
    expect(await toggleTrade(both, (k, o) => ((on = o), text(k)))).toBe(2)
    expect(on).toBe(false)
    expect((await get(a.id))!.forTrade).toBeUndefined()
  })

  it('« Étiquette » : ajoutée à ceux qui ne l’ont pas, puis retirée à tous ; « Annuler » remet comme avant', async () => {
    const [a, b] = await put(item({ tags: ['dedicace'] }), item({ tags: ['Collector'] }))
    let res = await toggleTagMany([a, b], 'Dédicacé', text)
    expect(res).toEqual({ n: 1, on: true })
    expect((await get(a.id))!.tags).toEqual(['dedicace'])
    expect((await get(b.id))!.tags).toEqual(['Collector', 'Dédicacé'])
    expect((await get(b.id))!.updatedAt).toBeGreaterThan(0)
    await runUndo()
    expect((await get(b.id))!.tags).toEqual(['Collector'])
    const both = [(await get(a.id))!, (await get(b.id))!]
    await toggleTagMany(both, 'Dédicacé', text)
    undoOffer.value = null
    res = await toggleTagMany([(await get(a.id))!, (await get(b.id))!], 'dédicacé', text)
    expect(res).toEqual({ n: 2, on: false })
    // Un 2e appui la remettrait à tous : pas d'« Annuler ».
    expect(undoOffer.value).toBeNull()
    expect((await get(a.id))!.tags).toBeUndefined()
    expect((await get(b.id))!.tags).toEqual(['Collector'])
    // Étiquette tapée : toujours un ajout, même si tous l'ont déjà.
    expect((await toggleTagMany([(await get(b.id))!], 'Collector', text, true)).n).toBe(0)
  })

  it('« Prêter » puis « Rendus »', async () => {
    const [a, b] = await put(item({}), item({ loan: { to: 'Tom', at: 1 } }))
    expect(await lendMany([a, b], 'Léa', text)).toBe(2)
    expect((await get(b.id))!.loan?.to).toBe('Léa')
    await runUndo()
    expect((await get(b.id))!.loan).toEqual({ to: 'Tom', at: 1 })
    expect(await lendMany([a, (await get(b.id))!], '', text)).toBe(1)
    expect((await get(b.id))!.loan).toBeUndefined()
    expect(borrowersOf([{ loan: { to: 'Tom', at: 1 } }, {}, { loan: { to: 'Ana', at: 1 } }, { loan: { to: 'Tom', at: 2 } }])).toEqual([
      'Ana',
      'Tom',
    ])
  })

  it('« Supprimer » retient les suppressions pour le foyer, « Annuler » remet les fiches', async () => {
    const items = await put(item({ title: 'Garder' }), item({}))
    expect(await deleteMany(items, text)).toBe(2)
    expect(await get(items[0].id)).toBeUndefined()
    expect(settings.deletedItems.filter((d) => d.id.startsWith('bulk-test-'))).toHaveLength(2)
    await runUndo()
    expect((await get(items[0].id))!.title).toBe('Garder')
    expect(settings.deletedItems.filter((d) => d.id.startsWith('bulk-test-'))).toHaveLength(0)
  })
})

describe('recherche dans tous les univers', () => {
  const all = [
    item({ media: 'cd', title: 'Zelda Symphony', artist: 'Orchestre' }),
    item({ media: 'jeu', title: 'The Legend of Zelda', platform: 'switch', barcode: '0045496420277' }),
    item({ media: 'livre', title: 'Zelda : l’encyclopédie' }),
    item({ media: 'jeu', title: 'Mario Kart' }),
  ]
  it('regroupe par univers, le plus rempli de la collection d’abord, avec fautes de frappe', () => {
    const groups = searchAll(all, 'zelfa')
    expect(groups.map((g) => g.media)).toEqual(['jeu', 'cd', 'livre'])
    expect(groups.find((g) => g.media === 'jeu')!.total).toBe(1)
  })
  it('limite chaque groupe sans perdre le total', () => {
    const many = Array.from({ length: 8 }, (_, i) => item({ media: 'livre', title: `Astérix ${i}` }))
    const [g] = searchAll(many, 'asterix', 5)
    expect(g.items).toHaveLength(5)
    expect(g.total).toBe(8)
  })
  it('trouve par étiquette', () => {
    expect(searchItems([...all, item({ title: 'Signé', tags: ['Dédicacé'] })], 'dedicace').map((c) => c.title)).toEqual(['Signé'])
  })
  it('trouve par code-barres et par console', () => {
    expect(searchItems(all, '4549642027').map((c) => c.title)).toEqual(['The Legend of Zelda'])
    expect(searchItems(all, '   ')).toEqual([])
  })
})

describe('raccourcis de l’icône (appli Android)', () => {
  it('chaque raccourci ouvre son écran', async () => {
    const { shortcutRoute } = await import('./native')
    expect(shortcutRoute('io.github.notysarkh.mediamwa://scan')).toBe('/scan')
    expect(shortcutRoute('io.github.notysarkh.mediamwa://brocante')).toBe('/brocante')
    expect(shortcutRoute('io.github.notysarkh.mediamwa://search')).toBe('/?chercher=1')
    expect(shortcutRoute('io.github.notysarkh.mediamwa://autre')).toBeNull()
    expect(shortcutRoute('https://exemple.fr')).toBeNull()
    expect(shortcutRoute(undefined)).toBeNull()
  })
})

it('« Annuler » une action groupée passe aussi à l’autre téléphone du foyer', async () => {
  const [a] = await put(item({ updatedAt: 1 }))
  await setOwnerMany([a], 'TEST', text)
  await db.cds.update(a.id, { updatedAt: 1 })
  await runUndo()
  const back = (await get(a.id))!
  expect(back.owner).toBeUndefined()
  expect(back.updatedAt).toBeGreaterThan(1)
})
