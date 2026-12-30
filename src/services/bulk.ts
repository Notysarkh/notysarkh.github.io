import { db } from '../db/database'
import type { Cd } from '../db/types'
import { saveSetting, settings } from './settings'
import { closeGaps, openGaps } from './shelfGaps'
import { offerUndo } from './undo'
import { isDigitalOnly } from '../lib/digital'
import { cleanTag, hasTag, withTag, withoutTag } from '../lib/tags'

// Actions sur plusieurs objets à la fois (2.0, lot C) : sélection par appui long dans Collection.
// Chaque action met `updatedAt` à jour (synchro du foyer) et propose « Annuler » pendant 8 secondes, sauf une
// étiquette que le même appui remet comme avant (services/undo.ts).

type Field = 'shelvedAt' | 'owner' | 'forTrade' | 'loan' | 'tags'

/** Copie simple (les fiches viennent d'objets réactifs Vue). */
const plain = <T>(x: T): T => JSON.parse(JSON.stringify(x)) as T

/**
 * Applique `change` à chaque objet (null : objet laissé tel quel) et propose de tout remettre comme avant.
 * Renvoie le nombre d'objets modifiés.
 */
async function applyBulk(items: Cd[], change: (cd: Cd) => Partial<Pick<Cd, Field>> | null, undoText: ((n: number) => string) | null) {
  const now = Date.now()
  const before: { key: string; changes: Partial<Cd> }[] = []
  const updates: { key: string; changes: Partial<Cd> }[] = []
  for (const cd of items) {
    const c = change(cd)
    if (!c) continue
    const fields = Object.keys(c) as Field[]
    // Valeur `undefined` : Dexie efface le champ (objet rendu, propriétaire retiré…).
    before.push({ key: cd.id, changes: Object.fromEntries(fields.map((f) => [f, cd[f] === undefined ? undefined : plain(cd[f])])) })
    updates.push({
      key: cd.id,
      changes: { ...plain(c), ...Object.fromEntries(fields.filter((f) => c[f] === undefined).map((f) => [f, undefined])), updatedAt: now },
    })
  }
  if (!updates.length) return 0
  await db.cds.bulkUpdate(updates)
  if (!undoText) return updates.length
  offerUndo(undoText(updates.length), async () => {
    const at = Date.now()
    await db.cds.bulkUpdate(before.map((b) => ({ key: b.key, changes: { ...b.changes, updatedAt: at } })))
  })
  return updates.length
}

/** « Rangé » : les objets qui ont déjà une place sont notés rangés (ceux sans place sont laissés). */
export function markShelved(items: Cd[], undoText: (n: number) => string): Promise<number> {
  const now = Date.now()
  return applyBulk(items, (cd) => (cd.location && !cd.shelvedAt ? { shelvedAt: now } : null), undoText)
}

/** « À qui » : un prénom, ou vide pour « commun ». */
export function setOwnerMany(items: Cd[], owner: string, undoText: (n: number) => string): Promise<number> {
  const name = owner.trim() || undefined
  return applyBulk(items, (cd) => ((cd.owner ?? undefined) === name ? null : { owner: name }), undoText)
}

/** « À échanger » : si tous le sont déjà, on retire la marque ; sinon on la met à tous. `null` : sans « Annuler » (case de la fiche). */
export function toggleTrade(items: Cd[], undoText: ((n: number, on: boolean) => string) | null): Promise<number> {
  const on = !items.every((cd) => cd.forTrade || isDigitalOnly(cd))
  return applyBulk(
    items,
    (cd) => (!!cd.forTrade === on || isDigitalOnly(cd) ? null : { forTrade: on || undefined }),
    undoText && ((n) => undoText(n, on)),
  )
}

/**
 * « Étiquette » : si tous l'ont déjà, on la retire à tous ; sinon on l'ajoute à ceux qui ne l'ont pas.
 * `force` impose l'ajout (étiquette tapée) ou le retrait.
 */
export async function toggleTagMany(
  items: Cd[],
  tag: string,
  undoText: (n: number, on: boolean) => string,
  force?: boolean,
): Promise<{ n: number; on: boolean }> {
  const name = cleanTag(tag)
  if (!name) return { n: 0, on: true }
  const on = force ?? !items.every((cd) => hasTag(cd, name))
  // Une partie l'avait déjà : un 2e appui l'enlèverait à tous, il faut donc « Annuler » pour revenir en arrière.
  const partial = on && items.some((cd) => hasTag(cd, name))
  const n = await applyBulk(
    items,
    (cd) => (hasTag(cd, name) === on ? null : { tags: on ? withTag(cd.tags, name) : withoutTag(cd.tags, name) }),
    partial ? (k) => undoText(k, on) : null,
  )
  return { n, on }
}

/** « Prêter » à quelqu'un ; nom vide : les objets sont rendus. */
export function lendMany(items: Cd[], to: string, undoText: (n: number) => string): Promise<number> {
  const name = to.trim()
  const now = Date.now()
  return applyBulk(
    items,
    (cd) =>
      name ? (cd.loan?.to === name || isDigitalOnly(cd) ? null : { loan: { to: name, at: now } }) : cd.loan ? { loan: undefined } : null,
    undoText,
  )
}

/** Supprime les objets (retenus pour la synchro du foyer) ; « Annuler » les remet tels quels. */
export async function deleteMany(items: Cd[], undoText: (n: number) => string): Promise<number> {
  if (!items.length) return 0
  const copies = plain(items)
  const ids = new Set(copies.map((c) => c.id))
  const now = Date.now()
  await db.cds.bulkDelete([...ids])
  await closeGaps(copies.map((c) => c.location))
  await saveSetting('deletedItems', [...settings.deletedItems.filter((d) => !ids.has(d.id)), ...[...ids].map((id) => ({ id, at: now }))])
  offerUndo(undoText(copies.length), async () => {
    const at = Date.now()
    await openGaps(copies.map((c) => c.location))
    await db.cds.bulkPut(copies.map((c) => ({ ...c, updatedAt: at })))
    await saveSetting(
      'deletedItems',
      settings.deletedItems.filter((d) => !ids.has(d.id)),
    )
  })
  return copies.length
}

/** Noms des personnes à qui on a déjà prêté (pour les proposer), par ordre alphabétique. */
export function borrowersOf(all: Pick<Cd, 'loan'>[]): string[] {
  return [...new Set(all.map((c) => c.loan?.to.trim()).filter((x): x is string => !!x))].sort((a, b) => a.localeCompare(b, 'fr'))
}
