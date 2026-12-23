import { barcodeVariants } from '../lib/barcode'
import { Throttle, throttledJson, throttledText, type Priority } from '../lib/throttle'
import { settings } from './settings'

// Accès à Discogs (https://www.discogs.com), qui a des genres/styles plus fins que MusicBrainz
// et connaît souvent des éditions françaises absentes de MusicBrainz.
//
// - Il faut un « jeton personnel » (gratuit) saisi dans les Réglages. Il reste sur ton appareil.
// - Limite Discogs : 60 requêtes par minute, en comptant la question préalable que le navigateur pose avant chaque
//   envoi (une par adresse). Donc : lectures avec le jeton dans l'adresse (pas de question préalable), un appel toutes
//   les 1,1 s, un envoi compte double, et « trop de demandes » arrête toute la file 1 min (fenêtre glissante d'une minute).

const API = 'https://api.discogs.com'
/** File d'attente Discogs (exportée pour le diagnostic). */
export const dgThrottle = new Throttle(1100, { preflightCost: true, busyPauseMs: 60_000 })

export interface DgSearchResult {
  id: number
  type: 'release' | 'master' | string
  /** Format « Artiste - Titre ». */
  title: string
  year?: string
  country?: string
  label?: string[]
  catno?: string
  genre?: string[]
  style?: string[]
  format?: string[]
  format_quantity?: number
  barcode?: string[]
  cover_image?: string
  thumb?: string
  master_id?: number
}

export interface DgMaster {
  id: number
  year?: number
  title: string
}

export function hasDiscogsToken(): boolean {
  return settings.discogsToken.trim().length > 0
}

/**
 * Lecture : le jeton passe dans l'adresse (méthode prévue par Discogs) plutôt que dans un en-tête, pour que le
 * navigateur n'ait pas à poser sa question préalable, qui compte dans la limite de Discogs.
 */
function get<T>(path: string, params: Record<string, string> = {}, priority: Priority = 'normal'): Promise<T> {
  const query = new URLSearchParams({ ...params, token: settings.discogsToken.trim() })
  return throttledJson<T>(dgThrottle, `${API}${path}?${query}`, {}, priority)
}

/** Éditions Discogs pour ce code-barres. On essaie les deux écritures (avec/sans 0 initial). */
export async function searchByBarcode(barcode: string, priority: Priority = 'normal'): Promise<DgSearchResult[]> {
  // Discogs indexe les UPC sur 12 chiffres : on commence par la forme la plus courte.
  for (const code of barcodeVariants(barcode).reverse()) {
    const data = await get<{ results?: DgSearchResult[] }>('/database/search', { barcode: code, type: 'release', per_page: '25' }, priority)
    if (data.results?.length) return data.results
  }
  return []
}

/** Éditions Discogs portant ce numéro de catalogue, pour cet artiste si on le connaît. */
export async function searchByCatno(catno: string, artist?: string, priority: Priority = 'normal'): Promise<DgSearchResult[]> {
  const params: Record<string, string> = { catno: catno.trim(), type: 'release', per_page: '25' }
  if (artist?.trim()) params.artist = artist.trim()
  const data = await get<{ results?: DgSearchResult[] }>('/database/search', params, priority)
  return data.results ?? []
}

/** Recherche d'albums (« masters ») par artiste et titre ; à défaut, d'éditions. */
export async function searchByText(artist: string, title: string, priority: Priority = 'normal'): Promise<DgSearchResult[]> {
  const params: Record<string, string> = { per_page: '15' }
  if (artist.trim()) params.artist = artist.trim()
  if (title.trim()) params.release_title = title.trim()
  const masters = await get<{ results?: DgSearchResult[] }>('/database/search', { ...params, type: 'master' }, priority)
  if (masters.results?.length) return masters.results
  const releases = await get<{ results?: DgSearchResult[] }>('/database/search', { ...params, type: 'release' }, priority)
  return releases.results ?? []
}

/** Fiche « master » (l'album, toutes éditions confondues) : donne l'année de sortie d'origine. */
export function getMaster(id: number, priority: Priority = 'normal'): Promise<DgMaster> {
  return get<DgMaster>(`/masters/${id}`, {}, priority)
}

/** Fiche complète d'une édition (genres, styles, code-barres, pochette). Jeton requis. */
export interface DgRelease {
  id: number
  title: string
  year?: number
  country?: string
  master_id?: number
  genres?: string[]
  styles?: string[]
  images?: { type?: string; uri?: string; uri150?: string }[]
  identifiers?: { type?: string; value?: string }[]
}
export function getRelease(id: number, priority: Priority = 'normal'): Promise<DgRelease> {
  return get<DgRelease>(`/releases/${id}`, {}, priority)
}

// --- Ta collection Discogs (jeton requis) ---

/** Nom d'utilisateur Discogs du jeton. */
export async function identity(): Promise<string> {
  return (await get<{ username: string }>('/oauth/identity', {}, 'high')).username
}

