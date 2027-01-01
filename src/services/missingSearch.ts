import type { Candidate, Cd } from '../db/types'
import { db } from '../db/database'
import { mediaOf, type MediaKind } from '../lib/media'
import { normalizeText, similarity } from '../lib/text'
import { compareWith, searchByCode, searchByTitle, type RowKey } from './completeItem'
import { firstLoading, imageLoads, knownCreator, sureMatches, type Loader } from './covers'
import { hasDiscogsToken } from './discogs'
import { findFilmYear, needsFilmYear } from './films'
import { enrichCandidate } from './identify'
import { key } from './photoItems'
import { hasRawgKey } from './rawg'
import { hasTmdbKey } from './tmdb'
import { searchWikidataGames } from './wikidata'

// « À remplir » > « Tout compléter » (22/12/2026) : pour chaque fiche à qui il manque une image, un genre, une
// année, un auteur ou éditeur (livres : les pages ; jeux de société : les joueurs), une recherche en ligne dans la base
// de son univers. Personne ne choisit le résultat ici, donc :
// - on ne remplit que les cases VIDES, jamais une info déjà écrite ;
// - seulement si le résultat est sûr : même code-barres, ou même titre (et même auteur / artiste, même tome) ;
// - ce qui dépend de l'édition (éditeur, pages, code-barres) n'est repris que d'un résultat au même code-barres.

/** Ce qui manque et que cette recherche peut trouver. */
function wantedInfo(cd: Cd): RowKey[] {
  const media = mediaOf(cd)
  const out: RowKey[] = []
  if (!cd.coverPhoto && !cd.coverUrls?.length) out.push('cover')
  if (!cd.genres?.length && !cd.styles?.length) out.push('genres')
  if (!cd.year || needsFilmYear(cd)) out.push('year')
  if (!cd.isCompilation && !knownCreator(cd.artist)) out.push('artist')
  if (media === 'livre' && !cd.pages && cd.barcode) out.push('pages')
  if (media === 'societe' && !cd.playersMin) out.push('players')
  return out
}

/** La clé facultative qui améliore la recherche est-elle là ? (ajoutée plus tard : la fiche est cherchée à nouveau) */
function keyFor(media: MediaKind): boolean {
  if (media === 'jeu') return hasRawgKey()
  if (media === 'video') return hasTmdbKey()
  return media === 'cd' && hasDiscogsToken()
}

export function needsInfo(cd: Cd, all = false): boolean {
  // Coffrets et compilations perso : un titre ne suffit pas. Fiche « à vérifier » : son titre est peut-être faux.
  if (cd.boxSet || cd.personalCompilation || cd.status === 'a_verifier') return false
  if (!wantedInfo(cd).length) return false
  return all || !cd.infoSearched || (needsFilmYear(cd) && !cd.infoSearched.filmYear) || (keyFor(mediaOf(cd)) && !cd.infoSearched.key)
}

/** Même code-barres : le titre doit quand même se ressembler (un chiffre mal tapé donne un autre objet). */
export function sameCodeMatches(cands: Candidate[], cd: Cd): Candidate[] {
  const mine = key(cd.title)
  return cands.filter((c) => {
    const theirs = key(c.draft.title)
    return similarity(theirs, mine) >= 0.5 || (!!mine && !!theirs && (theirs.includes(mine) || mine.includes(theirs)))
  })
}

/** Résultats d'une recherche par titre qui sont sûrement cet objet (rien si deux œuvres portent ce titre). */
export function sureTitleMatches(cands: Candidate[], cd: Cd): Candidate[] {
  const media = mediaOf(cd)
  let sure = sureMatches(cands, cd)
  // Un autre tome de la même série n'est pas le même livre.
  if (media === 'livre') sure = sure.filter((c) => c.draft.volume === cd.volume)
  if (media === 'video') sure = sure.filter((c) => c.draft.volume == null || cd.volume == null || c.draft.volume === cd.volume)
  if (media === 'cd' || media === 'livre') return sure
  // Films et jeux : le titre seul ne suffit pas quand il existe un remake (« Dune » 1984 et 2021).
  const mine = knownCreator(cd.artist)
  const agrees = (c: Candidate) => {
    const theirs = knownCreator(c.draft.artist)
    return !!mine && !!theirs && similarity(theirs, mine) >= 0.6
  }
  if (media === 'video' && mine) sure = sure.filter((c) => !knownCreator(c.draft.artist) || agrees(c))
  // (la BnF donne l'année de l'édition, pas celle de l'œuvre : elle ne départage pas)
  const years = sure.filter((c) => c.draft.year && !c.key.startsWith('bnf:')).map((c) => c.draft.year!)
  if (years.length && Math.max(...years) - Math.min(...years) > 1) {
    const byCreator = sure.filter(agrees)
    if (byCreator.length) return byCreator
    return sure.filter((c) => cd.year && c.draft.year && !c.key.startsWith('bnf:') && Math.abs(c.draft.year - cd.year) <= 1)
  }
  return sure
}

