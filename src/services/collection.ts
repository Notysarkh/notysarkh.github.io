import { fmtDate } from '../i18n'
import { db, newId } from '../db/database'
import type { Cd, CdDraft } from '../db/types'
import { canonicalBarcode } from '../lib/barcode'
import { isDigitalOnly } from '../lib/digital'
import { guessSortName } from '../lib/sortName'
import { withTag } from '../lib/tags'
import { noteAddition } from './additions'
import { saveSetting, settings } from './settings'
import { closeGaps, openGaps } from './shelfGaps'

// Opérations sur la collection de CD.

/**
 * Ajoute un CD et renvoie son identifiant.
 * `id` : à fournir seulement pour recréer un CD venu d'un autre appareil (import), afin de ne pas le dupliquer.
 */
export async function addCd(draft: CdDraft, id?: string): Promise<string> {
  const now = Date.now()
  const cd: Cd = {
    ...JSON.parse(JSON.stringify(draft)),
    barcode: draft.barcode ? canonicalBarcode(draft.barcode) : undefined,
    artistSort: draft.artistSort.trim() || guessSortName(draft.artist),
    id: id || newId(),
    createdAt: now,
    updatedAt: now,
  }
  await db.cds.add(cd)
  // Ses manques seront cherchés en ligne (services/autoGaps.ts).
  noteAddition(cd.id)
  return cd.id
}

/** Enregistre les modifications d'un CD. */
export async function updateCd(id: string, changes: Partial<Cd>): Promise<void> {
  const clean = JSON.parse(JSON.stringify(changes)) as Partial<Cd>
  if (clean.barcode) clean.barcode = canonicalBarcode(clean.barcode)
  await db.cds.update(id, { ...clean, updatedAt: Date.now() })
}

const isEqual = (a: unknown, b: unknown) => JSON.stringify(a) === JSON.stringify(b)

/** « Annuler » : remet les champs écrits (`written`) comme dans `before` ; un champ modifié entre-temps est gardé. */
export async function putBack(id: string, before: Cd, written: Partial<Cd>): Promise<void> {
  const now = await db.cds.get(id)
  if (!now) return
  const keys = (Object.keys(written) as (keyof Cd)[]).filter((k) => isEqual(now[k], written[k]))
  await db.cds.update(id, { ...Object.fromEntries(keys.map((k) => [k, before[k]])), updatedAt: Date.now() })
}

/** « C'est bon » : la fiche n'est plus à vérifier. Renvoie de quoi la remettre dans la liste. */
export async function confirmItem(cd: Pick<Cd, 'id' | 'confidenceReasons'>): Promise<() => Promise<void>> {
  const reasons = [...cd.confidenceReasons]
  // Les raisons restent en français dans la fiche (donnée) ; elles sont traduites à l'affichage.
  await updateCd(cd.id, { status: 'identifie', confidenceReasons: [...reasons, 'Vérifié par toi'] })
  return () => updateCd(cd.id, { status: 'a_verifier', confidenceReasons: reasons })
}

/** Infos qui décrivent l'œuvre ou l'édition : remplacées en bloc quand on corrige une fiche mal identifiée. */
const IDENTITY_FIELDS = [
  'artistOriginal',
  'sortCheckedAt',
  'year',
  'releaseYear',
  'label',
  'catalogNumber',
  'country',
  'market',
  'scores',
  'scoresAt',
  'imdbId',
  'musicFormat',
  'composer',
  'language',
  'releaseTypes',
  'mbReleaseId',
  'mbReleaseGroupId',
  'mbArtistId',
  'discogsReleaseId',
  'discogsMasterId',
  'mbDetailsCheckedAt',
  'discogsCheckedAt',
  'discogsUnknownBarcode',
  'coverSearchedAt',
  'infoSearched',
  'bookKind',
  'series',
  'volume',
  'pages',
  'bookCollection',
  'bnfArk',
  'googleBooksId',
  'boxSet',
  'contents',
  'seasons',
  'tmdbId',
  'actors',
  'synopsis',
  'detailsAt',
  'fromTmdb',
  'rawgId',
  'playersMin',
  'playersMax',
  'minAge',
  'isExpansion',
  'bggId',
  'durationMin',
  'durationCheckedAt',
] as const satisfies readonly (keyof Cd)[]

