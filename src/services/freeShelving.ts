import { db } from '../db/database'
import type { Cd } from '../db/types'
import { canonicalBarcode, isValidGtin } from '../lib/barcode'
import type { MediaKind } from '../lib/media'
import { buildSlots, thicknessOf, type Furniture, type Slot } from '../layout/furniture'
import { findByBarcode } from './collection'
import { locationLabel } from './layout'
import { addScan, forgetPlaces } from './scanQueue'

// Rangement sur place : on choisit un niveau d'un meuble « sur place », puis on scanne ce qui y est posé,
// de gauche à droite. Chaque objet scanné reçoit la place suivante ; rien n'est calculé, rien n'est déplacé.
// - Recommencer un niveau : ce qui y était noté passe « sans place » (pas supprimé), puis se replace au scan.
// - Objet noté ailleurs : il est déplacé ici (on dit d'où il vient).
// - Code inconnu de la collection : il part dans la file du Scanner avec sa place gardée (voir scanQueue.ts).

export type Place = NonNullable<Cd['location']>

/** Les rangées d'un niveau, de gauche à droite (case par case, couche du haut puis du bas, devant puis derrière). */
export function levelSlots(f: Furniture, level: number): Slot[] {
  return buildSlots([f]).filter((s) => s.level === level)
}

/** La rangée d'un objet fait-elle partie de ces rangées ? */
const inSlots = (cd: Cd, ids: Set<string>) => !!cd.location && ids.has(cd.location.slotId)

/** Objets notés sur ce niveau, dans l'ordre. */
export function levelItems(all: Cd[], slots: Slot[]): Cd[] {
  const order = new Map(slots.map((s, i) => [s.id, i]))
  return all
    .filter((c) => c.location && order.has(c.location.slotId))
    .sort((a, b) => order.get(a.location!.slotId)! - order.get(b.location!.slotId)! || a.location!.position - b.location!.position)
}

/**
 * Commence (ou recommence) le scan d'un niveau : ce qui y était noté passe « sans place »,
 * et les objets en attente dans la file perdent la place qu'on leur y gardait. Renvoie les objets retirés.
 */
export async function startLevel(slots: Slot[]): Promise<Cd[]> {
  const ids = new Set(slots.map((s) => s.id))
  const before = await db.cds.filter((c) => inSlots(c, ids)).toArray()
  const now = Date.now()
  await db.cds.bulkUpdate(before.map((c) => ({ key: c.id, changes: { location: undefined, shelvedAt: undefined, updatedAt: now } })))
  await forgetPlaces([...ids])
  return before
}

/** Prochaine place libre à droite dans la rangée (objets notés et objets en attente d'identification). */
export async function nextPosition(slotId: string): Promise<number> {
  const here = await db.cds.filter((c) => c.location?.slotId === slotId).toArray()
  const waiting = await db.scans.filter((s) => s.placeAt?.slotId === slotId).toArray()
  return Math.max(0, ...here.map((c) => c.location!.position), ...waiting.map((s) => s.placeAt!.position)) + 1
}

/** Retire un objet de sa rangée ; dans un meuble rangé sur place, ses voisins de droite se resserrent. */
async function leave(cd: Cd, furniture: Furniture[], now: number): Promise<void> {
  const loc = cd.location
  if (!loc) return
  if (!furniture.find((f) => f.id === loc.furnitureId)?.freeShelving) return
  const right = await db.cds
    .filter((c) => c.id !== cd.id && c.location?.slotId === loc.slotId && c.location.position > loc.position)
    .toArray()
  for (const c of right) await db.cds.update(c.id, { location: { ...c.location!, position: c.location!.position - 1 }, updatedAt: now })
  const waiting = await db.scans.filter((s) => s.placeAt?.slotId === loc.slotId && s.placeAt.position > loc.position).toArray()
  for (const s of waiting) await db.scans.update(s.id, { placeAt: { ...s.placeAt!, position: s.placeAt!.position - 1 } })
}

export interface Placed {
  cd: Cd
  position: number
  /** Où il était noté avant (il a été déplacé ici). */
  movedFrom?: string
}

/** Pose un objet à la place suivante de la rangée. */
export async function placeHere(cd: Cd, slot: Slot, furniture: Furniture[]): Promise<Placed> {
  const movedFrom = cd.location ? (locationLabel(cd) ?? undefined) : undefined
  const now = Date.now()
  let position = 0
  await db.transaction('rw', db.cds, db.scans, async () => {
    await leave(cd, furniture, now)
    position = await nextPosition(slot.id)
    await db.cds.update(cd.id, { location: { furnitureId: slot.furnitureId, slotId: slot.id, position }, shelvedAt: now, updatedAt: now })
  })
  return { cd, position, movedFrom }
}

/** Retire un objet scanné par erreur : il passe « sans place ». */
export async function removeFromShelf(cd: Cd, furniture: Furniture[]): Promise<void> {
  const now = Date.now()
  await db.transaction('rw', db.cds, db.scans, async () => {
    await leave(cd, furniture, now)
    await db.cds.update(cd.id, { location: undefined, shelvedAt: undefined, updatedAt: now })
  })
}

export type ScanOutcome =
  | ({ kind: 'pose' } & Placed)
  | { kind: 'deja'; cd: Cd; position: number }
  | { kind: 'file'; code: string; position: number }
  | { kind: 'invalide'; code: string }

/**
 * Un code scanné ou tapé. Dans la collection (tous univers) : posé ici. Plusieurs exemplaires : d'abord un
 * exemplaire pas encore noté sur ce niveau. Inconnu : envoyé au Scanner avec sa place gardée.
 */
export async function scanOnShelf(
  raw: string,
  slot: Slot,
  slots: Slot[],
  furniture: Furniture[],
  unknownMedia: MediaKind,
): Promise<ScanOutcome> {
  const code = canonicalBarcode(raw)
  const copies = await findByBarcode(code)
  if (copies.length) {
    const ids = new Set(slots.map((s) => s.id))
    const pick = copies.find((c) => !c.location) ?? copies.find((c) => !inSlots(c, ids))
    if (!pick) {
      const here = copies[0]
      return { kind: 'deja', cd: here, position: here.location!.position }
    }
    return { kind: 'pose', ...(await placeHere(pick, slot, furniture)) }
  }
  if (!isValidGtin(code)) return { kind: 'invalide', code }
  const position = await nextPosition(slot.id)
  const result = await addScan(code, unknownMedia, { furnitureId: slot.furnitureId, slotId: slot.id, position })
  if (result === 'invalide') return { kind: 'invalide', code }
  return { kind: 'file', code, position }
}

/** Place prise dans la rangée (mm) et largeur de la rangée : un simple avertissement si elle déborde. */
export function slotFill(all: Cd[], slot: Slot): { usedMm: number; capacityMm: number; over: boolean } {
  const usedMm = all.filter((c) => c.location?.slotId === slot.id).reduce((s, c) => s + thicknessOf(c), 0)
  return { usedMm, capacityMm: slot.capacityMm, over: usedMm > slot.capacityMm }
}
