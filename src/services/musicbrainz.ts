import { barcodeVariants } from '../lib/barcode'
import { HttpError, Throttle, throttledJson, type Priority } from '../lib/throttle'
import { fuzzyTerms } from '../lib/fuzzy'
import { normalizeText, similarity } from '../lib/text'

// Accès à MusicBrainz (https://musicbrainz.org), la base musicale libre.
//
// Règles d'usage respectées :
// - au maximum 1 requête par seconde (on prend 1,1 s de marge) via une file d'attente unique ;
// - User-Agent : MusicBrainz demande un User-Agent identifiable. Un navigateur web ne permet pas
//   à un site de le modifier ; c'est donc celui du navigateur qui est envoyé. D'après la doc
//   MusicBrainz, seuls les User-Agent vides ou génériques (Java, Python-urllib…) sont bridés :
//   le nôtre passe. Le vrai garde-fou, c'est la limite par adresse IP, que la file respecte.

const API = 'https://musicbrainz.org/ws/2'
/** File d'attente MusicBrainz (exportée pour le diagnostic). */
export const mbThrottle = new Throttle(1100, {
  // Mesuré le 30/12/2026 : à une demande par 1,3 s, 6 sur 10 refusées (503, zone « global » : tout le site est saturé,
  // pas notre adresse) ; sur 10 recherches, la réponse est venue au 3e ou 4e essai. MusicBrainz invite à revenir après 1 s (Retry-After: 1) :
  // on insiste donc plus longtemps, toujours au rythme de la file. Au pire environ 15 s devant l'écran, 1 min en fond.
  busyDelaysMs: {
    high: [1500, 1500, 1500, 1500, 1500, 1500, 1500],
    normal: [2000, 2000, 3000, 3000, 4000, 4000, 5000, 5000, 6000, 8000],
  },
})

/** Identifiant MusicBrainz réservé aux compilations multi-artistes. */
export const VARIOUS_ARTISTS_ID = '89ad4ac3-39f7-470e-963a-56509c546377'

export interface MbArtistCredit {
  name: string
  joinphrase?: string
  artist: { id: string; name: string; 'sort-name': string }
}

export interface MbTag {
  name: string
  count: number
}

export interface MbRelease {
  id: string
  title: string
  score?: number
  status?: string
  date?: string
  country?: string
  barcode?: string | null
  packaging?: string | null
  'text-representation'?: { language?: string | null; script?: string | null }
  'artist-credit'?: MbArtistCredit[]
  'release-group'?: { id: string; title?: string; 'primary-type'?: string; 'secondary-types'?: string[] }
  'label-info'?: { 'catalog-number'?: string | null; label?: { name: string } | null }[]
  media?: { format?: string | null; 'track-count'?: number }[]
  tags?: MbTag[]
}

export interface MbReleaseGroup {
  id: string
  title: string
  score?: number
  'first-release-date'?: string
  'primary-type'?: string
  'secondary-types'?: string[]
  'artist-credit'?: MbArtistCredit[]
  releases?: { id: string; title: string; status?: string }[]
  tags?: MbTag[]
  genres?: MbTag[]
  /** Note des utilisateurs (sur 5) et nombre de votes. */
  rating?: { value: number | null; 'votes-count': number }
}

function get<T>(path: string, params: Record<string, string>, priority: Priority = 'normal'): Promise<T> {
  const query = new URLSearchParams({ ...params, fmt: 'json' })
  return throttledJson<T>(mbThrottle, `${API}/${path}?${query}`, { headers: { Accept: 'application/json' } }, priority)
}

/** Échappe un texte pour la recherche MusicBrainz (syntaxe Lucene). */
function quote(text: string): string {
  return `"${text.replace(/[\\"]/g, '\\$&')}"`
}

/** Toutes les éditions connues pour ce code-barres (avec ou sans le 0 initial). */
export async function searchReleasesByBarcode(barcode: string, priority: Priority = 'normal'): Promise<MbRelease[]> {
  const query = `barcode:(${barcodeVariants(barcode).join(' OR ')})`
  const data = await get<{ releases?: MbRelease[] }>('release/', { query, limit: '25' }, priority)
  return data.releases ?? []
}

