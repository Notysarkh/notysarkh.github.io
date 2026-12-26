// Reconstruit une liste à partir du texte d'un PDF. Un PDF ne contient ni lignes ni colonnes, seulement des morceaux
// de texte posés à un endroit de la page : on les range en lignes (même hauteur), puis en colonnes (les bandes
// verticales restées blanches sur presque toutes les lignes séparent deux colonnes).

/** Un morceau de texte ; y descend, et désigne le bas des lettres. */
export interface TextBox {
  text: string
  x: number
  y: number
  width: number
  height: number
}

export type PdfList =
  /** `headers` : vides si le tableau n'a pas de ligne d'en-tête. */
  | { kind: 'tableau'; headers: string[]; rows: string[][] }
  /** Une ligne par objet : « Artiste – Titre (année) », sous un éventuel intertitre. */
  | { kind: 'liste'; items: ListLine[] }

export interface ListLine {
  first: string
  second?: string
  year?: string
  /** L'intertitre au-dessus (« PlayStation 2 »). */
  heading?: string
}

interface Cell {
  text: string
  left: number
  right: number
}
interface Line {
  y: number
  height: number
  cells: Cell[]
}
/** Une rangée du tableau : une ligne, ou plusieurs quand une cellule passe à la ligne. */
type Row = Line[]

const median = (values: number[]) => [...values].sort((a, b) => a - b)[values.length >> 1] ?? 0
const cellsOf = (row: Row) => row.flatMap((l) => l.cells)

/** Les morceaux de texte d'une page, rangés en lignes. */
function toLines(boxes: TextBox[]): Line[] {
  const groups: { y: number; height: number; boxes: TextBox[] }[] = []
  for (const b of boxes.filter((b) => b.text.trim()).sort((a, b) => a.y - b.y)) {
    const last = groups[groups.length - 1]
    if (last && b.y - last.y < Math.min(b.height, last.height) * 0.35) last.boxes.push(b)
    else groups.push({ y: b.y, height: b.height, boxes: [b] })
  }
  return groups.map(({ y, height, boxes }) => {
    const cells: Cell[] = []
    for (const b of boxes.sort((a, b) => a.x - b.x)) {
      const last = cells[cells.length - 1]
      const gap = last ? b.x - last.right : 0
      // Collés : la suite du même mot (changement de police, lettre accentuée à part…).
      if (last && Math.abs(gap) < height * 0.15) {
        last.text += b.text
        last.right = b.x + b.width
      } else cells.push({ text: b.text, left: b.x, right: b.x + b.width })
    }
    // Un tableur laisse un long texte déborder sous la colonne suivante : il s'arrête où elle commence.
    cells.forEach((c, i) => {
      c.text = c.text.replace(/\s+/g, ' ').trim()
      if (cells[i + 1]) c.right = Math.min(c.right, cells[i + 1].left - 1)
    })
    return { y, height, cells }
  })
}

/** Enlève ce qui revient en haut ou en bas de toutes les pages (nom du document, « Page 2 »). */
function withoutPageFurniture(pages: Line[][], isColumnName: (text: string) => boolean): Line[][] {
  const filled = pages.filter((p) => p.length)
  if (filled.length < 2) return filled
  const key = (l: Line) =>
    l.cells
      .map((c) => c.text)
      .join('|')
      .replace(/\d+/g, '#')
  const repeated = (at: (p: Line[]) => Line) => {
    const first = at(filled[0])
    return filled.every((p) => key(at(p)) === key(first)) && first.cells.filter((c) => isColumnName(c.text)).length < 2
  }
  const top = repeated((p) => p[0])
  const bottom = repeated((p) => p[p.length - 1])
  return filled.map((p) => p.slice(top ? 1 : 0, bottom ? -1 : undefined)).filter((p) => p.length)
}

