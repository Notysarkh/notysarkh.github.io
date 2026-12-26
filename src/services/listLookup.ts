import type { CdDraft } from '../db/types'
import type { MediaKind } from '../lib/media'
import { photoToThumbnail } from '../lib/image'
import { similarity } from '../lib/text'
import type { SheetImage } from '../lib/sheet'
import { imageLoads } from './covers'
import { identifyBook } from './books'
import { enrichCandidate, identifyBarcode, identifyByCatalog } from './identify'
import type { ListRow } from './listImport'
import { resolveSeenItem } from './photoItems'

// Recherche en ligne d'une ligne de tableur importée, de la plus sûre à la moins sûre :
// - musique : code-barres, puis numéro de catalogue (MusicBrainz sans clé ; Discogs avec le jeton), puis titre ;
// - livres : ISBN, puis titre ;
// - autres univers : titre (comme une recherche par titre).
// Une proposition n'est retenue que si son titre ressemble à celui de la liste.

export async function lookupListRow(row: ListRow, media: MediaKind): Promise<CdDraft | undefined> {
  const d = row.draft
  const creator = /inconnu/i.test(d.artist) ? undefined : d.artist
  if (media === 'cd') {
    if (d.barcode) {
      const r = await identifyBarcode(d.barcode).catch(() => undefined)
      const c = r?.candidates.find((x) => similarity(x.draft.title, d.title) >= 0.6)
      if (c) return (await enrichCandidate(c).catch(() => c)).draft
    }
    if (row.catalogNumbers?.length) {
      const c = await identifyByCatalog(row.catalogNumbers, creator, d.title).catch(() => undefined)
      if (c) return c.draft
    }
  }
  // Livre avec ISBN (Goodreads, Babelio, CLZ) : l'ISBN désigne ton édition, plus sûr que le titre.
  if (media === 'livre' && d.barcode) {
    const r = await identifyBook(d.barcode).catch(() => undefined)
    const c = r?.candidates[0]
    if (c) return c.draft
  }
  const found = await resolveSeenItem({ title: d.title, platform: d.platform, creator, confidence: 'haute' }, media)
  return found.chosen?.draft
}

/**
 * Pochette de secours : la photo de la ligne sert seulement si aucune image trouvée en ligne ne s'affiche.
 * Une image du classeur devient une petite vignette (comme une photo prise avec le téléphone) ;
 * une adresse d'image est ajoutée en dernier choix.
 */
export async function withListPhoto(draft: CdDraft, photo: SheetImage | string | undefined): Promise<CdDraft> {
  if (!photo || draft.coverPhoto) return draft
  if (typeof photo === 'string') return draft.coverUrls.includes(photo) ? draft : { ...draft, coverUrls: [...draft.coverUrls, photo] }
  // Une seule pochette en ligne vérifiée, 3 s au plus : sur une longue liste, l'import ne traîne pas.
  if (draft.coverUrls[0] && (await imageLoads(draft.coverUrls[0], 3000))) return draft
  try {
    const file = new File([photo.bytes as BlobPart], 'photo', { type: photo.type })
    return { ...draft, coverPhoto: await photoToThumbnail(file) }
  } catch {
    return draft
  }
}