/** Éditions portant ce numéro de catalogue (« WIGCD162 »), pour cet artiste si on le connaît. */
export async function searchReleasesByCatno(catno: string, artist?: string, priority: Priority = 'normal'): Promise<MbRelease[]> {
  const parts = [`catno:${quote(catno.trim())}`]
  if (artist?.trim()) parts.push(`artist:${quote(artist.trim())}`)
  const data = await get<{ releases?: MbRelease[] }>('release/', { query: parts.join(' AND '), limit: '25' }, priority)
  return data.releases ?? []
}

/** Recherche d'albums par artiste et/ou titre (un résultat par album, pas par édition). */
export async function searchReleaseGroups(artist: string, title: string): Promise<MbReleaseGroup[]> {
  const parts: string[] = []
  if (title.trim()) parts.push(`releasegroup:${quote(title.trim())}`)
  if (artist.trim()) parts.push(`artist:${quote(artist.trim())}`)
  if (!parts.length) return []
  const data = await get<{ 'release-groups'?: MbReleaseGroup[] }>('release-group/', { query: parts.join(' AND '), limit: '15' }, 'high')
  const found = data['release-groups'] ?? []
  if (found.length) return found
  // Rien avec l'orthographe exacte : on retente en acceptant des fautes de frappe (« Beatls », « Abey Road »).
  const query = fuzzyReleaseGroupQuery(artist, title)
  if (!query) return []
  const again = await get<{ 'release-groups'?: MbReleaseGroup[] }>('release-group/', { query, limit: '15' }, 'high')
  return again['release-groups'] ?? []
}

/** Un album cherché : artiste (vide : inconnu, ou compilation) et titre. */
export interface WantedAlbum {
  artist: string
  title: string
}

/** Albums par demande groupée : MusicBrainz rend 100 résultats au plus, un album connu en occupe une dizaine. */
const GROUPED = 8
/** Sans artiste, un titre courant ramène bien plus de résultats. */
const GROUPED_NO_ARTIST = 4

const plain = (s: string) => normalizeText(s) || s.toLowerCase().trim()
const sameArtist = (rg: MbReleaseGroup, artist: string) => {
  const [a, b] = [plain(creditText(rg['artist-credit'])), plain(artist)]
  return !b || a.includes(b) || b.includes(a) || similarity(a, b) >= 0.5
}
/** Les résultats d'une demande groupée qui répondent à cet album : du titre le plus proche au plus lointain, l'album avant le single. */
function answersFor(wanted: WantedAlbum, groups: MbReleaseGroup[], anyArtist = false): MbReleaseGroup[] {
  const title = plain(wanted.title)
  return groups
    .map((rg) => {
      const found = plain(rg.title)
      const near = found === title ? 1 : similarity(rg.title, wanted.title)
      const artist = sameArtist(rg, wanted.artist)
      const kind = rg['primary-type'] === 'Album' && !rg['secondary-types']?.length ? 0.02 : 0
      return {
        rg,
        keep: (near >= 0.6 || ` ${found} `.includes(` ${title} `)) && (artist || anyArtist),
        rank: near + kind + (artist ? 1 : 0),
      }
    })
    .filter((x) => x.keep)
    .sort((a, b) => b.rank - a.rank)
    .map((x) => x.rg)
}
const isClose = (wanted: WantedAlbum, rg?: MbReleaseGroup) =>
  !!rg && (plain(rg.title) === plain(wanted.title) || similarity(rg.title, wanted.title) >= 0.6)

/**
 * Cherche plusieurs albums en peu de demandes (toute une photo). MusicBrainz n'accepte qu'une demande par seconde et en
 * refuse souvent plus de la moitié : 23 disques un par un prenaient plusieurs minutes (Florian, 01/01/2027).
 * Une promesse par album, tenue dès que sa réponse est là. Les albums non trouvés ont une 2e demande groupée, qui
 * accepte les fautes de lecture, ou le titre seul, comme la recherche d'un seul album.
 */
