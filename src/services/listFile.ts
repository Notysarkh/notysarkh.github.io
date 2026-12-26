import { t } from '../i18n'
import { readXlsx, isZip, type SheetImage } from '../lib/xlsx'
import { openZip, type ZipArchive } from '../lib/zip'
import type { MediaKind } from '../lib/media'
import { isOwnExport } from './csvExport'
import { readDiscogsExport, type DiscogsItem } from './discogsImport'
import { decodeText, knownExport, letterboxdTable, readTable, zipCsvFiles } from './listImport'
import { isPdf } from '../lib/pdf'
import { readPdfFile } from './pdfList'

/** Un tableau lu ; `images` : photos du classeur Excel, ligne par ligne. */
export interface ListTable {
  headers: string[]
  rows: string[][]
  images?: (SheetImage | undefined)[]
  imageColumn?: number
  /** PDF : pages sans texte (scan), donc pas lues. */
  imagePages?: number
}

/** Ce qu'on a reconnu dans un fichier ou un texte collé. */
export type ListFile =
  | { kind: 'discogs'; items: DiscogsItem[] }
  | { kind: 'mediamwa'; text: string }
  | { kind: 'tableau'; table: ListTable }
  | { kind: 'archive'; zip: ZipArchive; files: { name: string; label: string }[] }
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

/** Fichier choisi : CSV, PDF, classeur Excel, ou archive ZIP d'un export en plusieurs fichiers (Letterboxd…). */
export async function readListFile(name: string, buffer: ArrayBuffer, media: MediaKind = 'jeu'): Promise<ListFile> {
  if (isPdf(buffer)) return readPdfFile(buffer, media)
  if (!isZip(buffer)) {
    if (/\.xls$/i.test(name))
      return failed(t('Ancien format Excel (.xls) : dans Excel, « Enregistrer sous → Classeur Excel (.xlsx) », puis réessaie.'))
    return readListText(decodeText(buffer))
  }
  let zip: ZipArchive | undefined
  try {
    zip = openZip(buffer)
  } catch {
    zip = undefined
  }
  // Un classeur Excel est aussi une archive ZIP.
  if (zip && !zip.names.includes('xl/workbook.xml')) {
    const files = zipCsvFiles(zip.names)
    return files.length ? { kind: 'archive', zip, files } : failed(t('Aucun fichier CSV dans cette archive.'))
  }
  try {
    return tableOrError(await readXlsx(buffer))
  } catch {
    return failed(t('Ce fichier ne se lit pas comme un classeur Excel (.xlsx).'))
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
