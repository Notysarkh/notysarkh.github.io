import { reactive } from 'vue'
import { t } from '../i18n'
import type { MediaKind } from '../lib/media'
import { Stopped, withRetry } from '../lib/retry'
import { keepScreenOn } from '../lib/wakeLock'
import type { Cd } from '../db/types'
import {
  albumsOfArtist,
  artistsToCheck,
  gameSeriesQuery,
  ownedGames,
  pickSeries,
  readMembers,
  readTotals,
  seriesMembersQuery,
  studioAlbums,
  totalsQuery,
  type GameSeriesRow,
  type GapsOnline,
  type MembersRow,
  type OnlineList,
  type TotalsRow,
} from '../lib/gapsOnline'
import { normalizeText } from '../lib/text'
import { Throttle, throttledJson } from '../lib/throttle'
import { collectSeries } from './gaps'
import * as mb from './musicbrainz'
import { checkReleases } from './releases'
import { saveSetting, settings } from './settings'

// Mes manques : la recherche en ligne (bouton « Chercher en ligne »). Sans clé : Wikidata et MusicBrainz.
// Le résultat est gardé sur le téléphone (réglage « gapsOnline ») ; rien n'est ajouté aux fiches.

const SPARQL = 'https://query.wikidata.org/sparql'
// Requêtes parfois longues à froid (jusqu'à ~15 s mesurées le 19/12/2026) : on attend jusqu'à 30 s.
const throttle = new Throttle(400, { timeoutMs: 30_000 })

export async function sparql<T>(query: string): Promise<T[]> {
  const params = new URLSearchParams({ query, format: 'json' })
  const data = await throttledJson<{ results?: { bindings?: T[] } }>(throttle, `${SPARQL}?${params}`, {}, 'normal', 1)
  return data.results?.bindings ?? []
}

const chunks = <T>(list: T[], size: number) =>
  Array.from({ length: Math.ceil(list.length / size) }, (_, i) => list.slice(i * size, i * size + size))

/** 1. Nombre total de tomes des séries de livres et BD (pas les mangas). */
function bookSeries(all: Cd[]) {
  return collectSeries(all, {}, {}).filter((s) => s.media === 'livre' && !s.items.some((c) => c.bookKind === 'manga'))
}
const TOTALS_CHUNK = 15
const TITLES_CHUNK = 40
const SERIES_CHUNK = 5
const gameTitles = (all: Cd[]) => [...new Set(ownedGames(all).map((g) => g.title.trim()))]

async function fetchTotals(all: Cd[], ask: Ask): Promise<Record<string, number>> {
  const series = bookSeries(all)
  const out: Record<string, number> = {}
  for (const part of chunks(series, TOTALS_CHUNK)) {
    const found = readTotals(await ask(() => sparql<TotalsRow>(totalsQuery(part.map((s) => s.name)))))
    for (const s of part) {
      const total = found.get(normalizeText(s.name))
      // Utile seulement s'il va au-delà de ce que tu as (sinon Wikidata est en retard).
      if (total && total > s.owned[s.owned.length - 1]) out[s.key] = total
    }
  }
  return out
}

/** 2. Les séries de tes jeux vidéo, et tous leurs jeux. */
async function fetchGameSeries(all: Cd[], ask: Ask, onSeries: (count: number) => void): Promise<OnlineList[]> {
  const games = ownedGames(all)
  const seriesIds = new Set<string>()
  for (const part of chunks(gameTitles(all), TITLES_CHUNK)) {
    for (const r of await ask(() => sparql<GameSeriesRow>(gameSeriesQuery(part)))) seriesIds.add(r.s.value.split('/').pop()!)
  }
  // Le nombre de séries n'est connu qu'ici : la barre de progression s'allonge d'autant.
  onSeries(Math.ceil(seriesIds.size / SERIES_CHUNK))
  const lists: OnlineList[] = []
  for (const part of chunks([...seriesIds], SERIES_CHUNK))
    lists.push(...readMembers(await ask(() => sparql<MembersRow>(seriesMembersQuery(part))), settings.language))
  return pickSeries(lists, games)
}

/** Musique : après ce nombre d'artistes en échec à la suite, on arrête (service en panne). */
export const MAX_FAILURES_IN_A_ROW = 3

/** Un artiste déjà vérifié il y a moins de 30 jours n'est pas redemandé (sa discographie bouge peu). */
export const ARTIST_RECHECK_MS = 30 * 86_400_000

/** Une demande Wikidata, avec ses nouveaux essais ; compte une étape de la barre de progression. */
type Ask = <T>(task: () => Promise<T>) => Promise<T>

/** Univers que « Chercher en ligne » peut mettre à jour (« any » : tous). */
export type GapsScope = MediaKind | 'any'

