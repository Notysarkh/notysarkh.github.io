import { describe, expect, it } from 'vitest'
import { zip } from './__fixtures__/zip'
import { readOds } from './ods'
import { LockedSheet } from './sheet'
import { openZip } from './zip'

const PNG = new Uint8Array([0x89, 0x50, 0x4e, 0x47, 1])
const text = (s: string) => `<table:table-cell office:value-type="string"><text:p>${s}</text:p></table:table-cell>`
const content = `<office:document-content><office:body><office:spreadsheet><table:table table:name="Liste"><table:table-column/>
<table:table-row table:number-rows-repeated="2"><table:table-cell table:number-columns-repeated="16384"/></table:table-row>
<table:table-row>${['Titre', 'Artiste', 'Prix', 'Achat', 'Vu', 'Photo'].map(text).join('')}</table:table-row>
<table:table-row><table:table-cell office:value-type="string"><office:annotation><text:p>COMMENTAIRE</text:p></office:annotation><text:p>TEST <text:span>Un</text:span><text:s text:c="2"/>&amp; &lt;Co&gt;</text:p></table:table-cell><table:table-cell/><table:table-cell table:formula="of:=IF([.A1]>3;1;2)" office:value-type="currency" office:value="12.5"><text:p>12,50 €</text:p></table:table-cell><table:table-cell office:value-type="date" office:date-value="2026-12-15T00:00:00"><text:p>15/12/26</text:p></table:table-cell><table:table-cell office:value-type="boolean" office:boolean-value="true"><text:p>VRAI</text:p></table:table-cell><table:table-cell><draw:frame><draw:image xlink:href="Pictures/a.png"><text:p/></draw:image><svg:title>IMAGE</svg:title></draw:frame></table:table-cell></table:table-row>
<table:table-row table:number-rows-repeated="2">${text('TEST Double')}<table:table-cell table:number-columns-repeated="2" office:value-type="string"><text:p>x</text:p></table:table-cell></table:table-row>
<table:table-row table:number-rows-repeated="1048570"><table:table-cell table:number-columns-repeated="16384"/></table:table-row>
</table:table><table:table table:name="Autre"><table:table-row>${text('NON')}</table:table-row></table:table></office:spreadsheet></office:body></office:document-content>`

describe('readOds', () => {
  it('lit la première feuille : textes, prix, dates, lignes répétées, photo dans la cellule', async () => {
    const t = await readOds(openZip(zip({ 'content.xml': content, 'Pictures/a.png': PNG })))
    expect(t.headers).toEqual(['Titre', 'Artiste', 'Prix', 'Achat', 'Vu', 'Photo'])
    expect(t.rows).toEqual([
      ['TEST Un  & <Co>', '', '12.5', '2026-12-15', 'TRUE'],
      ['TEST Double', 'x', 'x'],
      ['TEST Double', 'x', 'x'],
    ])
    expect(t.images).toEqual([{ bytes: PNG, type: 'image/png' }, undefined, undefined])
    expect(t.imageColumn).toBe(5)
  })
  it('refuse un document sans feuille, signale un mot de passe', async () => {
    await expect(readOds(openZip(zip({ 'content.xml': '<office:text/>' })))).rejects.toThrow()
    const locked = zip({ 'META-INF/manifest.xml': '<manifest:encryption-data/>', 'content.xml': 'x' })
    await expect(readOds(openZip(locked))).rejects.toBeInstanceOf(LockedSheet)
  })
})
