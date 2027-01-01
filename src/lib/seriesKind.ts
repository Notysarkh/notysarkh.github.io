import { seriesLabel } from '../classification/engine'
import type { Cd } from '../db/types'
import { t } from '../i18n'
import { mediaOf } from './media'
import { seasonsLabel } from './seasons'
import { normalizeText } from './text'

// Saga de films, série TV, romans ou bande dessinée : deux séries peuvent porter le même nom
// (« Star Trek » au cinéma et à la télévision, « The Witcher » en romans et en comics).

type Kinded = Partial<Pick<Cd, 'genres' | 'seasons' | 'title' | 'tmdbId' | 'durationMin'>>

/** Série TV : d'après le genre, les saisons du coffret ou le titre (« Friends, saison 2 »). */
export const isTv = (c: Kinded) =>
  !!c.genres?.includes('Série TV') || !!c.seasons?.length || !!c.tmdbId?.startsWith('tv:') || /\bsaisons?\s*\d/i.test(c.title ?? '')

/** Film reconnu comme tel. Une fiche saisie à la main sans genre peut être un film ou une saison. */
const isMovie = (c: Kinded) => !isTv(c) && (!!c.tmdbId?.startsWith('movie:') || (c.durationMin ?? 0) >= 60)

const ROMAN: Record<string, number> = { i: 1, ii: 2, iii: 3, iv: 4, v: 5, vi: 6, vii: 7, viii: 8, ix: 9, x: 10 }
/** « épisode IV », « Rocky II », « Volume 2 » : le numéro écrit dans le titre d'un film de coffret. */
function numberIn(title: string): number | undefined {
  const text = normalizeText(title)
  const m = /\b(?:episode|chapitre|volume|vol|partie|part) (\d{1,2}|[ivx]+)\b/.exec(text) ?? / (\d{1,2}|[ivx]+)$/.exec(text)
  return m ? (ROMAN[m[1]] ?? (Number(m[1]) || undefined)) : undefined
}

/**
 * Les films d'un coffret, en numéros : ceux écrits dans leurs titres s'ils en ont tous un, sinon les premiers de la saga
 * (HYPOTHÈSE : « Coffret 4 films » = films 1 à 4), ou à partir du numéro donné sur la fiche.
 */
export function boxNumbers(c: Kinded & Partial<Pick<Cd, 'boxSet' | 'contents' | 'volume'>>): number[] {
  if (!c.boxSet || !c.contents || c.contents.length < 2 || isTv(c)) return []
  const written = c.contents.map(numberIn).filter((n): n is number => !!n)
  if (new Set(written).size === c.contents.length) return written
  const first = c.volume && c.volume > 0 ? c.volume : 1
  return c.contents.map((_, i) => first + i)
}

const lastName = (c: Cd) => normalizeText((c.artistSort || c.artist).split(',')[0])
const unknown = (name: string) => !name || /^(inconnu|divers)/.test(name)

/** Les deux œuvres réunies sous un même nom, ou rien s'il n'y en a qu'une. */
function twoKinds(items: Cd[]): { first: Cd[]; second: Cd[]; names: [string, string] } | undefined {
  if (mediaOf(items[0]) === 'video') {
    const tv = items.filter(isTv)
    if (!tv.length || !items.some(isMovie)) return undefined
    return { first: items.filter((c) => !isTv(c)), second: tv, names: ['film', 'tv'] }
  }
  // Livres : des romans et de la bande dessinée, sans aucun auteur commun (un tome mal classé garde son auteur).
  const drawn = items.filter((c) => c.bookKind && c.bookKind !== 'livre')
  const prose = items.filter((c) => c.bookKind === 'livre')
  const authors = new Set(drawn.map(lastName))
  if (!drawn.length || !prose.length) return undefined
  if (prose.some((c) => unknown(lastName(c)) || authors.has(lastName(c))) || [...authors].some(unknown)) return undefined
  return { first: items.filter((c) => !drawn.includes(c)), second: drawn, names: ['roman', 'dessin'] }
}

/**
 * Sépare deux séries du même nom. Celle que tu avais en premier garde la clé simple : ses réglages
 * (nombre total, « ne plus suivre ») ne changent pas le jour où l'autre arrive.
 */
export function splitSameName(key: string, items: Cd[]): { key: string; items: Cd[] }[] {
  const two = twoKinds(items)
  if (!two) return [{ key, items }]
  const since = (list: Cd[]) => Math.min(...list.map((c) => c.createdAt))
  const firstKeeps = since(two.first) <= since(two.second)
  return [
    { key: firstKeeps ? key : `${key}|${two.names[0]}`, items: two.first },
    { key: firstKeeps ? `${key}|${two.names[1]}` : key, items: two.second },
  ]
}

/** « Astérix · tome 3 », « Friends · saison 2 », « Harry Potter · n° 2 » ; vide si la fiche n'est dans aucune série. */
export function seriesText(cd: Cd): { name: string; number: string } | undefined {
  const media = mediaOf(cd)
  const name = seriesLabel(cd.series ?? '')
  if (!name || (media !== 'livre' && media !== 'video')) return undefined
  if (cd.seasons?.length) return { name, number: seasonsLabel(cd.seasons) }
  // Coffret de films : son contenu est affiché, un numéro seul n'aurait pas de sens.
  if (!cd.volume || cd.boxSet) return { name, number: '' }
  const unit = media === 'livre' ? t('tome') : isTv(cd) ? t('saison') : t('n°')
  return { name, number: `${unit} ${cd.volume}` }
}
