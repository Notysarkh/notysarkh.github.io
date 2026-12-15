import { openZip, type ZipArchive } from './zip'

// Lecture d'un classeur Excel (.xlsx) : la première feuille, ses cellules en texte, et ses photos.
// Deux sortes de photos sont reconnues :
// - « image dans la cellule » (Excel 365 : Insérer → Image → Placer dans la cellule, ou =IMAGE(…)) ;
//   la cellule affiche alors #VALUE! pour les autres logiciels, mais l'image est rangée dans le fichier ;
// - image posée sur la feuille (flottante) : rattachée à la ligne où se trouve son coin haut gauche.
// Seules les images rangées DANS le fichier sont lues : un lien vers un site privé (SharePoint…) ne mène nulle part.

export interface SheetImage {
  bytes: Uint8Array
  /** Type MIME (« image/jpeg »). */
  type: string
}

export interface XlsxTable {
  headers: string[]
  rows: string[][]
  /** Photo de chaque ligne de données (même numéro que `rows`), s'il y en a une. */
  images: (SheetImage | undefined)[]
  /** Colonne où sont les photos (images dans les cellules), s'il y en a. */
  imageColumn?: number
}

const IMAGE_TYPES: Record<string, string> = {
  jpg: 'image/jpeg',
  jpeg: 'image/jpeg',
  png: 'image/png',
  gif: 'image/gif',
  webp: 'image/webp',
  bmp: 'image/bmp',
}

