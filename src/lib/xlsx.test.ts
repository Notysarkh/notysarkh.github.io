import { deflateRawSync } from 'node:zlib'
import { describe, expect, it } from 'vitest'
import { columnIndex, isZip, readXlsx } from './xlsx'

// Petit classeur fabriqué pour le test (données inventées), au format d'Excel 365 :
// images « dans la cellule » (web et locale), une image flottante, une date, des textes partagés.

function zip(files: Record<string, string | Uint8Array>): ArrayBuffer {
  const enc = new TextEncoder()
  const locals: Uint8Array[] = []
  const central: Uint8Array[] = []
  let offset = 0
  for (const [name, content] of Object.entries(files)) {
    const raw = typeof content === 'string' ? enc.encode(content) : content
    // Les XML sont compressés (deflate), les images stockées telles quelles : les deux cas sont lus.
    const deflate = typeof content === 'string'
    const data = deflate ? new Uint8Array(deflateRawSync(raw)) : raw
    const n = enc.encode(name)
    const local = new Uint8Array(30 + n.length + data.length)
    const lv = new DataView(local.buffer)
    lv.setUint32(0, 0x04034b50, true)
    lv.setUint16(8, deflate ? 8 : 0, true)
    lv.setUint32(18, data.length, true)
    lv.setUint32(22, raw.length, true)
    lv.setUint16(26, n.length, true)
    local.set(n, 30)
    local.set(data, 30 + n.length)
    const c = new Uint8Array(46 + n.length)
    const cv = new DataView(c.buffer)
    cv.setUint32(0, 0x02014b50, true)
    cv.setUint16(10, deflate ? 8 : 0, true)
    cv.setUint32(20, data.length, true)
    cv.setUint32(24, raw.length, true)
    cv.setUint16(28, n.length, true)
    cv.setUint32(42, offset, true)
    c.set(n, 46)
    locals.push(local)
    central.push(c)
    offset += local.length
  }
  const cdSize = central.reduce((s, c) => s + c.length, 0)
  const end = new Uint8Array(22)
  const ev = new DataView(end.buffer)
  ev.setUint32(0, 0x06054b50, true)
  ev.setUint16(8, central.length, true)
  ev.setUint16(10, central.length, true)
  ev.setUint32(12, cdSize, true)
  ev.setUint32(16, offset, true)
  const out = new Uint8Array(offset + cdSize + 22)
  let p = 0
  for (const part of [...locals, ...central, end]) {
    out.set(part, p)
    p += part.length
  }
  return out.buffer
}

const R = 'http://schemas.openxmlformats.org/officeDocument/2006/relationships'
const rels = (items: [string, string, string?][]) =>
  `<?xml version="1.0"?><Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships">${items
    .map(([id, target, mode]) => `<Relationship Id="${id}" Type="x" Target="${target}"${mode ? ` TargetMode="${mode}"` : ''}/>`)
    .join('')}</Relationships>`

const JPEG_A = new Uint8Array([0xff, 0xd8, 0xff, 1, 2, 3])
const PNG_B = new Uint8Array([0x89, 0x50, 0x4e, 0x47, 4, 5])
const JPEG_C = new Uint8Array([0xff, 0xd8, 0xff, 7, 8, 9])

