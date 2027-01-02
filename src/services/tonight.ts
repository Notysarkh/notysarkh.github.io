import { db } from '../db/database'
import type { Cd } from '../db/types'
import { hasStore } from '../lib/digital'
import { JELLYFIN } from '../lib/jellyfinCompare'
import { mediaOf, type MediaKind } from '../lib/media'
import { fmtDate, shown, t } from '../i18n'
import { enjoyCount, enjoymentsOf, whenLabel } from './history'
import { playableWith, playersText } from '../lib/boardGames'
import { finishedChanges, inPile } from './pile'

// « Que lire / voir / écouter / jouer ce soir ? » : 3 suggestions tirées dans la collection.
// - filtres : univers (ou peu importe), genre, temps disponible, envie (jamais vu / déjà aimé / dans la veine de mes
//   coups de cœur), note ;
// - tirage au hasard, mais pondéré : les objets bien notés et ceux oubliés depuis longtemps sortent plus souvent ;
// - « Peu importe » : on tire d'abord l'univers (sinon la musique, souvent bien plus nombreuse, prendrait toute la place) ;
// - les objets prêtés ne sont jamais proposés.

type TimeChoice = 'any' | 'court' | 'moyen'
type MoodChoice = 'any' | 'new' | 'loved' | 'similar' | 'pile'
export interface TonightFilters {
  media: MediaKind | 'any'
  genre: string
  time: TimeChoice
  mood: MoodChoice
  /** Note minimale sur 100 (ma note, sinon la moyenne des avis extérieurs) ; 0 = peu importe. */
  minRating: number
  /** Jeux de société : nombre de joueurs ce soir (absent ou 0 = peu importe). */
  players?: number
  /** Seulement ce qui est sur mon serveur Jellyfin (marque « Jellyfin », écran du même nom). */
  home?: boolean
}

/** Seuils proposés pour le filtre « Note » (sur 100). */
export const RATING_CHOICES = [60, 70, 80, 90]

/** Limites du temps disponible : minutes (films, albums) ou pages (livres). Les jeux n'en ont pas. */
export const TIME_LIMITS: Partial<Record<MediaKind, Record<'court' | 'moyen', number>>> = {
  video: { court: 100, moyen: 130 },
  cd: { court: 40, moyen: 60 },
  livre: { court: 150, moyen: 300 },
  // Jeux de société : durée d'une partie.
  societe: { court: 30, moyen: 60 },
}

const DAY = 24 * 3600 * 1000

/** Durée (minutes) ou longueur (pages) de l'objet, si connue. */
function lengthOf(cd: Cd): number | undefined {
  return mediaOf(cd) === 'livre' ? cd.pages : cd.durationMin
}

/** Dernière fois vu, lu, écouté ou joué (date exacte, ou milieu de l'année / du mois d'une fois passée). */
export function lastEnjoyed(cd: Cd, now = Date.now()): number | undefined {
  const all = enjoymentsOf(cd, now)
  return all.length ? all[all.length - 1].at : undefined
}

export function neverEnjoyed(cd: Cd): boolean {
  if (enjoyCount(cd)) return false
  return mediaOf(cd) !== 'jeu' || !cd.playStatus || cd.playStatus === 'jamais'
}
export const loved = (cd: Cd): boolean => (cd.rating ?? 0) >= 70 || enjoyCount(cd) >= 2

/** Note connue sur 100 : la mienne, sinon la moyenne des avis extérieurs ; absente s'il n'y a ni l'une ni les autres. */
export function knownRating(cd: Cd): number | undefined {
  if (cd.rating != null) return cd.rating
  const s = cd.scores ?? {}
  const v = [
    s.metacritic,
    s.imdb != null ? s.imdb * 10 : undefined,
    s.rottenTomatoes,
    s.musicbrainz,
    s.myludo != null ? s.myludo * 10 : undefined,
  ].filter((x): x is number => x != null)
  return v.length ? v.reduce((a, b) => a + b, 0) / v.length : undefined
}

/** Qualité sur 100 : la note connue, sinon 60. */
function quality(cd: Cd): number {
  return knownRating(cd) ?? 60
}