export interface Lane {
  done: number
  total: number
}

/**
 * « Chercher en ligne » de Mes manques, en tâche de fond (21/12/2026, comme « Infos manquantes ») :
 * le travail tourne ici, hors de l'écran ; il continue si tu changes d'écran, garde l'écran allumé, et reprend
 * tout seul à la prochaine ouverture si l'appli a été fermée en route.
 * - Wikidata (totaux des BD, séries de jeux) et MusicBrainz (musique) en même temps : deux services distincts ;
 * - musique : une demande par artiste (1 par seconde, règle MusicBrainz), seulement pour les artistes pas vérifiés
 *   depuis 30 jours ; chaque artiste trouvé s'affiche aussitôt ;
 * - connexion perdue : nouvel essai après 3 s, 10 s puis 30 s ; hors connexion, on attend le retour du réseau.
 * Un artiste encore en échec est sauté (3 de suite : on arrête). Une partie qui échoue garde son ancien résultat.
 */
export const gapsJob = reactive({
  running: false,
  scope: 'any' as GapsScope,
  /** BD et jeux (Wikidata) : étapes faites / prévues ; null si pas concerné ou fini. */
  wikidata: null as Lane | null,
  /** Musique (MusicBrainz) : artistes vérifiés / à vérifier. */
  music: null as Lane | null,
  /** Nouveautés de tes séries en cours de vérification. */
  releases: false,
  /** Hors connexion : le travail attend le retour du réseau. */
  waiting: false,
  resumed: false,
  /** Premier message d'erreur (affiché à la fin). */
  error: '',
  result: '',
})

const KEY = 'mediamwa-manques-en-cours'
interface Saved {
  scope: GapsScope
  startedAt: number
}
function remember(s: Saved | null) {
  try {
    if (s) localStorage.setItem(KEY, JSON.stringify(s))
    else localStorage.removeItem(KEY)
  } catch {
    // Stockage indisponible : pas de reprise automatique, rien de grave.
  }
}
function remembered(): Saved | null {
  try {
    const raw = localStorage.getItem(KEY)
    return raw ? (JSON.parse(raw) as Saved) : null
  } catch {
    return null
  }
}

let stop = false
let wakeWaiters: (() => void)[] = []
/** Attend le retour du réseau (ou l'appui sur « Arrêter »). */
function waitOnline(): Promise<boolean> {
  if (typeof window === 'undefined') return Promise.resolve(!stop)
  gapsJob.waiting = true
  return new Promise<boolean>((resolve) => {
    const done = () => {
      window.removeEventListener('online', done)
      wakeWaiters = wakeWaiters.filter((w) => w !== done)
      gapsJob.waiting = false
      resolve(!stop)
    }
    window.addEventListener('online', done)
    wakeWaiters.push(done)
  })
}

let running: Promise<string | undefined> | null = null

export interface RefreshOptions {
  scope?: GapsScope
  now?: number
  /** Attentes entre deux essais (les tests les raccourcissent). */
  delays?: number[]
  /** Reprise d'une recherche interrompue (commencée à cette date). */
  resume?: Saved
}

/** Lance la recherche (une seule à la fois : un 2e appui renvoie celle en cours). Renvoie le premier message d'erreur. */
export function refreshOnlineGaps(all: Cd[], options: RefreshOptions = {}): Promise<string | undefined> {
  if (running) return running
  const scope = options.scope ?? 'any'
  const now = options.now ?? Date.now()
  stop = false
  remember({ scope, startedAt: options.resume?.startedAt ?? now })
  Object.assign(gapsJob, {
    running: true,
    scope,
    wikidata: null,
    music: null,
    releases: false,
    waiting: false,
    resumed: !!options.resume,
    error: '',
    result: '',
  })
  const release = keepScreenOn()
  running = doRefresh(all, scope, now, options.delays)
    .then((error) => {
      gapsJob.error = error ?? ''
      gapsJob.result = stop ? t('Arrêté. Le reste sera fait la prochaine fois.') : error ? '' : t('Recherche en ligne terminée.')
      return error
    })
    .finally(() => {
      release()
      // Arrêté ou fini : pas de reprise automatique. (Appli fermée en route : on n'arrive pas ici, la reprise reste prévue.)
      remember(null)
      running = null
      Object.assign(gapsJob, { running: false, wikidata: null, music: null, releases: false, waiting: false })
    })
  return running
}

export function stopOnlineGaps(): void {
  stop = true
  for (const w of [...wakeWaiters]) w()
}

