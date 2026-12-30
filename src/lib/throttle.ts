// File d'attente qui espace les appels à un service en ligne.
// MusicBrainz exige au maximum 1 requête par seconde : tous les appels passent par ici,
// les uns après les autres, avec un délai minimum entre deux appels.
//
// Priorités : une action que tu fais toi-même (recherche par titre, choix d'un album) passe
// AVANT le travail de fond (identification de la file de scan, « Compléter ma collection »),
// sinon elle attendrait derrière des dizaines de requêtes.

import { t } from '../i18n'
export type Priority = 'normal' | 'high'

interface Job {
  task: () => Promise<unknown>
  resolve: (v: unknown) => void
  reject: (e: unknown) => void
  high: boolean
  cost: number
}

export interface ThrottleOptions {
  /**
   * Le service compte aussi la question préalable que pose le navigateur avant une demande « non simple »
   * (envoi, ou en-tête d'autorisation) : une telle demande compte double dans le rythme. (Discogs, constaté le 09/12/2026.)
   */
  preflightCost?: boolean
  /** Service saturé (429 / 503) : toute la file s'arrête ce temps-là avant de reprendre (fenêtre de la limite). */
  busyPauseMs?: number
  /**
   * Service souvent saturé pour tout le monde : attentes avant chaque nouvel essai après un refus (429 / 503),
   * quand c'est toi qui attends (`high`) et pour le travail de fond (`normal`). Remplace le nombre d'essais habituel.
   */
  busyDelaysMs?: Record<Priority, readonly number[]>
  /** Délai d'attente d'une réponse (par défaut 12 s). Les requêtes Wikidata de « Mes manques » peuvent en prendre plus. */
  timeoutMs?: number
  /**
   * Demandes en cours en même temps (par défaut 1 : la suivante attend la réponse). Le délai entre deux départs reste
   * le même : une réponse lente ne bloque plus celles d'après. (BnF, 23/12/2026 : 20 titres en 10 s au lieu de 41 s.)
   */
  maxInFlight?: number
}

export class Throttle {
  private last = 0
  private lastCost = 1
  private resumeAt = 0
  private queue: Job[] = []
  private running = false
  private inFlight = 0
  /** Prévient la file qu'une réponse est arrivée. */
  private freed = () => {}
  private readonly minIntervalMs: number
  /** Durées des derniers appels (pour le diagnostic). */
  readonly durations: number[] = []

  readonly options: ThrottleOptions

  constructor(minIntervalMs: number, options: ThrottleOptions = {}) {
    this.minIntervalMs = minIntervalMs
    this.options = options
  }

  /** Poids d'une demande dans le rythme (2 si le navigateur doit d'abord poser sa question préalable). */
  costOf(init: RequestInit = {}): number {
    if (!this.options.preflightCost) return 1
    const method = (init.method ?? 'GET').toUpperCase()
    return (method !== 'GET' && method !== 'HEAD') || init.headers ? 2 : 1
  }

  /** Arrête toute la file pendant `ms` (le service a dit « trop de demandes »). */
  pauseFor(ms: number): void {
    this.resumeAt = Math.max(this.resumeAt, Date.now() + ms)
  }

  /** Nombre d'appels en attente (y compris celui en cours). */
  get pending(): number {
    return this.queue.length + this.inFlight
  }

  /** Exécute `task` dès que le délai minimum depuis l'appel précédent est écoulé. */
  run<T>(task: () => Promise<T>, priority: Priority = 'normal', cost = 1): Promise<T> {
    return new Promise<T>((resolve, reject) => {
      const job: Job = { task, resolve: resolve as (v: unknown) => void, reject, high: priority === 'high', cost }
      if (job.high) {
        // Après les autres demandes prioritaires, mais avant tout le travail de fond.
        const firstNormal = this.queue.findIndex((j) => !j.high)
        this.queue.splice(firstNormal < 0 ? this.queue.length : firstNormal, 0, job)
      } else {
        this.queue.push(job)
      }
      void this.pump()
    })
  }

  private async pump(): Promise<void> {
    if (this.running) return
    this.running = true
    try {
      while (this.queue.length) {
        while (this.inFlight >= (this.options.maxInFlight ?? 1)) await new Promise<void>((r) => (this.freed = r))
        // Le délai dépend du poids de la demande précédente ; une pause demandée par le service passe avant.
        for (;;) {
          const wait = Math.max(this.last + this.minIntervalMs * this.lastCost, this.resumeAt) - Date.now()
          if (wait <= 0) break
          await sleep(wait)
        }
        // Choisie après l'attente : une demande prioritaire arrivée entre-temps passe devant.
        const job = this.queue.shift()!
        this.last = Date.now()
        this.lastCost = job.cost
        void this.start(job)
      }
    } finally {
      this.running = false
    }
  }

