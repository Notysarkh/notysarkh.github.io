import 'fake-indexeddb/auto'
import { afterEach, describe, expect, it } from 'vitest'
import { db } from '../db/database'
import type { Cd } from '../db/types'
import { mergeDeleted } from './backup'
import { deleteCd, ownersOf, setOwner } from './collection'
import { householdFileName, importHousehold, isHouseholdText, lastArranged } from './household'
import { saveSetting, settings } from './settings'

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

  it('« À qui » : prénom enregistré, vide = commun', async () => {
    await db.cds.add(item('test-o'))
    await setOwner('test-o', ' Julie ')
    expect((await db.cds.get('test-o'))?.owner).toBe('Julie')
    expect(ownersOf([{ owner: 'Zoé' }, { owner: 'Julie' }, {}, { owner: 'Julie' }])).toEqual(['Julie', 'Zoé'])
    await setOwner('test-o', '')
    expect((await db.cds.get('test-o'))?.owner).toBeUndefined()
  })
})