const decodeXml = (s: string) =>
  s
    .replace(/&lt;/g, '<')
    .replace(/&gt;/g, '>')
    .replace(/&quot;/g, '"')
    .replace(/&apos;/g, "'")
    .replace(/&#x([0-9a-f]+);/gi, (_, h: string) => String.fromCodePoint(parseInt(h, 16)))
    .replace(/&#(\d+);/g, (_, d: string) => String.fromCodePoint(Number(d)))
    .replace(/&amp;/g, '&')

/** Valeur d'un attribut dans une balise ouvrante (préfixe d'espace de noms ignoré). */
const attr = (tag: string, name: string) => tag.match(new RegExp(`\\s(?:[\\w]+:)?${name}="([^"]*)"`))?.[1]

/** Le texte d'un bloc (concatène les <t>, en ignorant la prononciation <rPh>). */
const texts = (xml: string) =>
  [...xml.replace(/<rPh\b[\s\S]*?<\/rPh>/g, '').matchAll(/<(?:\w+:)?t(?:\s[^>]*)?>([\s\S]*?)<\/(?:\w+:)?t>/g)]
    .map((m) => decodeXml(m[1]))
    .join('')

/** « B12 » → colonne 1 (A = 0). */
export function columnIndex(ref: string): number {
  const letters = ref.match(/^[A-Z]+/i)?.[0].toUpperCase() ?? 'A'
  let n = 0
  for (const ch of letters) n = n * 26 + (ch.charCodeAt(0) - 64)
  return n - 1
}

/** Chemin d'un fichier cité dans un « .rels » : relatif au dossier du fichier qui le cite. */
function resolvePath(from: string, target: string): string {
  if (target.startsWith('/')) return target.slice(1)
  const parts = from.split('/').slice(0, -1)
  for (const seg of target.split('/')) {
    if (seg === '..') parts.pop()
    else if (seg !== '.') parts.push(seg)
  }
  return parts.join('/')
}

/** Liens d'un fichier (id → chemin), lus dans son « _rels/xxx.rels ». */
async function relsOf(zip: ZipArchive, path: string): Promise<Map<string, { target: string; external: boolean }>> {
  const dir = path.split('/').slice(0, -1).join('/')
  const file = path.split('/').pop()
  const xml = await zip.text(`${dir ? dir + '/' : ''}_rels/${file}.rels`)
  const map = new Map<string, { target: string; external: boolean }>()
  for (const m of xml?.matchAll(/<Relationship\b[^>]*>/g) ?? []) {
    const id = attr(m[0], 'Id')
    const target = attr(m[0], 'Target')
    if (!id || !target) continue
    const external = attr(m[0], 'TargetMode') === 'External'
    map.set(id, { target: external ? target : resolvePath(path, decodeXml(target)), external })
  }
  return map
}

async function imageAt(zip: ZipArchive, path: string | undefined): Promise<SheetImage | undefined> {
  if (!path) return undefined
  const type = IMAGE_TYPES[path.split('.').pop()?.toLowerCase() ?? '']
  if (!type) return undefined
  const bytes = await zip.bytes(path)
  return bytes?.length ? { bytes, type } : undefined
}

// --- Dates : Excel range une date comme un nombre de jours ; le style de la cellule dit si c'est une date. ---

const BUILTIN_DATE_FORMATS = new Set([14, 15, 16, 17, 18, 19, 20, 21, 22, 27, 30, 36, 45, 46, 47, 50, 57])

/** Pour chaque style de cellule (s="n") : vrai s'il affiche une date. */
function dateStyles(stylesXml: string | undefined): boolean[] {
  if (!stylesXml) return []
  const custom = new Map<number, string>()
  for (const m of stylesXml.matchAll(/<numFmt\b[^>]*>/g))
    custom.set(Number(attr(m[0], 'numFmtId')), decodeXml(attr(m[0], 'formatCode') ?? ''))
  const xfs = stylesXml.match(/<cellXfs\b[\s\S]*?<\/cellXfs>/)?.[0] ?? ''
  return [...xfs.matchAll(/<xf\b[^>]*>/g)].map((m) => {
    const id = Number(attr(m[0], 'numFmtId') ?? 0)
    if (BUILTIN_DATE_FORMATS.has(id)) return true
    // Format personnalisé : une date contient j/m/a (d, m, y), hors texte entre guillemets et couleurs.
    const code = (custom.get(id) ?? '').replace(/"[^"]*"|\[[^\]]*\]/g, '')
    return /[dy]/i.test(code) || /m{3,}/i.test(code)
  })
}

/** Nombre de jours Excel → « 2026-12-15 ». */
function excelDate(n: number): string {
  const d = new Date(Math.round((n - 25569) * 86400000))
  return d.toISOString().slice(0, 10)
}

/** Lit la première feuille d'un fichier .xlsx. Lève une erreur si le fichier n'est pas lisible. */
export async function readXlsx(buffer: ArrayBuffer): Promise<XlsxTable> {
  const zip = openZip(buffer)
  const workbook = await zip.text('xl/workbook.xml')
  if (!workbook) throw new Error('Pas un classeur Excel')
  const wbRels = await relsOf(zip, 'xl/workbook.xml')
  const firstSheetId = attr(workbook.match(/<sheet\b[^>]*>/)?.[0] ?? '', 'id')
  const sheetPath = (firstSheetId && wbRels.get(firstSheetId)?.target) || 'xl/worksheets/sheet1.xml'
  const sheet = await zip.text(sheetPath)
  if (!sheet) throw new Error('Feuille introuvable')

  const shared = [...((await zip.text('xl/sharedStrings.xml')) ?? '').matchAll(/<si>([\s\S]*?)<\/si>/g)].map((m) => texts(m[1]))
  const isDate = dateStyles(await zip.text('xl/styles.xml'))
  const cellImages = await inCellImages(zip, wbRels)

  const grid: string[][] = []
  const imgByRow = new Map<number, SheetImage>()
  const imageColumns = new Map<number, number>()
  let rowNo = 0
  for (const rm of sheet.matchAll(/<row\b([^>]*?)(?:\/>|>([\s\S]*?)<\/row>)/g)) {
    rowNo = Number(attr(rm[0], 'r') ?? rowNo + 1)
    const cells: string[] = []
    let col = -1
    for (const cm of (rm[2] ?? '').matchAll(/<c\b([^>]*?)(?:\/>|>([\s\S]*?)<\/c>)/g)) {
      const open = `<c${cm[1]}>`
      const ref = attr(open, 'r')
      col = ref ? columnIndex(ref) : col + 1
      const body = cm[2] ?? ''
      const type = attr(open, 't')
      const v = body.match(/<v>([\s\S]*?)<\/v>/)?.[1]
      let value = ''
      if (type === 's') value = shared[Number(v)] ?? ''
      else if (type === 'inlineStr') value = texts(body)
      else if (type === 'str') value = decodeXml(v ?? '')
      else if (type === 'b') value = v === '1' ? 'TRUE' : v === '0' ? 'FALSE' : ''
      else if (type === 'e') value = ''
      else if (v !== undefined) {
        const n = Number(v)
        value = Number.isFinite(n) && isDate[Number(attr(open, 's') ?? 0)] ? excelDate(n) : v
      }
      cells[col] = value
      // Image dans la cellule : vm = numéro (à partir de 1) de la valeur enrichie.
      const vm = attr(open, 'vm')
      const img = vm ? cellImages[Number(vm) - 1] : undefined
      if (img) {
        imgByRow.set(rowNo, img)
        imageColumns.set(col, (imageColumns.get(col) ?? 0) + 1)
      }
    }
    grid[rowNo - 1] = Array.from(cells, (c) => c ?? '')
  }

  // Images posées sur la feuille.
  const sheetRels = await relsOf(zip, sheetPath)
  for (const rel of sheetRels.values()) {
    if (rel.external || !/drawings\/[^/]+\.xml$/.test(rel.target)) continue
    const drawing = await zip.text(rel.target)
    if (!drawing) continue
    const dRels = await relsOf(zip, rel.target)
    for (const am of drawing.matchAll(/<xdr:(?:twoCellAnchor|oneCellAnchor)\b[\s\S]*?<\/xdr:(?:twoCellAnchor|oneCellAnchor)>/g)) {
      const from = am[0].match(/<xdr:from>([\s\S]*?)<\/xdr:from>/)?.[1] ?? ''
      const row = Number(from.match(/<xdr:row>(\d+)<\/xdr:row>/)?.[1])
      const embed = am[0].match(/<a:blip\b[^>]*>/)?.[0]
      const id = embed ? attr(embed, 'embed') : undefined
      if (!Number.isFinite(row) || !id || imgByRow.has(row + 1)) continue
      const img = await imageAt(zip, dRels.get(id)?.target)
      if (img) imgByRow.set(row + 1, img)
    }
  }

  // Les lignes vides du haut sont sautées : la première ligne remplie donne le nom des colonnes.
  const first = grid.findIndex((r) => r?.some((c) => c.trim()))
  if (first < 0) return { headers: [], rows: [], images: [] }
  const headers = grid[first].map((h) => h.trim())
  const rows: string[][] = []
  const images: (SheetImage | undefined)[] = []
  for (let i = first + 1; i < grid.length; i++) {
    const r = grid[i] ?? []
    const img = imgByRow.get(i + 1)
    if (!r.some((c) => c.trim()) && !img) continue
    rows.push(r)
    images.push(img)
  }
  const imageColumn = [...imageColumns.entries()].sort((a, b) => b[1] - a[1])[0]?.[0]
  return { headers, rows, images, ...(imageColumn !== undefined ? { imageColumn } : {}) }
}

/**
 * Images « dans la cellule » : liste, dans l'ordre des valeurs enrichies (attribut vm des cellules), de l'image
 * de chacune. Chaîne Excel : metadata.xml (vm → valeur enrichie) → rdrichvalue.xml → image locale
 * (richValueRel.xml) ou image web (rdRichValueWebImage.xml, dont Excel garde une copie dans le fichier).
 */
async function inCellImages(zip: ZipArchive, wbRels: Map<string, { target: string }>): Promise<(SheetImage | undefined)[]> {
  const target = (kind: RegExp) => [...wbRels.values()].find((r) => kind.test(r.target))?.target
  const metaPath = target(/metadata\.xml$/i)
  const meta = metaPath ? await zip.text(metaPath) : undefined
  const rvPath = target(/rdrichvalue\.xml$/i) ?? 'xl/richData/rdrichvalue.xml'
  const rvXml = await zip.text(rvPath)
  if (!meta || !rvXml) return []
  // futureMetadata « XLRICHVALUE » : bloc n → valeur enrichie i.
  const future = meta.match(/<futureMetadata\b[^>]*name="XLRICHVALUE"[^>]*>([\s\S]*?)<\/futureMetadata>/)?.[1] ?? ''
  const futureRv = [...future.matchAll(/<bk>([\s\S]*?)<\/bk>/g)].map((m) => Number(attr(m[1].match(/<xlrd:rvb\b[^>]*>/)?.[0] ?? '', 'i')))
  const valueMeta = meta.match(/<valueMetadata\b[\s\S]*?<\/valueMetadata>/)?.[0] ?? ''
  const vmToRv = [...valueMeta.matchAll(/<bk>([\s\S]*?)<\/bk>/g)].map(
    (m) => futureRv[Number(attr(m[1].match(/<rc\b[^>]*>/)?.[0] ?? '', 'v'))],
  )

  // Structures : quelles clés a chaque type de valeur enrichie.
  const structPath = target(/rdrichvaluestructure\.xml$/i) ?? 'xl/richData/rdrichvaluestructure.xml'
  const structures = [...((await zip.text(structPath)) ?? '').matchAll(/<s\b([^>]*)>([\s\S]*?)<\/s>/g)].map((m) => ({
    type: attr(`<s${m[1]}>`, 't') ?? '',
    keys: [...m[2].matchAll(/<k\b[^>]*>/g)].map((k) => attr(k[0], 'n') ?? ''),
  }))

  // Images locales : richValueRel.xml liste des liens vers xl/media/….
  const relPath = target(/richValueRel\.xml$/i) ?? 'xl/richData/richValueRel.xml'
  const relXml = await zip.text(relPath)
  const relRels = relXml ? await relsOf(zip, relPath) : new Map()
  const localTargets = [...(relXml?.matchAll(/<rel\b[^>]*>/g) ?? [])].map((m) => relRels.get(attr(m[0], 'id') ?? '')?.target)
  // Images web : rdRichValueWebImage.xml, chaque entrée a une copie (blip) dans le fichier.
  const webPath = target(/rdRichValueWebImage\.xml$/i) ?? 'xl/richData/rdRichValueWebImage.xml'
  const webXml = await zip.text(webPath)
  const webRels = webXml ? await relsOf(zip, webPath) : new Map()
  const webTargets = [...(webXml?.matchAll(/<webImageSrd>([\s\S]*?)<\/webImageSrd>/g) ?? [])].map(
    (m) => webRels.get(attr(m[1].match(/<blip\b[^>]*>/)?.[0] ?? '', 'id') ?? '')?.target,
  )

  const rvImage = [...rvXml.matchAll(/<rv\b([^>]*)>([\s\S]*?)<\/rv>/g)].map((m) => {
    const st = structures[Number(attr(`<rv${m[1]}>`, 's') ?? -1)]
    if (!st) return undefined
    const values = [...m[2].matchAll(/<v\b[^>]*>([\s\S]*?)<\/v>/g)].map((v) => v[1])
    const local = st.keys.indexOf('_rvRel:LocalImageIdentifier')
    if (local >= 0) return localTargets[Number(values[local])]
    const web = st.keys.indexOf('WebImageIdentifier')
    if (web >= 0) return webTargets[Number(values[web])]
    return undefined
  })
  const cache = new Map<string, Promise<SheetImage | undefined>>()
  const load = (path: string | undefined) => {
    if (!path) return Promise.resolve(undefined)
    if (!cache.has(path)) cache.set(path, imageAt(zip, path))
    return cache.get(path)!
  }
  return Promise.all(vmToRv.map((rv) => load(rvImage[rv])))
}

/** Le fichier ressemble-t-il à un classeur .xlsx (archive ZIP) ? */
export function isZip(buffer: ArrayBuffer): boolean {
  const u8 = new Uint8Array(buffer, 0, Math.min(4, buffer.byteLength))
  return u8[0] === 0x50 && u8[1] === 0x4b && u8[2] === 3 && u8[3] === 4
}
