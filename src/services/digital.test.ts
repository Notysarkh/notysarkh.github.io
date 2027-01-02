import 'fake-indexeddb/auto'
import { afterEach, describe, expect, it } from 'vitest'
import { db } from '../db/database'
import type { Cd } from '../db/types'
import { cleanStore, digitalBadge, withoutStore, withStore } from '../lib/digital'
import { gameCopyText } from '../lib/gameInfo'
import { packLayout } from '../layout/packer'
import type { Plan } from '../classification/engine'
import { ownedAs, ownsObject, verdictOf } from './brocante'
import { lendMany } from './bulk'
import { buildBackup, importBackup } from './backup'
import { withoutBarcode } from './collection'
import { filterItems } from './collectionList'
import { buildCsv, importCsvText } from './csvExport'
import { digitalDraft, addStoreMany, removeStoreMany, setDigital } from './digital'
import { asDigital, digitalRows, guessMapping, knownExport, readTable, rowsToDrafts, zipCsvFiles } from './listImport'
import { missingOf } from './missingInfo'
import { estimatedValue } from './prices'
import { cancelSale, sellItem } from './sales'
import { saveSetting, settings } from './settings'
import { buildShare, parseShare } from './sharedCollection'

// « En numérique » : la fiche, ce qu'elle ne fait plus sans objet, et les imports de bibliothèques.

const cd = (extra: Partial<Cd> = {}): Cd =>
  ({
    id: 'd1',
    media: 'livre',
    artist: 'Frank Herbert',
    artistSort: 'Herbert, Frank',
    title: 'TEST Dune',
    genres: [],
    styles: [],
    format: 'autre',
    discCount: 1,
    thicknessMm: 25,
    coverUrls: [],
    isCompilation: false,
    status: 'identifie',
    confidence: 95,
    confidenceReasons: [],
    source: 'manuel',
    createdAt: 1,
    updatedAt: 1,
    ...extra,
  }) as Cd
const place = (position: number) => ({ furnitureId: 'f', slotId: 'f:1-1-1-1', position })
const only = { digital: { stores: ['Kindle'], only: true as const }, noBox: true }

afterEach(async () => {
  await db.cds.clear()
  await saveSetting('soldItems', [])
})

describe('services', () => {
  it('écriture habituelle, sans doublon', () => {
    expect(cleanStore(' steam ')).toBe('Steam')
    expect(cleanStore('Epic')).toBe('Epic Games')
    expect(cleanStore('My files')).toBe('fichiers')
    const d = withStore(withStore(undefined, 'kobo'), 'KOBO')
    expect(d).toEqual({ stores: ['Kobo'] })
    expect(withoutStore(d, 'Kobo')).toBeUndefined()
  })
  it('étiquette : « + Kobo » avec l’objet, « Kindle » seul', () => {
    expect(digitalBadge(cd({ digital: { stores: ['Kobo'] } }))).toBe('+ Kobo')
    expect(digitalBadge(cd(only))).toBe('Kindle')
    expect(digitalBadge(cd())).toBe('')
  })
})

