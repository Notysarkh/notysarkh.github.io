import type { MediaKind } from './media'
import type { Country } from './region'

// « Écouter / Regarder / Lire » (27/12/2026) : les services en ligne qu'on peut ouvrir depuis une fiche.
// De simples liens : le téléphone les confie à l'appli du service si elle est installée, sinon au navigateur.
// Rien n'est promis : on distingue la page exacte, le film annoncé dans un abonnement, et la simple recherche.
// Un service est une brique indépendante : une lecture chez soi (NAS) pourra s'ajouter à côté, sans toucher aux autres.

export type StreamMedia = 'cd' | 'video' | 'livre'
export type ServiceId =
  | 'qobuz'
  | 'deezer'
  | 'spotify'
  | 'applemusic'
  | 'ytmusic'
  | 'tidal'
  | 'amazonmusic'
  | 'netflix'
  | 'prime'
  | 'canal'
  | 'disney'
  | 'hbomax'
  | 'appletv'
  | 'arte'
  | 'kindle'
  | 'kobo'
  | 'audible'

interface Service {
  id: ServiceId
  /** Nom de marque : jamais traduit, et sans logo. */
  name: string
  media: StreamMedia
  /** Adresse d'une recherche (`q` : texte déjà encodé). */
  search?: (q: string, country: Country) => string
  /** Sans adresse de recherche connue : son accueil, et l'appli copie le titre. */
  home?: string
  /** Proposé seulement dans ce pays. */
  only?: Country
}

const AMAZON: Record<Country, string> = { FR: 'www.amazon.fr', GB: 'www.amazon.co.uk', US: 'www.amazon.com' }
const AMAZON_MUSIC: Record<Country, string> = { FR: 'music.amazon.fr', GB: 'music.amazon.co.uk', US: 'music.amazon.com' }
const QOBUZ: Record<Country, string> = { FR: 'fr-fr', GB: 'gb-en', US: 'us-en' }
const KOBO: Record<Country, string> = { FR: 'fr/fr', GB: 'gb/en', US: 'us/en' }
const AUDIBLE: Record<Country, string> = { FR: 'www.audible.fr', GB: 'www.audible.co.uk', US: 'www.audible.com' }
const lower = (c: Country) => c.toLowerCase()

export const SERVICES: readonly Service[] = [
  { id: 'qobuz', name: 'Qobuz', media: 'cd', search: (q, c) => `https://www.qobuz.com/${QOBUZ[c]}/search/albums/${q}` },
  { id: 'deezer', name: 'Deezer', media: 'cd', search: (q) => `https://www.deezer.com/search/${q}/album` },
  { id: 'spotify', name: 'Spotify', media: 'cd', search: (q) => `https://open.spotify.com/search/${q}` },
  { id: 'applemusic', name: 'Apple Music', media: 'cd', search: (q, c) => `https://music.apple.com/${lower(c)}/search?term=${q}` },
  { id: 'ytmusic', name: 'YouTube Music', media: 'cd', search: (q) => `https://music.youtube.com/search?q=${q}` },
  { id: 'tidal', name: 'Tidal', media: 'cd', search: (q) => `https://tidal.com/search?q=${q}` },
  { id: 'amazonmusic', name: 'Amazon Music', media: 'cd', search: (q, c) => `https://${AMAZON_MUSIC[c]}/search/${q}` },
  { id: 'netflix', name: 'Netflix', media: 'video', search: (q) => `https://www.netflix.com/search?q=${q}` },
  { id: 'prime', name: 'Prime Video', media: 'video', search: (q) => `https://www.primevideo.com/search?phrase=${q}` },
  { id: 'canal', name: 'Canal+', media: 'video', home: 'https://www.canalplus.com/', only: 'FR' },
  { id: 'disney', name: 'Disney+', media: 'video', home: 'https://www.disneyplus.com/' },
  { id: 'hbomax', name: 'HBO Max', media: 'video', home: 'https://play.hbomax.com/' },
  { id: 'appletv', name: 'Apple TV', media: 'video', search: (q, c) => `https://tv.apple.com/${lower(c)}/search?term=${q}` },
  { id: 'arte', name: 'Arte', media: 'video', search: (q) => `https://www.arte.tv/fr/search/?q=${q}`, only: 'FR' },
  { id: 'kindle', name: 'Kindle', media: 'livre', search: (q, c) => `https://${AMAZON[c]}/s?k=${q}&i=digital-text` },
  { id: 'kobo', name: 'Kobo', media: 'livre', search: (q, c) => `https://www.kobo.com/${KOBO[c]}/search?query=${q}` },
  { id: 'audible', name: 'Audible', media: 'livre', search: (q, c) => `https://${AUDIBLE[c]}/search?keywords=${q}` },
]

/** L'univers se lit-il en ligne ? Un jeu ne se lance pas depuis un lien. */
export function streamMedia(media: MediaKind): StreamMedia | undefined {
  return media === 'cd' || media === 'video' || media === 'livre' ? media : undefined
}

export function servicesFor(media: StreamMedia, country: Country): Service[] {
  return SERVICES.filter((s) => s.media === media && (!s.only || s.only === country))
}

/** Pages exactes trouvées, par service. */
export type ExactLinks = Partial<Record<ServiceId, string>>

export interface ServiceLink {
  id: ServiceId
  name: string
  url: string
  /** Le service s'ouvre sur son accueil : le titre est copié, à coller dans sa recherche. */
  copy: boolean
}
export interface StreamGroups {
  /** La page de l'album. */
  exact: ServiceLink[]
  /** Annoncé dans l'abonnement par JustWatch (films et séries). */
  offered: ServiceLink[]
  search: ServiceLink[]
  /** Accueil du service, titre copié. */
  home: ServiceLink[]
}

