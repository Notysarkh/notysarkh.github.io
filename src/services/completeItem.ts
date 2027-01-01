import type { Candidate, Cd, CdDraft, Platform } from '../db/types'
import { db } from '../db/database'
import { isValidGtin } from '../lib/barcode'
import { mediaOf } from '../lib/media'
import { normalizeText } from '../lib/text'
import { TMDB_FIELDS } from '../lib/tmdbAge'
import type { Priority } from '../lib/throttle'
import { identifyBook, isIsbn } from './books'
import { putBack } from './collection'
import { knownCreator } from './covers'
import { refreshDurationOf } from './durations'
import { identifyFilm } from './films'
import { gameSize, identifyGame } from './games'
import { identifyBarcode } from './identify'
import { searchItems } from './photoItems'
import { refreshScoresOf } from './scores'
import { shareChoice } from './gameUpc'
import { searchBoardsByCode, searchBoardsByTitle } from './boardSearch'

// « Compléter en ligne » (22/12/2026) : depuis une fiche saisie à la main (ou sans image), relancer la recherche et
// remplir ce qui manque avec le résultat choisi.
// Règle : ce qui est déjà écrit sur la fiche n'est jamais remplacé d'office. Une info absente est cochée ; une info
// différente est proposée, décochée. Note, place, étiquettes, prêt, achat, valeur, taille : jamais touchés.

/** Les fiches où le bouton est proposé : saisies à la main, ou sans aucune image. */
export function canCompleteOnline(cd: Cd): boolean {
  if (cd.personalCompilation || cd.status === 'a_verifier') return false
  return cd.status === 'manuel' || (!cd.coverPhoto && !cd.coverUrls?.length)
}

export interface ItemQuery {
  title: string
  creator: string
  platform?: Platform
  /** Chercher aussi par le code-barres de la fiche (première recherche seulement). */
  byCode: boolean
  /** Recherche en masse : pas de 2e demande à GameUPC (service gratuit), le code a déjà été cherché. */
  bulk?: boolean
}

export async function searchByCode(cd: Cd, priority: Priority = 'high'): Promise<Candidate[]> {
  const code = cd.barcode
  if (!code) return []
  const media = mediaOf(cd)
  if (media === 'livre') return isIsbn(code) ? (await identifyBook(code, priority)).candidates : []
  if (!isValidGtin(code)) return []
  if (media === 'cd') return (await identifyBarcode(code, priority)).candidates
  if (media === 'video') return (await identifyFilm(code, priority)).candidates
  if (media === 'jeu') return (await identifyGame(code, cd.platform, priority)).candidates
  if (media === 'societe') {
    // Pas sûr : le premier peut servir, son titre est comparé à celui de la fiche (missingSearch.ts).
    return (await searchBoardsByCode(code, priority)).candidates.slice(0, 1)
  }
  return []
}

export async function searchByTitle(cd: Cd, q: ItemQuery): Promise<Candidate[]> {
  const media = mediaOf(cd)
  const title = q.title.trim()
  const creator = knownCreator(q.creator) ? q.creator.trim() : undefined
  if (!title) return []
  // Jeux de société : sans le jeu « tel que tapé » que searchItems ajoute, inutile ici.
  if (media === 'societe') return searchBoardsByTitle(title, q.bulk ? undefined : cd.barcode)
  return searchItems({ title, creator, platform: q.platform, confidence: 'haute' }, media)
}

export interface ItemResults {
  /** Trouvés par le code-barres (donc la même édition) : clés des propositions. */
  exact: Set<string>
  candidates: Candidate[]
}

/** Cherche par le code-barres et par le titre en même temps ; les résultats du code-barres passent devant. */
export async function searchForItem(cd: Cd, q: ItemQuery): Promise<ItemResults> {
  // Jeux de société : le code-barres donne parfois plusieurs jeux possibles, à proposer après ceux du titre.
  const guesses: Candidate[] = []
  const byCode = async () => {
    if (mediaOf(cd) !== 'societe' || !cd.barcode || !isValidGtin(cd.barcode)) return searchByCode(cd)
    const found = await searchBoardsByCode(cd.barcode, 'high')
    if (found.sure) return found.candidates
    guesses.push(...found.candidates)
    return []
  }
  const answers = await Promise.allSettled([q.byCode ? byCode() : Promise.resolve([]), searchByTitle(cd, q)])
  const [code, title] = answers.map((a) => (a.status === 'fulfilled' ? a.value : []))
  const exact = new Set(code.map((c) => c.key))
  const candidates = [...code]
  const sameGame = (a: Candidate, b: Candidate) => a.key === b.key || (!!a.draft.bggId && a.draft.bggId === b.draft.bggId)
  for (const c of [...title, ...guesses]) if (!candidates.some((x) => sameGame(x, c))) candidates.push(c)
  // Rien trouvé alors qu'une base n'a pas répondu : c'est une panne, pas « aucun résultat ».
  const failed = answers.find((a) => a.status === 'rejected')
  if (!candidates.length && failed) throw failed.reason
  return { exact, candidates: candidates.slice(0, 20) }
}

