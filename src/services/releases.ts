import { ref } from 'vue'
import type { Cd } from '../db/types'
import {
  bnfReleaseQuery,
  bnfReleases,
  dueSeries,
  filmReleases,
  filmSagaQuery,
  followedGames,
  followedSeries,
  gameReleases,
  gameSeriesOfTitlesQuery,
  ignoreKey,
  upcomingGamesQuery,
  tvmazeReleases,
  RECHECK_MS,
  type FilmRow,
  type GameTitleRow,
  type Release,
  type ReleasesState,
  type TvmazeShow,
  type UpcomingGameRow,
} from '../lib/releases'
import { ownedGames, sparqlString, titleVariants } from '../lib/gapsOnline'
import { HttpError, Throttle, throttledJson } from '../lib/throttle'
import { bnfRecords, bookDraftFromBnf, isPrintedText } from './books'
import { collectSeries } from './gaps'
import { sparql } from './gapsOnline'
import { saveSetting, settings } from './settings'

// Nouveautés de tes séries (2.2, 20/12/2026) : vérifiées toutes seules à l'ouverture de l'appli, sans clé.
// - au plus une vérification par jour, et chaque série au plus une fois par semaine ;
// - quelques séries par ouverture (la BnF demande 300 ms entre deux appels, TVmaze 20 appels / 10 s) ;
// - le résultat est gardé sur l'appareil (réglage « releases ») ; rien n'est ajouté à la collection ni aux envies
//   sans ton appui.

const TVMAZE = 'https://api.tvmaze.com'
const tvmazeThrottle = new Throttle(600)

/** Séries de livres et séries TV vérifiées par ouverture (les autres attendent la prochaine). */
export const PER_RUN = 12
/** Au plus une vérification automatique par jour. */
const RUN_EVERY_MS = 20 * 3_600_000

/** Vérification en cours (l'écran Mes manques peut l'afficher). */
export const releasesRunning = ref(false)
let running: Promise<void> | null = null

const today = (now: number) => new Date(now).toISOString().slice(0, 10)

async function tvmazeShow(name: string): Promise<TvmazeShow | null> {
  const params = new URLSearchParams({ q: name, embed: 'seasons' })
  try {
    return await throttledJson<TvmazeShow>(tvmazeThrottle, `${TVMAZE}/singlesearch/shows?${params}`)
  } catch (e) {
    // 404 : TVmaze ne connaît pas cette série.
    if (e instanceof HttpError && e.status === 404) return null
    throw e
  }
}

/** Les nouveautés d'une série de livres (BnF). */
async function bookReleases(s: ReturnType<typeof followedSeries>[number], now: number): Promise<Release[]> {
  const records = await bnfRecords(bnfReleaseQuery(s.name, new Date(now)), 50, 'normal')
  return bnfReleases(
    s,
    records.filter(isPrintedText).map((r) => bookDraftFromBnf(r)),
  )
}

/** Les jeux sortis depuis 6 mois ou annoncés, dans tes séries de jeux (au moins 2 jeux à toi). */
async function fetchGames(all: Cd[], now: number): Promise<Release[]> {
  const games = ownedGames(all)
  const titles = [...new Set(games.map((g) => g.title.trim()))]
  const rows: GameTitleRow[] = []
  for (let i = 0; i < titles.length; i += 40) {
    const values = titles
      .slice(i, i + 40)
      .flatMap(titleVariants)
      .flatMap((t) => [`${sparqlString(t)}@en`, `${sparqlString(t)}@fr`])
      .join(' ')
    rows.push(...(await sparql<GameTitleRow>(gameSeriesOfTitlesQuery(values))))
  }
  const series = followedGames(rows, settings.language)
  if (!series.length) return []
  const found: Release[] = []
  for (let i = 0; i < series.length; i += 20) {
    const part = series.slice(i, i + 20)
    const upcoming = await sparql<UpcomingGameRow>(
      upcomingGamesQuery(
        part.map((s) => s.id),
        today(now - 180 * 86_400_000),
      ),
    )
    found.push(...gameReleases(part, upcoming, titles, settings.language))
  }
  return found
}

/** Les films de tes sagas sortis depuis un an ou annoncés. */
async function fetchFilms(list: ReturnType<typeof followedSeries>, now: number): Promise<Release[]> {
  if (!list.length) return []
  const since = today(now - 365 * 86_400_000)
  const found: Release[] = []
  for (let i = 0; i < list.length; i += 15) {
    const part = list.slice(i, i + 15)
    found.push(
      ...filmReleases(
        part,
        await sparql<FilmRow>(
          filmSagaQuery(
            part.map((s) => s.name),
            since,
          ),
        ),
        settings.language,
      ),
    )
  }
  return found
}

