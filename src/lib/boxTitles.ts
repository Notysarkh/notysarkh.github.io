import type { Cd, PileStatus } from '../db/types'
import { mediaOf } from './media'
import { isTv } from './seriesKind'
import { normalizeText } from './text'

// Les titres d'un coffret (option C du 02/01/2027, étape 1) : chaque film ou saison a sa page et son « Vu ».
// Le coffret reste UN objet : rien ici ne crée de fiche, ne compte ni ne range.

export interface BoxTitle {
  /** Repère du titre dans le coffret (adresse de sa page, « Vu ») : son nom simplifié, ou « saison-2 ». */
  key: string
  /** Film : son titre. Saison : vide (le nom s'écrit dans la langue de l'appli). */
  title: string
  season?: number
}

const seasonTitle = (n: number): BoxTitle => ({ key: `saison-${n}`, title: '', season: n })

/** Les films ou les saisons d'un coffret, dans l'ordre ; vide pour un objet seul. */
export function boxTitles(cd: Cd): BoxTitle[] {
  if (mediaOf(cd) !== 'video') return []
  if (cd.seasons?.length) return cd.boxSet || cd.seasons.length > 1 ? cd.seasons.map(seasonTitle) : []
  if (!cd.boxSet) return []
  const used = new Set<string>()
  return (cd.contents ?? []).flatMap((c, i) => {
    const title = c.trim()
    if (!title) return []
    // Titre en japonais, ou deux fois le même : le numéro le distingue.
    let key = normalizeText(title).replace(/\s+/g, '-') || `titre-${i + 1}`
    if (used.has(key)) key = `${key}-${i + 1}`
    used.add(key)
    return [{ key, title }]
  })
}

/** La saison d'un objet qui n'en contient qu'une (« Friends, saison 2 »). */
export function singleSeason(cd: Cd): BoxTitle | undefined {
  if (mediaOf(cd) !== 'video' || cd.boxSet || !isTv(cd)) return undefined
  const n = cd.seasons?.length ? (cd.seasons.length === 1 ? cd.seasons[0] : undefined) : cd.volume
  return n === undefined ? undefined : seasonTitle(n)
}

/** Titre corrigé dans le formulaire : son « Vu » le suit, à la même place de la liste. */
export function movedStatuses(before: Cd, after: Cd): Record<string, PileStatus> | undefined {
  const kept = after.titleStatus
  if (!kept) return undefined
  const old = boxTitles(before)
  const now = boxTitles(after)
  if (old.length !== now.length) return kept
  const still = new Set(now.map((x) => x.key))
  const out = { ...kept }
  old.forEach(({ key }, i) => {
    if (still.has(key) || !kept[key]) return
    out[now[i].key] ??= kept[key]
    delete out[key]
  })
  return out
}
