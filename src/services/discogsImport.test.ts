import 'fake-indexeddb/auto'
import { describe, expect, it } from 'vitest'
import { draftFromDiscogsItem, itemsToAdd, mergeRelease, readDiscogsExport } from './discogsImport'

const EXPORT = `Catalog#,Artist,Title,Label,Format,Rating,Released,release_id,CollectionFolder,Date Added,Collection Media Condition,Collection Sleeve Condition,Collection Notes
SQEX-10230,Yasunori Mitsuda,Myth The Xenogears Orchestral Album,Square Enix,"CD, Album",,2011,15463387,Uncategorized,2023-06-09 23:58:27,Mint (M),Mint (M),
"PL 37310, PL 37310 (2)",Nirvana (2),Nevermind,DGC,"2xVinyl, LP, Album, Reissue",4,1991-09-24,123,Uncategorized,2024-01-02 10:00:00,Very Good Plus (VG+),Good (G),Signé
none,Various,Now 50,EMI,"CD, Comp",,2001,456,Uncategorized,2024-01-03 10:00:00,,,
`

describe('import de la collection Discogs', () => {
  it('reconnaît l’export Discogs, et seulement lui', () => {
    expect(readDiscogsExport(EXPORT)).toHaveLength(3)
    expect(readDiscogsExport('Titre;Console\nZelda;SNES')).toBeNull()
    expect(readDiscogsExport('﻿' + EXPORT)).toHaveLength(3)
  })

  it('lit chaque colonne', () => {
    const [xeno, nirvana, now] = readDiscogsExport(EXPORT)!
    expect(xeno).toMatchObject({
      releaseId: 15463387,
      artist: 'Yasunori Mitsuda',
      title: 'Myth The Xenogears Orchestral Album',
      label: 'Square Enix',
      catno: 'SQEX-10230',
      format: 'CD, Album',
      year: 2011,
      mediaCondition: 'Mint (M)',
    })
    expect(xeno.rating).toBeUndefined()
    expect(new Date(xeno.dateAdded!).getFullYear()).toBe(2023)
    expect(nirvana).toMatchObject({ rating: 4, year: 1991, notes: 'Signé' })
    expect(now.catno).toBeUndefined()
  })

  it('fait une fiche sûre, avec le support, le nombre de disques et l’état', () => {
    const [xeno, nirvana, now] = readDiscogsExport(EXPORT)!.map(draftFromDiscogsItem)
    expect(xeno).toMatchObject({ status: 'identifie', source: 'discogs', discogsReleaseId: 15463387, discCount: 1, year: 2011 })
    expect(xeno.musicFormat).toBeUndefined()
    expect(xeno.notes).toContain('M')
    expect(nirvana).toMatchObject({ artist: 'Nirvana', musicFormat: 'vinyle', discCount: 2, rating: 80 })
    expect(nirvana.notes).toMatch(/^Signé\n.*VG\+.*G/)
    expect(now).toMatchObject({ artist: 'Various Artists', isCompilation: true })
    expect(now.notes).toBeUndefined()
  })

  it('complète avec la fiche de l’édition (genres, code-barres, pochette)', () => {
    const d = draftFromDiscogsItem(readDiscogsExport(EXPORT)![0])
    const m = mergeRelease(d, {
      id: 15463387,
      title: 'x',
      genres: ['Classical', 'Stage & Screen'],
      styles: ['Soundtrack'],
      master_id: 99,
      images: [
        { type: 'secondary', uri: 'b.jpg' },
        { type: 'primary', uri: 'a.jpg' },
      ],
      identifiers: [
        { type: 'Matrix / Runout', value: '123' },
        { type: 'Barcode', value: '4 988601 464109' },
      ],
    })
    expect(m).toMatchObject({
      genres: ['Classical', 'Stage & Screen'],
      styles: ['Soundtrack'],
      discogsMasterId: 99,
      barcode: '4988601464109',
    })
    expect(m.coverUrls).toEqual(['a.jpg'])
  })

  it('n’ajoute que ce qui manque (même numéro Discogs, ou même album sans numéro)', () => {
    const items = readDiscogsExport(EXPORT)!
    const twice = [...items, items[0]]
    const { add, owned } = itemsToAdd(twice, [
      { artist: 'Yasunori Mitsuda', title: 'X', discogsReleaseId: 15463387 },
      { artist: 'Nirvana', title: 'Nevermind' },
      { artist: 'Various Artists', title: 'Now 50', media: 'livre' },
    ])
    expect(owned).toBe(2)
    expect(add.map((i) => i.releaseId)).toEqual([456, 15463387])
  })
})
