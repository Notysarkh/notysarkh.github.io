import type { Cd } from '../db/types'
import { buildSlots, thicknessOf, type Furniture, type Slot } from './furniture'

// Insertion d'un nouveau CD SANS tout recalculer.
//
// Une fois le rangement appliqué, chaque CD a un emplacement enregistré. Pour un nouveau CD,
// on regarde où il tombe dans l'ordre du classement, puis on le place juste après son voisin
// de gauche (ou juste avant son voisin de droite) dans les meubles. Seuls les CD de cette rangée
// glissent d'une place : les autres rangées ne bougent pas. La marge de croissance prévue à
// l'étape 3 sert exactement à ça.

export interface Insertion {
  slot: Slot
  /** Position dans la rangée (1 = le plus à gauche). */
  position: number
  /** CD juste à gauche et juste à droite de la place proposée. */
  after?: Cd
  before?: Cd
  /** Reste-t-il physiquement la place dans cette rangée ? */
  fits: boolean
  /** Place libre dans la rangée avant l'insertion, en mm. */
  freeMm: number
}

/**
 * Prépare la recherche de place pour plusieurs CD : les rangées et les voisins ne sont relevés qu'une fois
 * (1 000 CD à ranger sur 5 000 : 2 s avant, quelques millisecondes maintenant ; mesuré le 26/12/2026).
 * @param order tous les CD dans l'ordre du classement actuel (les nouveaux compris)
 * @param placed les CD qui ont déjà un emplacement enregistré
 * @param themeOf thème d'un CD dans le classement actuel
 * @returns la place d'un CD ; null si aucun CD n'est encore rangé (il faut d'abord appliquer un rangement)
 */
export function insertionFinder(
  order: Cd[],
  placed: Cd[],
  furniture: Furniture[],
  themeOf: (cd: Cd) => string | undefined,
): (cd: Cd) => Insertion | null {
  const slots = new Map(buildSlots(furniture).map((s) => [s.id, s]))
  const located = new Map<string, Cd>()
  const bySlot = new Map<string, Cd[]>()
  for (const c of placed) {
    if (!c.location || !slots.has(c.location.slotId)) continue
    located.set(c.id, c)
    const row = bySlot.get(c.location.slotId)
    if (row) row.push(c)
    else bySlot.set(c.location.slotId, [c])
  }
  const usedMm = new Map<string, number>()
  for (const [id, list] of bySlot) {
    list.sort((a, b) => a.location!.position - b.location!.position)
    usedMm.set(
      id,
      list.reduce((sum, c) => sum + thicknessOf(c), 0),
    )
  }
  // Pour chaque CD du classement : le CD posé le plus proche avant lui, et après lui.
  const rank = new Map(order.map((c, i) => [c.id, i]))
  const previous: (Cd | undefined)[] = []
  const following: (Cd | undefined)[] = []
  for (let i = 1; i < order.length; i++) previous[i] = located.get(order[i - 1].id) ?? previous[i - 1]
  for (let i = order.length - 2; i >= 0; i--) following[i] = located.get(order[i + 1].id) ?? following[i + 1]

  return (cd) => {
    const i = rank.get(cd.id)
    if (i === undefined) return null
    const make = (slotId: string, position: number): Insertion => {
      const slot = slots.get(slotId)!
      const list = (bySlot.get(slotId) ?? []).filter((c) => c.id !== cd.id)
      const own = located.get(cd.id)
      const freeMm = slot.capacityMm - (usedMm.get(slotId) ?? 0) + (own?.location!.slotId === slotId ? thicknessOf(own) : 0)
      return {
        slot,
        position,
        after: list.filter((c) => c.location!.position < position).at(-1),
        before: list.find((c) => c.location!.position >= position),
        fits: thicknessOf(cd) <= freeMm + 0.01,
        freeMm,
      }
    }
    const prev = previous[i]
    const next = following[i]
    const afterPrev = prev && make(prev.location!.slotId, prev.location!.position + 1)
    const beforeNext = next && make(next.location!.slotId, next.location!.position)
    // On préfère le voisin du même thème ; à égalité, celui de gauche.
    const theme = themeOf(cd)
    const prevSame = prev && themeOf(prev) === theme
    const nextSame = next && themeOf(next) === theme
    const candidates = (!prevSame && nextSame ? [beforeNext, afterPrev] : [afterPrev, beforeNext]).filter((x): x is Insertion => !!x)
    // La première proposition qui a de la place ; sinon la première (il faudra décaler un peu).
    return candidates.find((c) => c.fits) ?? candidates[0] ?? null
  }
}
