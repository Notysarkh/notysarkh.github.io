import { reactive, watch } from 'vue'
import { t } from '../i18n'
import { onMeteredNetwork } from '../lib/metered'
import { keepScreenOn } from '../lib/wakeLock'
import { mediaOf, type MediaKind } from '../lib/media'
import { allItemsNow } from './allItems'
import { artistsToCheckSortName, cdsWithoutDiscogs, cdsWithoutReleaseDetails, completeCollection, missingArtistIds } from './classification'
import { hasDiscogsToken } from './discogs'
import { needsFilmDetails, refreshFilmDetails } from './filmDetails'
import { needsDuration, refreshDurations } from './durations'
import { needsInfo, refreshInfo } from './missingSearch'
import { canPrice, needsPrice, refreshPrices, type PricesProgress } from './prices'
import { needsScores, refreshScores, scoresAvailable } from './scores'

// « À remplir » : le travail tourne ici, hors de l'écran des Réglages, pour continuer quand
// on change d'écran. Deux files en même temps, car elles interrogent des services différents :
// - tous les univers : images, genres, années… qui manquent ; puis genres et noms de tri de la musique, avis, durées ;
// - prix de la musique (Discogs), le plus long.
// Sur le site, l'écran reste allumé pendant le travail (lib/wakeLock.ts). Si l'appli est fermée ou tuée par Android avant la fin, le travail
// reprend tout seul à la prochaine ouverture (il saute ce qui est déjà fait).

export interface Lane {
  step: string
  progress: { done: number; total: number } | null
}

export const enrichJob = reactive({
  running: false,
  everything: false,
  /** Univers complété (absent : tous). */
  media: undefined as MediaKind | undefined,
  info: { step: '', progress: null } as Lane,
  prices: { step: '', progress: null } as Lane,
  pausedUntil: undefined as number | undefined,
  priceRefused: false,
  result: '',
  /** Vrai quand le travail a repris tout seul après une interruption. */
  resumed: false,
  /** Vrai quand l'appli l'a lancé d'elle-même à l'ouverture : ni notification Android, ni écran gardé allumé. */
  auto: false,
})

const SCORE_MEDIA: { id: MediaKind; label: string }[] = [
  { id: 'jeu', label: 'Jeux' },
  { id: 'video', label: 'Films' },
  { id: 'cd', label: 'Musique' },
]

const KEY = 'mediamwa-completer-en-cours'
interface Saved {
  everything: boolean
  startedAt: number
  media?: MediaKind
}
function save(s: Saved | null) {
  try {
    if (s) localStorage.setItem(KEY, JSON.stringify(s))
    else localStorage.removeItem(KEY)
  } catch {
    // Stockage indisponible : pas de reprise automatique, rien de grave.
  }
}
function saved(): Saved | null {
  try {
    const raw = localStorage.getItem(KEY)
    return raw ? (JSON.parse(raw) as Saved) : null
  } catch {
    return null
  }
}

let stop = false
/** Rend l'écran libre de s'éteindre. */
let release = () => {}

/** La personne demande ce que l'appli faisait déjà toute seule : le travail devient le sien, sans repartir de zéro. */
async function takeOver(everything: boolean, media?: MediaKind): Promise<void> {
  if (!everything) {
    save({ everything, startedAt: Date.now() })
    release = keepScreenOn()
    enrichJob.auto = false
    return
  }
  // « Tout remettre à jour » est un autre travail : il prend la suite.
  stop = true
  await new Promise<void>((done) => {
    const unwatch = watch(
      () => enrichJob.running,
      (on) => {
        if (on) return
        unwatch()
        done()
      },
      { flush: 'sync' },
    )
  })
  await startEnrich(everything, media)
}

