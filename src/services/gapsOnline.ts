import { ref } from 'vue'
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
import { saveSetting, settings } from './settings'

// À compléter : la recherche en ligne (bouton « Chercher en ligne »). Sans clé : Wikidata et MusicBrainz.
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

export interface OnlineProgress {
  /** Wikidata (BD et jeux) encore en cours. */
  wikidata: boolean
  /** Musique : artistes vérifiés / à vérifier. */
  done: number
  total: number
}

/** 1. Nombre total de tomes des séries de livres et BD (pas les mangas). */
async function fetchTotals(all: Cd[]): Promise<Record<string, number>> {
  const series = collectSeries(all, {}, {}).filter((s) => s.media === 'livre' && !s.items.some((c) => c.bookKind === 'manga'))
  const out: Record<string, number> = {}
  for (const part of chunks(series, 15)) {
    const found = readTotals(await sparql<TotalsRow>(totalsQuery(part.map((s) => s.name))))
    for (const s of part) {
      const total = found.get(normalizeText(s.name))
      // Utile seulement s'il va au-delà de ce que tu as (sinon Wikidata est en retard).
      if (total && total > s.owned[s.owned.length - 1]) out[s.key] = total
    }
  }
  return out
}

/** 2. Les séries de tes jeux vidéo, et tous leurs jeux. */
async function fetchGameSeries(all: Cd[]): Promise<OnlineList[]> {
  const games = ownedGames(all)
  const seriesIds = new Set<string>()
  for (const part of chunks([...new Set(games.map((g) => g.title.trim()))], 40)) {
    for (const r of await sparql<GameSeriesRow>(gameSeriesQuery(part))) seriesIds.add(r.s.value.split('/').pop()!)
  }
  const lists: OnlineList[] = []
  for (const part of chunks([...seriesIds], 5))
    lists.push(...readMembers(await sparql<MembersRow>(seriesMembersQuery(part)), settings.language))
  return pickSeries(lists, games)
}

/** Musique : après ce nombre d'artistes en échec à la suite, on arrête (service en panne). */
export const MAX_FAILURES_IN_A_ROW = 3

/** Un artiste déjà vérifié il y a moins de 30 jours n'est pas redemandé (sa discographie bouge peu). */
export const ARTIST_RECHECK_MS = 30 * 86_400_000

/**
 * Cherche tout en ligne et garde le résultat (2.1, lot F ; accéléré le 19/12/2026) :
 * - Wikidata (totaux puis jeux) et MusicBrainz (musique) en même temps : ce sont deux services distincts ;
 * - musique : une demande par artiste (1 par seconde, règle MusicBrainz), seulement pour les artistes pas vérifiés
 *   depuis 30 jours ; chaque artiste trouvé s'affiche aussitôt.
 * Un artiste en échec est sauté (3 échecs de suite : on arrête). Une partie qui échoue garde son ancien résultat ; le premier message d'erreur est renvoyé pour être affiché.
 */
/** Recherche en cours (partagée par l'écran : en revenant sur À compléter, le bouton montre où elle en est). */
export const onlineProgress = ref<OnlineProgress>()
let running: Promise<string | undefined> | null = null

export function refreshOnlineGaps(
  all: Cd[],
  onProgress: (p: OnlineProgress) => void = () => {},
  now = Date.now(),
): Promise<string | undefined> {
  // Une seule recherche à la fois : en quittant l'écran puis en y revenant, un 2e appui ne lance pas
  // une 2e recherche qui doublerait les demandes à MusicBrainz (1 par seconde) et ralentirait tout.
  if (running) return running
  onlineProgress.value = { wikidata: true, done: 0, total: 0 }
  running = doRefresh(
    all,
    (p) => {
      onlineProgress.value = p
      onProgress(p)
    },
    now,
  ).finally(() => {
    running = null
    onlineProgress.value = undefined
  })
  return running
}

async function doRefresh(all: Cd[], onProgress: (p: OnlineProgress) => void, now: number): Promise<string | undefined> {
  let error: string | undefined
  const fail = (e: unknown) => {
    error ??= e instanceof Error ? e.message : String(e)
  }
  // Toujours repartir du résultat le plus récent (les deux moitiés enregistrent chacune leur part).
  const state: OnlineProgress = { wikidata: true, done: 0, total: 0 }
  const report = (patch: Partial<OnlineProgress>) => onProgress(Object.assign(state, patch) && { ...state })
  const save = (patch: Partial<GapsOnline>) =>
    saveSetting('gapsOnline', JSON.parse(JSON.stringify({ ...settings.gapsOnline, ...patch, at: now })))

  const wikidata = (async () => {
    const totals = await fetchTotals(all).catch((e) => (fail(e), settings.gapsOnline.totals))
    await save({ totals })
    const games = await fetchGameSeries(all).catch((e) => (fail(e), undefined))
    if (games) await save({ lists: [...games, ...settings.gapsOnline.lists.filter((l) => l.media === 'cd')] })
    report({ wikidata: false })
  })()

  const music = (async () => {
    const artists = artistsToCheck(all)
    const checked = { ...(settings.gapsOnline.checked ?? {}) }
    const due = artists.filter((a) => !(now - (checked[normalizeText(a.name)] ?? 0) < ARTIST_RECHECK_MS))
    let failures = 0
    for (const [i, a] of due.entries()) {
      report({ done: i, total: due.length })
      let found: OnlineList | undefined
      try {
        const { artistId, albums } = albumsOfArtist(await mb.searchArtistAlbums(a.name), a.name)
        const entries = studioAlbums(albums)
        if (artistId && entries.length >= 2) found = { key: `cd:${artistId}`, media: 'cd', name: a.name, entries }
        failures = 0
      } catch (e) {
        // Un artiste qui échoue (même après les nouveaux essais) est sauté et redemandé la prochaine fois.
        // Plusieurs échecs de suite, ou plus de connexion : le service est en panne, on s'arrête là.
        fail(e)
        failures++
        if (failures >= MAX_FAILURES_IN_A_ROW || (typeof navigator !== 'undefined' && !navigator.onLine)) break
        continue
      }
      checked[normalizeText(a.name)] = now
      const others = settings.gapsOnline.lists.filter((l) => !(l.media === 'cd' && normalizeText(l.name) === normalizeText(a.name)))
      await save({ lists: found ? [...others, found] : others, checked })
    }
    report({ done: due.length, total: due.length })
  })()

  await Promise.all([wikidata, music])
  return error
}

/** ✕ « ne m'intéresse pas » : le titre ne revient plus dans les manques. */
export async function ignoreOnlineEntry(listKey: string, entryId: string): Promise<void> {
  const id = `${listKey}/${entryId}`
  if (!settings.gapsIgnored.includes(id)) await saveSetting('gapsIgnored', [...settings.gapsIgnored, id])
}