/**
 * Vérifie les nouveautés et garde le résultat. `force` : sans attendre le délai d'un jour (écran Mes manques).
 * `only` : seulement ces séries (livres, séries TV), après des ajouts ; la vérification du jour reste à faire.
 * Une série en échec garde son ancien résultat et sera redemandée la prochaine fois. Renvoie sans rien faire hors ligne.
 */
export function checkReleases(all: Cd[], now = Date.now(), force = false, only?: Set<string>): Promise<void> {
  if (running) return running
  if (typeof navigator !== 'undefined' && !navigator.onLine) return Promise.resolve()
  const state = settings.releases
  if (!force && now - (state.checked['*'] ?? 0) < RUN_EVERY_MS) return Promise.resolve()
  releasesRunning.value = true
  running = doCheck(all, now, only).finally(() => {
    running = null
    releasesRunning.value = false
  })
  return running
}

async function doCheck(all: Cd[], now: number, only?: Set<string>): Promise<void> {
  const skip = new Set(settings.releasesIgnored)
  const followed = followedSeries(collectSeries(all, {}, {})).filter((s) => !skip.has(ignoreKey.series(s.key)))
  const keys = new Set(followed.map((s) => s.key))
  const checked: Record<string, number> = { ...settings.releases.checked }
  // On repart toujours du dernier résultat enregistré ; une série que tu ne suis plus (vendue…) disparaît.
  let found: Release[] = settings.releases.found.filter((r) => r.media === 'jeu' || keys.has(r.series))
  const save = async () => {
    const next: ReleasesState = { checked, found }
    await saveSetting('releases', JSON.parse(JSON.stringify(next)))
  }
  const replace = (key: string, fresh: Release[]) => {
    found = [...found.filter((r) => r.series !== key), ...fresh]
    checked[key] = now
  }

  // 1. Livres (BnF) et séries TV (TVmaze) : une demande par série, quelques-unes par ouverture.
  const oneByOne = dueSeries(
    followed.filter((s) => s.source !== 'wikidata' && (!only || only.has(s.key))),
    checked,
    now,
    PER_RUN,
  )
  for (const s of oneByOne) {
    try {
      replace(
        s.key,
        s.source === 'bnf' ? await bookReleases(s, now) : tvmazeReleases(s, await tvmazeShow(s.name), today(now - 365 * 86_400_000)),
      )
      await save()
    } catch {
      // Service en panne ou pas de réseau : on réessaiera à la prochaine ouverture.
      if (typeof navigator !== 'undefined' && !navigator.onLine) break
    }
  }

  if (only) return

  // 2. Sagas de films et jeux (Wikidata) : toutes d'un coup, une fois par semaine.
  if (!(now - (checked['wikidata'] ?? 0) < RECHECK_MS)) {
    try {
      const films = followed.filter((s) => s.source === 'wikidata')
      const filmFound = await fetchFilms(films, now)
      const gameFound = await fetchGames(all, now)
      found = [...found.filter((r) => r.source !== 'wikidata'), ...filmFound, ...gameFound]
      for (const s of films) checked[s.key] = now
      checked['wikidata'] = now
    } catch {
      // Ancien résultat gardé.
    }
  }
  checked['*'] = now
  await save()
}

/** ✕ : cette nouveauté ne revient plus. */
export async function dismissRelease(r: Release): Promise<void> {
  const id = ignoreKey.release(r.id)
  if (!settings.releasesIgnored.includes(id)) await saveSetting('releasesIgnored', [...settings.releasesIgnored, id])
}

/** « Ne plus suivre » : ni manques ni nouveautés de cette série (ou de cet artiste). */
export async function unfollowSeries(seriesKey: string): Promise<void> {
  const id = ignoreKey.series(seriesKey)
  if (!settings.releasesIgnored.includes(id)) await saveSetting('releasesIgnored', [...settings.releasesIgnored, id])
}

/** Reprend le suivi d'une série ou d'un artiste. */
export async function followAgain(seriesKey: string): Promise<void> {
  const id = ignoreKey.series(seriesKey)
  await saveSetting(
    'releasesIgnored',
    settings.releasesIgnored.filter((x) => x !== id),
  )
}

/** Vérification automatique, quelques secondes après l'ouverture (pour ne pas ralentir le démarrage). */
export function startReleaseChecks(loadAll: () => Promise<Cd[]>, delayMs = 20_000): void {
  setTimeout(() => {
    void loadAll()
      .then((all) => checkReleases(all))
      .catch(() => {})
  }, delayMs)
}
