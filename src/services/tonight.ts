import { db } from '../db/database'
import type { Cd } from '../db/types'
import { mediaOf, type MediaKind } from '../lib/media'
import { fmtDate, t } from '../i18n'

// « Que lire / voir / écouter / jouer ce soir ? » : 3 suggestions tirées dans la collection.
// - filtres : univers (ou peu importe), genre, temps disponible, envie (jamais vu / déjà aimé) ;
// - tirage au hasard, mais pondéré : les objets bien notés et ceux oubliés depuis longtemps sortent plus souvent ;
// - « Peu importe » : on tire d'abord l'univers (sinon la musique, souvent bien plus nombreuse, prendrait toute la place) ;
// - les objets prêtés ne sont jamais proposés.

export type TimeChoice = 'any' | 'court' | 'moyen'
export type MoodChoice = 'any' | 'new' | 'loved'
export interface TonightFilters {
  media: MediaKind | 'any'
  genre: string
  time: TimeChoice
  mood: MoodChoice
  /** Note minimale sur 100 (ma note, sinon la moyenne des avis extérieurs) ; 0 = peu importe. */
  minRating: number
}

/** Seuils proposés pour le filtre « Note » (sur 100). */
export const RATING_CHOICES = [60, 70, 80, 90]

/** Limites du temps disponible : minutes (films, albums) ou pages (livres). Les jeux n'en ont pas. */
export const TIME_LIMITS: Partial<Record<MediaKind, Record<'court' | 'moyen', number>>> = {
  video: { court: 100, moyen: 130 },
  cd: { court: 40, moyen: 60 },
  livre: { court: 150, moyen: 300 },
}

const DAY = 24 * 3600 * 1000

/** Durée (minutes) ou longueur (pages) de l'objet, si connue. */
export function lengthOf(cd: Cd): number | undefined {
  return mediaOf(cd) === 'livre' ? cd.pages : cd.durationMin
}

/** Dernière fois vu, lu, écouté ou joué. */
export const lastEnjoyed = (cd: Cd): number | undefined => (cd.enjoyedAt?.length ? Math.max(...cd.enjoyedAt) : undefined)

export function neverEnjoyed(cd: Cd): boolean {
  if (cd.enjoyedAt?.length) return false
  return mediaOf(cd) !== 'jeu' || !cd.playStatus || cd.playStatus === 'jamais'
}
export const loved = (cd: Cd): boolean => (cd.rating ?? 0) >= 70 || (cd.enjoyedAt?.length ?? 0) >= 2

/** Qualité sur 100 : ma note, sinon la moyenne des avis extérieurs, sinon 60. */
/** Note connue sur 100 : la mienne, sinon la moyenne des avis extérieurs ; absente s'il n'y a ni l'une ni les autres. */
export function knownRating(cd: Cd): number | undefined {
  if (cd.rating != null) return cd.rating
  const s = cd.scores ?? {}
  const v = [s.metacritic, s.imdb != null ? s.imdb * 10 : undefined, s.rottenTomatoes, s.musicbrainz].filter((x): x is number => x != null)
  return v.length ? v.reduce((a, b) => a + b, 0) / v.length : undefined
}

export function quality(cd: Cd): number {
  return knownRating(cd) ?? 60
}

/** Poids au tirage : bien noté et pas vu depuis longtemps = plus de chances. */
export function weightOf(cd: Cd, now = Date.now()): number {
  const q = quality(cd) / 100
  let w = 0.5 + 2 * q * q
  const last = lastEnjoyed(cd)
  if (last == null) w *= 1.2
  else {
    const days = (now - last) / DAY
    if (days < 14) w *= 0.05
    else if (days < 60) w *= 0.4
    else if (days > 365) w *= 1.5
  }
  if (cd.playStatus === 'en_cours') w *= 1.5
  if (cd.playStatus === 'cent') w *= 0.5
  return w
}

export interface Candidates {
  items: Cd[]
  /** Objets écartés par le filtre de temps faute de durée connue. */
  unknownLength: number
  /** Objets écartés par le filtre de note faute de note connue. */
  unrated: number
}

/** Les objets qui répondent aux filtres. */
export function candidates(all: Cd[], f: TonightFilters): Candidates {
  let unknownLength = 0
  let unrated = 0
  const genre = f.genre.toLowerCase()
  const items = all.filter((cd) => {
    const media = mediaOf(cd)
    if (cd.loan) return false
    if (f.media !== 'any' && media !== f.media) return false
    if (genre && !cd.genres.some((g) => g.toLowerCase() === genre)) return false
    if (f.mood === 'new' && !neverEnjoyed(cd)) return false
    if (f.mood === 'loved' && !loved(cd)) return false
    if (f.minRating) {
      const r = knownRating(cd)
      if (r == null) {
        unrated++
        return false
      }
      if (r < f.minRating) return false
    }
    const limits = TIME_LIMITS[media]
    if (f.time !== 'any' && limits) {
      const len = lengthOf(cd)
      if (!len) {
        unknownLength++
        return false
      }
      if (len > limits[f.time]) return false
    }
    return true
  })
  return { items, unknownLength, unrated }
}