/** Infos reprises d'un résultat trouvé par le titre (l'édition peut être différente). */
const BY_TITLE: RowKey[] = ['cover', 'artist', 'year', 'genres', 'platform', 'series', 'players', 'duration', 'age']

/** Ce qu'un résultat apporte aux cases vides de la fiche. */
function gapsFilledBy(cd: Cd, c: Candidate, sameEdition: boolean): Partial<Cd> {
  const media = mediaOf(cd)
  const { rows, extra } = compareWith(cd, c.draft, sameEdition)
  const shelved = !!cd.location || !!cd.shelvedAt
  const changes: Partial<Cd> = { ...extra }
  if (!sameEdition) delete changes.catalogNumber
  for (const r of rows) {
    if (r.before || (!sameEdition && !BY_TITLE.includes(r.key))) continue
    // Déjà rangé : la série et la console décident de sa place, on ne le déplace pas dans son dos.
    if (shelved && (r.key === 'series' || r.key === 'volume' || r.key === 'platform')) continue
    // Film trouvé par le titre à la BnF : année du DVD ; saison d'une série : année de la première saison.
    if (r.key === 'year' && media === 'video' && !sameEdition && (c.key.startsWith('bnf:') || cd.volume)) continue
    if (r.key === 'cover') continue // vérifiée à part : l'image doit vraiment se charger
    Object.assign(changes, r.changes)
  }
  return changes
}

export interface InfoSearch {
  /** Champs à écrire (vide : rien de sûr). */
  changes: Partial<Cd>
  /** Dates de recherche à effacer, pour que l'avis ou la durée soient cherchés à nouveau. */
  recheck: ('scoresAt' | 'durationCheckedAt')[]
  /** Une base n'a pas répondu : à refaire la prochaine fois. */
  failed: boolean
}

/**
 * Cherche ce qui manque à une fiche : par le code-barres, puis par le titre (jeux : aussi Wikidata).
 * `byCode` : résultats du code-barres déjà cherchés et acceptés (code ajouté à la main).
 */
export async function findInfo(cd: Cd, loads: Loader = imageLoads, byCode?: Candidate[]): Promise<InfoSearch> {
  const media = mediaOf(cd)
  // Année du DVD prise pour celle du film : la case compte comme vide, l'année du DVD reste dans `releaseYear`.
  const start: Cd = needsFilmYear(cd) ? { ...cd, year: undefined } : cd
  const work: Cd = { ...start }
  const changes: Partial<Cd> = {}
  const recheck: InfoSearch['recheck'] = []
  let failed = false
  const titled = !/^(Code|ISBN) /.test(cd.title)
  const steps: { sameEdition: boolean; find: () => Promise<Candidate[]> }[] = [
    { sameEdition: true, find: async () => byCode ?? sameCodeMatches(await searchByCode(cd, 'normal'), cd) },
    ...(titled
      ? [
          {
            sameEdition: false,
            find: async () =>
              sureTitleMatches(
                await searchByTitle(cd, { title: cd.title, creator: cd.artist, platform: cd.platform, byCode: false, bulk: true }),
                start,
              ),
          },
        ]
      : []),
    // RAWG ne donne pas l'éditeur : Wikidata le connaît souvent.
    ...(titled && media === 'jeu' && hasRawgKey()
      ? [{ sameEdition: false, find: async () => sureTitleMatches(await searchWikidataGames(cd.title, cd.platform, 'normal'), cd) }]
      : []),
  ]
  for (const step of steps) {
    if (!wantedInfo(work).length) break
    const found = await step.find().catch(() => {
      failed = true
      return [] as Candidate[]
    })
    for (const c of found.slice(0, 3)) {
      if (!wantedInfo(work).length) break
      const full = c.enriched ? c : await enrichCandidate(c).catch(() => c)
      const add = gapsFilledBy(work, full, step.sameEdition)
      if (wantedInfo(work).includes('cover')) {
        const good = await firstLoading(full.draft.coverUrls, loads)
        if (good) add.coverUrls = [good]
      }
      Object.assign(work, add)
      Object.assign(changes, add)
    }
  }
  // Toujours pas d'année pour ce film : une dernière question à Wikidata, qui dit aussi s'il est en panne.
  if (titled && needsFilmYear(work)) {
    const year = await findFilmYear(work).catch(() => void (failed = true))
    if (year) changes.year = year
  }
  // Avis et durée cherchés avec la mauvaise année : à refaire avec la bonne.
  if (cd.year && changes.year && changes.year !== cd.year && !cd.imdbId) {
    if (!cd.scores && !changes.scores) recheck.push('scoresAt')
    if (!cd.durationMin && !changes.durationMin) recheck.push('durationCheckedAt')
  }
  return { recheck, changes: JSON.parse(JSON.stringify(changes)) as Partial<Cd>, failed }
}

