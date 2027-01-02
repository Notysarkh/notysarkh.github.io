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

export interface TvmazeSeason {
  number: number
  year?: number
  posterUrl?: string
  episodes: { number: number; title: string; minutes?: number; synopsis?: string }[]
}

interface RawEpisodes {
  name: string
  _embedded?: {
    seasons?: { number: number; premiereDate?: string | null; image?: { medium?: string } | null }[]
    episodes?: { season: number; number: number | null; name: string; runtime?: number | null; summary?: string | null }[]
  }
}

/** « <p>Texte &amp; suite</p> » → « Texte & suite ». */
export const plainText = (html: string) =>
  html
    .replace(/<[^>]*>/g, '')
    .replace(/&quot;/g, '"')
    .replace(/&#0?39;|&apos;/g, "'")
    .replace(/&nbsp;/g, ' ')
    .replace(/&amp;/g, '&')
    .trim()

/** Une série, ses saisons et leurs épisodes (résumés en anglais), ou null si TVmaze ne la connaît pas. */
export async function tvmazeEpisodes(name: string): Promise<{ name: string; seasons: TvmazeSeason[] } | null> {
  const params = new URLSearchParams([
    ['q', name],
    ['embed[]', 'seasons'],
    ['embed[]', 'episodes'],
  ])
  try {
    const show = await throttledJson<RawEpisodes>(throttle, `${TVMAZE}/singlesearch/shows?${params}`)
    const episodes = show._embedded?.episodes ?? []
    return {
      name: show.name,
      seasons: (show._embedded?.seasons ?? []).map((s) => ({
        number: s.number,
        year: Number(s.premiereDate?.slice(0, 4)) || undefined,
        posterUrl: s.image?.medium,
        episodes: episodes
          .filter((e) => e.season === s.number && e.number !== null)
          .map((e) => ({
            number: e.number!,
            title: e.name,
            minutes: e.runtime || undefined,
            synopsis: plainText(e.summary ?? '') || undefined,
          })),
      })),
    }
  } catch (e) {
    if (e instanceof HttpError && e.status === 404) return null
    throw e
  }
}
