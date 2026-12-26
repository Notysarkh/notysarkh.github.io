import { t } from '../i18n'
import { readOds } from '../lib/ods'
import { LockedSheet, type SheetImage } from '../lib/sheet'
import { isOldOffice, readXls } from '../lib/xls'
import { isZip, readXlsx } from '../lib/xlsx'
import { openZip, type ZipArchive } from '../lib/zip'
import type { MediaKind } from '../lib/media'
import { isOwnExport } from './csvExport'
import { readDiscogsExport, type DiscogsItem } from './discogsImport'
import { fetchGoogleSheet, googleSheetCsvUrl } from './googleSheet'
import { decodeText, knownExport, letterboxdTable, readTable, zipCsvFiles } from './listImport'
import { isPdf } from '../lib/pdf'
import { readPdfFile } from './pdfList'

/** Un tableau lu ; `images` : photos du classeur, ligne par ligne. */
export interface ListTable {
  headers: string[]
  rows: string[][]
  images?: (SheetImage | undefined)[]
  imageColumn?: number
  /** PDF : nombre de pages ; il peut être relu par Claude. */
  pdfPages?: number
  /** PDF : pages pas lues (image sans texte, ou lecture interrompue), et pourquoi. */
  unreadPages?: number
  unreadWhy?: string
}

/** Ce qu'on a reconnu dans un fichier ou un texte collé. */
export type ListFile =
  | { kind: 'discogs'; items: DiscogsItem[] }
  | { kind: 'mediamwa'; text: string }
  | { kind: 'tableau'; table: ListTable }
  | { kind: 'archive'; zip: ZipArchive; files: { name: string; label: string }[] }
  /** PDF sans texte (scan, photo) : à lire avec Claude. */
  | { kind: 'scan'; pages: number }
  | { kind: 'erreur'; message: string }

const failed = (message: string): ListFile => ({ kind: 'erreur', message })
const tableOrError = (table: ListTable): ListFile =>
  table.headers.length && table.rows.length
    ? { kind: 'tableau', table }
    : failed(t('Aucune ligne trouvée : la 1re ligne doit contenir le nom des colonnes.'))

/** Texte collé, ou contenu d'un CSV. */
export function readListText(text: string): ListFile {
  const items = readDiscogsExport(text)
  if (items) return { kind: 'discogs', items }
  if (isOwnExport(text)) return { kind: 'mediamwa', text }
  return tableOrError(readTable(text))
}

/** Texte collé : des cellules, ou le lien d'une feuille Google. */
export async function readPasted(text: string): Promise<ListFile> {
  const url = googleSheetCsvUrl(text)
  if (!url) return readListText(text)
  try {
    return readListText(await fetchGoogleSheet(url))
  } catch (e) {
    return failed(e instanceof Error ? e.message : String(e))
  }
}

/** Fichier choisi : CSV, PDF, classeur (.xlsx, .xls, .ods), ou archive ZIP d'un export en plusieurs fichiers (Letterboxd…).
 *  Le contenu décide, pas le nom : certains sites donnent un « .xls » qui est en fait un texte. */
export async function readListFile(buffer: ArrayBuffer, media: MediaKind = 'jeu'): Promise<ListFile> {
  if (isPdf(buffer)) return readPdfFile(buffer, media)
  if (isOldOffice(buffer)) return workbook(() => readXls(buffer))
  if (!isZip(buffer)) {
    const text = decodeText(buffer)
    return /^\s*<(!doctype|html|\?xml|table)/i.test(text) ? unreadable() : readListText(text)
  }
  let zip: ZipArchive
  try {
    zip = openZip(buffer)
  } catch {
    return unreadable()
  }
  if (zip.names.includes('xl/workbook.xml')) return workbook(() => readXlsx(buffer))
  if (zip.names.includes('content.xml')) return workbook(() => readOds(zip))
  const files = zipCsvFiles(zip.names)
  return files.length ? { kind: 'archive', zip, files } : failed(t('Aucun fichier CSV dans cette archive.'))
}

const unreadable = () => failed(t('Ce tableur ne se lit pas : enregistre-le en .xlsx ou en .csv, puis réessaie.'))
async function workbook(read: () => ListTable | Promise<ListTable>): Promise<ListFile> {
  try {
    return tableOrError(await read())
  } catch (e) {
    return e instanceof LockedSheet ? failed(t('Ce tableur est protégé par un mot de passe : enlève-le, puis réessaie.')) : unreadable()
  }
}

/** Un fichier de l'archive (Letterboxd : les notes sont dans un autre fichier, on les réunit). */
export async function readZipFile(zip: ZipArchive, name: string): Promise<ListFile | undefined> {
  const bytes = await zip.bytes(name)
  if (!bytes) return undefined
  const table = readTable(decodeText(bytes))
  if (knownExport(table.headers)?.app !== 'letterboxd') return tableOrError(table)
  const ratingsName = zip.names.find((n) => /(^|\/)ratings\.csv$/.test(n))
  const ratingsBytes = ratingsName && /(^|\/)watched\.csv$/.test(name) ? await zip.bytes(ratingsName) : undefined
  return tableOrError(letterboxdTable(name, table, ratingsBytes ? readTable(decodeText(ratingsBytes)) : undefined))
}