/** Écrit les infos trouvées, sans toucher à ce qui a été rempli ou modifié pendant la recherche. */
async function saveInfo(cd: Cd, { changes, recheck, failed }: InfoSearch): Promise<{ found: boolean; written: Partial<Cd> }> {
  const now = await db.cds.get(cd.id)
  if (!now) return { found: false, written: {} }
  const same = (k: string) => JSON.stringify(now[k as keyof Cd]) === JSON.stringify(cd[k as keyof Cd])
  // Titre ou code corrigé entre-temps : ces réponses parlent d'un autre objet.
  if (!same('title') || !same('barcode')) return { found: false, written: {} }
  const kept = Object.fromEntries(Object.entries(changes).filter(([k]) => same(k))) as Partial<Cd>
  const before = wantedInfo(now).length
  const found = wantedInfo({ ...now, ...kept }).length < before
  await db.cds.update(cd.id, {
    ...(kept.year ? Object.fromEntries(recheck.map((k) => [k, undefined])) : {}),
    ...kept,
    ...(Object.keys(kept).length ? { updatedAt: Date.now() } : {}),
    ...(failed
      ? {}
      : { infoSearched: { at: Date.now(), key: keyFor(mediaOf(cd)), ...(mediaOf(cd) === 'video' ? { filmYear: true as const } : {}) } }),
  })
  return { found, written: kept }
}

/** Remplit les cases vides d'une seule fiche, après l'ajout de son code-barres. Rend ce qui a été écrit. */
export async function fillInfo(id: string, byCode?: Candidate[], loads?: Loader): Promise<Partial<Cd>> {
  const cd = await db.cds.get(id)
  if (!cd || !needsInfo(cd, true)) return {}
  return (await saveInfo(cd, await findInfo(cd, loads, byCode))).written
}

export interface InfoProgress {
  done: number
  total: number
  found: number
}

/** Passe toutes les fiches incomplètes (d'un univers : `media`) ; `since` : reprise d'un « tout remettre à jour » interrompu. */
export async function refreshInfo(
  onProgress: (p: InfoProgress) => void,
  options: { all?: boolean; shouldStop?: () => boolean; since?: number; media?: MediaKind; loads?: Loader } = {},
): Promise<InfoProgress> {
  const items = (await db.cds.toArray()).filter(
    (c) =>
      (!options.media || mediaOf(c) === options.media) &&
      needsInfo(c, options.all) &&
      !(options.since && (c.infoSearched?.at ?? 0) >= options.since),
  )
  const p: InfoProgress = { done: 0, total: items.length, found: 0 }
  onProgress({ ...p })
  for (const cd of items) {
    // Hors connexion : on s'arrête là, sans noter les fiches comme cherchées.
    if (options.shouldStop?.() || (typeof navigator !== 'undefined' && navigator.onLine === false)) break
    if ((await saveInfo(cd, await findInfo(cd, options.loads)).catch(() => undefined))?.found) p.found++
    p.done++
    onProgress({ ...p })
  }
  return p
}

/** Titre, auteur, code ou console corrigés : la recherche automatique mérite un nouvel essai. */
export function searchTermsChanged(a: Cd, b: Cd): boolean {
  return (
    normalizeText(a.title) !== normalizeText(b.title) ||
    normalizeText(a.artist) !== normalizeText(b.artist) ||
    a.barcode !== b.barcode ||
    a.platform !== b.platform
  )
}
