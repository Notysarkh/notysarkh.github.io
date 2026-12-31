import type { Cd } from '../db/types'
import { mediaOf } from './media'
import { normalizeText } from './text'

// « Chez moi » (31/12/2026) : ce qui ne dépend pas du réseau. L'adresse du serveur, l'objet retrouvé dans Jellyfin, les lecteurs.
// Formes vérifiées sur un vrai serveur Jellyfin 12.4.

/** Port de Jellyfin quand l'adresse n'en donne pas. */
const PORT = 8096

/** Machine de la maison (ou d'un VPN personnel) : la seule avec qui parler sans chiffrement. */
export function isHomeHost(host: string): boolean {
  const h = host.toLowerCase().replace(/^\[|\]$/g, '')
  if (h.includes(':')) return h === '::1' || /^f[cd]|^fe[89ab]/.test(h)
  const ip = /^(\d+)\.(\d+)\.\d+\.\d+$/.exec(h)
  if (ip) {
    const [a, b] = [Number(ip[1]), Number(ip[2])]
    return (
      a === 10 ||
      a === 127 ||
      (a === 192 && b === 168) ||
      (a === 172 && b >= 16 && b <= 31) ||
      (a === 169 && b === 254) ||
      (a === 100 && b >= 64 && b <= 127)
    )
  }
  return !h.includes('.') || /\.(local|lan|home|internal|home\.arpa)$/.test(h)
}

/** Adresse tapée → adresse du serveur. « public » : adresse d'internet sans https, refusée (le jeton passerait en clair). */
export function serverUrl(text: string): { url: string } | { error: 'illisible' | 'public' } {
  const raw = text.trim()
  const withScheme = /^[a-z][a-z\d+.-]*:\/\//i.test(raw) ? raw : `http://${raw}`
  let u: URL
  try {
    u = new URL(withScheme)
  } catch {
    return { error: 'illisible' }
  }
  if (!raw || (u.protocol !== 'http:' && u.protocol !== 'https:') || u.username || u.password) return { error: 'illisible' }
  if (u.protocol === 'http:' && !isHomeHost(u.hostname)) return { error: 'public' }
  // « :80 » écrit en toutes lettres disparaît de l'adresse lue : on regarde le texte.
  const port = u.port || (u.protocol === 'https:' || /:80(\/|$)/.test(raw) ? '' : String(PORT))
  // L'adresse copiée dans le navigateur finit par « /web/#/home » ; un serveur peut aussi être rangé dans un sous-dossier.
  const path = u.pathname.replace(/\/web(\/.*)?$/, '').replace(/\/+$/, '')
  return { url: `${u.protocol}//${u.hostname}${port ? `:${port}` : ''}${path}` }
}

/** Ce que Jellyfin dit d'un film, d'une série ou d'un album. */
export interface JellyfinItem {
  Id: string
  Name?: string
  OriginalTitle?: string | null
  Type?: string
  ProductionYear?: number | null
  AlbumArtist?: string | null
  ProviderIds?: Record<string, string | undefined> | null
}

/** Les types à demander pour un univers ; vide = rien à lire chez soi. */
export function jellyfinTypes(cd: Cd): string {
  const media = mediaOf(cd)
  return media === 'video' ? 'Movie,Series' : media === 'cd' ? 'MusicAlbum' : ''
}

/**
 * L'objet dans la bibliothèque : par son numéro (TMDB, IMDb, MusicBrainz), sinon par le même titre, et l'année ou l'artiste.
 * Au moindre doute (deux candidats), rien : mieux vaut « pas trouvé » que le mauvais film.
 */
export function matchItem(cd: Cd, items: readonly JellyfinItem[]): JellyfinItem | undefined {
  const id = (i: JellyfinItem, key: string) => i.ProviderIds?.[key]?.toLowerCase()
  const one = (list: JellyfinItem[]) => (list.length === 1 ? list[0] : undefined)
  const names = (i: JellyfinItem) => [i.Name, i.OriginalTitle].map((n) => normalizeText(n ?? '')).filter(Boolean)
  const title = normalizeText(cd.title)

  if (mediaOf(cd) === 'cd') {
    const group = cd.mbReleaseGroupId?.toLowerCase()
    const release = cd.mbReleaseId?.toLowerCase()
    const exact =
      items.find((i) => release && id(i, 'MusicBrainzAlbum') === release) ??
      items.find((i) => group && id(i, 'MusicBrainzReleaseGroup') === group)
    const artist = normalizeText(cd.artist)
    return exact ?? one(items.filter((i) => title && names(i).includes(title) && normalizeText(i.AlbumArtist ?? '') === artist))
  }

  // Chez TMDB, un film et une série peuvent porter le même numéro.
  const [, kind, tmdb] = /^(movie|tv):(\d+)$/.exec(cd.tmdbId ?? '') ?? []
  const type = kind && (kind === 'tv' ? 'Series' : 'Movie')
  const imdb = cd.imdbId?.toLowerCase()
  const exact = items.find((i) => tmdb && i.Type === type && id(i, 'Tmdb') === tmdb) ?? items.find((i) => imdb && id(i, 'Imdb') === imdb)
  if (exact) return exact
  // Un coffret contient plusieurs films : son titre ne dit pas lequel lire.
  if (cd.boxSet) return undefined
  const same = items.filter((i) => title && names(i).includes(title) && (!type || i.Type === type))
  // Deux films du même nom : l'année tranche. Une année qui ne va pas veut dire un autre film.
  return one(same.filter((i) => !cd.year || !i.ProductionYear || Math.abs(i.ProductionYear - cd.year) <= 1))
}

/** Un appareil où Jellyfin est ouvert, tel que le serveur le décrit. */
export interface JellyfinSession {
  Id?: string
  DeviceId?: string
  DeviceName?: string
  Client?: string
  SupportsRemoteControl?: boolean
  PlayableMediaTypes?: string[]
  NowPlayingItem?: { Id?: string; Name?: string; SeriesId?: string; SeriesName?: string; AlbumId?: string } | null
  PlayState?: { IsPaused?: boolean } | null
}

export interface Player {
  id: string
  name: string
  /** Ce qui y passe en ce moment ('' = rien). */
  playing: string
  /** C'est l'objet de la fiche (ou un épisode, un titre de l'album). */
  mine: boolean
  paused: boolean
}

/** Les lecteurs qui acceptent une commande pour cet univers, sans cet appareil-ci. */
export function playersOf(sessions: readonly JellyfinSession[], media: 'Audio' | 'Video', ownDevice: string, itemId?: string): Player[] {
  const usable = sessions.filter(
    (s) => s.Id && s.DeviceId !== ownDevice && s.SupportsRemoteControl && (!s.PlayableMediaTypes || s.PlayableMediaTypes.includes(media)),
  )
  return usable
    .map((s) => {
      const now = s.NowPlayingItem
      const device = s.DeviceName || s.Client || 'Jellyfin'
      // Deux lecteurs du même nom (deux onglets « Chrome ») : le nom de l'appli les distingue.
      const twin = usable.some((o) => o !== s && o.DeviceName === s.DeviceName)
      return {
        id: s.Id!,
        name: twin && s.Client && s.Client !== device ? `${device} (${s.Client})` : device,
        playing: now ? [now.SeriesName, now.Name].filter(Boolean).join(' · ') || '…' : '',
        mine: !!now && !!itemId && [now.Id, now.SeriesId, now.AlbumId].includes(itemId),
        paused: !!s.PlayState?.IsPaused,
      }
    })
    .sort((a, b) => a.name.localeCompare(b.name) || a.id.localeCompare(b.id))
}
