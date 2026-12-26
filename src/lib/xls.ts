import { LockedSheet, excelDate, gridToTable, isDateFormat, numberText, type SheetTable } from './sheet'

// Lecture d'un ancien classeur Excel (.xls, Excel 95 à 2003), sans bibliothèque : la première feuille, en texte.
// Le fichier est un petit « disque » (format CFB) qui contient un flux « Workbook » : une suite d'enregistrements
// [type, longueur, données], décrite par Microsoft (MS-CFB et MS-XLS). Les photos de ces fichiers ne sont pas lues.

const CFB_SIGNATURE = [0xd0, 0xcf, 0x11, 0xe0, 0xa1, 0xb1, 0x1a, 0xe1]

/** Ancien document Office (.xls), ou classeur récent protégé par un mot de passe (rangé dans la même enveloppe). */
export function isOldOffice(buffer: ArrayBuffer): boolean {
  const u8 = new Uint8Array(buffer, 0, Math.min(8, buffer.byteLength))
  return CFB_SIGNATURE.every((b, i) => u8[i] === b)
}

/** Les fichiers rangés dans l'enveloppe CFB : nom → contenu, à la demande. */
function openCfb(buffer: ArrayBuffer): Map<string, () => Uint8Array> {
  const u8 = new Uint8Array(buffer)
  const view = new DataView(buffer)
  const size = 1 << view.getUint16(30, true)
  const miniSize = 1 << view.getUint16(32, true)
  const miniCutoff = view.getUint32(56, true)
  const sector = (n: number) => u8.subarray((n + 1) * size, (n + 2) * size)
  const u32s = (b: Uint8Array) => {
    const v = new DataView(b.buffer, b.byteOffset, b.byteLength)
    return Array.from({ length: b.byteLength >> 2 }, (_, i) => v.getUint32(i * 4, true))
  }
  const isSector = (n: number) => (n + 1) * size < u8.length

  // Table des secteurs (FAT) : ses propres secteurs sont listés dans l'en-tête, puis dans une chaîne (DIFAT).
  const fatSectors = u32s(u8.subarray(76, 512))
  const seen = new Set<number>()
  for (let n = view.getUint32(68, true); isSector(n) && !seen.has(n);) {
    seen.add(n)
    const list = u32s(sector(n))
    n = list.pop()!
    fatSectors.push(...list)
  }
  const fat: number[] = []
  for (const n of fatSectors) if (isSector(n)) for (const v of u32s(sector(n))) fat.push(v)

  /** Met bout à bout les blocs d'une chaîne (arrêt si elle boucle : fichier abîmé). */
  const chain = (start: number, next: number[], block: (n: number) => Uint8Array): Uint8Array => {
    const parts: Uint8Array[] = []
    const done = new Set<number>()
    let length = 0
    for (let n = start; n < next.length && !done.has(n); n = next[n]) {
      done.add(n)
      const b = block(n)
      parts.push(b)
      length += b.length
    }
    const out = new Uint8Array(length)
    let p = 0
    for (const b of parts) {
      out.set(b, p)
      p += b.length
    }
    return out
  }

  const dir = chain(view.getUint32(48, true), fat, sector)
  const dv = new DataView(dir.buffer)
  const miniFat = u32s(chain(view.getUint32(60, true), fat, sector))
  let mini: Uint8Array | undefined
  const files = new Map<string, () => Uint8Array>()
  for (let p = 0; p + 128 <= dir.length; p += 128) {
    const type = dir[p + 66]
    const start = dv.getUint32(p + 116, true)
    const length = dv.getUint32(p + 120, true)
    // La racine (5) range les petits fichiers, découpés en mini-secteurs.
    if (type === 5) mini = chain(start, fat, sector)
    if (type !== 2) continue
    const name = new TextDecoder('utf-16le').decode(dir.subarray(p, p + Math.max(0, Math.min(64, dv.getUint16(p + 64, true)) - 2)))
    files.set(name.toLowerCase(), () =>
      (length < miniCutoff && mini
        ? chain(start, miniFat, (n) => mini!.subarray(n * miniSize, (n + 1) * miniSize))
        : chain(start, fat, sector)
      ).subarray(0, length),
    )
  }
  return files
}

