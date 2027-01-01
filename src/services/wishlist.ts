import { newId } from '../db/database'
import type { Cd, CdDraft, Platform } from '../db/types'
import { sameBarcode } from '../lib/barcode'
import { mediaOf, type MediaKind } from '../lib/media'
import { sameSeries } from '../lib/releases'
import { isTv } from '../lib/seriesKind'
import { normalizeText, remembering, similarity } from '../lib/text'
import { numbersOf } from './gaps'
import { key } from './photoItems'
import { saveSetting, settings } from './settings'

// Liste d'envies (mode Brocante, étape 3) : ce que tu cherches, avec le prix maximum que tu es prêt à payer.
// En brocante, l'appli te prévient quand l'objet scanné (ou lu en photo, ou cherché par titre) en fait partie.
// Gardée dans les réglages de l'appareil et dans la sauvegarde JSON (fusionnée à l'import, comme la collection).
// Une envie retirée n'est pas effacée mais marquée (removedAt) : un import venant de l'autre appareil ne la fait
// donc pas réapparaître.

export interface Wish {
  id: string
  media: MediaKind
  title: string
  /** Artiste (musique), auteur (livre), réalisateur (film). */
  creator?: string
  /** Jeux : la console voulue (absente = n'importe laquelle). */
  platform?: Platform
  /** L'édition scannée ou choisie pour acheter : sert aux liens des boutiques. L'envie vaut toujours pour toutes les éditions. */
  barcode?: string
  /** Musique : l'album MusicBrainz (toutes ses éditions). */
  mbReleaseGroupId?: string
  coverUrl?: string
  /** Un numéro précis d'une série (étoile de Mes manques) : reconnu en brocante même sous son vrai titre. */
  series?: string
  /** Tome, saison ou épisode voulu. */
  volume?: number
  /** Film : son identifiant TMDB (« movie:672 »), pour le reconnaître sous un autre titre. */
  tmdbId?: string
  /** Film d'une saga : son année, pour les garder dans l'ordre. */
  year?: number
  /** Prix maximum que je suis prêt à payer (euros). */
  maxPrice?: number
  note?: string
  addedAt: number
  updatedAt: number
  /** Retirée de la liste (à la main, ou parce que trouvée). */
  removedAt?: number
  /** Trouvée et achetée (mode Brocante). */
  foundAt?: number
}

/** Titre d'une œuvre : sans accents, ponctuation, article, mentions d'édition ni « HD », « GOTY »… (Okami HD = Okami). */
export const workKey = remembering((title) =>
  key(title)
    .replace(/\b(hd|4k|game of the year|goty|definitive|complete|anniversary)\b/g, '')
    .replace(/\s+/g, ' ')
    .trim(),
)

const unknownCreator = (s?: string) => !s || /inconnu|divers|various/i.test(s)
/** Même auteur / artiste (si l'un des deux est inconnu, on ne bloque pas). */
export function sameCreator(a?: string, b?: string): boolean {
  return unknownCreator(a) || unknownCreator(b) || similarity(normalizeText(a!), normalizeText(b!)) >= 0.6
}

/** Les envies en cours (pas retirées). */
export function activeWishes(list: Wish[] = settings.wishlist): Wish[] {
  return list.filter((w) => !w.removedAt)
}

/** Ce qu'on compare à une envie : l'objet trouvé (fiche) ou une fiche de la collection. */
export type WishTarget = Pick<CdDraft, 'title' | 'artist' | 'platform' | 'barcode' | 'mbReleaseGroupId' | 'series' | 'volume' | 'seasons'> &
  Partial<Pick<CdDraft, 'tmdbId' | 'boxSet' | 'contents' | 'genres'>> & {
    media?: MediaKind
  }

/** L'envie qui correspond à cet objet : même code-barres, même album MusicBrainz, même numéro d'une série, ou même œuvre (titre + auteur / console). */
export function matchWish(target: WishTarget, list: Wish[] = activeWishes()): Wish | undefined {
  const media = mediaOf(target)
  const t = workKey(target.title)
  return list.find((w) => {
    if (w.removedAt || w.media !== media) return false
    // Même code : c'est elle. Un autre code n'exclut rien (une autre édition de la même œuvre convient aussi).
    if (sameBarcode(w.barcode, target.barcode)) return true
    if (w.mbReleaseGroupId && target.mbReleaseGroupId) return w.mbReleaseGroupId === target.mbReleaseGroupId
    if (w.tmdbId?.startsWith('movie:') && target.tmdbId?.startsWith('movie:')) return w.tmdbId === target.tmdbId
    if (w.series && w.volume && target.series && numbersOf(target).includes(w.volume) && sameSeries(w.series, target.series)) return true
    if (!t || workKey(w.title) !== t) return false
    // Un autre tome de la série n'est pas celui que je cherche.
    if (w.volume && target.volume && !numbersOf(target).includes(w.volume)) return false
    if (media === 'jeu') return !w.platform || !target.platform || w.platform === target.platform
    return sameCreator(w.creator, target.artist)
  })
}

/** Les objets de la collection qui correspondent déjà à une envie (« tu l'as maintenant ? »). */
export function ownedForWish(wish: Wish, all: Cd[]): Cd[] {
  return all.filter((c) => matchWish({ ...c, media: mediaOf(c) }, [wish]) === wish)
}

async function save(list: Wish[]): Promise<void> {
  await saveSetting('wishlist', JSON.parse(JSON.stringify(list)))
}

/** Une envie pas encore enregistrée. */
export type NewWish = Omit<Wish, 'id' | 'addedAt' | 'updatedAt'>