/**
 * Corrige une fiche mal identifiée : la bonne œuvre remplace l'ancienne en entier (une info absente de la nouvelle
 * est effacée : série, tome, année…). Ce qui est propre à ton exemplaire reste : place, achat, note, prêt, étiquettes…
 */
export async function replaceIdentity(id: string, draft: CdDraft): Promise<void> {
  const clean = JSON.parse(JSON.stringify(draft)) as Partial<Cd>
  if (clean.barcode) clean.barcode = canonicalBarcode(clean.barcode)
  const cleared = Object.fromEntries(IDENTITY_FIELDS.filter((k) => clean[k] === undefined).map((k) => [k, undefined]))
  await db.cds.update(id, { ...cleared, ...clean, updatedAt: Date.now() })
}

/** Ajoute des étiquettes à une fiche, en une seule fois (plusieurs collées d'un coup ne s'écrasent pas). */
export async function addTags(id: string, tags: string[]): Promise<void> {
  await db.transaction('rw', db.cds, async () => {
    const cd = await db.cds.get(id)
    if (!cd) return
    const next = tags.reduce<string[]>((list, tag) => withTag(list, tag), cd.tags ?? [])
    if (next.length !== (cd.tags ?? []).length) await db.cds.update(id, { tags: next, updatedAt: Date.now() })
  })
}

export async function deleteCd(id: string): Promise<void> {
  const cd = await db.cds.get(id)
  await db.cds.delete(id)
  await closeGaps([cd?.location])
  // Retenue pour la synchro du foyer : l'autre téléphone la supprimera aussi.
  await saveSetting('deletedItems', [...settings.deletedItems.filter((d) => d.id !== id), { id, at: Date.now() }])
}

/** Annule une suppression : la fiche revient telle quelle et n'est plus retenue comme supprimée pour le foyer. */
export async function restoreCd(cd: Cd): Promise<void> {
  if (!(await db.cds.get(cd.id))) await openGaps([cd.location])
  await db.cds.put({ ...JSON.parse(JSON.stringify(cd)), updatedAt: Date.now() })
  await saveSetting(
    'deletedItems',
    settings.deletedItems.filter((d) => d.id !== cd.id),
  )
}

/** Foyer : à qui appartient l'objet (vide = commun). */
export async function setOwner(id: string, owner: string): Promise<void> {
  const name = owner.trim()
  await db.cds.update(id, { owner: name || undefined, updatedAt: Date.now() })
}

/** Prénoms déjà utilisés dans « À qui » (pour les proposer), par ordre alphabétique. */
export function ownersOf(all: Pick<Cd, 'owner'>[]): string[] {
  return [...new Set(all.map((c) => c.owner?.trim()).filter((x): x is string => !!x))].sort((a, b) => a.localeCompare(b, 'fr'))
}

/** CD de la collection ayant ce code-barres (pour détecter les doublons). */
export function findByBarcode(barcode: string): Promise<Cd[]> {
  return db.cds.where('barcode').equals(canonicalBarcode(barcode)).toArray()
}

/** CD sans code-barres : coché à la main, ou simplement sans code enregistré. */
export function withoutBarcode(cd: Cd): boolean {
  if (isDigitalOnly(cd)) return false
  return cd.noBarcode ?? !cd.barcode
}

/** Date de rangement lisible, ex. « 14/11/2026 ». */
export function shelvedDate(cd: Cd): string {
  return cd.shelvedAt ? fmtDate(cd.shelvedAt) : ''
}