/** À l'ouverture de l'appli : reprend « Chercher en ligne » s'il a été interrompu (appli fermée, tuée par Android). */
export function resumeOnlineGapsIfInterrupted(load: () => Promise<Cd[]>, delayMs = 5000): void {
  const s = remembered()
  if (!s) return
  // Abandon au-delà d'une semaine : ce n'est plus une interruption, c'est un oubli.
  if (Date.now() - s.startedAt > 7 * 24 * 3600_000) return remember(null)
  const go = () => {
    if (navigator.onLine) void load().then((all) => refreshOnlineGaps(all, { scope: s.scope, resume: s }))
    else window.addEventListener('online', go, { once: true })
  }
  setTimeout(go, delayMs)
}

const inScope = (scope: GapsScope, m: MediaKind) => scope === 'any' || scope === m

async function doRefresh(all: Cd[], scope: GapsScope, now: number, delays?: number[]): Promise<string | undefined> {
  let error: string | undefined
  const fail = (e: unknown) => {
    if (e instanceof Stopped) return
    error ??= e instanceof Error ? e.message : String(e)
  }
  const retry = { delays, shouldStop: () => stop, waitOnline }
  const save = (patch: Partial<GapsOnline>) =>
    saveSetting('gapsOnline', JSON.parse(JSON.stringify({ ...settings.gapsOnline, ...patch, at: now })))

  const doBooks = inScope(scope, 'livre')
  const doGames = inScope(scope, 'jeu')
  const wikidata = (async () => {
    if (!doBooks && !doGames) return
    const total =
      (doBooks ? Math.ceil(bookSeries(all).length / TOTALS_CHUNK) : 0) + (doGames ? Math.ceil(gameTitles(all).length / TITLES_CHUNK) : 0)
    // Rien à demander (ni série de BD, ni jeu) : pas de barre.
    if (!total) return
    gapsJob.wikidata = { done: 0, total }
    // L'objet réactif (et non l'objet d'origine), pour que la barre bouge à chaque étape.
    const lane = gapsJob.wikidata
    const ask: Ask = async (task) => {
      const r = await withRetry(task, retry)
      lane.done++
      return r
    }
    if (doBooks) {
      const totals = await fetchTotals(all, ask).catch((e) => (fail(e), settings.gapsOnline.totals))
      await save({ totals })
    }
    if (doGames && !stop) {
      const games = await fetchGameSeries(all, ask, (n) => (lane.total += n)).catch((e) => (fail(e), undefined))
      if (games) await save({ lists: [...games, ...settings.gapsOnline.lists.filter((l) => l.media === 'cd')] })
    }
    lane.done = lane.total
  })()

  const music = (async () => {
    if (!inScope(scope, 'cd')) return
    const artists = artistsToCheck(all)
    const checked = { ...(settings.gapsOnline.checked ?? {}) }
    const due = artists.filter((a) => !(now - (checked[normalizeText(a.name)] ?? 0) < ARTIST_RECHECK_MS))
    if (!due.length) return
    gapsJob.music = { done: 0, total: due.length }
    const lane = gapsJob.music
    let failures = 0
    for (const [i, a] of due.entries()) {
      if (stop) break
      lane.done = i
      let found: OnlineList | undefined
      try {
        const { artistId, albums } = albumsOfArtist(await withRetry(() => mb.searchArtistAlbums(a.name), retry), a.name)
        const entries = studioAlbums(albums)
        if (artistId && entries.length >= 2) found = { key: `cd:${artistId}`, media: 'cd', name: a.name, entries }
        failures = 0
      } catch (e) {
        if (e instanceof Stopped) break
        // Un artiste encore en échec après les nouveaux essais est sauté et redemandé la prochaine fois.
        // Plusieurs échecs de suite : le service est en panne, on s'arrête là.
        fail(e)
        if (++failures >= MAX_FAILURES_IN_A_ROW) break
        continue
      }
      checked[normalizeText(a.name)] = now
      const others = settings.gapsOnline.lists.filter((l) => !(l.media === 'cd' && normalizeText(l.name) === normalizeText(a.name)))
      await save({ lists: found ? [...others, found] : others, checked })
    }
    if (!stop) lane.done = due.length
  })()

  // Nouveautés de tes séries (tomes, saisons, jeux, films) : revérifiées aussi, sauf pour la seule musique.
  const releases = (async () => {
    if (scope === 'cd') return
    gapsJob.releases = true
    await checkReleases(all, now, true).catch(() => {})
    gapsJob.releases = false
  })()

  await Promise.all([wikidata, music, releases])
  return error
}

/** ✕ « ne m'intéresse pas » : le titre ne revient plus dans les manques. */
export async function ignoreOnlineEntry(listKey: string, entryId: string): Promise<void> {
  const id = `${listKey}/${entryId}`
  if (!settings.gapsIgnored.includes(id)) await saveSetting('gapsIgnored', [...settings.gapsIgnored, id])
}
