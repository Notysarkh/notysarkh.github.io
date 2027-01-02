import { db } from '../db/database'
import type { Cd, PileStatus } from '../db/types'
import { mediaOf, type MediaKind } from '../lib/media'
import { isTv } from '../lib/seriesKind'
import { normalizeText } from '../lib/text'
import { t } from '../i18n'
import { enjoyCount } from './history'

// « Ma pile » (2.1, lot E) : où j'en suis d'un livre (à lire, en cours, lu) ou d'un film (à voir, vu).
// - rien n'est noté d'office : seuls les livres et films mis « à lire » / « à voir » entrent dans la pile ;
// - « Lu ce soir » / « Vu ce soir » (ou « Fini » dans la pile) fait passer un objet de la pile à « lu » / « vu » ;
// - un livre ou un film déjà lu ou vu une fois (historique) compte comme « lu » / « vu » sans rien noter.

/** Univers qui ont une pile. */
const PILE_MEDIA: MediaKind[] = ['livre', 'video']

export const hasPile = (media: MediaKind): boolean => PILE_MEDIA.includes(media)

/** Les choix proposés : trois pour un livre ou une série TV, deux pour un film (pas d'« en cours »). */
export function pileStatusesFor(media: MediaKind, tv = false): PileStatus[] {
  return media === 'livre' || (media === 'video' && tv) ? ['a_faire', 'en_cours', 'fini'] : media === 'video' ? ['a_faire', 'fini'] : []
}

/** « À lire », « En cours », « Lu » ; « À voir », « Vu » pour un film. */
export function pileLabel(media: MediaKind, s: PileStatus): string {
  if (s === 'en_cours') return t('En cours')
  if (media === 'video') return s === 'a_faire' ? t('À voir') : t('Vu')
  return s === 'a_faire' ? t('À lire') : t('Lu')
}

/** Où j'en suis : le choix noté, sinon « lu / vu » si l'historique a au moins une fois. Rien hors livres et films. */
export function pileOf(cd: Cd): PileStatus | undefined {
  if (!hasPile(mediaOf(cd))) return undefined
  return cd.pileStatus ?? (enjoyCount(cd) ? 'fini' : undefined)
}

/** Dans la pile : à lire / à voir, ou en cours. */
export const inPile = (cd: Cd): boolean => hasPile(mediaOf(cd)) && (cd.pileStatus === 'a_faire' || cd.pileStatus === 'en_cours')

/** Note où j'en suis (absent = on retire le choix). Met updatedAt à jour (synchro du foyer). */
export async function setPileStatus(id: string, status: PileStatus | undefined, now = Date.now()): Promise<void> {
  await db.cds.update(id, { pileStatus: status, updatedAt: now })
}

/** Où j'en suis d'un titre du coffret ; rien de noté : vu si tout le coffret l'est. */
export const titleStatusOf = (cd: Cd, key: string): PileStatus | undefined =>
  cd.titleStatus?.[key] ?? (pileOf(cd) === 'fini' ? 'fini' : undefined)

/**
 * Note où j'en suis d'un titre, sans toucher au coffret. Choix retiré d'un coffret déjà vu : « à voir »,
 * sinon le titre redeviendrait vu aussitôt.
 */
export async function setTitleStatus(id: string, key: string, status: PileStatus | undefined, now = Date.now()): Promise<void> {
  await db.transaction('rw', db.cds, async () => {
    const cd = await db.cds.get(id)
    if (!cd) return
    const next = { ...cd.titleStatus }
    const value = status ?? (pileOf(cd) === 'fini' ? 'a_faire' : undefined)
    if (value) next[key] = value
    else delete next[key]
    await db.cds.update(id, { titleStatus: Object.keys(next).length ? next : undefined, updatedAt: now })
  })
}

/** Après « Lu / Vu ce soir » : un objet de la pile passe à « lu » / « vu ». Rien à changer sinon. */
export function finishedChanges(cd: Cd): Partial<Cd> {
  // Une saison commencée : un épisode vu ce soir ne la finit pas.
  if (cd.pileStatus === 'en_cours' && isTv(cd)) return {}
  return inPile(cd) ? { pileStatus: 'fini' } : {}
}

/** Tableur (import) : « À lire », « En cours », « Lu », « À voir », « Vu », en français ou en anglais. */
export function pileCell(v: string): PileStatus | undefined {
  const x = normalizeText(v)
  if (['a lire', 'a voir', 'to read', 'to watch', 'want to read', 'watchlist'].includes(x)) return 'a_faire'
  if (['en cours', 'reading', 'watching', 'currently reading', 'in progress'].includes(x)) return 'en_cours'
  if (['lu', 'vu', 'read', 'watched', 'seen'].includes(x)) return 'fini'
  return undefined
}
