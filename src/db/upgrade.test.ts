import 'fake-indexeddb/auto'
import Dexie from 'dexie'
import { expect, it } from 'vitest'
import { db } from './database'

// Un appareil resté sur une vieille version ouvre l'appli à jour : rien ne se perd, seuls les nettoyages prévus ont lieu.
// (Une base par test : la mise à jour n'a lieu qu'à la première ouverture.)

const item = (id: string, o: object = {}) => ({
  id,
  title: `Titre TEST ${id}`,
  artist: 'Artiste TEST',
  artistSort: 'TEST',
  genres: ['Rock'],
  styles: [],
  format: 'standard',
  thicknessMm: 10,
  confidenceReasons: [],
  updatedAt: 5,
  ...o,
})

const V1 = {
  cds: 'id, barcode, status, artistSort, mbReleaseGroupId, updatedAt',
  scans: 'id, barcode, state, scannedAt',
  settings: 'key',
}

/** Crée la base telle qu'elle était, puis l'ouvre avec l'appli d'aujourd'hui. */
async function upgradeFrom(version: number, stores: Record<string, string>, cds: object[]) {
  db.close()
  await Dexie.delete('trieur-cd')
  const old = new Dexie('trieur-cd')
  old.version(version).stores(stores)
  await old.table('cds').bulkAdd(cds)
  await old.table('scans').add({ id: 'TEST-scan', barcode: '1', state: 'trouve', scannedAt: 1 })
  await old.table('settings').put({ key: 'wishlist', value: ['TEST'] })
  old.close()
  await db.open()
  expect(await db.scans.count()).toBe(1)
  expect((await db.settings.get('wishlist'))?.value).toEqual(['TEST'])
  return db.cds.orderBy('id').toArray()
}

const V2 = { ...V1, cds: `${V1.cds}, themeId`, artists: 'mbArtistId' }
const mine = { notes: 'dédicacé', tags: ['TEST'], purchase: { price: 2 }, location: { furnitureId: 'f', slotId: 's', position: 3 } }

it('depuis la toute première version : chaque fiche est gardée entière', async () => {
  const cds = [item('a', mine), item('b')]
  expect(await upgradeFrom(1, V1, cds)).toEqual(cds)
})

it('depuis la version 2 : boîtier double corrigé, tout le reste gardé', async () => {
  const double = item('a', { ...mine, format: 'double', thicknessMm: 24 })
  expect(await upgradeFrom(2, V2, [double, item('b')])).toEqual([{ ...double, thicknessMm: 22 }, item('b')])
})

it('depuis la version 3 : seul le « Sans code-barres » mis d’office est retiré', async () => {
  const auto = item('a', { ...mine, confidenceReasons: ['Importé depuis une liste'] })
  const chosen = item('b', { noBarcode: true })
  expect(await upgradeFrom(3, V2, [{ ...auto, noBarcode: true }, chosen])).toEqual([auto, chosen])
})
