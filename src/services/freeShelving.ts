import { db } from '../db/database'
import type { Cd } from '../db/types'
import { mediaOf, type MediaKind } from '../lib/media'
import { buildSlots, thicknessOf, type Furniture, type Slot } from '../layout/furniture'
import { openGaps } from './shelfGaps'

// Rangement sur place : les niveaux d'un meuble « sur place », ce qui y est noté, et de quoi annuler le dernier
// niveau enregistré. Rien n'est calculé. Le scan et le bilan d'un niveau sont dans shelfCheck.ts.

type Place = NonNullable<Cd['location']>

/** Les rangées d'un niveau, de gauche à droite (case par case, couche du haut puis du bas, devant puis derrière). */
export function levelSlots(f: Furniture, level: number): Slot[] {
  return buildSlots([f]).filter((s) => s.level === level)
}

/** Objets notés sur ce niveau, dans l'ordre. */
export function levelItems(all: Cd[], slots: Slot[]): Cd[] {
  const order = new Map(slots.map((s, i) => [s.id, i]))
  return all
    .filter((c) => c.location && order.has(c.location.slotId))
    .sort((a, b) => order.get(a.location!.slotId)! - order.get(b.location!.slotId)! || a.location!.position - b.location!.position)
}

// --- Annuler un niveau enregistré par erreur ---
// Avant d'enregistrer un niveau, on photographie les places de TOUTE la collection (et de la file du Scanner).
// « Annuler » remet tout comme sur cette photo : le niveau retrouve son contenu, les objets déplacés ici
// retournent d'où ils venaient, leurs anciens voisins reprennent leur numéro. Les objets ajoutés depuis restent
// dans la collection, simplement sans place. Une seule photo (le dernier niveau enregistré), gardée un
// jour, même si l'appli est fermée entre-temps (localStorage).

export interface LevelSnapshot {
  furnitureId: string
  level: number
  at: number
  slotIds: string[]
  /** Identifiants de tous les objets de la collection au moment de la photo. */
  known: string[]
  /** Place et date de rangement des objets qui en avaient une. */
  cds: [string, { location?: Place; shelvedAt?: number }][]
  /** Place gardée des objets de la file du Scanner. */
  scans: [string, Place][]
}

const SNAPSHOT_KEY = 'mediamwa-niveau-recommence'
/** Au-delà, trop de choses ont pu bouger : on ne propose plus d'annuler. */
const SNAPSHOT_LIFE = 24 * 3600 * 1000
let memorySnapshot: LevelSnapshot | null = null

export function lastSnapshot(): LevelSnapshot | null {
  if (!memorySnapshot) {
    try {
      const raw = localStorage.getItem(SNAPSHOT_KEY)
      memorySnapshot = raw ? (JSON.parse(raw) as LevelSnapshot) : null
    } catch {
      memorySnapshot = null
    }
  }
  if (memorySnapshot && Date.now() - memorySnapshot.at > SNAPSHOT_LIFE) keepSnapshot(null)
  return memorySnapshot
}
export function keepSnapshot(s: LevelSnapshot | null) {
  memorySnapshot = s
  try {
    // L'ancienne d'abord : si la nouvelle ne tient pas, elle ne doit pas revenir à sa place.
    localStorage.removeItem(SNAPSHOT_KEY)
    if (s) localStorage.setItem(SNAPSHOT_KEY, JSON.stringify(s))
  } catch {
    // Trop gros ou stockage indisponible : la photo reste en mémoire tant que l'appli est ouverte.
  }
}

export async function takeSnapshot(slots: Slot[], level: number): Promise<LevelSnapshot> {
  const cds = await db.cds.toArray()
  const scans = await db.scans.toArray()
  return {
    furnitureId: slots[0]?.furnitureId ?? '',
    level,
    at: Date.now(),
    slotIds: slots.map((s) => s.id),
    known: cds.map((c) => c.id),
    cds: cds.filter((c) => c.location || c.shelvedAt).map((c) => [c.id, { location: c.location, shelvedAt: c.shelvedAt }]),
    scans: scans.filter((s) => s.placeAt).map((s) => [s.id, s.placeAt!]),
  }
}

const samePlace = (a?: Place, b?: Place) =>
  a === b || (!!a && !!b && a.furnitureId === b.furnitureId && a.slotId === b.slotId && a.position === b.position)