describe('fiche', () => {
  it('numérique seul : la place est libérée, les voisins se resserrent ; annuler remet tout', async () => {
    const loan = { to: 'TEST', at: 5 }
    await db.cds.bulkAdd([cd({ location: place(1), shelvedAt: 9, loan }), cd({ id: 'd2', location: place(2) })])
    const undo = await setDigital('d1', { stores: ['Kindle'], only: true })
    expect(await db.cds.get('d1')).toMatchObject(only)
    expect((await db.cds.get('d1'))?.location).toBeUndefined()
    expect((await db.cds.get('d1'))?.loan).toBeUndefined()
    expect((await db.cds.get('d2'))?.location?.position).toBe(1)
    await undo!()
    const back = (await db.cds.get('d1'))!
    expect(back).toMatchObject({ location: place(1), shelvedAt: 9, loan })
    expect(back.digital).toBeUndefined()
    expect(back.noBox).toBeUndefined()
    expect((await db.cds.get('d2'))?.location?.position).toBe(2)
  })
  it('retour à objet + numérique : plus « sans boîte » ; un jeu en vrac le reste', async () => {
    await db.cds.bulkAdd([cd(only), cd({ id: 'v', media: 'jeu', noBox: true })])
    expect(await setDigital('d1', { stores: ['Kindle'] })).toBeUndefined()
    expect((await db.cds.get('d1'))?.noBox).toBeUndefined()
    await setDigital('v', { stores: ['Steam'] })
    expect((await db.cds.get('v'))?.noBox).toBe(true)
  })
  it('sans objet : ni valeur, ni code ou place manquants, ni prêt, ni état', async () => {
    const x = cd({ ...only, myValue: 12 })
    await db.cds.add(x)
    expect(estimatedValue(x)).toBeUndefined()
    expect(withoutBarcode(x)).toBe(false)
    expect(missingOf(x)).not.toEqual(expect.arrayContaining(['barcode']))
    expect(missingOf(x)).not.toEqual(expect.arrayContaining(['place']))
    expect(await lendMany([x], 'TEST', () => '')).toBe(0)
    expect(gameCopyText({ ...x, media: 'jeu' } as Cd)).toBe('')
    expect(filterItems([x], 'aRanger')).toEqual([])
    expect(filterItems([x, cd()], 'numerique')).toEqual([x])
  })
  it('rangement : ni dans les meubles, ni « à part »', () => {
    const cds = [cd(only), cd({ id: 'vrac', noBox: true })]
    const plan = {
      themes: [{ theme: { id: 't', name: 'T', color: '#000' }, cds, artists: [{ key: 'h', name: 'H', cds }] }],
      placement: new Map(),
    } as unknown as Plan
    const layout = packLayout(plan, [], settings.bookLayout, 'livre')
    expect(layout.apart.map((c) => c.id)).toEqual(['vrac'])
  })
  it('brocante : en numérique n’est pas un double', () => {
    expect(verdictOf({ exact: [cd(only)], sameWork: [] })).toBe('numerique')
    expect(ownsObject({ exact: [cd(only)] })).toBe(false)
    expect(verdictOf({ exact: [cd(only)], sameWork: [cd()] })).toBe('oeuvre')
    expect(ownedAs(cd(only))).toBe('en numérique (Kindle)')
    expect(ownedAs(cd({ year: 1970, digital: { stores: ['Kobo'] } }))).toBe('(édition 1970) + Kobo')
  })
  it('vendu alors que je l’ai aussi en numérique : la fiche reste, et la vente s’annule', async () => {
    await db.cds.add(cd({ digital: { stores: ['Kobo'] }, location: place(1) }))
    await sellItem('d1', { price: 3 })
    expect(await db.cds.get('d1')).toMatchObject({ digital: { stores: ['Kobo'], only: true } })
    expect(settings.soldItems).toHaveLength(1)
    // Synchro du foyer : la fiche restée n'est pas prise pour l'objet vendu, et la vente est gardée.
    await importBackup(await buildBackup())
    expect(await db.cds.count()).toBe(1)
    expect(settings.soldItems).toHaveLength(1)
    const redo = await cancelSale(settings.soldItems[0].item.id)
    expect((await db.cds.get('d1'))?.digital).toEqual({ stores: ['Kobo'] })
    expect((await db.cds.get('d1'))?.noBox).toBeUndefined()
    await redo!()
    expect((await db.cds.get('d1'))?.digital?.only).toBe(true)
  })
  it('partage : le proche voit « en numérique »', () => {
    const back = parseShare(JSON.stringify(buildShare([cd(only), cd({ id: 'o', digital: { stores: ['Kobo'] } })], [], 'TEST', 'x')))
    expect(back.items.map((i) => i.d)).toEqual([true, undefined])
  })
  it('tableur : aller-retour, et passage à numérique seul', async () => {
    await db.cds.bulkAdd([cd(only), cd({ id: 'o', title: 'TEST Autre', digital: { stores: ['Kobo', 'fichiers'] } })])
    const text = await (await buildCsv()).text()
    expect(text).toContain('Kindle (seul)')
    expect(text).toContain('Kobo | Mes fichiers')
    expect(await importCsvText(text)).toMatchObject({ updated: 0, unchanged: 2 })
    await importCsvText(text.replace('Kindle (seul)', 'Kindle').replace('Kobo | Mes fichiers', 'Kobo (seul)'))
    expect((await db.cds.get('d1'))?.digital).toEqual({ stores: ['Kindle'] })
    expect((await db.cds.get('d1'))?.noBox).toBeUndefined()
    expect(await db.cds.get('o')).toMatchObject({ digital: { stores: ['Kobo'], only: true }, noBox: true })
  })
})

const read = (csv: string) => {
  const table = readTable(csv)
  const app = knownExport(table.headers)!
  return { app, rows: rowsToDrafts(table.rows, guessMapping(table.headers, app.media), app.media) }
}

