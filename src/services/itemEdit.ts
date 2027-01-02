import { artistKey, groupKeyOf } from '../classification/engine'
import { db } from '../db/database'
import type { Cd } from '../db/types'
import { movedStatuses } from '../lib/boxTitles'
import { mediaOf } from '../lib/media'
import { computePlan } from './classification'
import { updateCd } from './collection'
import { releasePlacement } from './layout'
import { searchTermsChanged } from './missingSearch'
import { layoutAppliedAtFor } from './settings'
import { closeGaps } from './shelfGaps'

/**
 * Enregistre la fiche modifiée dans le formulaire (`before` : telle qu'elle était à l'ouverture).
 * Rend le nombre de fiches du même artiste qui ont reçu le nom de tri, et d'objets à déplacer (thème changé).
 */
export async function saveItem(before: Cd, after: Cd): Promise<{ sortSpread: number; moved: number }> {
  const id = before.id
  // « Vu » par titre : relu dans la base, il a pu être noté depuis l'ouverture du formulaire.
  if (JSON.stringify([before.contents, before.seasons]) !== JSON.stringify([after.contents, after.seasons])) {
    const titleStatus = (await db.cds.get(id))?.titleStatus
    if (titleStatus) after = { ...after, titleStatus: movedStatuses(before, { ...after, titleStatus }) }
  }
  // Seuls les champs changés dans le formulaire sont écrits : le reste (place, prêt, étiquettes, image ou genres trouvés
  // par une recherche…) a pu changer pendant que la fiche était ouverte.
  const keys = [...new Set([...Object.keys(before), ...Object.keys(after)])] as (keyof Cd)[]
  const changed = keys.filter((k) => JSON.stringify(before[k]) !== JSON.stringify(after[k]))
  await updateCd(id, Object.fromEntries(changed.map((k) => [k, after[k]])))
  // Champs vidés ou cases décochées (« Sans code-barres », « Sans boîte »…) : on les efface vraiment
  // (une valeur vide n'est pas transmise par updateCd).
  const cleared = changed.filter((k) => after[k] === undefined)
  if (searchTermsChanged(before, after)) cleared.push('infoSearched')
  // Passé « sans boîte » : il quitte sa place dans les meubles (rangé à part désormais).
  const place = (await db.cds.get(id))?.location
  const leaves = after.noBox && !before.noBox && !!place
  if (cleared.length || leaves) {
    await db.cds.update(id, {
      ...Object.fromEntries(cleared.map((k) => [k, undefined])),
      ...(leaves ? { location: undefined, shelvedAt: undefined } : {}),
    })
    if (leaves) await closeGaps([JSON.parse(JSON.stringify(place))])
  }
  // Nom de tri corrigé : on l'applique à tous les CD de l'artiste (sinon il serait coupé en deux groupes).
  let sortSpread = 0
  const newSort = (after.artistSort ?? '').trim()
  if (newSort && newSort !== before.artistSort && !before.isCompilation && !before.personalCompilation && !after.personalCompilation) {
    // Livres : le nom de tri est celui de l'AUTEUR → on l'étend aux livres du même auteur,
    // pas à toute la série (une série peut changer d'auteurs : Franquin, puis Tome & Janry…).
    const book = mediaOf(before) === 'livre'
    const keyOf = (c: Cd) => (book ? artistKey(c.artistSort?.trim() || c.artist) : groupKeyOf(c))
    const key = keyOf(before)
    const others = await db.cds.filter((c) => c.id !== id && mediaOf(c) === mediaOf(before) && keyOf(c) === key).toArray()
    const now = Date.now()
    await db.cds.bulkUpdate(others.map((c) => ({ key: c.id, changes: { artistSort: newSort, updatedAt: now } })))
    sortSpread = others.length
  }
  const themeChoiceChanged =
    before.themeOverride !== after.themeOverride ||
    !!before.personalCompilation !== !!after.personalCompilation ||
    before.platform !== after.platform
  let moved = 0
  if (themeChoiceChanged && layoutAppliedAtFor(mediaOf(before))) {
    // L'objet change-t-il vraiment de thème par rapport au rangement appliqué ?
    const plan = await computePlan(mediaOf(before))
    const newTheme = plan.placement.get(id)?.themeId
    if (newTheme && newTheme !== before.themeId) {
      moved = await releasePlacement(after, !after.personalCompilation && !before.personalCompilation)
    }
  }
  return { sortSpread, moved }
}
