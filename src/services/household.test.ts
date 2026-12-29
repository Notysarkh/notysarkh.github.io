import 'fake-indexeddb/auto'
import { afterEach, describe, expect, it } from 'vitest'
import { db } from '../db/database'
import type { Cd } from '../db/types'
import { mergeDeleted } from './backup'
import { deleteCd, ownersOf, restoreCd, setOwner } from './collection'
import { offerUndo, runUndo, undoOffer } from './undo'
import { householdFileName, householdStatus, importHousehold, isHouseholdText, lastArranged, syncAge } from './household'
import { saveSetting, settings } from './settings'
import { buildPlan } from '../classification/engine'
import { defaultRules } from '../classification/themes'
import { defaultFurniture } from '../layout/furniture'
import { applyLayout, computeLayout, releasePlacement } from './layout'

// Synchro du foyer : fusion des collections de deux téléphones, suppressions comprises. Données marquées TEST.

const item = (id: string, extra: Partial<Cd> = {}): Cd =>
  ({
    id,
    artist: 'Artiste TEST',
    artistSort: 'TEST',
    title: `Titre TEST ${id}`,
    genres: [],
    styles: [],
    format: 'standard',
    discCount: 1,
    thicknessMm: 10,
    coverUrls: [],
    isCompilation: false,
    status: 'identifie',
    confidence: 100,
    confidenceReasons: [],
    source: 'manuel',
    createdAt: 1,
    updatedAt: 1,
    ...extra,
  }) as Cd

const fileOf = (cds: Cd[], extra: Record<string, unknown> = {}) =>
  JSON.stringify({ format: 'trieur-cd', version: 1, exportedAt: '', cds, ...extra })

afterEach(async () => {
  await db.cds.where('id').startsWith('test-').delete()
  await saveSetting('deletedItems', [])
})

describe('Synchro du foyer', () => {
  it('reconnaît une collection complète', () => {
    expect(isHouseholdText(fileOf([]))).toBe(true)
    expect(isHouseholdText('{"app":"mediamwa-collection","items":[]}')).toBe(false)
    expect(isHouseholdText('pas du json')).toBe(false)
    expect(householdFileName(Date.UTC(2026, 11, 13))).toBe('foyer-mediamwa-2026-12-13.txt')
  })

  it('ajoute un objet sans date de modification qui n’a jamais été supprimé', async () => {
    const old = item('test-sans-date', { updatedAt: undefined as unknown as number })
    const r = await importHousehold(fileOf([old]))
    expect(r.added).toBe(1)
    expect(await db.cds.get('test-sans-date')).toBeTruthy()
  })

  it('fusionne les suppressions (la plus récente l’emporte)', () => {
    expect(
      mergeDeleted(
        [{ id: 'a', at: 5 }],
        [
          { id: 'a', at: 9 },
          { id: 'b', at: 2 },
        ],
      ),
    ).toEqual([
      { id: 'a', at: 9 },
      { id: 'b', at: 2 },
    ])
  })

  it('retient la date du dernier rangement', () => {
    expect(lastArranged({})).toBe(0)
    expect(lastArranged({ layoutAppliedAt: 5, bookLayoutAppliedAt: 8 })).toBe(8)
  })

  it('ajoute les objets de l’autre, garde la fiche la plus récente', async () => {
    await db.cds.bulkAdd([item('test-1', { updatedAt: 10, title: 'Ici' }), item('test-2')])
    const r = await importHousehold(fileOf([item('test-1', { updatedAt: 20, title: 'Là-bas' }), item('test-3')]))
    expect(r).toMatchObject({ added: 1, updated: 1, unchanged: 0 })
    expect((await db.cds.get('test-1'))?.title).toBe('Là-bas')
    expect(await db.cds.count()).toBe(3)
  })

  it('transmet une suppression, sauf si l’objet a été modifié ici depuis', async () => {
    await db.cds.bulkAdd([item('test-a', { updatedAt: 10 }), item('test-b', { updatedAt: 50 })])
    const r = await importHousehold(
      fileOf([], {
        deleted: [
          { id: 'test-a', at: 20 },
          { id: 'test-b', at: 20 },
        ],
      }),
    )
    expect(r.deleted).toBe(1)
    expect(await db.cds.get('test-a')).toBeUndefined()
    expect(await db.cds.get('test-b')).toBeDefined()
    expect(settings.deletedItems.map((d) => d.id).sort()).toEqual(['test-a', 'test-b'])
  })

  it('ne recrée pas un objet supprimé ici', async () => {
    await db.cds.add(item('test-x', { updatedAt: 10 }))
    await deleteCd('test-x')
    expect(settings.deletedItems.some((d) => d.id === 'test-x')).toBe(true)
    const r = await importHousehold(fileOf([item('test-x', { updatedAt: 10 })]))
    expect(r.added).toBe(0)
    expect(await db.cds.get('test-x')).toBeUndefined()
  })

  it('« Annuler » une suppression : la fiche revient et n’est plus retenue comme supprimée', async () => {
    await db.cds.add(item('test-u', { location: { furnitureId: 'f', slotId: 'f:1-1-1-1', position: 3 } as Cd['location'] }))
    const before = (await db.cds.get('test-u'))!
    await deleteCd('test-u')
    offerUndo('supprimé TEST', () => restoreCd(before))
    expect(undoOffer.value?.text).toBe('supprimé TEST')
    await runUndo()
    expect(undoOffer.value).toBeNull()
    const back = await db.cds.get('test-u')
    expect(back?.location?.position).toBe(3)
    expect(back!.updatedAt).toBeGreaterThan(1)
    expect(settings.deletedItems.some((d) => d.id === 'test-u')).toBe(false)
  })

  it('« À qui » : prénom enregistré, vide = commun', async () => {
    await db.cds.add(item('test-o'))
    await setOwner('test-o', ' Julie ')
    expect((await db.cds.get('test-o'))?.owner).toBe('Julie')
    expect(ownersOf([{ owner: 'Zoé' }, { owner: 'Julie' }, {}, { owner: 'Julie' }])).toEqual(['Julie', 'Zoé'])
    await setOwner('test-o', '')
    expect((await db.cds.get('test-o'))?.owner).toBeUndefined()
  })
})

