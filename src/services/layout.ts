import { groupKeyOf, type Plan } from '../classification/engine'
import { db, itemsOf } from '../db/database'
import { mediaInfo, mediaOf, type MediaKind } from '../lib/media'
import type { Cd } from '../db/types'
import { buildSlots, furnitureFor } from '../layout/furniture'
import { insertionFinder, type Insertion } from '../layout/insertion'
import { shelvedToKeep } from '../layout/keepShelved'
import { packLayout, type Layout } from '../layout/packer'
import { applyPlan } from './classification'
import { layoutAppliedAtFor, layoutKey, layoutOptionsFor, saveSetting, settings } from './settings'
import { t } from '../i18n'

// Lien entre l'algorithme de répartition et la base : calcul, application, emplacement d'un CD.

/** Le meuble de cet objet est-il rangé sur place (l'appli n'y calcule rien) ? */
export function inFreeShelving(cd: Pick<Cd, 'location'>, furniture = settings.furniture): boolean {
  const id = cd.location?.furnitureId
  return !!id && !!furniture.find((f) => f.id === id)?.freeShelving
}

/** Le classement sans les objets posés dans un meuble rangé sur place (ils restent où ils sont). */
function withoutFreeShelved(plan: Plan, furniture = settings.furniture): Plan {
  const free = (cd: Cd) => inFreeShelving(cd, furniture)
  if (!plan.themes.some((t) => t.cds.some(free))) return plan
  return {
    ...plan,
    themes: plan.themes.map((t) => ({
      ...t,
      cds: t.cds.filter((cd) => !free(cd)),
      artists: t.artists.map((a) => ({ ...a, cds: a.cds.filter((cd) => !free(cd)) })).filter((a) => a.cds.length),
    })),
  }
}

/** Répartition d'un univers dans les cases qui lui sont attribuées (meubles rangés sur place exclus). */
export function computeLayout(plan: Plan, media: MediaKind = 'cd'): Layout {
  return packLayout(withoutFreeShelved(plan), furnitureFor(settings.furniture, media), layoutOptionsFor(media), media)
}

export interface Moves {
  /** CD pas encore rangés (nouveaux) qui recevraient une place. */
  added: number
  /** CD qui changeraient de rangée : ce sont eux qu'il faudrait déplacer physiquement. */
  otherRow: number
  /** CD qui restent dans leur rangée mais glissent d'une ou plusieurs places (insertion à côté). */
  shifted: number
  /** CD qui perdraient leur place (surcharge). */
  removed: number
  /** CD DÉJÀ RANGÉS à déplacer physiquement (les autres rangés restent où ils sont). */
  shelvedToMove: number
  /** CD déjà rangés qui restent en place. */
  shelvedKept: number
  total: number
}

/** Ce qui changerait si on appliquait cette répartition, par rapport à celle déjà appliquée. */
export function countMoves(layout: Layout, all: Cd[]): Moves {
  const m: Moves = { added: 0, otherRow: 0, shifted: 0, removed: 0, shelvedToMove: 0, shelvedKept: 0, total: 0 }
  const cds = all.filter((cd) => !inFreeShelving(cd))
  const keep = shelvedToKeep(cds, layout.placement)
  for (const cd of cds) {
    if (cd.shelvedAt && cd.location) {
      if (keep.has(cd.id)) m.shelvedKept++
      else m.shelvedToMove++
    }
    const p = layout.placement.get(cd.id)
    const loc = cd.location
    if (!p && !loc) continue
    if (!loc) m.added++
    else if (!p) m.removed++
    else if (p.slotId !== loc.slotId) m.otherRow++
    else if (p.position !== loc.position) m.shifted++
    else continue
    m.total++
  }
  return m
}

/**
 * Applique le classement ET la répartition : chaque CD reçoit son thème, son rang et son emplacement.
 * Les CD sans place perdent leur emplacement. Seuls les CD modifiés voient leur date de modification
 * changer (utile pour la synchro téléphone ↔ PC).
 * Un CD déjà rangé GARDE son statut « rangé » s'il reste dans la même rangée et dans le même ordre
 * que ses voisins rangés : il n'a pas à bouger (voir keepShelved.ts).
 */
