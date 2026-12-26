// Ce que les lecteurs de tableurs (.xlsx, .xls, .ods) ont en commun.

export interface SheetImage {
  bytes: Uint8Array
  /** Type MIME (« image/jpeg »). */
  type: string
}

export interface SheetTable {
  headers: string[]
  rows: string[][]
  /** Photo de chaque ligne de données (même numéro que `rows`), s'il y en a une. */
  images: (SheetImage | undefined)[]
  /** Colonne où sont les photos (images dans les cellules), s'il y en a. */
  imageColumn?: number
}

/** Fichier protégé par un mot de passe : illisible ici. */
export class LockedSheet extends Error {}

export const IMAGE_TYPES: Record<string, string> = {
  jpg: 'image/jpeg',
  jpeg: 'image/jpeg',
  png: 'image/png',
  gif: 'image/gif',
  webp: 'image/webp',
  bmp: 'image/bmp',
}

export const decodeXml = (s: string) =>
  s
    .replace(/&lt;/g, '<')
    .replace(/&gt;/g, '>')
    .replace(/&quot;/g, '"')
    .replace(/&apos;/g, "'")
    .replace(/&#x([0-9a-f]+);/gi, (_, h: string) => String.fromCodePoint(parseInt(h, 16)))
    .replace(/&#(\d+);/g, (_, d: string) => String.fromCodePoint(Number(d)))
    .replace(/&amp;/g, '&')

// --- Dates : Excel range une date comme un nombre de jours ; le format de la cellule dit si c'est une date. ---

const BUILTIN_DATE_FORMATS = new Set([14, 15, 16, 17, 18, 19, 20, 21, 22, 27, 30, 36, 45, 46, 47, 50, 57])

/** Le format n° `id` affiche-t-il une date ? `code` : son texte, si le fichier le donne. */
export function isDateFormat(id: number, code = ''): boolean {
  if (BUILTIN_DATE_FORMATS.has(id)) return true
  // Format personnalisé : une date contient j/m/a (d, m, y), hors texte entre guillemets et couleurs.
  const bare = code.replace(/"[^"]*"|\[[^\]]*\]/g, '')
  return /[dy]/i.test(bare) || /m{3,}/i.test(bare)
}

/** Nombre de jours Excel → « 2026-12-15 ». */
export function excelDate(n: number): string {
  const d = new Date(Math.round((n - 25569) * 86400000))
  return Number.isNaN(d.getTime()) ? String(n) : d.toISOString().slice(0, 10)
}

/**
 * Nombre d'une cellule → texte. Sans écriture scientifique (« 3.76E12 »), et jamais exactement 3 décimales : « 13.189 »
 * serait relu comme treize mille (voir moneyCell).
 */
export function numberText(n: number): string {
  const text = String(n)
  return /\.\d{3}$/.test(text) ? `${text}0` : text
}

/**
 * Grille lue (lignes et colonnes à partir de 0) → tableau. Les lignes vides du haut sont sautées : la première ligne
 * remplie donne le nom des colonnes. `images` : photo par numéro de ligne ; `imageColumns` : photos par colonne.
 */
export function gridToTable(
  grid: string[][],
  images = new Map<number, SheetImage>(),
  imageColumns = new Map<number, number>(),
): SheetTable {
  const first = grid.findIndex((r) => r?.some((c) => c?.trim()))
  if (first < 0) return { headers: [], rows: [], images: [] }
  const full = (r: string[] | undefined) => Array.from(r ?? [], (c) => c ?? '')
  const table: SheetTable = { headers: full(grid[first]).map((h) => h.trim()), rows: [], images: [] }
  for (let i = first + 1; i < grid.length; i++) {
    const r = full(grid[i])
    const img = images.get(i)
    if (!r.some((c) => c.trim()) && !img) continue
    table.rows.push(r)
    table.images.push(img)
  }
  const imageColumn = [...imageColumns.entries()].sort((a, b) => b[1] - a[1])[0]?.[0]
  return imageColumn === undefined ? table : { ...table, imageColumn }
}
