import 'fake-indexeddb/auto'
import { describe, expect, it } from 'vitest'
import { db } from '../db/database'
import type { Cd } from '../db/types'
import { buildCsv, importCsv, isOwnExport } from './csvExport'
import { lang } from '../i18n'

// L'export CSV contient tous les univers, et l'import les remet dans le bon univers.

const base = (extra: Partial<Cd>): Cd =>
  ({
    artist: 'X',
    artistSort: 'X',
    title: 'T',
    genres: [],
    styles: [],
    format: 'standard',
    discCount: 1,
    thicknessMm: 10.4,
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

describe('CSV de tous les univers', () => {
  it('exporte puis réimporte un CD, un livre et un jeu', async () => {
    await db.cds.bulkAdd([
      base({ id: 'c1', artist: 'Daft Punk', title: 'Discovery' }),
      base({
        id: 'l1',
        media: 'livre',
        artist: 'Goscinny',
        title: 'Astérix le Gaulois',
        bookKind: 'bd',
        series: 'Astérix',
        volume: 1,
        format: 'autre',
      }),
      base({
        id: 'j1',
        media: 'jeu',
        artist: 'Sony',
        title: 'Gran Turismo 4',
        platform: 'ps2',
        heightCm: 19,
        format: 'autre',
        barcode: '0711719630523',
      }),
    ])
    const csv = await (await buildCsv()).text()
    expect(csv).toMatch(/Univers/)
    expect(csv).toMatch(/Jeux vidéo;Sony;X;Gran Turismo 4/)
    expect(csv).toMatch(/PlayStation 2/)

    await db.cds.clear()
    const report = await importCsv(new File([csv], 'export.csv'))
    expect(report.added).toBe(3)
    expect(await db.cds.get('c1')).toMatchObject({ title: 'Discovery' })
    expect((await db.cds.get('c1'))?.media).toBeUndefined()
    expect(await db.cds.get('l1')).toMatchObject({ media: 'livre', bookKind: 'bd', series: 'Astérix', volume: 1 })
    expect(await db.cds.get('j1')).toMatchObject({ media: 'jeu', platform: 'ps2', heightCm: 19, barcode: '0711719630523' })

    // Réimporter le même fichier ne change rien.
    const again = await importCsv(new File([csv], 'export.csv'))
    expect(again.unchanged).toBe(3)

    // L'écran « Importer une liste » reconnaît ce fichier, mais pas une liste PriceCharting ni un tableur maison.
    expect(isOwnExport(csv)).toBe(true)
    expect(isOwnExport('id,product-name,console-name,loose-price\n1,Zelda,SNES,30')).toBe(false)
    expect(isOwnExport('Titre;Console;Prix payé\nZelda;SNES;12')).toBe(false)
  })

  it('en anglais : en-têtes et libellés anglais, relus dans les deux langues (même date d’achat)', async () => {
    await db.cds.clear()
    await db.cds.bulkAdd([
      base({
        id: 'v1',
        media: 'video',
        artist: 'Nolan',
        title: 'Inception',
        videoFormat: 'bluray',
        format: 'autre',
        status: 'a_verifier',
        purchase: { price: 4.5, date: new Date(2026, 2, 7, 12).getTime(), place: 'Brocante' },
      }),
      base({ id: 'c2', artist: 'Various', title: 'Hits', isCompilation: true }),
    ])
    lang.current = 'en'
    const csv = await (await buildCsv()).text()
    expect(csv).toMatch(/Media;/)
    expect(csv).toMatch(/Movies;Nolan;/)
    expect(csv).toMatch(/Blu-ray/)
    expect(csv).toMatch(/To check/)
    expect(csv).toContain('07/03/2026') // date d'achat toujours jour/mois/année : jamais inversée
    // Relu en anglais, puis en français.
    for (const l of ['en', 'fr'] as const) {
      lang.current = l
      await db.cds.clear()
      const r = await importCsv(new File([csv], 'export.csv'))
      expect(r.added).toBe(2)
      expect(await db.cds.get('v1')).toMatchObject({
        media: 'video',
        videoFormat: 'bluray',
        status: 'a_verifier',
        purchase: { price: 4.5 },
      })
      expect(new Date((await db.cds.get('v1'))!.purchase!.date!).getMonth()).toBe(2)
      expect((await db.cds.get('c2'))?.isCompilation).toBe(true)
    }
    lang.current = 'fr'
  })

  it('jeux : état, région, où j’en suis ; prêt et « à échanger » (tous univers) font l’aller-retour', async () => {
    await db.cds.clear()
    await db.cds.bulkAdd([
      base({
        id: 'g1',
        media: 'jeu',
        artist: 'Nintendo',
        title: 'Zelda',
        platform: 'snes',
        format: 'autre',
        condition: 'cib',
        region: 'ntscj',
        playStatus: 'cent',
        loan: { to: 'Julie', at: new Date(2026, 11, 6, 12).getTime() },
      }),
      base({ id: 'c2', artist: 'Daft Punk', title: 'Homework', forTrade: true }),
    ])
    const csv = await (await buildCsv()).text()
    expect(csv).toMatch(/Complet \(boîte \+ notice\)/)
    expect(csv).toMatch(/NTSC-J \(Japon\)/)
    expect(csv).toMatch(/Julie;06\/12\/2026/)

    await db.cds.clear()
    await importCsv(new File([csv], 'export.csv'))
    expect(await db.cds.get('g1')).toMatchObject({
      condition: 'cib',
      region: 'ntscj',
      playStatus: 'cent',
      loan: { to: 'Julie', at: new Date(2026, 11, 6, 12).getTime() },
    })
    expect((await db.cds.get('c2'))?.forTrade).toBe(true)
    expect((await db.cds.get('c2'))?.loan).toBeUndefined()
    // Réimporter le même fichier ne change rien.
    expect((await importCsv(new File([csv], 'export.csv'))).unchanged).toBe(2)
  })

  it('coffret de série : ses saisons font l’aller-retour (sans elles, Mes manques les réclame)', async () => {
    await db.cds.clear()
    await db.cds.add(base({ id: 'v1', media: 'video', title: 'TEST Coffret', series: 'TEST Série', boxSet: true, seasons: [1, 2, 3] }))
    const csv = await buildCsv()
    await db.cds.clear()
    await importCsv(csv)
    expect((await db.cds.toArray())[0]).toMatchObject({ boxSet: true, seasons: [1, 2, 3] })
  })
})