/** Un disque de ta collection, tel que Discogs le donne (« basic_information » = fiche courte de l'édition). */
export interface DgCollectionRelease {
  id: number
  rating?: number
  date_added?: string
  notes?: { field_id: number; value: string }[]
  basic_information: {
    id: number
    master_id?: number
    title: string
    year?: number
    cover_image?: string
    formats?: { name: string; qty?: string; descriptions?: string[] }[]
    labels?: { name: string; catno?: string }[]
    artists?: { name: string; anv?: string; join?: string }[]
    genres?: string[]
    styles?: string[]
  }
}

/** Une page (100 disques au plus) de tout ce que contient ta collection (dossier 0 = « All »). */
export function collectionPage(
  username: string,
  page: number,
): Promise<{ pagination: { page: number; pages: number; items: number }; releases: DgCollectionRelease[] }> {
  return get(`/users/${encodeURIComponent(username)}/collection/folders/0/releases`, { page: String(page), per_page: '100' }, 'high')
}

/** Les champs de notes de ta collection (« Media Condition », « Sleeve Condition », « Notes »…), par numéro. */
export async function collectionFields(username: string): Promise<Map<number, string>> {
  const r = await get<{ fields?: { id: number; name: string }[] }>(`/users/${encodeURIComponent(username)}/collection/fields`, {}, 'high')
  return new Map((r.fields ?? []).map((f) => [f.id, f.name]))
}

// --- Envoyer vers ta collection Discogs (jeton requis, seulement ton propre compte) ---

/** Demande d'écriture (POST) : Discogs répond parfois sans contenu (204). Pas de nouvel essai, sauf si Discogs est saturé. */
async function post<T>(path: string, body: Record<string, unknown>, params: Record<string, string> = {}): Promise<T | undefined> {
  const query = new URLSearchParams(params)
  const text = await throttledText(dgThrottle, `${API}${path}${query.toString() ? '?' + query.toString() : ''}`, {
    method: 'POST',
    headers: { Authorization: `Discogs token=${settings.discogsToken.trim()}`, 'Content-Type': 'application/json' },
    body: JSON.stringify(body),
  })
  return text.trim() ? (JSON.parse(text) as T) : undefined
}

const instancePath = (username: string, releaseId: number, instanceId: number) =>
  `/users/${encodeURIComponent(username)}/collection/folders/1/releases/${releaseId}/instances/${instanceId}`

/** Ajoute une édition dans le dossier « Uncategorized » (n° 1) ; rend le numéro de l'exemplaire créé. */
export async function addToCollection(username: string, releaseId: number): Promise<number | undefined> {
  const r = await post<{ instance_id?: number }>(`/users/${encodeURIComponent(username)}/collection/folders/1/releases/${releaseId}`, {})
  return r?.instance_id
}

/** Ta note (1 à 5) sur cet exemplaire. */
export async function rateInstance(username: string, releaseId: number, instanceId: number, rating: number): Promise<void> {
  await post(instancePath(username, releaseId, instanceId), { rating })
}

/** Remplit un champ de notes (ex. « Notes ») de cet exemplaire. */
export async function setInstanceField(
  username: string,
  releaseId: number,
  instanceId: number,
  fieldId: number,
  value: string,
): Promise<void> {
  await post(`${instancePath(username, releaseId, instanceId)}/fields/${fieldId}`, { value }, { value })
}

// --- Marché Discogs (valeur des disques) ---

export interface DgMarketStats {
  num_for_sale?: number
  lowest_price?: { value: number; currency: string } | null
  blocked_from_sale?: boolean
}

/**
 * Prix le plus bas en vente (dans la monnaie choisie) et nombre d'exemplaires en vente. Jeton requis :
 * Discogs refuse toute demande sans jeton (« You must authenticate », constaté le 08/12/2026).
 */
export function marketStats(releaseId: number, priority: Priority = 'normal'): Promise<DgMarketStats> {
  return get<DgMarketStats>(`/marketplace/stats/${releaseId}`, { curr_abbr: settings.currency }, priority)
}

/** Prix conseillés selon l'état (« Very Good Plus (VG+) »…). Jeton + paramètres de vendeur remplis sur Discogs. */
export type DgPriceSuggestions = Record<string, { currency: string; value: number }>
export function priceSuggestions(releaseId: number, priority: Priority = 'normal'): Promise<DgPriceSuggestions> {
  return get<DgPriceSuggestions>(`/marketplace/price_suggestions/${releaseId}`, {}, priority)
}

/** Vérifie que le jeton fonctionne (utilisé dans les Réglages). */
export async function testToken(): Promise<boolean> {
  try {
    await get('/oauth/identity', {}, 'high')
    return true
  } catch {
    return false
  }
}

/** Sépare « Artiste - Titre » en deux. */
export function splitDiscogsTitle(full: string): { artist: string; title: string } {
  const i = full.indexOf(' - ')
  if (i < 0) return { artist: '', title: full.trim() }
  return { artist: full.slice(0, i).trim(), title: full.slice(i + 3).trim() }
}

/** Discogs renvoie une image « spacer.gif » quand il n'a pas de pochette. */
export function usableCover(url: string | undefined): string | undefined {
  if (!url || url.includes('spacer.gif')) return undefined
  return url
}