export async function applyLayout(plan: Plan, layout: Layout, media: MediaKind = 'cd'): Promise<void> {
  await applyPlan(plan, media)
  const now = Date.now()
  // Les objets d'un meuble rangé sur place gardent leur place : le calcul ne les concerne pas.
  const cds = (await itemsOf(media)).filter((cd) => !inFreeShelving(cd))
  const keep = shelvedToKeep(cds, layout.placement)
  const updates = cds.flatMap((cd) => {
    const p = layout.placement.get(cd.id)
    if (p?.slotId === cd.location?.slotId && p?.position === cd.location?.position) return []
    return [{ key: cd.id, changes: { location: p, shelvedAt: keep.has(cd.id) ? cd.shelvedAt : undefined, updatedAt: now } }]
  })
  await db.cds.bulkUpdate(updates)
  await saveSetting(layoutKey(media), now)
}

export interface LocationParts {
  furniture: string
  level: number
  column?: number
  layer?: string
  side?: string
  position: number
}

/** Emplacement découpé en morceaux (meuble, niveau, devant/derrière, position). */
export function locationParts(cd: Cd): LocationParts | null {
  const loc = cd.location
  const f = loc && settings.furniture.find((x) => x.id === loc.furnitureId)
  if (!loc || !f) return null
  const [level, column, layer, depthRow] = loc.slotId.split(':')[1].split('-').map(Number)
  return {
    furniture: f.name,
    level,
    column: f.columns > 1 ? column : undefined,
    layer: f.layers > 1 ? (layer === 1 ? 'couche du haut' : 'couche du bas') : undefined,
    side: f.depthRows > 1 ? (depthRow === 1 ? 'devant' : 'derrière') : undefined,
    position: loc.position,
  }
}

/** Emplacement court, pour les listes : « Billy · niv. 3 · derrière · n° 12 ». */
export function shortLocation(cd: Cd): string | null {
  const loc = cd.location
  const f = loc && settings.furniture.find((x) => x.id === loc.furnitureId)
  if (!loc || !f) return null
  const [level, column, layer, depthRow] = loc.slotId.split(':')[1].split('-').map(Number)
  const parts = [f.name, t('niv. {n}', { n: level })]
  if (f.columns > 1) parts.push(t('case {n}', { n: column }))
  if (f.layers > 1) parts.push(layer === 1 ? t('haut') : t('bas'))
  if (f.depthRows > 1) parts.push(depthRow === 1 ? t('devant') : t('derrière'))
  // (espace insécable : « n° » et son numéro restent sur la même ligne)
  parts.push(t('n° {n}', { n: loc.position }).replace(' ', '\u00a0'))
  return parts.join(' · ')
}

/**
 * Où glisser les CD pas encore rangés : une fonction qui donne la place de chacun (null si aucun rangement n'a encore
 * été appliqué). À préparer une seule fois pour toute une liste.
 */
export function insertionsFor(plan: Plan, cds: Cd[], media: MediaKind): (cd: Cd) => Insertion | null {
  const find = insertionFinder(
    plan.themes.flatMap((t) => t.cds),
    cds,
    furnitureFor(settings.furniture, media),
    (c) => plan.placement.get(c.id)?.themeId,
  )
  // Sans boîte : rangé à part, pas de place dans les meubles.
  return (cd) => (cd.noBox ? null : find(cd))
}

/**
 * « C'est rangé » : enregistre la place du nouveau CD. Les CD situés à sa droite dans la même rangée
 * glissent d'une place ; rien d'autre ne bouge. Renvoie de quoi annuler.
 */
export async function placeCd(cd: Cd, ins: Insertion, plan: Plan): Promise<() => Promise<void>> {
  const now = Date.now()
  await db.transaction('rw', db.cds, async () => {
    const neighbours = await db.cds.filter((c) => c.location?.slotId === ins.slot.id).toArray()
    for (const c of neighbours) {
      if (c.id !== cd.id && c.location!.position >= ins.position) {
        await db.cds.update(c.id, { location: { ...c.location!, position: c.location!.position + 1 }, updatedAt: now })
      }
    }
    await db.cds.update(cd.id, {
      location: { furnitureId: ins.slot.furnitureId, slotId: ins.slot.id, position: ins.position },
      themeId: plan.placement.get(cd.id)?.themeId,
      shelvedAt: now,
      updatedAt: now,
    })
  })
  return () =>
    db.transaction('rw', db.cds, async () => {
      const at = Date.now()
      const placed = await db.cds.get(cd.id)
      // Déplacé ou supprimé entre-temps : on n'y touche plus.
      if (!placed?.location || placed.location.slotId !== ins.slot.id) return
      const { position } = placed.location
      await db.cds.update(cd.id, { location: undefined, shelvedAt: undefined, themeId: cd.themeId, updatedAt: at })
      const right = await db.cds.filter((c) => c.location?.slotId === ins.slot.id && c.location.position > position).toArray()
      await db.cds.bulkUpdate(
        right.map((c) => ({ key: c.id, changes: { location: { ...c.location!, position: c.location!.position - 1 }, updatedAt: at } })),
      )
    })
}

