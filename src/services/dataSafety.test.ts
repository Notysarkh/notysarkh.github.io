import 'fake-indexeddb/auto'
import { beforeEach, describe, expect, it } from 'vitest'
import { db } from '../db/database'
import type { Cd, CdDraft } from '../db/types'
import { toList } from '../lib/formInput'
import { buildBackup, importBackup } from './backup'
import { purchaseDraft } from './brocante'
import { brocante, restoreBrocante, saveBrocante } from './brocanteStore'
import { deleteMany } from './bulk'
import { addCd, addTags, deleteCd, replaceIdentity, restoreCd } from './collection'
import { buildCsv, importCsvText } from './csvExport'
import { sellItem } from './sales'
import { saveErrorOf } from './saveError'
import { reloadSetting, saveSetting, settings } from './settings'
import { runUndo } from './undo'

// Bugs de la revue du 22/12/2026 : chacun a été reproduit avant d'être corrigé.

const draft = (o: Partial<CdDraft> = {}): CdDraft => ({
  artist: 'A',
  artistSort: 'A',
  title: 'T',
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
  ...o,
})
const get = async (id: string) => (await db.cds.get(id))!
const tick = () => new Promise((r) => setTimeout(r, 5))

beforeEach(async () => {
  await db.cds.clear()
  await saveSetting('deletedItems', [])
  await saveSetting('soldItems', [])
})

describe('restaurer une sauvegarde', () => {
  it('ramène les objets supprimés depuis, mais pas pour une synchro du foyer', async () => {
    for (const title of ['un', 'deux', 'trois']) await addCd(draft({ title }))
    const file = await buildBackup()
    await tick()
    await deleteMany(await db.cds.toArray(), () => '')
    expect((await importBackup(file)).added).toBe(0)
    expect((await importBackup(file, false, true)).added).toBe(3)
    expect(settings.deletedItems).toEqual([])
    // Revenu pour de bon : le fichier d'un autre téléphone qui l'a supprimé avant ne l'enlève plus.
    expect((await importBackup(file)).deleted).toBe(0)
    expect(await db.cds.count()).toBe(3)
  })
  it('laisse supprimé ce que le fichier ne contient pas', async () => {
    const file = await buildBackup()
    await deleteCd(await addCd(draft()))
    await importBackup(file, false, true)
    expect(await db.cds.count()).toBe(0)
    expect(settings.deletedItems).toHaveLength(1)
  })
})

it('corriger une fiche efface l’ancienne identité et garde ce qui est à moi', async () => {
  const id = await addCd(
    draft({ media: 'livre', title: 'Astérix', series: 'Astérix', volume: 3, year: 1963, bnfArk: 'x', notes: 'dédicacé' }),
  )
  await db.cds.update(id, { tags: ['a'], purchase: { price: 2 } })
  await replaceIdentity(id, draft({ media: 'livre', title: 'Roman', series: undefined }))
  const cd = await get(id)
  expect(cd).toMatchObject({ title: 'Roman', notes: 'dédicacé', tags: ['a'], purchase: { price: 2 } })
  for (const k of ['series', 'volume', 'year', 'bnfArk'] as const) expect(cd[k]).toBeUndefined()
})

describe('réglages', () => {
  it('relit une liste changée par une autre fenêtre', async () => {
    await db.settings.put({ key: 'gapsIgnored', value: ['autre fenêtre'] })
    await reloadSetting('gapsIgnored')
    expect(settings.gapsIgnored).toEqual(['autre fenêtre'])
    await saveSetting('gapsIgnored', [])
  })
  it('ne garde pas en mémoire ce qui n’a pas pu être enregistré', async () => {
    const put = db.settings.put
    db.settings.put = (() => Promise.reject(new DOMException('', 'QuotaExceededError'))) as unknown as typeof put
    await expect(saveSetting('shareName', 'raté')).rejects.toThrow()
    db.settings.put = put
    expect(settings.shareName).toBe('')
  })
  it('reconnaît un enregistrement raté, pas une requête annulée', () => {
    expect(saveErrorOf({ name: 'AbortError', inner: { name: 'QuotaExceededError' } })).toBe('plein')
    expect(saveErrorOf({ name: 'DatabaseClosedError' })).toBe('echec')
    expect(saveErrorOf(new DOMException('', 'AbortError'))).toBeNull()
    expect(saveErrorOf(new Error('réseau'))).toBeNull()
  })
})