/** Types d'enregistrements utiles. */
const BOF = 0x809
const EOF = 0x0a
const CONTINUE = 0x3c
const FILEPASS = 0x2f
const CODEPAGE = 0x42
const DATEMODE = 0x22
const FORMAT = 0x41e
const XF = 0xe0
const BOUNDSHEET = 0x85
const SST = 0xfc
const LABELSST = 0xfd
const LABEL = 0x204
const RSTRING = 0xd6
const NUMBER = 0x203
const RK = 0x27e
const MULRK = 0xbd
const BOOLERR = 0x205
const FORMULA = 0x06
const STRING = 0x207

interface Rec {
  type: number
  view: DataView
}

function* records(book: Uint8Array, from = 0): Generator<Rec> {
  const v = new DataView(book.buffer, book.byteOffset, book.byteLength)
  for (let p = from; p + 4 <= book.length;) {
    const length = v.getUint16(p + 2, true)
    if (p + 4 + length > book.length) return
    yield { type: v.getUint16(p, true), view: new DataView(book.buffer, book.byteOffset + p + 4, length) }
    p += 4 + length
  }
}

/** Nombre compact « RK » : entier ou décimal tronqué, parfois à diviser par 100. */
function rkNumber(rk: number): number {
  let n: number
  if (rk & 2) n = rk >> 2
  else {
    const v = new DataView(new ArrayBuffer(8))
    v.setInt32(4, rk & ~3, true)
    n = v.getFloat64(0, true)
  }
  return rk & 1 ? n / 100 : n
}

/**
 * Textes partagés (SST). La liste déborde sur des enregistrements CONTINUE ; un texte coupé en deux reprend par un
 * octet qui redit s'il est rangé sur 1 ou 2 octets par lettre.
 */
function sharedStrings(parts: DataView[]): string[] {
  let part = 0
  let p = 0
  const skipEnds = () => {
    while (part < parts.length && p >= parts[part].byteLength) {
      p -= parts[part].byteLength
      part++
    }
  }
  const byte = () => {
    skipEnds()
    if (part >= parts.length) throw new Error('Feuille introuvable')
    return parts[part].getUint8(p++)
  }
  const u16 = () => byte() | (byte() << 8)
  const u32 = () => (u16() | (u16() << 16)) >>> 0
  u32()
  const count = u32()
  const out: string[] = []
  while (out.length < count) {
    let left = u16()
    const flags = byte()
    const runs = flags & 8 ? u16() : 0
    const ext = flags & 4 ? u32() : 0
    let wide = (flags & 1) === 1
    let s = ''
    while (left > 0) {
      if (p >= parts[part].byteLength) {
        skipEnds()
        wide = (byte() & 1) === 1
      }
      s += String.fromCharCode(wide ? u16() : byte())
      left--
    }
    out.push(s)
    // Mise en forme et prononciation : ignorées.
    p += runs * 4 + ext
  }
  return out
}

