import { describe, expect, it } from 'vitest'
import { zip } from '../lib/__fixtures__/zip'
import { readListFile, readListText, readZipFile } from './listFile'

const bytes = (text: string) => new TextEncoder().encode(text).buffer as ArrayBuffer

describe('lire une liste', () => {
  it('reconnaît un tableau, un export Discogs et un export Mediamwa', () => {
    expect(readListText('Titre\tAnnée\nTEST\t1999').kind).toBe('tableau')
    expect(readListText('Artist,Title,release_id\nTEST,TEST,12')).toMatchObject({ kind: 'discogs', items: [{ releaseId: 12 }] })
    expect(readListText('id;Univers;Titre\n1;Films;TEST').kind).toBe('mediamwa')
  })
  it('dit pourquoi un fichier ne se lit pas', async () => {
    expect(readListText('Titre')).toMatchObject({ kind: 'erreur', message: expect.stringContaining('Aucune ligne') })
    expect(await readListFile('vieux.xls', bytes('x'))).toMatchObject({ kind: 'erreur', message: expect.stringContaining('.xls') })
    expect(await readListFile('a.zip', zip({ 'a.png': 'x' }))).toMatchObject({
      kind: 'erreur',
      message: expect.stringContaining('Aucun fichier CSV'),
    })
    expect(await readListFile('a.xlsx', zip({ 'xl/workbook.xml': 'x' }))).toMatchObject({ kind: 'erreur' })
  })
  it('archive Letterboxd : choix du fichier, notes ajoutées aux films vus', async () => {
    const list = await readListFile(
      'letterboxd.zip',
      zip({
        'watched.csv': 'Date,Name,Year,Letterboxd URI\n2026-01-01,TEST Film,1999,https://boxd.it/a\n',
        'ratings.csv': 'Date,Name,Year,Letterboxd URI,Rating\n2026-01-01,TEST Film,1999,https://boxd.it/a,4\n',
      }),
    )
    if (list.kind !== 'archive') throw new Error(list.kind)
    expect(list.files.map((f) => f.name)).toContain('watched.csv')
    const seen = await readZipFile(list.zip, 'watched.csv')
    if (seen?.kind !== 'tableau') throw new Error(seen?.kind)
    expect(seen.table.rows[0]).toContain('TEST Film')
    expect(seen.table.rows[0]).toContain('4')
    expect(await readZipFile(list.zip, 'absent.csv')).toBeUndefined()
  })
})