function workbook(): ArrayBuffer {
  return zip({
    'xl/workbook.xml': `<workbook xmlns:r="${R}"><sheets><sheet name="Liste" sheetId="1" r:id="rId1"/></sheets></workbook>`,
    'xl/_rels/workbook.xml.rels': rels([
      ['rId1', 'worksheets/sheet1.xml'],
      ['rId2', 'sharedStrings.xml'],
      ['rId3', 'metadata.xml'],
      ['rId4', 'richData/rdrichvalue.xml'],
      ['rId5', 'richData/rdrichvaluestructure.xml'],
      ['rId6', 'richData/rdRichValueWebImage.xml'],
      ['rId7', 'richData/richValueRel.xml'],
      ['rId8', 'styles.xml'],
    ]),
    'xl/sharedStrings.xml': `<sst><si><t>Catalog#</t></si><si><t>Photo</t></si><si><t>Artist</t></si><si><t>Title</t></si><si><t>Added</t></si><si><t>ABC 123</t></si><si><t>Groupe &amp; Co</t></si><si><r><t>Premier </t></r><r><t>album</t></r></si><si><t>XYZ-9</t></si><si><t>Solo</t></si><si><t>Deuxième</t></si><si><t>Trio</t></si><si><t>Troisième</t></si></sst>`,
    'xl/styles.xml': `<styleSheet><cellXfs count="2"><xf numFmtId="0"/><xf numFmtId="14"/></cellXfs></styleSheet>`,
    'xl/worksheets/sheet1.xml':
      `<worksheet><sheetData>` +
      `<row r="1"><c r="A1" t="s"><v>0</v></c><c r="B1" t="s"><v>1</v></c><c r="C1" t="s"><v>2</v></c><c r="D1" t="s"><v>3</v></c><c r="E1" t="s"><v>4</v></c></row>` +
      `<row r="2"><c r="A2" t="s"><v>5</v></c><c r="B2" t="e" vm="1"><v>#VALUE!</v></c><c r="C2" t="s"><v>6</v></c><c r="D2" t="s"><v>7</v></c><c r="E2" s="1"><v>46371</v></c></row>` +
      `<row r="3"><c r="A3" t="s"><v>8</v></c><c r="B3" t="e" vm="2"><v>#VALUE!</v></c><c r="C3" t="s"><v>9</v></c><c r="D3" t="s"><v>10</v></c><c r="F3"><v>12.5</v></c></row>` +
      `<row r="4"><c r="C4" t="s"><v>11</v></c><c r="D4" t="inlineStr"><is><t>Troisième</t></is></c></row>` +
      `</sheetData><drawing r:id="rId1" xmlns:r="${R}"/></worksheet>`,
    'xl/worksheets/_rels/sheet1.xml.rels': rels([['rId1', '../drawings/drawing1.xml']]),
    'xl/drawings/drawing1.xml': `<xdr:wsDr xmlns:xdr="x" xmlns:a="y" xmlns:r="${R}"><xdr:twoCellAnchor><xdr:from><xdr:col>1</xdr:col><xdr:row>3</xdr:row></xdr:from><xdr:pic><xdr:blipFill><a:blip r:embed="rId1"/></xdr:blipFill></xdr:pic></xdr:twoCellAnchor></xdr:wsDr>`,
    'xl/drawings/_rels/drawing1.xml.rels': rels([['rId1', '../media/image3.jpeg']]),
    'xl/metadata.xml': `<metadata xmlns:xlrd="z"><futureMetadata name="XLRICHVALUE" count="2"><bk><extLst><ext><xlrd:rvb i="0"/></ext></extLst></bk><bk><extLst><ext><xlrd:rvb i="1"/></ext></extLst></bk></futureMetadata><valueMetadata count="2"><bk><rc t="1" v="0"/></bk><bk><rc t="1" v="1"/></bk></valueMetadata></metadata>`,
    'xl/richData/rdrichvaluestructure.xml': `<rvStructures><s t="_webimage"><k n="WebImageIdentifier" t="i"/><k n="CalcOrigin" t="i"/></s><s t="_localImage"><k n="_rvRel:LocalImageIdentifier" t="i"/><k n="CalcOrigin" t="i"/></s></rvStructures>`,
    'xl/richData/rdrichvalue.xml': `<rvData><rv s="0"><v>0</v><v>5</v></rv><rv s="1"><v>0</v><v>5</v></rv></rvData>`,
    'xl/richData/rdRichValueWebImage.xml': `<webImagesSrd xmlns:r="${R}"><webImageSrd><address r:id="rId1"/><blip r:id="rId2"/></webImageSrd></webImagesSrd>`,
    'xl/richData/_rels/rdRichValueWebImage.xml.rels': rels([
      ['rId1', 'https://exemple.invalid/photo.jpg', 'External'],
      ['rId2', '../media/image1.jpg'],
    ]),
    'xl/richData/richValueRel.xml': `<richValueRels xmlns:r="${R}"><rel r:id="rId1"/></richValueRels>`,
    'xl/richData/_rels/richValueRel.xml.rels': rels([['rId1', '../media/image2.png']]),
    'xl/media/image1.jpg': JPEG_A,
    'xl/media/image2.png': PNG_B,
    'xl/media/image3.jpeg': JPEG_C,
  })
}

describe('readXlsx', () => {
  it('lit les en-têtes, les textes (riches, en ligne, échappés), les nombres et les dates', async () => {
    const t = await readXlsx(workbook())
    expect(t.headers).toEqual(['Catalog#', 'Photo', 'Artist', 'Title', 'Added'])
    expect(t.rows[0]).toEqual(['ABC 123', '', 'Groupe & Co', 'Premier album', '2026-12-15'])
    expect(t.rows[1]).toEqual(['XYZ-9', '', 'Solo', 'Deuxième', '', '12.5'])
    expect(t.rows[2]).toEqual(['', '', 'Trio', 'Troisième'])
  })
  it('rattache chaque image à sa ligne : web (copie dans le fichier), locale, flottante', async () => {
    const t = await readXlsx(workbook())
    expect(t.images[0]).toEqual({ bytes: JPEG_A, type: 'image/jpeg' })
    expect(t.images[1]).toEqual({ bytes: PNG_B, type: 'image/png' })
    expect(t.images[2]).toEqual({ bytes: JPEG_C, type: 'image/jpeg' })
    expect(t.imageColumn).toBe(1)
  })
  it('refuse ce qui n’est pas un classeur', async () => {
    expect(isZip(new TextEncoder().encode('Titre;Artiste').buffer)).toBe(false)
    expect(isZip(workbook())).toBe(true)
    await expect(readXlsx(zip({ 'a.txt': 'x' }))).rejects.toThrow()
  })
  it('colonnes : A = 0, Z = 25, AA = 26', () => {
    expect([columnIndex('A1'), columnIndex('Z9'), columnIndex('AA10')]).toEqual([0, 25, 26])
  })
})