/** Poids au tirage : bien noté et pas vu depuis longtemps = plus de chances. */
export function weightOf(cd: Cd, now = Date.now()): number {
  const q = quality(cd) / 100
  let w = 0.5 + 2 * q * q
  const last = lastEnjoyed(cd, now)
  if (last == null) w *= 1.2
  else {
    const days = (now - last) / DAY
    if (days < 14) w *= 0.05
    else if (days < 60) w *= 0.4
    else if (days > 365) w *= 1.5
  }
  if (cd.playStatus === 'en_cours') w *= 1.5
  // Un livre commencé : on le propose plus souvent (on le finit avant d'en ouvrir un autre).
  if (cd.pileStatus === 'en_cours') w *= 3
  if (cd.playStatus === 'cent') w *= 0.5
  return w
}

export interface Candidates {
  items: Cd[]
  /** Objets écartés par le filtre de temps faute de durée connue. */
  unknownLength: number
  /** Objets écartés par le filtre de note faute de note connue. */
  unrated: number
  /** Envie « dans la veine de mes coups de cœur » : pourquoi chaque objet est proposé (et combien il ressemble). */
  affinity?: Map<string, Affinity>
  /** Envie « dans la veine… » sans aucun coup de cœur pour s'en inspirer. */
  noFavorites?: boolean
}