/** Lit la première feuille d'un .xls. Lève une erreur s'il n'est pas lisible, LockedSheet s'il est protégé. */
export function readXls(buffer: ArrayBuffer): SheetTable {
  const files = openCfb(buffer)
  if (files.has('encryptedpackage')) throw new LockedSheet()
  const book = (files.get('workbook') ?? files.get('book'))?.()
  if (!book) throw new Error('Pas un classeur Excel')

  let unicode = true
  let codepage = 1252
  let date1904 = false
  let sheetAt: number | undefined
  const formats = new Map<number, string>()
  const xfFormats: number[] = []
  const sst: DataView[] = []
  let previous = 0
  /** Excel 95 : un octet par lettre, dans l'alphabet du fichier. */
  const narrow = (v: DataView, at: number, n: number) => {
    const bytes = new Uint8Array(v.buffer, v.byteOffset + at, Math.min(n, v.byteLength - at))
    try {
      return new TextDecoder(codepage === 932 ? 'shift_jis' : codepage === 10000 ? 'macintosh' : `windows-${codepage}`).decode(bytes)
    } catch {
      return new TextDecoder('windows-1252').decode(bytes)
    }
  }
  /** Texte précédé de sa longueur (sur 2 octets, ou 1 pour les formats d'Excel 95). */
  const textAt = (v: DataView, at: number, lengthBytes = 2) => {
    const n = lengthBytes === 1 ? v.getUint8(at) : v.getUint16(at, true)
    const p = at + lengthBytes
    if (!unicode) return narrow(v, p, n)
    const wide = v.getUint8(p) & 1
    let s = ''
    for (let i = 0; i < n && p + 1 + (i + 1) * (wide ? 2 : 1) <= v.byteLength; i++)
      s += String.fromCharCode(wide ? v.getUint16(p + 1 + i * 2, true) : v.getUint8(p + 1 + i))
    return s
  }

  for (const { type, view } of records(book)) {
    if (type === EOF) break
    if (type === BOF) unicode = view.getUint16(0, true) >= 0x600
    else if (type === FILEPASS) throw new LockedSheet()
    else if (type === CODEPAGE) codepage = view.getUint16(0, true)
    else if (type === DATEMODE) date1904 = view.getUint16(0, true) === 1
    else if (type === FORMAT) formats.set(view.getUint16(0, true), textAt(view, 2, unicode ? 2 : 1))
    else if (type === XF) xfFormats.push(view.getUint16(2, true))
    // Première vraie feuille (0 = feuille de calcul ; les autres sont des graphiques ou des macros).
    else if (type === BOUNDSHEET && sheetAt === undefined && view.getUint8(5) === 0) sheetAt = view.getUint32(0, true)
    else if (type === SST || (type === CONTINUE && previous === SST)) sst.push(view)
    if (type !== CONTINUE) previous = type
  }
  if (sheetAt === undefined) throw new Error('Feuille introuvable')
  const strings = sst.length ? sharedStrings(sst) : []
  const isDate = xfFormats.map((id) => isDateFormat(id, formats.get(id)))

  const grid: string[][] = []
  const put = (row: number, col: number, value: string) => {
    if (value) (grid[row] ??= [])[col] = value
  }
  const number = (n: number, xf: number) => (isDate[xf] ? excelDate(n + (date1904 ? 1462 : 0)) : numberText(n))
  /** Un graphique posé sur la feuille a ses propres BOF/EOF : on saute son contenu. */
  let depth = 0
  /** Formule dont le résultat est un texte : il suit, dans un enregistrement STRING. */
  let pending: [number, number] | undefined
  for (const { type, view: v } of records(book, sheetAt)) {
    if (type === BOF) depth++
    else if (type === EOF && --depth <= 0) break
    if (depth !== 1) continue
    if (type === STRING && pending) {
      put(...pending, textAt(v, 0))
      pending = undefined
      continue
    }
    if (![LABELSST, LABEL, RSTRING, NUMBER, RK, MULRK, BOOLERR, FORMULA].includes(type)) continue
    const row = v.getUint16(0, true)
    const col = v.getUint16(2, true)
    const xf = v.getUint16(4, true)
    if (type === LABELSST) put(row, col, strings[v.getUint32(6, true)] ?? '')
    else if (type === LABEL || type === RSTRING) put(row, col, textAt(v, 6))
    else if (type === NUMBER) put(row, col, number(v.getFloat64(6, true), xf))
    else if (type === RK) put(row, col, number(rkNumber(v.getInt32(6, true)), xf))
    else if (type === MULRK)
      for (let k = 0; 4 + (k + 1) * 6 + 2 <= v.byteLength; k++)
        put(row, col + k, number(rkNumber(v.getInt32(6 + k * 6, true)), v.getUint16(4 + k * 6, true)))
    else if (type === BOOLERR) put(row, col, v.getUint8(7) ? '' : v.getUint8(6) ? 'TRUE' : 'FALSE')
    else if (v.getUint16(12, true) !== 0xffff) put(row, col, number(v.getFloat64(6, true), xf))
    else if (v.getUint8(6) === 0) pending = [row, col]
    else if (v.getUint8(6) === 1) put(row, col, v.getUint8(8) ? 'TRUE' : 'FALSE')
  }
  return gridToTable(grid)
}