/** Genres proposés dans le filtre : les plus fréquents d'abord. */
export function genresOf(all: Cd[], media: MediaKind | 'any', max = 30): string[] {
  const count = new Map<string, number>()
  for (const cd of all) if (media === 'any' || mediaOf(cd) === media) for (const g of cd.genres) count.set(g, (count.get(g) ?? 0) + 1)
  return [...count.entries()]
    .sort((a, b) => b[1] - a[1] || a[0].localeCompare(b[0]))
    .slice(0, max)
    .map(([g]) => g)
}

function weightedPick(items: Cd[], random: () => number, now: number): Cd {
  const weights = items.map((c) => weightOf(c, now))
  let r = random() * weights.reduce((a, b) => a + b, 0)
  for (let i = 0; i < items.length; i++) {
    r -= weights[i]
    if (r < 0) return items[i]
  }
  return items[items.length - 1]
}

export interface Draw {
  picks: Cd[]
  /** Tout a déjà été proposé : on est reparti de zéro. */
  restarted: boolean
}

/**
 * Tire jusqu'à `n` suggestions parmi `items`, sans reprendre celles déjà montrées (`shown`).
 * Plusieurs univers : un univers différent pour chaque suggestion tant que possible.
 */
export function draw(items: Cd[], shown: Set<string>, n = 3, random: () => number = Math.random, now = Date.now()): Draw {
  let pool = items.filter((c) => !shown.has(c.id))
  let restarted = false
  if (!pool.length && items.length) {
    pool = [...items]
    restarted = true
  }
  const picks: Cd[] = []
  const usedMedia = new Set<MediaKind>()
  while (picks.length < n && pool.length) {
    const groups = new Map<MediaKind, Cd[]>()
    for (const c of pool) groups.set(mediaOf(c), [...(groups.get(mediaOf(c)) ?? []), c])
    const fresh = [...groups.keys()].filter((m) => !usedMedia.has(m))
    const choices = fresh.length ? fresh : [...groups.keys()]
    const media = choices[Math.floor(random() * choices.length)]
    const pick = weightedPick(groups.get(media)!, random, now)
    picks.push(pick)
    usedMedia.add(media)
    pool = pool.filter((c) => c.id !== pick.id)
  }
  return { picks, restarted }
}

/** « 1 h 52 », « 45 min ». */
export function fmtMinutes(min: number): string {
  if (min < 60) return t('{n} min', { n: min })
  const m = min % 60
  return m ? t('{h} h {m}', { h: Math.floor(min / 60), m: String(m).padStart(2, '0') }) : t('{h} h', { h: Math.floor(min / 60) })
}

/** Pourquoi cet objet est proposé (quelques mots, dans l'ordre d'importance). */
export function reasonsFor(cd: Cd, now = Date.now()): string[] {
  const r: string[] = []
  const media = mediaOf(cd)
  if (cd.rating != null && cd.rating >= 70) r.push(t('Ta note : {n}/100', { n: cd.rating }))
  else if (cd.scores?.imdb != null) r.push(t('IMDb {n}/10', { n: cd.scores.imdb }))
  else if (cd.scores?.metacritic != null) r.push(t('Metacritic {n}', { n: cd.scores.metacritic }))
  else if (cd.scores?.musicbrainz != null) r.push(t('MusicBrainz {n}/100', { n: Math.round(cd.scores.musicbrainz) }))
  if (cd.playStatus === 'en_cours') r.push(t('Partie en cours'))
  const last = lastEnjoyed(cd)
  if (last != null) {
    const days = Math.floor((now - last) / DAY)
    if (days >= 730) r.push(t('Dernière fois il y a {n} ans', { n: Math.floor(days / 365) }))
    else if (days >= 60) r.push(t('Dernière fois il y a {n} mois', { n: Math.floor(days / 30) }))
    else r.push(t('Dernière fois le {date}', { date: fmtDate(last) }))
  } else if (neverEnjoyed(cd)) {
    r.push({ cd: t('Jamais écouté ici'), livre: t('Jamais lu ici'), video: t('Jamais vu ici'), jeu: t('Jamais joué ici') }[media])
  }
  const len = lengthOf(cd)
  if (len) r.push(media === 'livre' ? t('{n} pages', { n: len }) : fmtMinutes(len))
  return r
}

// --- « Vu / Lu / Écouté / Joué » ---

/** Note que je l'ai vu (lu, écouté, joué) maintenant. Un jeu jamais commencé passe « en cours ». */
export async function markEnjoyed(id: string, now = Date.now()): Promise<void> {
  const cd = await db.cds.get(id)
  if (!cd) return
  const changes: Partial<Cd> = { enjoyedAt: [...(cd.enjoyedAt ?? []), now], updatedAt: now }
  if (mediaOf(cd) === 'jeu' && (!cd.playStatus || cd.playStatus === 'jamais')) changes.playStatus = 'en_cours'
  await db.cds.update(id, changes)
}

/** Annule la dernière date notée (toucher par erreur). */
export async function undoEnjoyed(id: string, now = Date.now()): Promise<void> {
  const cd = await db.cds.get(id)
  if (!cd?.enjoyedAt?.length) return
  const rest = cd.enjoyedAt.slice(0, -1)
  await db.cds.update(id, { enjoyedAt: rest.length ? rest : undefined, updatedAt: now })
}