/** Réunit les lignes d'une même rangée : elles sont plus serrées que les rangées entre elles. */
function toRows(pages: Line[][], textHeight: number): Row[][] {
  const gaps = pages.flatMap((p) => p.slice(1).map((l, i) => l.y - p[i].y)).filter((g) => g > textHeight * 0.9)
  const pitch = median(gaps)
  return pages.map((lines) => {
    const rows: Row[] = []
    lines.forEach((l, i) => {
      const above = lines[i - 1]
      const sameRow = above && l.y - above.y < pitch * 0.75 && Math.abs(l.height - above.height) < textHeight * 0.3
      if (sameRow) rows[rows.length - 1].push(l)
      else rows.push([l])
    })
    return rows
  })
}

/** Les colonnes d'un tableau : les bandes où il y a du texte. */
function columnsOf(rows: Row[]): { left: number; right: number }[] {
  const cells = rows.flatMap(cellsOf)
  // Au quart de point : deux colonnes peuvent être très serrées.
  const x0 = Math.min(...cells.map((c) => c.left))
  const at = (x: number) => Math.max(0, Math.round((x - x0) * 4))
  const width = at(Math.max(...cells.map((c) => c.right))) + 1
  const filled = new Uint32Array(width)
  for (const row of rows) {
    const mine = new Uint8Array(width)
    for (const c of cellsOf(row)) mine.fill(1, at(c.left), at(c.right))
    mine.forEach((v, i) => (filled[i] += v))
  }
  // Une ligne sur 50 peut déborder dans un blanc sans effacer la séparation.
  const enough = rows.length * 0.02
  const columns: { left: number; right: number }[] = []
  let start = -1
  for (let i = 0; i <= width; i++) {
    const on = i < width && filled[i] > enough
    if (on && start < 0) start = i
    if (!on && start >= 0) {
      columns.push({ left: start / 4 + x0, right: i / 4 + x0 })
      start = -1
    }
  }
  return columns
}

function toTable(rows: Row[]): string[][] {
  const columns = columnsOf(rows)
  return rows.map((row) => {
    const out = columns.map(() => '')
    for (const c of cellsOf(row)) {
      const shared = columns.map((k) => Math.min(k.right, c.right) - Math.max(k.left, c.left))
      const i = shared.indexOf(Math.max(...shared))
      out[i] += (out[i] ? ' ' : '') + c.text
    }
    return out
  })
}

/**
 * Rangées → morceaux de tableau, un par en-tête ; le même en-tête répété continue le morceau. Un autre en-tête n'est
 * cru qu'en haut d'une page : ailleurs, c'est une ligne du tableau dont deux cellules ressemblent à des noms de colonnes.
 */
function splitParts(rows: Row[], pageTops: Set<Row>, isHeader: (row: Row) => boolean): Row[][] {
  const parts: { key: string; rows: Row[] }[] = []
  for (const row of rows) {
    const key = isHeader(row)
      ? cellsOf(row)
          .map((c) => c.text)
          .join('|')
      : ''
    if (key && parts[parts.length - 1]?.key === key) continue
    if (key && (!parts.length || pageTops.has(row))) parts.push({ key, rows: [row] })
    else parts[parts.length - 1]?.rows.push(row)
  }
  return parts.map((p) => p.rows)
}

function readTable(pages: Row[][], isColumnName: (text: string) => boolean): { headers: string[]; rows: string[][] } | undefined {
  const rows = pages.flat()
  const names = (row: Row) => cellsOf(row).filter((c) => isColumnName(c.text)).length
  const full = (r: string[]) => r.filter(Boolean).length > 1 || !!r[0]

  // Feuille plus large que la page : la suite des colonnes est imprimée après, avec le même nombre de lignes. Son
  // en-tête peut n'avoir qu'un nom connu (« Emplacement | Éditeur ») : on s'y fie seulement si les nombres concordent.
  const pageTops = new Set(pages.map((p) => p[0]))
  const wide = splitParts(rows, pageTops, (r) => names(r) >= 2 || (pageTops.has(r) && names(r) === 1 && cellsOf(r).length > 1))
  if (wide.length > 1 && names(wide[0][0]) >= 2 && wide.every((p) => p.length === wide[0].length)) {
    const tables = wide.map(toTable)
    const [headers, ...body] = tables[0].map((_, i) => tables.flatMap((t) => t[i]))
    return { headers, rows: body.filter(full) }
  }

  const parts = splitParts(rows, pageTops, (r) => names(r) >= 2)
  if (parts.length) {
    const [first, ...others] = parts.map(toTable)
    return { headers: first[0], rows: [...first.slice(1), ...others.flatMap((t) => t.slice(1))].filter(full) }
  }
  // Pas d'en-tête : un tableau si la plupart des lignes ont au moins 3 cellules.
  if (rows.filter((r) => cellsOf(r).length >= 3).length <= rows.length * 0.6) return undefined
  const table = toTable(rows)
  return { headers: table[0].map(() => ''), rows: table.filter(full) }
}

