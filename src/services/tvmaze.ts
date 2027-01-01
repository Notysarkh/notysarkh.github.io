import { HttpError, Throttle, throttledJson } from '../lib/throttle'
import type { TvmazeShow } from '../lib/releases'

// TVmaze : les saisons d'une série TV, sans clé. Données CC BY-SA : TVmaze est cité à l'écran.

const TVMAZE = 'https://api.tvmaze.com'
const throttle = new Throttle(600)

/** La série de ce nom et ses saisons, ou null si TVmaze ne la connaît pas. */
export async function tvmazeShow(name: string): Promise<TvmazeShow | null> {
  const params = new URLSearchParams({ q: name, embed: 'seasons' })
  try {
    return await throttledJson<TvmazeShow>(throttle, `${TVMAZE}/singlesearch/shows?${params}`)
  } catch (e) {
    // 404 : TVmaze ne connaît pas cette série.
    if (e instanceof HttpError && e.status === 404) return null
    throw e
  }
}