export function searchManyReleaseGroups(wanted: WantedAlbum[]): Promise<MbReleaseGroup[]>[] {
  const ask = async (queries: string[]): Promise<MbReleaseGroup[]> => {
    const query = queries.filter(Boolean).join(' OR ')
    if (!query) return []
    const go = () => get<{ 'release-groups'?: MbReleaseGroup[] }>('release-group/', { query, limit: '100' }, 'high')
    // Une demande perdue, ce sont huit disques sans réponse : si le site est resté saturé, on insiste une fois de plus.
    const data = await go().catch((e: unknown) => {
      if (e instanceof HttpError && e.status === 503) return go()
      throw e
    })
    return data['release-groups'] ?? []
  }
  const exact = (w: WantedAlbum) =>
    w.title.trim() ? `(releasegroup:${quote(w.title.trim())}${w.artist.trim() ? ` AND artist:${quote(w.artist.trim())}` : ''})` : ''
  const wider = (w: WantedAlbum) => {
    const fuzzy = fuzzyReleaseGroupQuery(w.artist, w.title)
    return [fuzzy && `(${fuzzy})`, w.artist.trim() && exact({ artist: '', title: w.title })].filter(Boolean).join(' OR ')
  }

  const out: Promise<MbReleaseGroup[]>[] = new Array(wanted.length)
  const group = (indexes: number[], size: number) => {
    for (let i = 0; i < indexes.length; i += size) {
      const mine = indexes.slice(i, i + size)
      const first = ask(mine.map((n) => exact(wanted[n])))
      const second = first.then((groups) => {
        const missing = mine.map((n) => wanted[n]).filter((w) => !isClose(w, answersFor(w, groups)[0]))
        return missing.length ? ask(missing.map(wider)) : []
      })
      // Chaque album rapporte lui-même l'erreur : ici, elle ne doit pas rester sans personne pour la lire.
      second.catch(() => {})
      for (const n of mine)
        out[n] = first.then(async (groups) => {
          const found = answersFor(wanted[n], groups)
          if (isClose(wanted[n], found[0])) return found
          const more = answersFor(wanted[n], await second, true)
          return [...new Map([...more, ...found].map((rg) => [rg.id, rg])).values()]
        })
    }
  }
  const all = wanted.map((_, n) => n)
  group(
    all.filter((n) => wanted[n].artist.trim()),
    GROUPED,
  )
  group(
    all.filter((n) => !wanted[n].artist.trim()),
    GROUPED_NO_ARTIST,
  )
  return out
}

/** Recherche MusicBrainz « avec fautes » : chaque mot de 4 lettres ou plus accepte jusqu'à 2 lettres de différence. */
export function fuzzyReleaseGroupQuery(artist: string, title: string): string {
  const field = (name: string, text: string) => {
    const words = fuzzyTerms(text)
    return words.length ? `${name}:(${words.join(' AND ')})` : ''
  }
  return [field('releasegroup', title), field('artist', artist)].filter(Boolean).join(' AND ')
}

/** Détails d'un album : date de première sortie et genres. */
export function lookupReleaseGroup(id: string, priority: Priority = 'normal'): Promise<MbReleaseGroup> {
  return get<MbReleaseGroup>(`release-group/${id}`, { inc: 'genres+tags+artist-credits+ratings' }, priority)
}

/** Les éditions d'un album (100 au plus) : support, label, pays, code-barres. */
export async function releasesOfGroup(id: string, priority: Priority = 'high'): Promise<MbRelease[]> {
  const data = await get<{ releases?: MbRelease[] }>('release', { 'release-group': id, inc: 'labels+media', limit: '100' }, priority)
  return data.releases ?? []
}

/** La page Discogs d'un album (toutes ses éditions en vente), si MusicBrainz la connaît. */
export async function discogsPageOfGroup(id: string, priority: Priority = 'high'): Promise<string | undefined> {
  const data = await get<{ relations?: { type: string; url?: { resource: string } }[] }>(
    `release-group/${id}`,
    { inc: 'url-rels' },
    priority,
  )
  const url = data.relations?.find((r) => r.type === 'discogs')?.url?.resource
  return url && /^https:\/\/www\.discogs\.com\/master\/\d+$/.test(url) ? url : undefined
}