/**
 * Remet les places comme sur la photo. Renvoie le nombre d'objets remis en place.
 * Seuls les objets passés par un meuble rangé sur place (avant ou maintenant) sont concernés : un « Appliquer »
 * du rangement par thème ou un « Rangé ✓ » fait entre-temps n'est pas défait.
 */
export async function undoLevel(snapshot: LevelSnapshot, furniture: Furniture[] = []): Promise<number> {
  const freeIds = new Set(furniture.filter((f) => f.freeShelving).map((f) => f.id))
  freeIds.add(snapshot.furnitureId)
  const onSpot = (p?: Place) => !!p && freeIds.has(p.furnitureId)
  // Copie simple : la photo peut venir d'un objet surveillé par Vue, qu'IndexedDB ne sait pas enregistrer.
  const s = JSON.parse(JSON.stringify(snapshot)) as LevelSnapshot
  const before = new Map(s.cds)
  const known = new Set(s.known)
  const level = new Set(s.slotIds)
  const scanPlaces = new Map(s.scans)
  const now = Date.now()
  let restored = 0
  await db.transaction('rw', db.cds, db.scans, async () => {
    const updates: { key: string; changes: Partial<Cd> }[] = []
    for (const c of await db.cds.toArray()) {
      if (known.has(c.id)) {
        const old = before.get(c.id) ?? {}
        if (samePlace(c.location, old.location) && c.shelvedAt === old.shelvedAt) continue
        if (!onSpot(c.location) && !onSpot(old.location)) continue
        updates.push({ key: c.id, changes: { location: old.location, shelvedAt: old.shelvedAt, updatedAt: now } })
        if (old.location && level.has(old.location.slotId)) restored++
      } else if (c.location && level.has(c.location.slotId)) {
        // Ajouté depuis (code inconnu identifié) : il reste dans la collection, sans place.
        updates.push({ key: c.id, changes: { location: undefined, shelvedAt: undefined, updatedAt: now } })
      }
    }
    await db.cds.bulkUpdate(updates)
    for (const x of await db.scans.toArray()) {
      const old = scanPlaces.get(x.id)
      if (samePlace(x.placeAt, old)) continue
      if (old || (x.placeAt && level.has(x.placeAt.slotId))) await db.scans.update(x.id, { placeAt: old })
    }
  })
  keepSnapshot(null)
  return restored
}

/** Retire un objet de sa rangée ; dans un meuble rangé sur place, ses voisins de droite se resserrent. */
export async function leave(cd: Cd, furniture: Furniture[], now: number): Promise<void> {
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

/** Retire un objet scanné par erreur : il passe « sans place ». Renvoie de quoi l'y remettre. */
export async function removeFromShelf(cd: Cd, furniture: Furniture[]): Promise<() => Promise<void>> {
  const now = Date.now()
  const { location, shelvedAt } = JSON.parse(JSON.stringify(cd)) as Cd
  await db.transaction('rw', db.cds, db.scans, async () => {
    await leave(cd, furniture, now)
    await db.cds.update(cd.id, { location: undefined, shelvedAt: undefined, updatedAt: now })
  })
  return async () => {
    await openGaps([location])
    await db.cds.update(cd.id, { location, shelvedAt, updatedAt: Date.now() })
  }
}

/**
 * L'univers où chercher un code inconnu : celui qui domine sur ce niveau, sinon dans le meuble, sinon celui réglé
 * pour le meuble. L'univers ouvert à l'écran (`current`) ne sert que pour un meuble encore vide et sans univers : un jeu scanné dans « Tiroirs jeux » partait dans Musique.
 */
export function likelyMedia(all: Cd[], f: Furniture, level: number, current: MediaKind = 'cd'): MediaKind {
  const main = (items: Cd[]): MediaKind | undefined => {
    const count = new Map<MediaKind, number>()
    for (const c of items) count.set(mediaOf(c), (count.get(mediaOf(c)) ?? 0) + 1)
    return [...count].sort((a, b) => b[1] - a[1])[0]?.[0]
  }
  return main(levelItems(all, levelSlots(f, level))) ?? main(all.filter((c) => c.location?.furnitureId === f.id)) ?? f.media ?? current
}

/** Place prise dans la rangée (mm) et largeur de la rangée : un simple avertissement si elle déborde. */
export function slotFill(all: Cd[], slot: Slot): { usedMm: number; capacityMm: number; over: boolean } {
  const usedMm = all.filter((c) => c.location?.slotId === slot.id).reduce((s, c) => s + thicknessOf(c), 0)
  return { usedMm, capacityMm: slot.capacityMm, over: usedMm > slot.capacityMm }
}