  private async start(job: Job): Promise<void> {
    const started = Date.now()
    this.inFlight++
    try {
      job.resolve(await job.task())
    } catch (e) {
      job.reject(e)
    } finally {
      this.inFlight--
      this.durations.push(Date.now() - started)
      if (this.durations.length > 30) this.durations.shift()
      this.freed()
    }
  }
}

function sleep(ms: number): Promise<void> {
  return new Promise((resolve) => setTimeout(resolve, ms))
}

/** Erreur réseau avec le code HTTP, pour savoir s'il faut réessayer. */
export class HttpError extends Error {
  readonly status: number

  constructor(status: number, message: string) {
    super(message)
    this.status = status
  }
}

/** Au-delà de ce délai, on abandonne une requête (service qui ne répond plus). */
const TIMEOUT_MS = 12_000

/**
 * Appelle une adresse en passant par la file `throttle`.
 * Si le service répond « surchargé » (503 ou 429), on patiente puis on réessaie :
 * 3 fois pour le travail de fond, 1 seule fois quand c'est toi qui attends (priorité haute),
 * pour ne pas te laisser 12 secondes devant un écran figé. (MusicBrainz a son propre réglage : `busyDelaysMs`.)
 */
export async function throttledJson<T>(
  throttle: Throttle,
  url: string,
  init: RequestInit = {},
  priority: Priority = 'normal',
  retries = priority === 'high' ? 1 : 3,
): Promise<T> {
  return (await (await throttledResponse(throttle, url, init, priority, retries)).json()) as T
}

/** Comme `throttledJson`, pour un service qui répond en texte (ex. XML de la BnF). */
export async function throttledText(
  throttle: Throttle,
  url: string,
  init: RequestInit = {},
  priority: Priority = 'normal',
  retries = priority === 'high' ? 1 : 3,
): Promise<string> {
  return (await throttledResponse(throttle, url, init, priority, retries)).text()
}

/** Pas de réponse du tout (pas un délai dépassé). */
const NO_ANSWER = 'Pas de réponse du service (connexion internet ?)'

async function throttledResponse(
  throttle: Throttle,
  url: string,
  init: RequestInit,
  priority: Priority,
  retries: number,
): Promise<Response> {
  const pauseMs = throttle.options.busyPauseMs
  // Avec une pause de file (Discogs), quelqu'un qui attend devant l'écran n'attend pas une minute : pas de nouvel essai.
  const maxRetries = pauseMs && priority === 'high' ? 0 : retries
  const busyDelays =
    throttle.options.busyDelaysMs?.[priority] ??
    Array.from({ length: maxRetries }, (_, i) => (pauseMs ? 0 : (priority === 'high' ? 1500 : 2000) * (i + 1)))
  let refusals = 0
  for (let attempt = 0; ; attempt++) {
    let res: Response
    try {
      res = await throttle.run(
        () =>
          fetch(url, {
            ...init,
            signal: typeof AbortSignal.timeout === 'function' ? AbortSignal.timeout(throttle.options.timeoutMs ?? TIMEOUT_MS) : undefined,
          }).catch((e: unknown) => {
            throw new Error(
              e instanceof DOMException && e.name === 'TimeoutError' ? 'Le service met trop de temps à répondre.' : NO_ANSWER,
              // Messages en français : traduits à l'affichage (t(e.message)), et reconnus par isRateLimited().
            )
          }),
        priority,
        throttle.costOf(init),
      )
    } catch (e) {
      // Discogs répond « trop de demandes » sans l'en-tête CORS : le navigateur n'y voit qu'une absence de réponse.
      // En ligne, on la traite donc comme une saturation : pause de toute la file, puis nouvel essai.
      const online = typeof navigator === 'undefined' || navigator.onLine
      if (!pauseMs || !online || !(e instanceof Error) || e.message !== NO_ANSWER) throw e
      throttle.pauseFor(pauseMs)
      if (attempt < maxRetries) continue
      throw new HttpError(429, 'Le service est surchargé pour le moment.')
    }
    if (res.ok) return res
    const busy = res.status === 503 || res.status === 429
    // Service qui a sa fenêtre de limite : toute la file attend, pas seulement cette demande.
    if (busy && pauseMs) throttle.pauseFor(pauseMs)
    if (busy && refusals < busyDelays.length) {
      await sleep(busyDelays[refusals++])
      continue
    }
    if (busy) throw new HttpError(res.status, 'Le service est surchargé pour le moment.')
    // Panne passagère d'un relais du site (502, 504) : un seul nouvel essai.
    if ((res.status === 502 || res.status === 504) && attempt < Math.min(1, maxRetries)) {
      await sleep(1000)
      continue
    }
    throw new HttpError(
      res.status,
      t('Le service a répondu {status} ({text})', { status: res.status, text: res.statusText || t('erreur') }),
    )
  }
}
