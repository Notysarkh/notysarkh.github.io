import { db } from '../db/database'
import type { Cd } from '../db/types'

// Numéros de place dans une rangée : quand un objet quitte la collection (supprimé, vendu, passé « sans boîte »),
// ses voisins de droite se resserrent, sinon « 12e en partant de la gauche » se décale peu à peu.
// « Annuler » fait l'inverse : on rouvre la place, puis l'objet y revient.

type Place = NonNullable<Cd['location']>

/** Nouvelle position d'un objet de la rangée, connaissant les places visées et celles occupées (triées). */
type Move = (position: number, targets: number[], occupied: Set<number>) => number

/** Applique `move` aux objets (et aux scans en attente) des rangées concernées. */
async function shift(places: (Place | undefined)[], move: Move): Promise<void> {
  const targets = new Map<string, number[]>()
  for (const p of places) if (p) targets.set(p.slotId, [...(targets.get(p.slotId) ?? []), p.position])
  if (!targets.size) return
  for (const list of targets.values()) list.sort((a, b) => a - b)
  await db.transaction('rw', db.cds, db.scans, async () => {
    const cds = await db.cds.filter((c) => !!c.location && targets.has(c.location.slotId)).toArray()
    const scans = await db.scans.filter((s) => !!s.placeAt && targets.has(s.placeAt.slotId)).toArray()
    const occupied = new Map<string, Set<number>>()
    for (const p of [...cds.map((c) => c.location!), ...scans.map((s) => s.placeAt!)]) {
      occupied.set(p.slotId, (occupied.get(p.slotId) ?? new Set()).add(p.position))
    }
    const moved = (p: Place): Place => ({ ...p, position: move(p.position, targets.get(p.slotId)!, occupied.get(p.slotId)!) })
    const now = Date.now()
    await db.cds.bulkUpdate(
      cds
        .map((c) => ({ c, location: moved(c.location!) }))
        .filter((x) => x.location.position !== x.c.location!.position)
        .map((x) => ({ key: x.c.id, changes: { location: x.location, updatedAt: now } })),
    )
    for (const s of scans) await db.scans.update(s.id, { placeAt: moved(s.placeAt!) })
  })
}

/** Les objets qui étaient à ces places sont partis : leurs voisins de droite se resserrent. */
export function closeGaps(places: (Place | undefined)[]): Promise<void> {
  return shift(places, (position, gone) => position - gone.filter((r) => r < position).length)
}

/** L'inverse de closeGaps, avant de remettre les objets à ces places. Une place restée vide ne pousse personne. */
export function openGaps(places: (Place | undefined)[]): Promise<void> {
  return shift(places, (position, back, occupied) => {
    let row = [...occupied]
    let at = position
    for (const r of back) {
      if (!row.includes(r)) continue
      row = row.map((x) => (x >= r ? x + 1 : x))
      if (at >= r) at++
    }
    return at
  })
}