/** Lance le travail, sur un univers ou sur tous. `resume` : reprise d'un travail interrompu (commencé à cette date) ; `auto` : lancé par l'appli à l'ouverture. */
export async function startEnrich(everything: boolean, media?: MediaKind, resume?: Saved, auto = false): Promise<void> {
  if (enrichJob.running) {
    // Lancé par l'appli à l'ouverture, puis demandé ici : sans ça, pas de notification, et il s'arrêterait appli réduite.
    if (enrichJob.auto && !auto) await takeOver(everything, media)
    return
  }
  stop = false
  const startedAt = resume?.startedAt ?? Date.now()
  // Une reprise d'un « tout remettre à jour » saute ce qui a déjà été relu depuis le début.
  const since = everything ? startedAt : undefined
  // Lancé à l'ouverture : la prochaine ouverture le relancera de toute façon.
  if (!auto) save({ everything, startedAt, media })
  const includes = (...ids: MediaKind[]) => !media || ids.includes(media)
  Object.assign(enrichJob, {
    running: true,
    everything,
    media,
    result: '',
    priceRefused: false,
    pausedUntil: undefined,
    resumed: !!resume,
    auto,
    info: { step: '', progress: null },
    prices: { step: '', progress: null },
  })
  release = auto ? () => {} : keepScreenOn()
  const found = { infos: 0, scores: 0, prices: 0, durations: 0 }
  // Lancé par l'appli : jamais sur le réseau mobile, même si le Wi-Fi a été quitté en route.
  const shouldStop = () => stop || (enrichJob.auto && onMeteredNetwork())

  const infoLane = async () => {
    const lane = enrichJob.info
    // En premier : les identifiants trouvés ici servent aux genres, aux avis et aux durées qui suivent.
    lane.step = t('Images, genres, années…')
    const infos = await refreshInfo((x) => (lane.progress = x), { all: everything, shouldStop, since, media }).catch(() => undefined)
    found.infos = infos?.found ?? 0
    lane.progress = null
    if (shouldStop()) return
    if (includes('video')) {
      lane.step = t('Acteurs et synopsis des films')
      const films = await refreshFilmDetails((x) => (lane.progress = x), { all: everything, shouldStop, since, media })
      found.infos += films.found
      lane.progress = null
      if (shouldStop()) return
    }
    if (includes('cd')) {
      lane.step = t('Genres de la musique (MusicBrainz, Discogs)')
      await completeCollection(shouldStop)
      lane.progress = null
    }
    for (const u of SCORE_MEDIA.filter((x) => includes(x.id) && scoresAvailable(x.id))) {
      if (shouldStop()) return
      lane.step = t('Avis : {label}', { label: t(u.label) })
      const p = await refreshScores(u.id, (x) => (lane.progress = x), { all: everything, shouldStop, since })
      found.scores += p.found
    }
    if (shouldStop() || !includes('cd', 'video')) return
    lane.step = t('Durées des films et des albums')
    const p = await refreshDurations((x) => (lane.progress = x), { all: everything, shouldStop, since, media })
    found.durations = p.found
  }
  const pricesLane = async () => {
    if (!includes('cd') || !hasDiscogsToken()) return
    const lane = enrichJob.prices
    lane.step = t('Prix de la musique (Discogs)')
    const p = await refreshPrices(
      (x: PricesProgress) => {
        lane.progress = x
        enrichJob.pausedUntil = x.pausedUntil
        enrichJob.priceRefused = x.suggestions === 'refuse'
      },
      { shouldStop, onlyMissing: !everything, since },
    )
    found.prices = p.found
  }

  try {
    // Chaque file finit la sienne même si l'autre échoue.
    await Promise.allSettled([
      infoLane().finally(() => (enrichJob.info.step = '')),
      pricesLane().finally(() => (enrichJob.prices.step = '')),
    ])
    // À l'ouverture, sans rien de trouvé : pas de bilan pour un travail que personne n'a demandé.
    const silent = enrichJob.auto && !Object.values(found).some(Boolean)
    enrichJob.result = silent
      ? ''
      : shouldStop()
        ? t('Arrêté. Le reste sera fait la prochaine fois.')
        : t('Terminé : {infos} avec des infos en plus, {scores} avec une note, {durations} avec une durée, {prices} avec un prix.', found)
  } finally {
    release()
    // Arrêté ou fini : pas de reprise automatique. (Appli fermée en route : on n'arrive pas ici, la reprise reste prévue.)
    save(null)
    Object.assign(enrichJob, { running: false, pausedUntil: undefined })
    enrichJob.info.progress = null
    enrichJob.prices.progress = null
  }
}

export function stopEnrich(): void {
  stop = true
}

/** À l'ouverture de l'appli : reprend « À remplir » s'il a été interrompu. */
export function resumeEnrichIfInterrupted(delayMs = 4000): void {
  const s = saved()
  if (!s) return
  // Abandon au-delà d'une semaine : ce n'est plus une interruption, c'est un oubli.
  if (Date.now() - s.startedAt > 7 * 24 * 3600_000) return save(null)
  const go = () => {
    if (navigator.onLine) void startEnrich(s.everything, s.media, s)
    else window.addEventListener('online', go, { once: true })
  }
  setTimeout(go, delayMs)
}

/** Reste-t-il quelque chose à chercher ? Une fiche déjà cherchée sans résultat ne compte pas. */
async function somethingToFill(): Promise<boolean> {
  const all = await allItemsNow()
  if (
    all.some(
      (c) =>
        needsInfo(c) ||
        needsFilmDetails(c) ||
        (scoresAvailable(mediaOf(c)) && needsScores(c)) ||
        needsDuration(c) ||
        (canPrice(c) && needsPrice(c)),
    )
  )
    return true
  const music = await Promise.all([artistsToCheckSortName(), cdsWithoutReleaseDetails(), missingArtistIds(), cdsWithoutDiscogs()])
  return music.some((list) => list.length > 0)
}

/**
 * À chaque ouverture (demande du 26/12/2026) : remplit tout seul ce qui manque et n'a pas encore été cherché.
 * Pas sur le réseau mobile ; rien ne s'affiche s'il n'y a rien à chercher.
 */
export function startEnrichAtOpening(delayMs = 15_000): void {
  setTimeout(() => {
    void (async () => {
      if (enrichJob.running || !navigator.onLine || onMeteredNetwork() || !(await somethingToFill())) return
      await startEnrich(false, undefined, undefined, true)
    })().catch((e: unknown) => console.warn('Remplissage à l’ouverture', e))
  }, delayMs)
}