/** Les liens vers d'autres sites (écoute, achat) de toutes les éditions d'un album (100 au plus). */
export async function albumUrls(id: string, priority: Priority = 'high'): Promise<{ barcode?: string | null; urls: string[] }[]> {
  type Linked = { barcode?: string | null; relations?: { ended?: boolean; url?: { resource: string } }[] }
  const data = await get<{ releases?: Linked[] }>('release', { 'release-group': id, inc: 'url-rels', limit: '100' }, priority)
  return (data.releases ?? []).map((r) => ({
    barcode: r.barcode,
    urls: (r.relations ?? []).flatMap((x) => (x.url && !x.ended ? [x.url.resource] : [])),
  }))
}

export interface MbArtist {
  id: string
  name: string
  'sort-name': string
  country?: string | null
  area?: { name: string; 'iso-3166-1-codes'?: string[] } | null
  genres?: MbTag[]
  tags?: MbTag[]
}

/** Détails d'une édition : langue des textes et types de l'album (BO, live…). */
export function lookupRelease(id: string): Promise<MbRelease> {
  return get<MbRelease>(`release/${id}`, { inc: 'release-groups' })
}

/** Durée totale d'une édition, en minutes (somme des pistes connues ; rien si aucune durée). */
export async function releaseLengthMin(id: string, priority: Priority = 'normal'): Promise<number | undefined> {
  const r = await get<{ media?: { tracks?: { length?: number | null }[] }[] }>(`release/${id}`, { inc: 'recordings' }, priority)
  return sumTrackMinutes(r.media ?? [])
}

export function sumTrackMinutes(media: { tracks?: { length?: number | null }[] }[]): number | undefined {
  const ms = media.flatMap((m) => m.tracks ?? []).reduce((s, tr) => s + (tr.length ?? 0), 0)
  return ms > 0 ? Math.max(1, Math.round(ms / 60000)) : undefined
}

/** Recherche d'un artiste par son nom (pour connaître son nom de tri : « Baez, Joan »). */
export async function searchArtists(name: string): Promise<(MbArtist & { score?: number; type?: string })[]> {
  const data = await get<{ artists?: (MbArtist & { score?: number; type?: string })[] }>('artist/', {
    query: `artist:${quote(name)}`,
    limit: '5',
  })
  return data.artists ?? []
}

/**
 * Les albums d'un artiste par son nom, en UNE demande (100 au plus) : sert à repérer ceux qui te manquent.
 * (Avant le 19/12/2026 : deux demandes par artiste, identifiant puis albums, soit 2,2 s par artiste.)
 */
export async function searchArtistAlbums(name: string): Promise<MbReleaseGroup[]> {
  const query = `artist:${quote(name.trim())} AND primarytype:album`
  const data = await get<{ 'release-groups'?: MbReleaseGroup[] }>('release-group/', { query, limit: '100' })
  return data['release-groups'] ?? []
}

/** Fiche d'un artiste : pays et genres (utile quand ses albums n'ont pas de genre). */
export function lookupArtist(id: string): Promise<MbArtist> {
  return get<MbArtist>(`artist/${id}`, { inc: 'genres+tags' })
}

/** Artiste affiché, ex. « Simon & Garfunkel » ou « Daft Punk feat. Pharrell Williams ». */
export function creditText(credits: MbArtistCredit[] | undefined): string {
  return (credits ?? [])
    .map((c) => c.name + (c.joinphrase ?? ''))
    .join('')
    .trim()
}

/** Adresses des pochettes sur Cover Art Archive (l'édition exacte d'abord, puis l'album en général). */
export function coverArtUrls(releaseId: string | undefined, releaseGroupId: string | undefined): string[] {
  const urls: string[] = []
  if (releaseId) urls.push(`https://coverartarchive.org/release/${releaseId}/front-250`)
  if (releaseGroupId) urls.push(`https://coverartarchive.org/release-group/${releaseGroupId}/front-250`)
  return urls
}