/**
 * L'envie déjà notée pour ce même objet. Plus strict que `matchWish` (qui sert à prévenir en brocante) : le tome 1 des
 * romans « The Witcher » et celui des comics sont deux envies.
 */
export function sameWish(w: NewWish, list: Wish[] = activeWishes()): Wish | undefined {
  const near = list.filter((x) => w.media === 'jeu' || sameBarcode(x.barcode, w.barcode) || sameCreator(x.creator, w.creator))
  return matchWish({ ...w, artist: w.creator ?? '' }, near)
}

/** Ajoute plusieurs envies d'un coup, sans toucher à celles déjà notées. Rend les identifiants créés. */
export async function addWishes(list: NewWish[], now = Date.now()): Promise<string[]> {
  const added: Wish[] = []
  for (const w of list) {
    if (sameWish(w, [...activeWishes(), ...added])) continue
    added.push({ ...w, id: newId(), addedAt: now, updatedAt: now })
  }
  if (added.length) await save([...settings.wishlist, ...added])
  return added.map((w) => w.id)
}

/** « Annuler » un ajout : ces envies sont retirées en une fois. */
export async function removeWishes(ids: string[], now = Date.now()): Promise<void> {
  await save(settings.wishlist.map((w) => (ids.includes(w.id) ? { ...w, removedAt: now, updatedAt: now } : w)))
}

/** Ajoute une envie (ou met à jour celle qui correspond déjà au même objet). */
export async function addWish(w: NewWish, now = Date.now()): Promise<Wish> {
  const existing = sameWish(w)
  if (existing) {
    // Un champ laissé vide n'efface pas ce qui était noté (prix max, note, auteur, console).
    const filled = Object.fromEntries(Object.entries(w).filter(([, v]) => v !== undefined))
    const updated = { ...existing, ...filled, updatedAt: now }
    await save(settings.wishlist.map((x) => (x.id === existing.id ? updated : x)))
    return updated
  }
  const wish: Wish = { ...w, id: newId(), addedAt: now, updatedAt: now }
  await save([...settings.wishlist, wish])
  return wish
}

/**
 * Étoile allumée. Si elle vient d'être éteinte, l'envie retirée revient telle quelle (prix max, note, édition) :
 * deux appuis ne changent rien. Une envie trouvée et achetée ne revient pas.
 */
export async function starWish(w: NewWish, now = Date.now()): Promise<Wish> {
  const target = { ...w, artist: w.creator ?? '' }
  if (!matchWish(target)) {
    const removed = settings.wishlist
      .filter((x) => x.removedAt && !x.foundAt)
      .sort((a, b) => b.removedAt! - a.removedAt!)
      .map((x) => ({ ...x, removedAt: undefined }))
    const before = matchWish(target, removed)
    if (before) {
      await updateWish(before.id, { removedAt: undefined }, now)
      return { ...before, updatedAt: now }
    }
  }
  return addWish(w, now)
}

/** Modifie une envie (prix max, note…). */
export async function updateWish(id: string, changes: Partial<Wish>, now = Date.now()): Promise<void> {
  await save(settings.wishlist.map((w) => (w.id === id ? { ...w, ...changes, updatedAt: now } : w)))
}

/** Retire une envie de la liste (trouvée = achetée en brocante). */
export async function removeWish(id: string, found = false, now = Date.now()): Promise<void> {
  await updateWish(id, { removedAt: now, ...(found ? { foundAt: now } : {}) }, now)
}

/** Fusion de deux listes (import d'une sauvegarde) : chaque envie garde sa version la plus récente. */
export function mergeWishlists(local: Wish[], incoming: Wish[]): Wish[] {
  const byId = new Map(local.map((w) => [w.id, w]))
  for (const w of incoming) {
    if (!w?.id) continue
    const mine = byId.get(w.id)
    if (!mine || (w.updatedAt ?? 0) > (mine.updatedAt ?? 0)) byId.set(w.id, w)
  }
  return [...byId.values()]
}

/** Une envie à partir d'un objet trouvé (fiche), pour le bouton « Ajouter à mes envies ». */
export function wishFromDraft(draft: CdDraft, media: MediaKind, extra: { maxPrice?: number; note?: string } = {}): NewWish {
  return {
    media,
    title: draft.title,
    ...(media !== 'jeu' && !unknownCreator(draft.artist) ? { creator: draft.artist } : {}),
    ...(media === 'jeu' && draft.platform ? { platform: draft.platform } : {}),
    ...(draft.barcode ? { barcode: draft.barcode } : {}),
    // Le tome d'une série (ou la saison d'une série TV) : reconnu en brocante par son numéro, et jamais confondu avec un autre.
    ...((media === 'livre' || draft.genres.includes('Série TV')) && draft.series && draft.volume
      ? { series: draft.series, volume: draft.volume }
      : {}),
    // Film d'une saga : avec les autres de la saga dans la liste, sans numéro (il n'a pas le même sens partout).
    ...(media === 'video' && !isTv(draft) && !draft.boxSet
      ? {
          ...(draft.series ? { series: draft.series } : {}),
          ...(draft.tmdbId ? { tmdbId: draft.tmdbId } : {}),
          ...(draft.year ? { year: draft.year } : {}),
        }
      : {}),
    ...(draft.mbReleaseGroupId ? { mbReleaseGroupId: draft.mbReleaseGroupId } : {}),
    ...(draft.coverUrls[0] ? { coverUrl: draft.coverUrls[0] } : {}),
    ...(extra.maxPrice != null ? { maxPrice: extra.maxPrice } : {}),
    ...(extra.note ? { note: extra.note } : {}),
  }
}