/** Les objets qui répondent aux filtres. */
export function candidates(all: Cd[], f: TonightFilters): Candidates {
  let unknownLength = 0
  let unrated = 0
  const genre = f.genre.toLowerCase()
  const affinity = f.mood === 'similar' ? affinities(all, favorites(all)) : undefined
  const items = all.filter((cd) => {
    const media = mediaOf(cd)
    if (cd.loan) return false
    if (f.media !== 'any' && media !== f.media) return false
    if (f.home && !hasStore(cd.digital, JELLYFIN)) return false
    if (genre && !cd.genres.some((g) => g.toLowerCase() === genre)) return false
    // Une extension ne se joue pas seule : on propose son jeu de base.
    if (cd.isExpansion) return false
    if (f.players && media === 'societe' && !playableWith(cd, f.players)) return false
    if (f.mood === 'new' && !neverEnjoyed(cd)) return false
    if (f.mood === 'loved' && !loved(cd)) return false
    if (f.mood === 'pile' && !inPile(cd)) return false
    if (affinity && !affinity.has(cd.id)) return false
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
  return { items, unknownLength, unrated, affinity, noFavorites: affinity ? !favorites(all).length : undefined }
}

// --- « Ce que j’aime » ---

export interface Affinity {
  /** Le coup de cœur auquel il ressemble. */
  seed: Cd
  why: 'creator' | 'series' | 'genre'
  /** Genre partagé (why = 'genre'). */
  genre?: string
  /** Ressemblance : 3 pour le même auteur ou la même série, moins pour des genres (plus le genre est rare, plus il compte). */
  score: number
}

/** Ressemblance minimale pour être proposé (un genre très répandu, comme « Rock », ne suffit pas). */
const MIN_AFFINITY = 0.3

/** Mes coups de cœur, du plus récent au plus ancien : déjà vus (lus, écoutés, joués) et aimés : ma note ≥ 70 ; sans note
 *  de ma part, vus plusieurs fois ou avis extérieurs ≥ 70. */
export function favorites(all: Cd[], max = 12): Cd[] {
  return all
    .filter((cd) => enjoyCount(cd) > 0)
    .filter((cd) => (cd.rating != null ? cd.rating >= 70 : loved(cd) || (knownRating(cd) ?? 0) >= 70))
    .map((cd) => ({ cd, last: lastEnjoyed(cd) ?? 0 }))
    .sort((a, b) => b.last - a.last)
    .slice(0, max)
    .map((x) => x.cd)
}

const norm = (s: string | undefined) => (s ? shown(s).trim().toLowerCase() : '')
const VARIOUS = new Set(['various', 'various artists', 'divers', 'artistes divers', 'collectif', 'compilation'])

/** Pour chaque objet qui ressemble à un coup de cœur : le plus proche, et pourquoi. Les coups de cœur eux-mêmes n'y sont pas. */
export function affinities(all: Cd[], seeds: Cd[]): Map<string, Affinity> {
  const result = new Map<string, Affinity>()
  if (!seeds.length) return result
  const seedIds = new Set(seeds.map((s) => s.id))
  // Rareté de chaque genre dans la collection.
  const df = new Map<string, number>()
  for (const cd of all) for (const g of new Set(cd.genres.map((x) => x.toLowerCase()))) df.set(g, (df.get(g) ?? 0) + 1)
  const n = Math.max(all.length, 2)
  const rarity = (g: string) => Math.max(0, Math.log(n / (df.get(g) ?? 1)) / Math.log(n))
  for (const cd of all) {
    if (seedIds.has(cd.id)) continue
    const creator = cd.isCompilation || /\binconnue?\b/.test(norm(cd.artist)) ? '' : norm(cd.artist)
    const genres = new Set(cd.genres.map((x) => x.toLowerCase()))
    let best: Affinity | undefined
    seeds.forEach((seed, i) => {
      // Les coups de cœur les plus récents comptent un peu plus.
      const fresh = 1 - i / (2 * seeds.length)
      let a: Affinity | undefined
      if (cd.series && norm(cd.series) === norm(seed.series)) a = { seed, why: 'series', score: 3 }
      else if (creator && !VARIOUS.has(creator) && !seed.isCompilation && creator === norm(seed.artist))
        a = { seed, why: 'creator', score: 3 }
      else {
        const shared = seed.genres.filter((g) => genres.has(g.toLowerCase()))
        if (shared.length) {
          const rarest = [...shared].sort((x, y) => rarity(y.toLowerCase()) - rarity(x.toLowerCase()))[0]
          const score = Math.min(
            2,
            shared.reduce((sum, g) => sum + rarity(g.toLowerCase()), 0),
          )
          a = { seed, why: 'genre', genre: rarest, score }
        }
      }
      if (a && a.score * fresh > (best ? best.score : 0)) best = { ...a, score: a.score * fresh }
    })
    if (best && best.score >= MIN_AFFINITY) result.set(cd.id, best)
  }
  return result
}

/** « même auteur », « même série », « Science-fiction ». */
export function affinityWord(cd: Cd, a: Affinity): string {
  if (a.why === 'series') return t('même série')
  if (a.why === 'genre') return a.genre ?? ''
  return {
    cd: t('même artiste'),
    livre: t('même auteur'),
    video: t('même réalisateur'),
    jeu: t('même éditeur'),
    societe: t('même éditeur'),
  }[mediaOf(cd)]
}

/** « Comme « Dune » : même auteur », « Comme « Alien » : Science-fiction ». */
export const affinityReason = (cd: Cd, a: Affinity): string =>
  t('Comme « {title} » : {why}', { title: a.seed.title, why: affinityWord(cd, a) })

/** Genres proposés dans le filtre : les plus fréquents d'abord. */
export function genresOf(all: Cd[], media: MediaKind | 'any', max = 30): string[] {
  const count = new Map<string, number>()
  for (const cd of all) if (media === 'any' || mediaOf(cd) === media) for (const g of cd.genres) count.set(g, (count.get(g) ?? 0) + 1)
  return [...count.entries()]
    .sort((a, b) => b[1] - a[1] || a[0].localeCompare(b[0]))
    .slice(0, max)
    .map(([g]) => g)
}

function weightedPick(items: Cd[], random: () => number, now: number, boost?: Map<string, Affinity>): Cd {
  const weights = items.map((c) => weightOf(c, now) * (1 + (boost?.get(c.id)?.score ?? 0)))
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
export function draw(
  items: Cd[],
  shown: Set<string>,
  n = 3,
  random: () => number = Math.random,
  now = Date.now(),
  /** Envie « dans la veine… » : les objets qui ressemblent le plus sortent plus souvent. */
  boost?: Map<string, Affinity>,
): Draw {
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
    for (const c of pool) {
      const group = groups.get(mediaOf(c))
      if (group) group.push(c)
      else groups.set(mediaOf(c), [c])
    }
    const fresh = [...groups.keys()].filter((m) => !usedMedia.has(m))
    const choices = fresh.length ? fresh : [...groups.keys()]
    const media = choices[Math.floor(random() * choices.length)]
    const pick = weightedPick(groups.get(media)!, random, now, boost)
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
  else if (cd.scores?.myludo != null && cd.scores.myludo >= 7) r.push(t('MyLudo {n}/10', { n: String(cd.scores.myludo).replace('.', ',') }))
  if (cd.playStatus === 'en_cours') r.push(t('Partie en cours'))
  const times = enjoymentsOf(cd, now)
  const lastTime = times[times.length - 1]
  if (lastTime) {
    const last = lastTime.at
    const days = Math.floor((now - last) / DAY)
    // Une fois passée : « en 2015 », « en mars 2021 » (on ne connaît pas le jour).
    if (lastTime.kind === 'past') r.push(t('Dernière fois {when}', { when: whenLabel(lastTime) }))
    else if (days >= 730) r.push(t('Dernière fois il y a {n} ans', { n: Math.floor(days / 365) }))
    else if (days >= 60) r.push(t('Dernière fois il y a {n} mois', { n: Math.floor(days / 30) }))
    else r.push(t('Dernière fois le {date}', { date: fmtDate(last) }))
  } else if (neverEnjoyed(cd)) {
    r.push(
      {
        cd: t('Jamais écouté ici'),
        livre: t('Jamais lu ici'),
        video: t('Jamais vu ici'),
        jeu: t('Jamais joué ici'),
        societe: t('Jamais joué ici'),
      }[media],
    )
  }
  const len = lengthOf(cd)
  if (len) r.push(media === 'livre' ? t('{n} pages', { n: len }) : fmtMinutes(len))
  if (media === 'societe' && playersText(cd)) r.push(playersText(cd))
  return r
}

// --- « Vu / Lu / Écouté / Joué » ---

/** Ce que « Lu / Vu / Joué ce soir » a changé en plus de la date, pour le remettre si on touche le bouton une 2e fois. */
const statusBefore = new Map<string, { before: Pick<Cd, 'playStatus' | 'pileStatus'>; set: Pick<Cd, 'playStatus' | 'pileStatus'> }>()

/** Note que je l'ai vu (lu, écouté, joué) maintenant. Un jeu jamais commencé passe « en cours ». */
export async function markEnjoyed(id: string, now = Date.now()): Promise<void> {
  const cd = await db.cds.get(id)
  if (!cd) return
  const changes: Partial<Cd> = { enjoyedAt: [...(cd.enjoyedAt ?? []), now], updatedAt: now, ...finishedChanges(cd) }
  if (mediaOf(cd) === 'jeu' && (!cd.playStatus || cd.playStatus === 'jamais')) changes.playStatus = 'en_cours'
  statusBefore.set(id, {
    before: { playStatus: cd.playStatus, pileStatus: cd.pileStatus },
    set: { playStatus: changes.playStatus, pileStatus: changes.pileStatus },
  })
  await db.cds.update(id, changes)
}

/** Annule la dernière date notée (2e appui). « Où j'en suis » revient aussi, sauf si tu l'as changé depuis. */
export async function undoEnjoyed(id: string, now = Date.now()): Promise<void> {
  const cd = await db.cds.get(id)
  if (!cd?.enjoyedAt?.length) return
  const rest = cd.enjoyedAt.slice(0, -1)
  const changes: Partial<Cd> = { enjoyedAt: rest.length ? rest : undefined, updatedAt: now }
  const s = statusBefore.get(id)
  if (s?.set.playStatus && cd.playStatus === s.set.playStatus) changes.playStatus = s.before.playStatus
  if (s?.set.pileStatus && cd.pileStatus === s.set.pileStatus) changes.pileStatus = s.before.pileStatus
  statusBefore.delete(id)
  await db.cds.update(id, changes)
}
