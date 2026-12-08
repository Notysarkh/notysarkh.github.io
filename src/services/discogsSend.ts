import type { Cd } from '../db/types'
import { mediaOf } from '../lib/media'
import { albumKey, type DiscogsItem } from './discogsImport'

// Envoyer vers Discogs (sens Mediamwa → Discogs) : on ajoute dans ta collection Discogs les disques
// qui n'y sont pas encore. Rien n'est jamais retiré de Discogs.
//
// Discogs range une édition précise (pas un album) : il faut son numéro. Les fiches qui l'ont partent
// directement, celles qui ont un code-barres le retrouvent avant l'envoi, les autres sont listées à part.

export interface SendPlan {
  /** Numéro d'édition Discogs connu : envoi direct. */
  send: Cd[]
  /** Pas de numéro, mais un code-barres : on cherche l'édition au moment de l'envoi. */
  lookup: Cd[]
  /** Ni numéro ni code-barres (ou un code-barres que Discogs ne connaît pas) : à ajouter à la main sur discogs.com. */
  noEdition: Cd[]
  /** Fiches « À vérifier » : pas envoyées tant qu'elles ne sont pas confirmées. */
  toCheck: number
  /** Déjà sur Discogs (même édition, ou à défaut même artiste et même titre). */
  already: number
}

/**
 * Ce qui manque sur Discogs. Chaque disque Discogs ne « couvre » qu'une fiche : deux exemplaires ici pour un
 * seul là-bas, et le second part. On rapproche d'abord par numéro d'édition, puis par artiste et titre.
 */
export function cdsToSend(cds: Cd[], onDiscogs: Pick<DiscogsItem, 'releaseId' | 'artist' | 'title'>[]): SendPlan {
  const music = cds.filter((c) => mediaOf(c) === 'cd' && !c.personalCompilation)
  const used = new Set<number>()
  const byId = new Map<number, number[]>()
  const byKey = new Map<string, number[]>()
  onDiscogs.forEach((d, i) => {
    byId.set(d.releaseId, [...(byId.get(d.releaseId) ?? []), i])
    const k = albumKey(d.artist, d.title)
    byKey.set(k, [...(byKey.get(k) ?? []), i])
  })
  const take = (list: number[] | undefined) => {
    const i = list?.find((x) => !used.has(x))
    if (i === undefined) return false
    used.add(i)
    return true
  }
  const covered = new Set<Cd>()
  for (const c of music) if (c.discogsReleaseId && take(byId.get(c.discogsReleaseId))) covered.add(c)
  for (const c of music) if (!covered.has(c) && take(byKey.get(albumKey(c.artist, c.title)))) covered.add(c)

  const plan: SendPlan = { send: [], lookup: [], noEdition: [], toCheck: 0, already: covered.size }
  for (const c of music) {
    if (covered.has(c)) continue
    if (c.status === 'a_verifier') plan.toCheck++
    else if (c.discogsReleaseId) plan.send.push(c)
    else if (c.barcode && c.barcode !== c.discogsUnknownBarcode) plan.lookup.push(c)
    else plan.noEdition.push(c)
  }
  return plan
}

/** Ta note Mediamwa (sur 100) en étoiles Discogs (1 à 5) ; 0 = pas de note. */
export function discogsRating(rating?: number): number {
  return rating ? Math.min(5, Math.max(1, Math.round(rating / 20))) : 0
}

/** Tes notes, sans la ligne d'état qui vient déjà de Discogs. */
export function notesForDiscogs(notes?: string): string {
  return (notes ?? '')
    .split('\n')
    .filter((l) => !/^(État Discogs|Discogs condition)/.test(l.trim()))
    .join('\n')
    .trim()
}

/** Lien de recherche sur discogs.com, pour ajouter à la main un disque sans édition connue. */
export function discogsSearchUrl(c: Pick<Cd, 'artist' | 'title'>): string {
  return `https://www.discogs.com/search/?${new URLSearchParams({ q: `${c.artist} ${c.title}`, type: 'release' })}`
}