const BULLET = /^(?:[•●▪◦‣·*\-–\uE000-\uF8FF]|\d{1,4}[.)])\s*/
/** « 12. Titre » ou « • Titre » : le tiret et l'étoile demandent une espace, « 3.5 » n'est pas un numéro. */
const isBulleted = (text: string) => /^(?:[•●▪◦‣·\uE000-\uF8FF]|[*\-–]\s|\d{1,4}[.)](?!\d))/.test(text)

function readList(pages: Line[][], textHeight: number, isColumnName: (text: string) => boolean): ListLine[] {
  const lines = pages.flatMap((page) => {
    // Deux colonnes de titres côte à côte : on lit celle de gauche, puis celle de droite.
    const twoColumns = page.filter((l) => l.cells.length === 2 && !isBulleted(l.cells[0].text)).length > page.length * 0.6
    const text = (cells: Cell[], l: Line) => ({ text: cells.map((c) => c.text).join(' '), big: l.height > textHeight * 1.2 })
    if (!twoColumns) return page.map((l) => text(l.cells, l))
    const middle = median(page.filter((l) => l.cells.length === 2).map((l) => l.cells[1].left)) - 1
    const side = (keep: (c: Cell) => boolean) =>
      page.map((l) => ({ l, cells: l.cells.filter(keep) })).flatMap(({ l, cells }) => (cells.length ? [text(cells, l)] : []))
    return [...side((c) => c.left < middle), ...side((c) => c.left >= middle)]
  })
  const plain = lines.filter((l) => !l.big)
  const bulleted = plain.filter((l) => isBulleted(l.text)).length > plain.length * 0.5
  const items: { text: string; heading?: string }[] = []
  let heading: string | undefined
  for (const { text, big } of lines) {
    if (big) heading = text
    else if (bulleted && isBulleted(text)) items.push({ text: text.replace(BULLET, ''), heading })
    // Liste à puces ou numérotée : une ligne sans puce est la suite du titre du dessus.
    else if (bulleted && items.length) items[items.length - 1].text += ` ${text}`
    else if (!isColumnName(text)) items.push({ text, heading })
  }
  return items.flatMap(({ text, heading }) => {
    const [, body, year] = /^(.*?)\s*(?:\((\d{4})\))?$/.exec(text.trim())!
    if (!body) return []
    const [first, ...rest] = body.split(/\s+[–—-]\s+/)
    return [
      {
        first,
        ...(rest.length ? { second: rest.join(' - ') } : {}),
        ...(year ? { year } : {}),
        ...(heading ? { heading } : {}),
      },
    ]
  })
}

/** Les pages d'un PDF → un tableau ou une liste. `isColumnName` reconnaît un nom de colonne (« Titre », « Prix payé »). */
export function readPdfList(boxes: TextBox[][], isColumnName: (text: string) => boolean): PdfList {
  const pages = withoutPageFurniture(boxes.map(toLines), isColumnName)
  const textHeight = median(pages.flat().map((l) => l.height))
  const table = readTable(toRows(pages, textHeight), isColumnName)
  return table ? { kind: 'tableau', ...table } : { kind: 'liste', items: readList(pages, textHeight, isColumnName) }
}
