import { IMAGE_TYPES, LockedSheet, decodeXml, gridToTable, numberText, type SheetImage, type SheetTable } from './sheet'
import type { ZipArchive } from './zip'

// Lecture d'un classeur OpenDocument (.ods : LibreOffice, OpenOffice, export Google Sheets) : la première feuille,
// ses cellules en texte, et les photos posées dans une cellule. Tout est dans « content.xml ».

const attr = (attrs: string, name: string) => {
  const v = attrs.match(new RegExp(`(?:^|\\s)${name}="([^"]*)"`))?.[1]
  return v === undefined ? undefined : decodeXml(v)
}

/** Une ligne ou une cellule vide peut être « répétée » jusqu'au bout de la feuille : on borne. */
const MAX_COLUMNS = 1024
const MAX_ROWS = 100_000

/** Valeur d'une cellule : le nombre ou la date rangés dans le fichier, plutôt que le texte affiché (« 12,50 € »). */
function cellValue(attrs: string, text: string): string {
  switch (attr(attrs, 'office:value-type')) {
    case 'float':
    case 'currency':
    case 'percentage': {
      const v = attr(attrs, 'office:value')
      return v === undefined ? text : numberText(Number(v))
    }
    case 'date':
      return attr(attrs, 'office:date-value')?.slice(0, 10) ?? text
    case 'boolean':
      return attr(attrs, 'office:boolean-value')?.toUpperCase() ?? text
    default:
      return text
  }
}

/** Lit la première feuille d'un .ods. Lève une erreur si ce n'est pas un classeur, LockedSheet s'il est protégé. */
export async function readOds(zip: ZipArchive): Promise<SheetTable> {
  if ((await zip.text('META-INF/manifest.xml'))?.includes('encryption-data')) throw new LockedSheet()
  const xml = await zip.text('content.xml')
  const start = xml?.search(/<table:table[\s>]/) ?? -1
  if (!xml || start < 0) throw new Error('Feuille introuvable')
  const end = xml.indexOf('</table:table>', start)
  const sheet = xml.slice(start, end < 0 ? undefined : end)

  const grid: string[][] = []
  const imagePaths = new Map<number, string>()
  const imageColumns = new Map<number, number>()
  let rowNo = 0
  let row: string[] = []
  let rowRepeat = 1
  let col = 0
  /** Cellule en cours : ses attributs, ses paragraphes, sa photo. */
  let cell: { attrs: string; lines: string[]; image?: string } | null = null
  let inText = false
  /** Commentaire ou dessin en cours : leur texte n'est pas celui de la cellule. */
  let aside = ''

  const closeCell = () => {
    if (!cell) return
    const repeat = Math.min(Number(attr(cell.attrs, 'table:number-columns-repeated') ?? 1) || 1, MAX_COLUMNS - col)
    const value = cellValue(cell.attrs, cell.lines.join('\n'))
    if (value) for (let k = 0; k < repeat; k++) row[col + k] = value
    if (cell.image) {
      imagePaths.set(rowNo, cell.image)
      imageColumns.set(col, (imageColumns.get(col) ?? 0) + 1)
    }
    col += Math.max(repeat, 0)
    cell = null
  }
  const closeRow = () => {
    if (row.length) for (let k = 0; k < rowRepeat && rowNo + k < MAX_ROWS; k++) grid[rowNo + k] = row
    rowNo += rowRepeat
  }

  for (const m of sheet.matchAll(/<(\/?)([\w:.-]+)((?:"[^"]*"|[^">])*?)(\/?)>|([^<]+)/g)) {
    const [, slash, tag, attrs = '', selfClosed, text] = m
    if (text !== undefined) {
      if (cell && inText && !aside) cell.lines[cell.lines.length - 1] += decodeXml(text)
      continue
    }
    const closing = slash === '/'
    if (aside) {
      if (closing && tag === aside) aside = ''
      else if (tag === 'draw:image' && !closing && cell && !cell.image && aside === 'draw:frame') {
        const path = attr(attrs, 'xlink:href')?.replace(/^\.\//, '')
        if (path && IMAGE_TYPES[path.split('.').pop()?.toLowerCase() ?? '']) cell.image = path
      }
      continue
    }
    if (tag === 'table:table-row') {
      if (closing) closeRow()
      else {
        row = []
        col = 0
        rowRepeat = Number(attr(attrs, 'table:number-rows-repeated') ?? 1) || 1
        if (selfClosed) closeRow()
      }
    } else if (tag === 'table:table-cell' || tag === 'table:covered-table-cell') {
      if (closing) closeCell()
      else {
        cell = { attrs, lines: [] }
        if (selfClosed) closeCell()
      }
    } else if (!cell) {
      continue
    } else if (tag === 'office:annotation' || tag === 'draw:frame' || tag === 'draw:custom-shape') {
      if (!closing && !selfClosed) aside = tag
    } else if (tag === 'text:p') {
      if (!closing) cell.lines.push('')
      inText = !closing && !selfClosed
    } else if (inText && !closing) {
      if (tag === 'text:s') cell.lines[cell.lines.length - 1] += ' '.repeat(Math.min(Number(attr(attrs, 'text:c') ?? 1) || 1, 100))
      else if (tag === 'text:tab' || tag === 'text:line-break') cell.lines[cell.lines.length - 1] += ' '
    }
  }

  const images = new Map<number, SheetImage>()
  for (const [r, path] of imagePaths) {
    const bytes = await zip.bytes(path)
    if (bytes?.length) images.set(r, { bytes, type: IMAGE_TYPES[path.split('.').pop()!.toLowerCase()] })
  }
  return gridToTable(grid, images, imageColumns)
}