/** Emplacement lisible d'un CD, ex. « Billy · niveau 3 · derrière · 12e CD en partant de la gauche ». */
export function locationLabel(cd: Cd): string | null {
  const loc = cd.location
  if (!loc) return null
  const f = settings.furniture.find((x) => x.id === loc.furnitureId)
  if (!f) return null
  const [, rest] = loc.slotId.split(':')
  const [level, column, layer, depthRow] = rest.split('-').map(Number)
  const parts = [f.name, t('niveau {n}', { n: level })]
  if (f.columns > 1) parts.push(t('case {n}', { n: column }))
  if (f.layers > 1) parts.push(layer === 1 ? t('couche du haut') : t('couche du bas'))
  if (f.depthRows > 1) parts.push(depthRow === 1 ? t('devant') : t('derrière'))
  const one = f.freeShelving ? t('objet') : mediaInfo(mediaOf(cd)).one
  parts.push(
    loc.position === 1
      ? t('1er {one} en partant de la gauche', { one })
      : t('{n}e {one} en partant de la gauche', { n: loc.position, one }),
  )
  return parts.join(' · ')
}

export interface ShelfEntry {
  cd: Cd
  /** Rangée et position (enregistrées, ou proposées pour un CD ajouté après le rangement). */
  slotLabel?: string
  position?: number
  /** Faux si la place est seulement proposée (CD ajouté après le rangement). */
  located: boolean
}

/**
 * Trie des CD dans l'ordre physique du rangement (meuble → rangée → position).
 * Un CD ajouté après le rangement est placé à l'endroit où l'appli propose de le glisser.
 */
export function inShelfOrder(cds: Cd[], all: Cd[], plan: Plan | null): ShelfEntry[] {
  const slots = buildSlots(settings.furniture)
  const index = new Map(slots.map((s, i) => [s.id, i]))
  // (tous les CD de la liste sont du même univers)
  const media = cds.length ? mediaOf(cds[0]) : undefined
  const findPlace = plan && media && layoutAppliedAtFor(media) ? insertionsFor(plan, all, media) : undefined
  return cds
    .map((cd) => {
      if (cd.location && index.has(cd.location.slotId)) {
        const i = index.get(cd.location.slotId)!
        return { entry: { cd, slotLabel: slots[i].label, position: cd.location.position, located: true }, key: [i, cd.location.position] }
      }
      const ins = findPlace?.(cd)
      if (ins) {
        const i = index.get(ins.slot.id) ?? Infinity
        return { entry: { cd, slotLabel: ins.slot.label, position: ins.position, located: false }, key: [i, ins.position - 0.5] }
      }
      return { entry: { cd, located: false }, key: [Infinity, 0] }
    })
    .sort((a, b) => a.key[0] - b.key[0] || a.key[1] - b.key[1])
    .map((x) => x.entry)
}

/**
 * Un CD (ou un artiste) change de thème après le rangement : son emplacement enregistré n'est plus le bon.
 * On l'efface, ainsi que « rangé » : le CD passe « à ranger » et sa fiche propose la nouvelle place
 * (insertion sans rien décaler ailleurs). Pour un artiste, tous ses CD suivent : il n'est jamais coupé en deux thèmes.
 * Renvoie le nombre de CD à replacer.
 */
export async function releasePlacement(cd: Cd, wholeArtist: boolean): Promise<number> {
  const key = groupKeyOf(cd)
  // Un objet rangé sur place n'est pas concerné par les thèmes : il reste où il est.
  const targets = wholeArtist
    ? await db.cds.filter((c) => mediaOf(c) === mediaOf(cd) && groupKeyOf(c) === key && !!c.location && !inFreeShelving(c)).toArray()
    : cd.location && !inFreeShelving(cd)
      ? [cd]
      : []
  const now = Date.now()
  await db.cds.bulkUpdate(
    targets.map((c) => ({ key: c.id, changes: { location: undefined, shelvedAt: undefined, themeId: undefined, updatedAt: now } })),
  )
  return targets.length
}
