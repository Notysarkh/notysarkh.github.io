import { Throttle, type Priority } from '../lib/throttle'
import { RELAY_URL } from './demo'

// GameUPC (23/12/2026) : le jeu de société d'un code-barres, demandé au relais de Mediamwa (worker/src/gameupc.ts),
// qui garde la clé. Ici, jamais d'erreur : si GameUPC est coupé, saturé ou en panne, la réponse est « rien »
// et la recherche continue avec les autres bases (boardSearch.ts).

export interface UpcGame {
  /** Identifiant BoardGameGeek. */
  id: string
  name: string
  year?: number
  image?: string
  confidence: number
}
export interface UpcAnswer {
  verified: boolean
  name?: string
  games: UpcGame[]
}

const throttle = new Throttle(1000)
const TIMEOUT_MS = 10_000
/** Pause après un refus, pour ne pas faire attendre chaque scan : clé coupée, saturation, ou simple panne. */
const PAUSE_MS: Record<string, number> = { off: 6 * 3600_000, busy: 10 * 60_000 }
const DEFAULT_PAUSE = 60_000
let pausedUntil = 0

const paused = () => Date.now() < pausedUntil

/** `title` : le code ne suffit pas, GameUPC cherche ce titre parmi tous les jeux de BoardGameGeek. */
export async function gameUpcByCode(code: string, priority: Priority = 'normal', title = ''): Promise<UpcAnswer | undefined> {
  if (!RELAY_URL || paused() || !/^\d{8,14}$/.test(code)) return undefined
  return throttle.run(async () => {
    if (paused()) return undefined
    try {
      const search = title.trim() ? `?${new URLSearchParams({ titre: title.trim().slice(0, 100) })}` : ''
      const res = await fetch(`${RELAY_URL}/jeu-de-societe/${encodeURIComponent(code)}${search}`, {
        signal: AbortSignal.timeout(TIMEOUT_MS),
      })
      const data = (await res.json()) as UpcAnswer & { error?: string }
      if (res.ok && Array.isArray(data.games)) return data
      pausedUntil = Date.now() + (PAUSE_MS[data.error ?? ''] ?? DEFAULT_PAUSE)
    } catch {
      pausedUntil = Date.now() + DEFAULT_PAUSE
    }
    return undefined
  }, priority)
}