/** Range les services choisis selon ce qu'on sait vraiment de l'objet. */
export function streamGroups(
  chosen: readonly string[],
  media: StreamMedia,
  country: Country,
  query: string,
  found: { links?: ExactLinks; offered?: readonly ServiceId[] } = {},
): StreamGroups {
  const q = encodeURIComponent(query.trim())
  const groups: StreamGroups = { exact: [], offered: [], search: [], home: [] }
  for (const s of servicesFor(media, country)) {
    if (!chosen.includes(s.id)) continue
    const exact = found.links?.[s.id]
    const link = { id: s.id, name: s.name, url: exact ?? s.search?.(q, country) ?? s.home ?? '', copy: !exact && !s.search }
    // Film : un service peut avoir une page pour un film qu'il ne montre pas en France. Elle ne sert que s'il est annoncé.
    if (media === 'video') {
      if (found.offered?.includes(s.id)) groups.offered.push(link)
      else if (s.search) groups.search.push({ ...link, url: s.search(q, country) })
      else groups.home.push({ ...link, url: s.home ?? '', copy: true })
    } else if (exact) groups.exact.push(link)
    else groups[s.search ? 'search' : 'home'].push(link)
  }
  return groups
}

/** Reconnaît une page d'album et la réécrit pour le pays et l'appli du service ; le reste est ignoré. */
export function albumLink(url: string, country: Country): { id: ServiceId; url: string } | undefined {
  let u: URL
  try {
    u = new URL(url)
  } catch {
    return undefined
  }
  const host = u.hostname.replace(/^www\./, '')
  const last = u.pathname.split('/').filter(Boolean).pop() ?? ''
  const album = /\/album\//.test(u.pathname)
  const digits = /^(?:id)?(\d+)$/.exec(last)?.[1]
  if (host === 'deezer.com' && album && digits) return { id: 'deezer', url: `https://www.deezer.com/album/${digits}` }
  if (host === 'open.spotify.com' && album && /^\w+$/.test(last)) return { id: 'spotify', url: `https://open.spotify.com/album/${last}` }
  // www.qobuz.com est la boutique : seules les adresses « open » s'ouvrent dans l'appli Qobuz.
  if (/^(\w+\.)?qobuz\.com$/.test(host) && album && /^\w+$/.test(last)) return { id: 'qobuz', url: `https://open.qobuz.com/album/${last}` }
  if ((host === 'music.apple.com' || host === 'itunes.apple.com') && album && digits)
    return { id: 'applemusic', url: `https://music.apple.com/${lower(country)}/album/${digits}` }
  if (/^(\w+\.)?tidal\.com$/.test(host) && album && digits) return { id: 'tidal', url: `https://tidal.com/album/${digits}` }
  const list = u.searchParams.get('list')
  if (host === 'music.youtube.com' && u.pathname === '/playlist' && list && /^[\w-]+$/.test(list))
    return { id: 'ytmusic', url: `https://music.youtube.com/playlist?list=${list}` }
  if (/^music\.amazon\.[a-z.]+$/.test(host) && /\/albums\//.test(u.pathname) && /^B\w{9}$/.test(last))
    return { id: 'amazonmusic', url: `https://${AMAZON_MUSIC[country]}/albums/${last}` }
  return undefined
}

/**
 * Un lien par service parmi toutes les éditions d'un album : celui de l'édition au même code-barres d'abord,
 * sinon le plus cité (une réédition augmentée l'est moins que l'album d'origine).
 */
export function pickAlbumLinks(editions: { barcode?: string | null; urls: string[] }[], country: Country, barcode?: string): ExactLinks {
  const bare = (code?: string | null) => (code ?? '').replace(/^0+/, '')
  const votes = new Map<ServiceId, Map<string, number>>()
  for (const e of editions) {
    const mine = !!bare(barcode) && bare(e.barcode) === bare(barcode)
    const seen = new Set<string>()
    for (const url of e.urls) {
      const l = albumLink(url, country)
      // Un même album est souvent noté deux fois sur une édition (écoute et achat).
      if (!l || seen.has(l.url)) continue
      seen.add(l.url)
      const byUrl = votes.get(l.id) ?? new Map<string, number>()
      byUrl.set(l.url, (byUrl.get(l.url) ?? 0) + (mine ? 1000 : 1))
      votes.set(l.id, byUrl)
    }
  }
  const links: ExactLinks = {}
  for (const [id, byUrl] of votes) links[id] = [...byUrl].sort((a, b) => b[1] - a[1])[0][0]
  return links
}

const PROVIDERS: [RegExp, ServiceId][] = [
  [/^netflix/i, 'netflix'],
  [/^amazon prime video/i, 'prime'],
  [/^canal\s?\+/i, 'canal'],
  [/^disney/i, 'disney'],
  [/^(hbo max|max$)/i, 'hbomax'],
  [/^apple tv/i, 'appletv'],
  [/^arte/i, 'arte'],
]
/** Service d'après son nom chez JustWatch. Une chaîne en option (« HBO Max Amazon Channel ») demande un autre abonnement : ignorée. */
export function serviceOfProvider(name: string): ServiceId | undefined {
  return /channel/i.test(name) ? undefined : PROVIDERS.find(([re]) => re.test(name.trim()))?.[1]
}
