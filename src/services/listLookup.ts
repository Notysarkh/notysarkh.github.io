import type { Candidate, Cd, CdDraft } from '../db/types'
import type { MediaKind } from '../lib/media'
import { photoToThumbnail } from '../lib/image'
import { isValidGtin } from '../lib/barcode'
import { similarity } from '../lib/text'
import type { SheetImage } from '../lib/sheet'
import { imageLoads } from './covers'
import { searchBoardsByCode } from './boardSearch'
import { identifyBook } from './books'
import { identifyFilm } from './films'
import { identifyGame } from './games'
import { enrichCandidate, identifyBarcode, identifyByCatalog } from './identify'
import type { ListRow } from './listImport'
import { sameCodeMatches } from './missingSearch'
import { resolveSeenItem, withReadVolume } from './photoItems'

// Recherche en ligne d'une ligne de tableur importée, de la plus sûre à la moins sûre :
// - musique : code-barres, puis numéro de catalogue (MusicBrainz sans clé ; Discogs avec le jeton), puis titre ;
// - livres : ISBN, puis titre ;
// - films, jeux vidéo, jeux de société : code-barres (29/12/2026), puis titre.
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
  if (d.barcode && isValidGtin(d.barcode) && (media === 'video' || media === 'jeu' || media === 'societe')) {
    const cands = await byCode(d.barcode, media, d).catch(() => [] as Candidate[])
    // Le code d'un autre objet (erreur dans la liste) : son titre n'a rien à voir, on cherche par le titre.
    const c = sameCodeMatches(cands, d as Cd).find((x) => !d.platform || !x.draft.platform || x.draft.platform === d.platform)
    if (c) return (c.enriched ? c : await enrichCandidate(c).catch(() => c)).draft
  }
  const seen = { title: d.title, platform: d.platform, creator, volume: d.volume, confidence: 'haute' as const }
  const found = await resolveSeenItem(seen, media)
  // Tome de la liste : jamais le code-barres ni la couverture d'un autre tome.
  return found.chosen && withReadVolume(found.chosen.draft, seen, media).draft
}

async function byCode(code: string, media: MediaKind, d: CdDraft): Promise<Candidate[]> {
  if (media === 'video') return (await identifyFilm(code)).candidates
  if (media === 'jeu') return (await identifyGame(code, d.platform)).candidates
  return (await searchBoardsByCode(code)).candidates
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
