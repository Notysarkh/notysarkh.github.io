import { t } from '../i18n'
import type { MediaKind } from '../lib/media'
import { PdfLockedError, readPdfText } from '../lib/pdf'
import { readPdfList, type ListLine, type TextBox } from '../lib/pdfTable'
import { isColumnName, platformCell } from './listImport'
import { recoverIfUpdated } from './updates'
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

/** Le texte des pages → le tableau de l'écran d'import ; `imagePages` : pages sans texte, donc pas lues. */
export function pdfTable(pages: TextBox[][], media: MediaKind): ListTable {
  const list = readPdfList(pages, isColumnName)
  const table = list.kind === 'tableau' ? { headers: list.headers, rows: list.rows } : listTable(list.items, media)
  const imagePages = pages.filter((p) => !p.length).length
  return { ...table, ...(imagePages ? { imagePages } : {}) }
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
  if (!pages.some((p) => p.length))
    return failed(t('Ce PDF ne contient que des images (scan ou photo) : son texte ne peut pas encore être lu.'))
  const table = pdfTable(pages, media)
  return table.rows.length ? { kind: 'tableau', table } : failed(t('Aucune ligne trouvée dans ce PDF.'))
}
