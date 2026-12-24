import { reactive } from 'vue'
import { t } from '../i18n'
import { keepScreenOn } from '../lib/wakeLock'
import type { MediaKind } from '../lib/media'
import { completeCollection, completion } from './classification'
import { hasDiscogsToken } from './discogs'
import { refreshDurations } from './durations'
import { refreshInfo } from './missingSearch'
import { refreshPrices, type PricesProgress } from './prices'
import { refreshScores, scoresAvailable } from './scores'

// « Compléter mes fiches » : le travail tourne ici, hors de l'écran des Réglages, pour continuer quand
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

/** Lance le travail, sur un univers ou sur tous. `resume` : reprise d'un travail interrompu (commencé à cette date). */
export async function startEnrich(everything: boolean, media?: MediaKind, resume?: Saved): Promise<void> {
  if (enrichJob.running) return
  stop = false
  const startedAt = resume?.startedAt ?? Date.now()
  // Une reprise d'un « tout remettre à jour » saute ce qui a déjà été relu depuis le début.
  const since = everything ? startedAt : undefined
  save({ everything, startedAt, media })
  const includes = (...ids: MediaKind[]) => !media || ids.includes(media)
  Object.assign(enrichJob, {
    running: true,
    everything,
    media,
    result: '',
    priceRefused: false,
    pausedUntil: undefined,
    resumed: !!resume,
    info: { step: '', progress: null },
    prices: { step: '', progress: null },
  })
  const release = keepScreenOn()
  const found = { infos: 0, scores: 0, prices: 0, durations: 0 }
  const shouldStop = () => stop

  const infoLane = async () => {
    const lane = enrichJob.info
    // En premier : les identifiants trouvés ici servent aux genres, aux avis et aux durées qui suivent.
    lane.step = t('Images, genres, années…')
    const infos = await refreshInfo((x) => (lane.progress = x), { all: everything, shouldStop, since, media }).catch(() => undefined)
    found.infos = infos?.found ?? 0
    lane.progress = null
    if (stop) return
    if (includes('cd')) {
      lane.step = t('Genres de la musique (MusicBrainz, Discogs)')
      await completeCollection()
      lane.progress = null
    }
    for (const u of SCORE_MEDIA.filter((x) => includes(x.id) && scoresAvailable(x.id))) {
      if (stop) return
      lane.step = t('Avis : {label}', { label: t(u.label) })
      const p = await refreshScores(u.id, (x) => (lane.progress = x), { all: everything, shouldStop, since })
      found.scores += p.found
    }
    if (stop || !includes('cd', 'video')) return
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
    enrichJob.result = stop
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
  completion.cancelled = true
}

/** À l'ouverture de l'appli : reprend « Compléter mes fiches » s'il a été interrompu. */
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
