import { HttpError } from './throttle'

// Nouveaux essais en cas de connexion perdue (Mes manques, 21/12/2026) : sur un téléphone, le réseau
// coupe souvent quelques secondes (ascenseur, Wi-Fi qui passe en 4G…). Au lieu d'abandonner tout de suite,
// on attend un peu de plus en plus longtemps, et on patiente tant que le téléphone est hors connexion.

/** Attentes entre deux essais : 3 s, 10 s, puis 30 s. */
export const RETRY_DELAYS_MS = [3_000, 10_000, 30_000]

/** Erreur passagère (connexion, délai, service saturé ou en panne) : un nouvel essai a des chances de réussir. */
export function isTransient(e: unknown): boolean {
  if (e instanceof HttpError) return e.status === 429 || e.status >= 500
  return e instanceof Error && /Pas de réponse du service|trop de temps|surchargé|Failed to fetch|NetworkError|network/i.test(e.message)
}

export interface RetryOptions {
  delays?: number[]
  shouldStop?: () => boolean
  /** Hors connexion : attend son retour (renvoie false si on a demandé l'arrêt entre-temps). */
  waitOnline?: () => Promise<boolean>
  isOnline?: () => boolean
  sleep?: (ms: number) => Promise<void>
}

export class Stopped extends Error {
  constructor() {
    super('stopped')
  }
}

const defaultSleep = (ms: number) => new Promise<void>((r) => setTimeout(r, ms))
const defaultOnline = () => typeof navigator === 'undefined' || navigator.onLine

/** Lance `task` ; en cas d'erreur passagère, réessaie après chaque attente de `delays`. */
export async function withRetry<T>(task: () => Promise<T>, options: RetryOptions = {}): Promise<T> {
  const { delays = RETRY_DELAYS_MS, shouldStop = () => false, sleep = defaultSleep, isOnline = defaultOnline } = options
  for (let attempt = 0; ; attempt++) {
    if (shouldStop()) throw new Stopped()
    // Hors connexion : inutile d'essayer, on attend le retour du réseau (ça ne compte pas comme un essai).
    if (!isOnline() && options.waitOnline && !(await options.waitOnline())) throw new Stopped()
    try {
      return await task()
    } catch (e) {
      if (!isTransient(e)) throw e
      // Coupure du réseau : on attendra son retour, sans compter cet essai.
      if (!isOnline() && options.waitOnline) {
        attempt--
        continue
      }
      if (attempt >= delays.length) throw e
      await sleep(delays[attempt])
    }
  }
}