describe('tableur', () => {
  const full = () =>
    draft({
      genres: ['Folk, World, & Country'],
      contents: ['Le Bon, la Brute et le Truand', 'Django'],
      forTrade: true,
      noBox: true,
      purchase: { price: 2, date: 1_700_000_123_456, place: 'Brocante' },
      scores: { metacritic: 80 },
    })
  const edit = async (column: string, value: string) => {
    const [h, l] = (await (await buildCsv()).text()).split('\r\n')
    const cells = l.split(';')
    cells[
      h
        .replace('\uFEFF', '')
        .split(';')
        .findIndex((x) => x.startsWith(column))
    ] = value
    return importCsvText([h, cells.join(';')].join('\r\n'))
  }
  it('réimporté tel quel, ne change rien', async () => {
    const id = await addCd(full())
    const before = await get(id)
    await tick()
    expect(await importCsvText(await (await buildCsv()).text())).toMatchObject({ updated: 0, unchanged: 1 })
    expect(await get(id)).toEqual(before)
  })
  it('garde les virgules des genres et des titres sur un autre appareil', async () => {
    const id = await addCd(full())
    const csv = await (await buildCsv()).text()
    await db.cds.clear()
    await importCsvText(csv)
    expect(await get(id)).toMatchObject({ genres: ['Folk, World, & Country'], contents: ['Le Bon, la Brute et le Truand', 'Django'] })
  })
  it('« non » décoche, une valeur incompréhensible ne change rien', async () => {
    const id = await addCd(full())
    expect((await edit('À échanger', 'peut-être')).unchanged).toBe(1)
    expect((await edit('À échanger', 'non')).updated).toBe(1)
    const cd = await get(id)
    expect(cd.forTrade).toBeUndefined()
    expect(cd.noBox).toBe(true)
  })
  it('changer le prix payé garde la date et le lieu', async () => {
    const id = await addCd(full())
    await edit('Prix payé', '3')
    expect((await get(id)).purchase).toEqual({ price: 3, date: 1_700_000_123_456, place: 'Brocante' })
  })
  it('champ « genres » du formulaire', () => {
    expect(toList('Rock, folk, world, & country, Pop')).toEqual(['Rock', 'Folk, World, & Country', 'Pop'])
    expect(toList('Folk, Rock')).toEqual(['Folk', 'Rock'])
  })
})

describe('brocante', () => {
  it('un 2e exemplaire ne reprend pas ce qui est propre au premier', async () => {
    const id = await addCd(
      draft({ media: 'societe', missingPieces: '2 pions', boardCondition: 'incomplet', pileStatus: 'fini', owner: 'TEST' }),
    )
    const cd = await get(id)
    const d = await purchaseDraft({ id: 1, at: 1, media: 'societe', draft: cd, exact: [cd], sameWork: [], state: 'pret' }, {})
    for (const k of ['missingPieces', 'boardCondition', 'pileStatus', 'owner'] as const) expect(d[k]).toBeUndefined()
  })
  it('la liste survit à la fermeture de l’appli, pas au lendemain', async () => {
    const at = 1_000_000
    brocante.items = [{ id: 4, at, exact: [], sameWork: [], state: 'recherche' }]
    brocante.nextId = 5
    await saveBrocante(at)
    brocante.items = []
    await restoreBrocante(at + 25 * 3600_000)
    expect(brocante.items).toEqual([])
    await restoreBrocante(at + 3600_000)
    expect(brocante).toMatchObject({ nextId: 5, items: [{ id: 4, state: 'erreur' }] })
  })
})

it('plusieurs étiquettes collées d’un coup sont toutes gardées', async () => {
  const id = await addCd(draft())
  await Promise.all([addTags(id, ['alpha', ' beta', '']), addTags(id, ['gamma'])])
  expect((await get(id)).tags).toEqual(['alpha', 'beta', 'gamma'])
})

describe('numéros de place', () => {
  const ids = ['p1', 'p2', 'p3', 'p4', 'p5']
  const positions = async () => (await db.cds.bulkGet(ids)).map((c) => c?.location?.position)
  beforeEach(async () => {
    for (const [i, id] of ids.entries()) {
      await addCd(draft(), id)
      await db.cds.update(id, { location: { furnitureId: 'f', slotId: 's', position: i + 1 } })
    }
  })
  it('se resserrent après une suppression, et reviennent avec « Annuler »', async () => {
    const cd = (await db.cds.get('p2')) as Cd
    await deleteCd('p2')
    expect(await positions()).toEqual([1, undefined, 2, 3, 4])
    await restoreCd(cd)
    expect(await positions()).toEqual([1, 2, 3, 4, 5])
  })
  it('pareil pour plusieurs objets d’un coup', async () => {
    await deleteMany((await db.cds.bulkGet(['p4', 'p1', 'p2'])) as Cd[], () => '')
    expect(await positions()).toEqual([undefined, undefined, 1, undefined, 2])
    await runUndo()
    expect(await positions()).toEqual([1, 2, 3, 4, 5])
  })
  it('et une sauvegarde restaurée rouvre leur place', async () => {
    const file = await buildBackup()
    await tick()
    await deleteCd('p2')
    await deleteCd('p3')
    await importBackup(file, false, true)
    expect(await positions()).toEqual([1, 2, 3, 4, 5])
  })
  it('et après une vente', async () => {
    await sellItem('p1', {})
    expect(await positions()).toEqual([undefined, 1, 2, 3, 4])
  })
})
