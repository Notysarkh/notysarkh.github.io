import { db } from '../db/database'
import type { Cd, CdDraft, Digital } from '../db/types'
import { hasStore, withoutStore, withStore } from '../lib/digital'
import { closeGaps, openGaps } from './shelfGaps'

// Écrit « En numérique » sur une fiche.

/** Ce qui n'a de sens que pour un objet : effacé quand la fiche passe en « Numérique seul ». */
const OBJECT_FIELDS = ['location', 'shelvedAt', 'loan', 'forTrade', 'condition', 'region'] as const satisfies readonly (keyof Cd)[]

/** Une fiche « Numérique seul » est aussi « sans boîte » : l'ancien calcul de rangement la laisse déjà hors des meubles. */
export const digitalFields = (digital: Digital | undefined): Pick<Cd, 'digital' | 'noBox'> => ({
  digital,
  ...(digital?.only ? { noBox: true } : {}),
})

/** Fiche à créer : sans objet, elle perd ce qui n'a de sens que pour lui (état, région, à vendre…). */
export function digitalDraft(draft: CdDraft): CdDraft {
  if (!draft.digital?.only) return draft
  const { condition: _condition, region: _region, forTrade: _forTrade, noBarcode: _noBarcode, ...rest } = draft
  return { ...rest, ...digitalFields(draft.digital) }
}

/**
 * Change « En numérique » (`undefined` : plus rien). Rend de quoi annuler si l'objet a perdu sa place, son prêt…
 * (sinon le même bouton suffit pour revenir en arrière).
 */
export async function setDigital(id: string, digital: Digital | undefined): Promise<(() => Promise<void>) | undefined> {
  const before = await db.cds.get(id)
  if (!before) return undefined
  const next = digital && (JSON.parse(JSON.stringify(digital)) as Digital)
  const changes: Partial<Cd> = { digital: next, updatedAt: Date.now() }
  let lost: (keyof Cd)[] = []
  if (next?.only && !before.digital?.only) {
    lost = OBJECT_FIELDS.filter((k) => before[k] !== undefined)
    if (before.noBox) lost.push('noBox')
    for (const k of lost) changes[k] = undefined
    changes.noBox = true
  } else if (before.digital?.only && !next?.only) changes.noBox = undefined
  await db.cds.update(id, changes)
  if (lost.includes('location')) await closeGaps([before.location])
  if (!lost.length) return undefined
  return async () => {
    if (!(await db.cds.get(id))) return
    await openGaps([before.location])
    await db.cds.update(id, {
      digital: before.digital,
      noBox: before.noBox,
      ...Object.fromEntries(lost.map((k) => [k, before[k]])),
      updatedAt: Date.now(),
    })
  }
}

async function changeMany(ids: string[], change: (cd: Cd) => Digital | undefined): Promise<string[]> {
  const now = Date.now()
  const changed: string[] = []
  await db.transaction('rw', db.cds, async () => {
    for (const cd of await db.cds.bulkGet(ids)) {
      const digital = cd && change(cd)
      if (!cd || digital === cd.digital) continue
      await db.cds.update(cd.id, { digital, updatedAt: now })
      changed.push(cd.id)
    }
  })
  return changed
}

/** Ajoute un service à des fiches que j'ai déjà (l'objet reste). Rend les fiches changées. */
export const addStoreMany = (ids: string[], store: string): Promise<string[]> => changeMany(ids, (cd) => withStore(cd.digital, store))

/** Retire un service. Une fiche « Numérique seul » garde son dernier : sans lui, elle deviendrait un objet à ranger. */
export const removeStoreMany = (ids: string[], store: string): Promise<string[]> =>
  changeMany(ids, (cd) => {
    if (!hasStore(cd.digital, store)) return cd.digital
    return withoutStore(cd.digital, store) ?? (cd.digital?.only ? cd.digital : undefined)
  })