export type RowKey =
  | 'cover'
  | 'title'
  | 'artist'
  | 'year'
  | 'label'
  | 'genres'
  | 'platform'
  | 'series'
  | 'volume'
  | 'pages'
  | 'players'
  | 'duration'
  | 'age'
  | 'barcode'

export interface CompletionRow {
  key: RowKey
  /** Valeur actuelle de la fiche (absente = info manquante). */
  before?: string
  /** Valeur trouvée. */
  after: string
  /** Cochée au départ : seulement les infos manquantes. */
  checked: boolean
  changes: Partial<Cd>
}

export interface Completion {
  rows: CompletionRow[]
  /** Identifiants et avis, ajoutés sans question : ils ne remplacent rien. */
  extra: Partial<Cd>
}

const players = (c: Pick<CdDraft, 'playersMin' | 'playersMax'>) =>
  [...new Set([c.playersMin, c.playersMax].filter((n) => n != null))].join(' – ')
const genresOf = (c: Pick<CdDraft, 'genres' | 'styles'>) => [...(c.genres ?? []), ...(c.styles ?? [])]
const same = (a: string, b: string) => a === b || (!!normalizeText(a) && normalizeText(a) === normalizeText(b))

/** Identifiants et détails sans ligne à l'écran, ajoutés seulement s'ils manquent. */
const QUIET = [
  'rawgId',
  'tmdbId',
  'actors',
  'synopsis',
  'imdbId',
  'googleBooksId',
  'bnfArk',
  'bggId',
  'scoresAt',
  'bookCollection',
  'country',
  'language',
] as const
/** Musique : un disque déjà relié à une édition garde ses identifiants (jamais un mélange de deux albums). */
const MUSIC_IDS = [
  'mbReleaseId',
  'mbReleaseGroupId',
  'mbArtistId',
  'discogsReleaseId',
  'discogsMasterId',
  'catalogNumber',
  'releaseTypes',
] as const

