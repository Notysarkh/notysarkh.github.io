import { fmtDate } from '../i18n'
import { db, newId } from '../db/database'
import type { Cd, CdDraft } from '../db/types'
import { canonicalBarcode } from '../lib/barcode'
import { guessSortName } from '../lib/sortName'
import { saveSetting, settings } from './settings'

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
  return cd.id
}

/** Enregistre les modifications d'un CD. */
export async function updateCd(id: string, changes: Partial<Cd>): Promise<void> {
  const clean = JSON.parse(JSON.stringify(changes)) as Partial<Cd>
  if (clean.barcode) clean.barcode = canonicalBarcode(clean.barcode)
  await db.cds.update(id, { ...clean, updatedAt: Date.now() })
}

export async function deleteCd(id: string): Promise<void> {
  await db.cds.delete(id)
  // Retenue pour la synchro du foyer : l'autre téléphone la supprimera aussi.
  await saveSetting('deletedItems', [...settings.deletedItems.filter((d) => d.id !== id), { id, at: Date.now() }])
}

/** Annule une suppression : la fiche revient telle quelle et n'est plus retenue comme supprimée pour le foyer. */
export async function restoreCd(cd: Cd): Promise<void> {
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
  return cd.noBarcode ?? !cd.barcode
}

/** Date de rangement lisible, ex. « 14/11 ». */
export function shelvedDate(cd: Cd): string {
  return cd.shelvedAt ? fmtDate(cd.shelvedAt, { day: '2-digit', month: '2-digit' }) : ''
}
