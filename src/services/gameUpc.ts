import { Throttle, type Priority } from '../lib/throttle'
import { RELAY_URL } from './demo'

// GameUPC (23/12/2026) : le jeu de société d'un code-barres, demandé au relais de MediaMwa (worker/src/gameupc.ts),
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

/** Au plus 27 demandes par minute : GameUPC demande de rester sous 30. */
const throttle = new Throttle(2200)
const TIMEOUT_MS = 10_000
/** Pause après un refus, pour ne pas faire attendre chaque scan : clé coupée, saturation, ou simple panne. */
const PAUSE_MS: Record<string, number> = { off: 6 * 3600_000, busy: 10 * 60_000 }
const DEFAULT_PAUSE = 60_000
/** Attente après « trop de demandes cette minute ». */
const SLOW_PAUSE = 30_000
let pausedUntil = 0

/** Codes que GameUPC ne connaît pas avec certitude : le jeu que tu choisis lui sera renvoyé. */
const openCodes = new Set<string>()
export const isOpenCode = (code: string) => openCodes.has(code)

/**
 * Tu as choisi toi-même le jeu de ce code-barres : GameUPC le retient pour les prochains (condition de leur clé).
 * Seulement le code et le numéro BoardGameGeek. Rien si GameUPC en est déjà sûr ; un échec est sans conséquence.
 * `open` : ce que la file de scan avait retenu (l'appli a pu être fermée entre-temps).
 */
export async function shareChoice(code: string | undefined, bggId: string | undefined, open = false): Promise<void> {
  if (!RELAY_URL || !code || !bggId || !(open || openCodes.has(code))) return
  openCodes.delete(code)
  // (la fiche est déjà enregistrée : on n'attend pas la réponse, et l'envoi survit à un changement d'écran)
  await fetch(`${RELAY_URL}/jeu-de-societe/${encodeURIComponent(code)}/${encodeURIComponent(bggId)}`, {
    method: 'POST',
    keepalive: true,
  }).catch(() => undefined)
}

const WARM_FOR = 5 * 60_000
let warmedAt = -Infinity
/** GameUPC s'endort quand personne ne l'utilise : réveillé quand la caméra s'ouvre, le premier scan attend moins. */
export function wakeGameUpc(): void {
  if (!RELAY_URL || paused() || Date.now() - warmedAt < WARM_FOR) return
  warmedAt = Date.now()
  void fetch(`${RELAY_URL}/jeu-de-societe/reveil`).catch(() => undefined)
}

const paused = () => Date.now() < pausedUntil

/** `title` : le code ne suffit pas, GameUPC cherche ce titre parmi tous les jeux de BoardGameGeek. */
export async function gameUpcByCode(code: string, priority: Priority = 'normal', title = ''): Promise<UpcAnswer | undefined> {
  if (!RELAY_URL || !/^\d{8,14}$/.test(code)) return undefined
  // Relais trop demandé cette minute : une recherche de fond attend un peu et réessaie, toi non.
  for (let tries = priority === 'high' ? 1 : 3; ; tries--) {
    const answer = await askOnce(code, priority, title)
    if (answer !== 'slow') return answer
    if (tries <= 1) return undefined
    // (sans arrêter la file : une recherche que tu fais toi-même doit pouvoir passer)
    await new Promise((r) => setTimeout(r, SLOW_PAUSE))
  }
}

async function askOnce(code: string, priority: Priority, title: string): Promise<UpcAnswer | 'slow' | undefined> {
  if (paused()) return undefined
  return throttle.run(async () => {
    if (paused()) return undefined
    try {
      const search = title.trim() ? `?${new URLSearchParams({ titre: title.trim().slice(0, 100) })}` : ''
      const res = await fetch(`${RELAY_URL}/jeu-de-societe/${encodeURIComponent(code)}${search}`, {
        signal: AbortSignal.timeout(TIMEOUT_MS),
      })
      const data = (await res.json()) as UpcAnswer & { error?: string }
      if (res.ok && Array.isArray(data.games)) {
        if (data.verified) openCodes.delete(code)
        else openCodes.add(code)
        return data
      }
      if (data.error === 'slow') return 'slow'
      pausedUntil = Date.now() + (PAUSE_MS[data.error ?? ''] ?? DEFAULT_PAUSE)
    } catch {
      pausedUntil = Date.now() + DEFAULT_PAUSE
    }
    return undefined
  }, priority)
}