/** Compare la fiche au résultat choisi. `sameEdition` : trouvé par le code-barres. */
export function compareWith(cd: Cd, found: CdDraft, sameEdition = false): Completion {
  const rows: CompletionRow[] = []
  const add = (key: RowKey, before: string | undefined, after: string | undefined, changes: Partial<Cd>, checked = !before) => {
    if (!after || (before && same(before, after))) return
    rows.push({ key, before: before || undefined, after, checked, changes })
  }
  const media = mediaOf(cd)
  const extra: Partial<Cd> = {}

  const newCovers = found.coverUrls.filter((u) => !cd.coverUrls.includes(u))
  if (newCovers.length) {
    const coverUrls = [...newCovers, ...cd.coverUrls]
    if (!cd.coverPhoto) add('cover', cd.coverUrls[0], newCovers[0], { coverUrls })
    // Ma photo reste affichée ; l'image trouvée est gardée derrière (« Remettre l'image trouvée »).
    else if (!cd.coverUrls.length) extra.coverUrls = coverUrls
  }
  add('title', cd.title, found.title, { title: found.title })
  // Jeux (vidéo et de société) : « artist » et « label » sont tous deux l'éditeur, une seule ligne.
  const oneMaker = media === 'jeu' || media === 'societe'
  if (knownCreator(found.artist)) {
    add('artist', knownCreator(cd.artist) && cd.artist, found.artist, {
      artist: found.artist,
      artistSort: found.artistSort,
      ...(found.artistOriginal ? { artistOriginal: found.artistOriginal } : {}),
      ...(oneMaker && found.label ? { label: found.label } : {}),
    })
  }
  add('year', cd.year?.toString(), found.year?.toString(), { year: found.year })
  if (!oneMaker) add('label', cd.label?.trim(), found.label, { label: found.label })
  const mine = genresOf(cd)
  const theirs = genresOf(found)
  const known = new Set(mine.map(normalizeText))
  if (theirs.some((g) => !known.has(normalizeText(g)))) {
    add('genres', mine.join(', '), theirs.join(', '), { genres: found.genres, styles: found.styles })
  }
  // Console : seulement si elle manque (la recherche se fait déjà sur celle de la fiche).
  if (media === 'jeu' && !cd.platform && found.platform) {
    add('platform', undefined, found.platform, { platform: found.platform, ...gameSize(found.platform, cd.discCount) })
  }
  add('series', cd.series, found.series, { series: found.series })
  add('volume', cd.volume?.toString(), found.volume?.toString(), { volume: found.volume })
  add('pages', cd.pages?.toString(), found.pages?.toString(), { pages: found.pages })
  if (media === 'societe') {
    add('players', players(cd), players(found), { playersMin: found.playersMin, playersMax: found.playersMax })
    add('duration', cd.durationMin?.toString(), found.durationMin?.toString(), { durationMin: found.durationMin })
    add('age', cd.minAge?.toString(), found.minAge?.toString(), { minAge: found.minAge })
  }
  // Code-barres d'un résultat trouvé par le titre : c'est peut-être une autre édition, donc décoché.
  if (!cd.barcode && !cd.noBarcode) add('barcode', undefined, found.barcode, { barcode: found.barcode }, sameEdition)

  const fill = (keys: readonly (keyof CdDraft)[]) => {
    for (const k of keys) if (cd[k] == null && found[k] != null) Object.assign(extra, { [k]: found[k] })
  }
  fill(QUIET)
  if (media === 'cd' && !cd.mbReleaseId && !cd.mbReleaseGroupId && !cd.discogsReleaseId && !cd.discogsMasterId) fill(MUSIC_IDS)
  // Un texte de TMDB garde sa date, pour être rafraîchi ou effacé avant 6 mois.
  const marks = TMDB_FIELDS.filter((k) => extra[k] != null && found.fromTmdb?.[k]).map((k) => [k, found.fromTmdb![k]])
  if (marks.length) extra.fromTmdb = { ...cd.fromTmdb, ...Object.fromEntries(marks) }
  if (found.scores) extra.scores = { ...found.scores, ...cd.scores }
  return { rows, extra }
}

/** Avis et durée, cherchés juste après l'enregistrement. */
const LOOKED_UP = ['scores', 'scoresAt', 'durationMin', 'durationCheckedAt'] as const

export interface Applied {
  more: Promise<void>
  undo: () => Promise<void>
}

/**
 * Enregistre les infos cochées. `more` finit quand les avis et la durée sont cherchés ; `undo` annule : seuls les champs changés ici reviennent en arrière
 * (une note ou une place mise entre-temps est gardée).
 */
export async function applyCompletion(cd: Cd, found: CdDraft, rows: CompletionRow[], extra: Partial<Cd>): Promise<Applied> {
  const before = await db.cds.get(cd.id)
  if (!before) return { more: Promise.resolve(), undo: async () => {} }
  const changes: Partial<Cd> = JSON.parse(
    JSON.stringify({
      ...extra,
      ...Object.assign({}, ...rows.map((r) => r.changes)),
      status: 'identifie',
      confidence: 85,
      confidenceReasons: ['Choisi par toi après une recherche par titre'],
      ...(before.source === 'manuel' ? { source: found.source } : {}),
    }),
  )
  await db.cds.update(cd.id, { ...changes, updatedAt: Date.now() })
  if (mediaOf(before) === 'societe') void shareChoice(changes.barcode ?? before.barcode, found.bggId)
  // Avis et durée : en arrière-plan, comme pour un ajout.
  const more = (async () => {
    await refreshScoresOf(cd.id)
    await refreshDurationOf(cd.id)
    // « Annuler » les retire aussi : ils parlent du résultat choisi.
    const now = await db.cds.get(cd.id)
    if (now) Object.assign(changes, Object.fromEntries(LOOKED_UP.map((k) => [k, now[k]])))
  })()
  const undo = async () => {
    await more
    await putBack(cd.id, before, changes)
  }
  return { more, undo }
}