describe('imports (fichiers inventés, d’après la documentation)', () => {
  it('Calibre : auteurs, série et tome', () => {
    const { app, rows } = read(
      'author_sort,authors,comments,cover,isbn,publisher,pubdate,rating,series,series_index,title,title_sort,uuid\n' +
        '"A, B","Alice TEST & Bob TEST",<p>Résumé</p>,/x/cover.jpg,,Éditeur TEST,2011-05-01T00:00:00+00:00,,Cycle TEST,2.0,TEST Deux,"Deux",u1\n',
    )
    expect(app).toMatchObject({ app: 'calibre', store: 'fichiers' })
    const d = asDigital(rows[0], app.store!).draft
    expect(d).toMatchObject({
      title: 'TEST Deux',
      artist: 'Alice TEST, Bob TEST',
      year: 2011,
      series: 'Cycle TEST',
      volume: 2,
      digital: { stores: ['fichiers'], only: true },
      noBox: true,
    })
    expect(d.notes).toBeUndefined()
  })
  it('Kindle : titre sans l’édition, date d’achat, doublons retirés, fiche déjà là complétée', () => {
    const { app, rows } = read(
      'ASIN,Title,OrderId,OrderDate\nB1,TEST Dune (French Edition),1,2023-05-02T10:00:00Z\nB1,TEST Dune (French Edition),2,2023-05-02T10:00:00Z\nB2,TEST Neuf,3,2024-01-01T00:00:00Z\nB3,TEST Vu,4,\n',
    )
    expect(app.app).toBe('kindle')
    const mine = cd()
    const r = digitalRows(rows, 'Kindle', [mine, cd({ id: 'vu', title: 'TEST Vu', ...only })])
    expect(r.known).toBe(1)
    expect(r.rows.map((x) => [x.draft.title, x.mine?.id])).toEqual([
      ['TEST Dune', 'd1'],
      ['TEST Neuf', undefined],
    ])
    expect(new Date(r.rows[1].draft.purchase!.date!).getFullYear()).toBe(2024)
  })
  it('archive Amazon : seulement la liste des livres', () => {
    expect(zipCsvFiles(['a/Autre.csv', 'Digital-Ordering.1/Digital Items.csv', 'b.csv']).map((f) => f.name)).toEqual([
      'Digital-Ordering.1/Digital Items.csv',
    ])
  })
  it('Playnite et GOG Galaxy : service ligne par ligne, jeu PC ; même jeu ailleurs signalé', () => {
    const playnite = read('Name,Source,Platform,Release Date,Playtime\nTEST Hades,Epic,PC (Windows),2020-09-17,10\nTEST Jeu,,,,0\n')
    expect(playnite.app.app).toBe('playnite')
    const sw = cd({ id: 's', media: 'jeu', title: 'TEST Hades', platform: 'switch' })
    const [hades, jeu] = digitalRows(playnite.rows, 'Steam', [sw]).rows
    expect(hades).toMatchObject({ mine: undefined, elsewhere: ['switch'] })
    expect(hades.draft).toMatchObject({ platform: 'pc', year: 2020, digital: { stores: ['Epic Games'], only: true } })
    expect(hades.draft.purchase).toBeUndefined()
    expect(jeu.draft).toMatchObject({ platform: 'pc', digital: { stores: ['Steam'] } })
    const galaxy = read(
      "title,platformList,releaseDate,developers,publishers\nTEST Witcher,\"['gog', 'steam']\",2015-05-18,Dev TEST,Pub TEST\n",
    )
    expect(galaxy.app.app).toBe('galaxy')
    expect(asDigital(galaxy.rows[0], 'GOG').draft).toMatchObject({ platform: 'pc', year: 2015, digital: { stores: ['GOG', 'Steam'] } })
  })
  it('ajoute le service aux fiches que j’ai, une seule fois', async () => {
    await db.cds.add(cd())
    expect(await addStoreMany(['d1', 'absent'], 'Kindle')).toEqual(['d1'])
    expect(await addStoreMany(['d1'], 'Kindle')).toEqual([])
    expect((await db.cds.get('d1'))?.digital).toEqual({ stores: ['Kindle'] })
  })
  it('le retire aussi, mais pas le dernier d’une fiche « Numérique seul » : elle deviendrait un objet', async () => {
    await db.cds.bulkAdd([cd({ digital: { stores: ['Kindle'] } }), cd({ id: 'd2', digital: { stores: ['Kindle'], only: true } })])
    expect(await removeStoreMany(['d1', 'd2'], 'Kindle')).toEqual(['d1'])
    expect((await db.cds.get('d1'))?.digital).toBeUndefined()
    expect((await db.cds.get('d2'))?.digital).toEqual({ stores: ['Kindle'], only: true })
  })
})

describe('ajout à la main', () => {
  it('sans objet : la fiche perd ce qui ne concerne que l’objet ; avec objet, rien ne change', () => {
    const { id: _id, createdAt: _c, updatedAt: _u, ...draft } = cd({ forTrade: true, condition: 'loose', region: 'pal' })
    const alone = digitalDraft({ ...draft, digital: { stores: ['Qobuz'], only: true } })
    expect(alone).toMatchObject({ digital: { stores: ['Qobuz'], only: true }, noBox: true })
    expect(['forTrade', 'condition', 'region'].filter((k) => k in alone)).toEqual([])
    const both = { ...draft, digital: { stores: ['Qobuz'] } }
    expect(digitalDraft(both)).toBe(both)
  })
})
