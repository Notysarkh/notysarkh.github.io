import { t } from '../i18n'
import type { MediaKind } from '../lib/media'
import { openPdfPages, PdfLockedError, readPdfText } from '../lib/pdf'
import { readPdfList, type ListLine, type TextBox } from '../lib/pdfTable'
import { isColumnName, platformCell } from './listImport'
import { recoverIfUpdated } from './updates'
import { readListPage, type PageRow } from './vision'
import type { ListFile, ListTable } from './listFile'

// Import d'une liste en PDF : le texte est lu sur l'appareil (rien n'est envoyé), puis rangé en tableau.
// L'écran d'import continue comme pour un tableur : choix des colonnes, aperçu, import.

/** « Artiste – Titre (année) », « Titre – Console », titres sous un intertitre… → colonnes, selon l'univers. */
function listTable(items: ListLine[], media: MediaKind): { headers: string[]; rows: string[][] } {
  const isConsole = (v: string | undefined) => !!v && !!platformCell(v).platform
  const mostly = (get: (i: ListLine) => string | undefined) => {
    const values = items.map(get).filter(Boolean)
    return values.length > 0 && values.filter(isConsole).length > values.length * 0.5
  }
  const consoleAbove = media === 'jeu' && mostly((i) => i.heading)
  const second =
    media === 'cd'
      ? t('Titre')
      : media === 'livre'
        ? t('Auteur')
        : media === 'jeu' && !consoleAbove && mostly((i) => i.second)
          ? t('Console')
          : ''
  // Disques : l'artiste vient d'abord (« Björk – Homogenic ») ; un texte seul est un titre.
  const columns: { name: string; values: string[] }[] =
    media === 'cd'
      ? [
          { name: t('Artiste'), values: items.map((i) => (i.second ? i.first : '')) },
          { name: second, values: items.map((i) => i.second ?? i.first) },
        ]
      : [
          { name: t('Titre'), values: items.map((i) => i.first) },
          { name: second, values: items.map((i) => i.second ?? '') },
        ]
  columns.push({ name: t('Année'), values: items.map((i) => i.year ?? '') })
  // Un seul intertitre pour tout : c'est le titre du document (« Mes CD »), pas une information.
  if (new Set(items.map((i) => i.heading)).size > 1)
    columns.push({ name: consoleAbove ? t('Console') : t('Rubrique'), values: items.map((i) => i.heading ?? '') })
  const kept = columns.filter((c) => c.values.some(Boolean))
  return { headers: kept.map((c) => c.name), rows: items.map((_, r) => kept.map((c) => c.values[r])) }
}

/** Le texte des pages → le tableau de l'écran d'import ; `unreadPages` : pages sans texte, donc pas lues. */
export function pdfTable(pages: TextBox[][], media: MediaKind): ListTable {
  const list = readPdfList(pages, isColumnName)
  const table = list.kind === 'tableau' ? { headers: list.headers, rows: list.rows } : listTable(list.items, media)
  const unreadPages = pages.filter((p) => !p.length).length
  return { ...table, pdfPages: pages.length, ...(unreadPages ? { unreadPages } : {}) }
}

export async function readPdfFile(buffer: ArrayBuffer, media: MediaKind): Promise<ListFile> {
  const failed = (message: string): ListFile => ({ kind: 'erreur', message })
  let pages: TextBox[][]
  try {
    pages = await readPdfText(buffer)
  } catch (e) {
    if (e instanceof PdfLockedError) return failed(t('Ce PDF est protégé par un mot de passe : enregistre-le sans, puis réessaie.'))
    // Le lecteur de PDF se télécharge au premier usage ; une nouvelle version de l'appli a pu remplacer ses fichiers.
    recoverIfUpdated()
    return failed(
      navigator.onLine ? t('Ce PDF ne se lit pas ici.') : t('Le premier PDF demande internet : vérifie ta connexion, puis réessaie.'),
    )
  }
  if (!pages.some((p) => p.length)) return { kind: 'scan', pages: pages.length }
  const table = pdfTable(pages, media)
  return table.rows.length ? { kind: 'tableau', table } : failed(t('Aucune ligne trouvée dans ce PDF.'))
}

/** Lignes lues par Claude → le tableau de l'écran d'import, sans les colonnes vides. */
export function pageTable(rows: PageRow[], media: MediaKind): ListTable {
  const names: Record<keyof PageRow, string> = {
    title: t('Titre'),
    creator: media === 'cd' ? t('Artiste') : media === 'livre' ? t('Auteur') : media === 'video' ? t('Réalisateur') : t('Éditeur'),
    support: media === 'jeu' ? t('Console') : t('Support'),
    year: t('Année'),
    barcode: t('Code-barres'),
    condition: t('État'),
    paid: t('Prix payé'),
    value: t('Valeur'),
    date: t("Date d'achat"),
    notes: t('Notes'),
  }
  const kept = (Object.keys(names) as (keyof PageRow)[]).filter((f) => f === 'title' || rows.some((r) => r[f].trim()))
  return { headers: kept.map((f) => names[f]), rows: rows.map((r) => kept.map((f) => r[f].trim())) }
}

/**
 * Lit les `count` premières pages avec Claude, une par une. Une page qui échoue arrête la lecture ; ce qui est déjà lu
 * est gardé, et les pages manquantes sont signalées. L'erreur n'est lancée que si rien n'a été lu.
 */
export async function readPdfWithClaude(
  buffer: ArrayBuffer,
  media: MediaKind,
  pages: { count: number; total: number },
  run: { onPage: (done: number) => void; stopped: () => boolean },
): Promise<ListTable> {
  const { picture, close } = await openPdfPages(buffer)
  const rows: PageRow[] = []
  let done = 0
  let why: string | undefined
  try {
    while (done < pages.count && !run.stopped()) {
      rows.push(...(await readListPage(await picture(done + 1), media)))
      run.onPage(++done)
    }
  } catch (e) {
    if (!rows.length) throw e
    why = e instanceof Error ? e.message : String(e)
  } finally {
    close()
  }
  const unreadPages = pages.total - done
  return { ...pageTable(rows, media), ...(unreadPages ? { unreadPages, ...(why ? { unreadWhy: why } : {}) } : {}) }
}