describe('état de la synchro du foyer', () => {
  const s = (sent: number, received = 0, deleted: { id: string; at: number }[] = []) => ({
    householdSentAt: sent,
    householdReceivedAt: received,
    deletedItems: deleted,
  })
  it('jamais envoyé : rien en attente, dernier échange = la réception', () => {
    expect(householdStatus([{ updatedAt: 50 }], s(0, 30))).toEqual({ lastSync: 30, pending: 0 })
  })
  it('compte les fiches modifiées et les suppressions depuis le dernier envoi', () => {
    const cds = [{ updatedAt: 5 }, { updatedAt: 20 }, { updatedAt: 25 }]
    expect(
      householdStatus(
        cds,
        s(10, 15, [
          { id: 'TEST-x', at: 12 },
          { id: 'TEST-y', at: 3 },
        ]),
      ),
    ).toEqual({ lastSync: 15, pending: 3 })
  })
  it('l’âge du dernier échange en mots', () => {
    const now = new Date(2026, 11, 13, 22, 0).getTime()
    expect(syncAge(new Date(2026, 11, 13, 1, 0).getTime(), now)).toBe('aujourd’hui')
    expect(syncAge(new Date(2026, 11, 12, 23, 0).getTime(), now)).toBe('hier')
    expect(syncAge(new Date(2026, 11, 10, 9, 0).getTime(), now)).toBe('il y a 3 jours')
  })
  it('une réception du foyer est notée (réglage local, remis à zéro ensuite)', async () => {
    const before = settings.householdReceivedAt
    await importHousehold(JSON.stringify({ format: 'trieur-cd', version: 1, cds: [] }))
    expect(settings.householdReceivedAt).toBeGreaterThan(0)
    await saveSetting('householdReceivedAt', before)
  })
})

describe('ce qui doit passer à l’autre téléphone', () => {
  const RULES = ['classification', 'classificationAppliedAt', 'layoutAppliedAt', 'furniture', 'layout'] as const
  const before = JSON.parse(JSON.stringify(settings)) as typeof settings
  afterEach(async () => {
    for (const k of RULES) await saveSetting(k, before[k])
  })
  const updatedAt = async (id: string) => (await db.cds.get(id))!.updatedAt

  it('« À qui » et un objet à replacer sont datés', async () => {
    const place = { furnitureId: 'TEST', slotId: 'TEST:1-1-1-1', position: 1 }
    await db.cds.bulkAdd([item('test-o'), item('test-p', { location: place })])
    await setOwner('test-o', 'Julie')
    await releasePlacement((await db.cds.get('test-p'))!, false)
    expect((await db.cds.get('test-p'))?.location).toBeUndefined()
    expect(await updatedAt('test-o')).toBeGreaterThan(1)
    expect(await updatedAt('test-p')).toBeGreaterThan(1)
  })

  it('un nouveau rangement date les objets qu’il déplace', async () => {
    await db.cds.add(item('test-r'))
    const apply = async (position: number) => {
      const plan = buildPlan(await db.cds.toArray(), defaultRules())
      const at = { furnitureId: 'TEST', slotId: 'TEST:1-1-1-1', position }
      return applyLayout(plan, { ...computeLayout(plan, 'cd'), placement: new Map([['test-r', at]]) }, 'cd')
    }
    await apply(1)
    // Déjà classé : cette fois, seule sa place change.
    await db.cds.update('test-r', { updatedAt: 1 })
    await apply(2)
    expect((await db.cds.get('test-r'))?.location?.position).toBe(2)
    expect(await updatedAt('test-r')).toBeGreaterThan(1)
  })

  it('le dernier rangement l’emporte : repris s’il est plus récent, ignoré s’il est plus ancien', async () => {
    const mine = settings.furniture
    const theirs = [{ ...defaultFurniture()[0], id: 'meuble-cd', name: 'Meuble TEST' }]
    const names = () => settings.furniture.map((f) => f.name)
    await saveSetting('layoutAppliedAt', 50)
    await importHousehold(fileOf([], { furniture: theirs, layoutAppliedAt: 40 }))
    expect(settings.furniture).toEqual(mine)
    await importHousehold(fileOf([], { furniture: theirs, layoutAppliedAt: 60 }))
    expect(names()).toContain('Meuble TEST')
  })
})
