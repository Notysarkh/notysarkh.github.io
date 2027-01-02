import { Capacitor, CapacitorHttp } from '@capacitor/core'
import type { Cd } from '../db/types'
import { t } from '../i18n'
import {
  boxFilms,
  episodeChoices,
  filmChoice,
  firstChoice,
  isFilmBox,
  jellyfinTypes,
  matchItem,
  playersOf,
  seasonsOfItem,
  serverUrl,
  type Choice,
  type JellyfinItem,
  type JellyfinSession,
  type Player,
} from '../lib/jellyfin'
import { COMPARED } from '../lib/jellyfinCompare'
import { bookFileName, compareBooks, homeBook } from '../lib/jellyfinBooks'
import { mediaOf, type MediaKind } from '../lib/media'
import { APP_VERSION } from '../version'
import { saveSetting, settings } from './settings'

// « Chez moi » : MediaMwa commande le serveur Jellyfin de la maison, qui fait lire la télé ou la chaîne.
// Dans les applis seulement : un site en https n'a pas le droit de parler à une machine de la maison en http.
// Aucun mot de passe n'est demandé : la connexion rapide de Jellyfin (un code à 6 chiffres) donne un jeton à cet appareil.
// Le jeton reste ici, comme les clés : ni sauvegarde, ni foyer, ni message d'erreur.

export interface JellyfinAccount {
  url: string
  token: string
  userId: string
  /** Nom du serveur et de la personne, pour les Réglages. */
  server: string
  user: string
  /** Cet appareil, aux yeux du serveur. */
  device: string
}

export const jellyfinAvailable = (): boolean => Capacitor.isNativePlatform()

export class JellyfinError extends Error {}
const unreachable = () => new JellyfinError(t('Jellyfin ne répond pas : même Wi-Fi que le serveur ? Serveur allumé ?'))

interface Target {
  url: string
  device: string
  token?: string
}

/** Qui demande, et le jeton (pas de guillemet dans ces valeurs : ils les délimitent). */
function authorization(to: Target): string {
  const who = `MediaBrowser Client="MediaMwa", Device="MediaMwa", DeviceId="${to.device}", Version="${APP_VERSION}"`
  return to.token ? `${who}, Token="${to.token}"` : who
}

async function call<T>(to: Target, method: 'GET' | 'POST' | 'DELETE', path: string, body?: object): Promise<T> {
  const r = await CapacitorHttp.request({
    method,
    url: to.url + path,
    headers: {
      Accept: 'application/json',
      Authorization: authorization(to),
      ...(method === 'POST' ? { 'Content-Type': 'application/json' } : {}),
    },
    // Les commandes n'ont pas de corps et répondent à vide : un corps « {} » et une réponse en texte passent partout.
    ...(method === 'POST' ? { data: body ?? {} } : {}),
    responseType: 'text',
    // Une redirection emmènerait le jeton ailleurs.
    disableRedirects: true,
    connectTimeout: 6_000,
    readTimeout: 25_000,
  }).catch(() => {
    throw unreachable()
  })
  if (r.status === 401 && to.token) throw new JellyfinError(t('Jellyfin a oublié cet appareil : reconnecte-le dans les Réglages.'))
  if (r.status === 403) throw new JellyfinError(t('Ton compte Jellyfin n’a pas le droit de commander cet appareil.'))
  if (r.status === 404) throw new JellyfinError(t('Ce lecteur n’est plus là : rouvre Jellyfin dessus.'))
  if (r.status < 200 || r.status >= 300) throw unreachable()
  if (typeof r.data !== 'string') return r.data as T
  try {
    return (r.data ? JSON.parse(r.data) : undefined) as T
  } catch {
    return undefined as T
  }
}

// --- Connexion ---

export interface PendingLink {
  to: Target
  server: string
  code: string
  secret: string
}

/** Première moitié : le serveur répond et donne le code à taper dans Jellyfin. */
export async function startLink(text: string): Promise<PendingLink> {
  const parsed = serverUrl(text)
  if ('error' in parsed)
    throw new JellyfinError(
      parsed.error === 'public'
        ? t('Adresse hors de la maison : il faut https:// au début.')
        : t('Adresse illisible : par exemple 192.168.1.20'),
    )
  const to: Target = { url: parsed.url, device: settings.jellyfin?.device ?? `mediamwa-${crypto.randomUUID()}` }
  const info = await call<{ ServerName?: string; ProductName?: string; Version?: string } | undefined>(to, 'GET', '/System/Info/Public')
  if (!info || typeof info !== 'object' || !info.Version) throw new JellyfinError(t('Ce n’est pas un serveur Jellyfin.'))
  // (selon la plateforme, « true » arrive lu ou en texte)
  if (String(await call<unknown>(to, 'GET', '/QuickConnect/Enabled')) !== 'true')
    throw new JellyfinError(t('Active « Connexion rapide » dans le tableau de bord de Jellyfin (Général), puis réessaie.'))
  const r = await call<{ Code: string; Secret: string }>(to, 'POST', '/QuickConnect/Initiate')
  if (!r?.Code || !r.Secret) throw unreachable()
  return { to, server: info.ServerName || 'Jellyfin', code: r.Code, secret: r.Secret }
}

/** Seconde moitié, à redemander jusqu'à « vrai » : le code a été accepté dans Jellyfin. */
export async function finishLink(p: PendingLink): Promise<boolean> {
  const state = await call<{ Authenticated?: boolean }>(p.to, 'GET', `/QuickConnect/Connect?secret=${encodeURIComponent(p.secret)}`)
  if (!state?.Authenticated) return false
  const r = await call<{ AccessToken?: string; User?: { Id?: string; Name?: string } }>(
    p.to,
    'POST',
    '/Users/AuthenticateWithQuickConnect',
    {
      Secret: p.secret,
    },
  )
  if (!r?.AccessToken || !r.User?.Id) throw unreachable()
  library.clear()
  await saveSetting('jellyfin', {
    url: p.to.url,
    device: p.to.device,
    token: r.AccessToken,
    userId: r.User.Id,
    server: p.server,
    user: r.User.Name ?? '',
  })
  return true
}

/** Oublie le serveur ici, et le jeton chez lui s'il répond. */
export async function unlink(): Promise<void> {
  const account = settings.jellyfin
  await saveSetting('jellyfin', null)
  // Un autre compte aura d'autres « Vu ».
  await saveSetting('jellyfinSeen', null)
  library.clear()
  if (account) await call(account, 'POST', '/Sessions/Logout').catch(() => {})
}

// --- Lecture ---

function account(): JellyfinAccount {
  if (!settings.jellyfin) throw new JellyfinError(t('Jellyfin n’est pas connecté.'))
  return settings.jellyfin
}

const BOOKS = 'Book'
/** La bibliothèque, gardée dix minutes : ouvrir plusieurs fiches de suite ne la relit pas. */
const FRESH = 10 * 60_000
const library = new Map<string, { at: number; items: Promise<JellyfinItem[]> }>()

function itemsOf(types: string): Promise<JellyfinItem[]> {
  const known = library.get(types)
  if (known && Date.now() - known.at < FRESH) return known.items
  const a = account()
  const query = new URLSearchParams({
    userId: a.userId,
    recursive: 'true',
    includeItemTypes: types,
    // Un livre se reconnaît à son fichier et à son auteur.
    fields: types === BOOKS ? 'ProviderIds,Path,People' : 'ProviderIds,OriginalTitle',
    enableImages: 'false',
  })
  const items = call<{ Items?: JellyfinItem[] }>(a, 'GET', `/Items?${query}`).then((r) => r?.Items ?? [])
  library.set(types, { at: Date.now(), items })
  items.catch(() => library.delete(types))
  return items
}

/** Les univers à comparer, et ce que Jellyfin a de chacun. Un univers absent du serveur n'est pas comparé. */
export interface HomeLibrary {
  items: Partial<Record<MediaKind, JellyfinItem[]>>
  seasons: JellyfinItem[]
  at: number
}

/** Ce que la bibliothèque a d'un univers. */
export const homeItems = (media: MediaKind): Promise<JellyfinItem[]> => itemsOf(media === 'livre' ? BOOKS : jellyfinTypes({ media } as Cd))

/** Toute la bibliothèque. `again` : relue, même si elle vient de l'être. */
export async function readLibrary(again = false, universes: readonly MediaKind[] = COMPARED): Promise<HomeLibrary> {
  if (again) library.clear()
  // L'une après l'autre : un petit serveur répond mieux qu'à plusieurs demandes à la fois.
  const items: HomeLibrary['items'] = {}
  for (const media of universes) {
    const list = await homeItems(media)
    if (list.some((i) => i.Type !== 'BoxSet')) items[media] = list
  }
  const seasons = items.video?.some((i) => i.Type === 'Series') ? await itemsOf('Season') : []
  return { items, seasons, at: Math.min(...[...library.values()].map((x) => x.at)) }
}

/** Les saisons, relues : « toute vue » change avec chaque épisode. */
export function seasonsNow(): Promise<JellyfinItem[]> {
  library.delete('Season')
  return itemsOf('Season')
}

/** L'affiche d'un film ou d'un album, en petit. Elle est montrée, jamais gardée. Aucune image : vide. */
export async function posterOf(id: string, height = 180): Promise<string> {
  const a = account()
  const r = await CapacitorHttp.get({
    url: `${a.url}/Items/${encodeURIComponent(id)}/Images/Primary?maxHeight=${height}&quality=80&format=Jpg`,
    headers: { Authorization: authorization(a) },
    responseType: 'blob',
    disableRedirects: true,
    connectTimeout: 6_000,
    readTimeout: 10_000,
  }).catch(() => undefined)
  // (les applis rendent l'image en texte base64)
  return r?.status === 200 && typeof r.data === 'string' && r.data ? `data:image/jpeg;base64,${r.data}` : ''
}

/** Un film, une série, un album ou un livre, avec son texte et ses acteurs. */
export const withTexts = async (id: string): Promise<JellyfinItem | undefined> =>
  (await inside('/Items', { ids: id, fields: 'Overview,People' }))[0]
/** Une saison : son propre texte, quand elle en a un. */
export const seasonWithText = async (series: string, season: number): Promise<JellyfinItem | undefined> =>
  (await inside(`/Shows/${encodeURIComponent(series)}/Seasons`, { fields: 'Overview' })).find((s) => s.IndexNumber === season)

// --- « Vu » envoyé au serveur, seulement à la demande ---

/** Ce que mon compte sait d'un film. */
function myState(method: 'POST' | 'DELETE', id: string, state: object | string): Promise<void> {
  const query = new URLSearchParams({ userId: account().userId, ...(typeof state === 'string' && state ? { datePlayed: state } : {}) })
  const path = typeof state === 'string' ? `/UserPlayedItems/${encodeURIComponent(id)}` : `/UserItems/${encodeURIComponent(id)}/UserData`
  return call(account(), method, `${path}?${query}`, typeof state === 'string' ? undefined : state)
}
/** `at` : quand. Sans date connue, aucune n'est envoyée : le geste habituel de Jellyfin noterait aujourd'hui. */
export const sendPlayed = (id: string, at?: number): Promise<void> =>
  myState('POST', id, at ? new Date(at).toISOString() : { Played: true, PlayCount: 1, PlaybackPositionTicks: 0 })
/** Revient en arrière. Le serveur a oublié où le film en était : on le lui redit. */
export async function takePlayedBack(id: string, position = 0): Promise<void> {
  await myState('DELETE', id, '')
  if (position) await myState('POST', id, { PlaybackPositionTicks: position })
}

export interface AtHome {
  /** Un seul pour un film ou un album ; les films d'un coffret, les épisodes d'une série. */
  choices: Choice[]
  first: Choice
}

/** Le contenu d'une collection Jellyfin, ou les épisodes d'une série (relus à chaque fois : « vu » change). */
async function inside(path: string, query: Record<string, string> = {}): Promise<JellyfinItem[]> {
  const a = account()
  const q = new URLSearchParams({ userId: a.userId, enableImages: 'false', ...query })
  return (await call<{ Items?: JellyfinItem[] }>(a, 'GET', `${path}?${q}`))?.Items ?? []
}

/** Les mêmes films, avec où on en est maintenant : la bibliothèque gardée dix minutes ne le sait plus. */
async function fresh(films: JellyfinItem[]): Promise<JellyfinItem[]> {
  if (!films.some((f) => f.Type === 'Movie')) return films
  const now = await inside('/Items', { ids: films.map((f) => f.Id).join(',') }).catch(() => [])
  return films.map((f) => now.find((n) => n.Id === f.Id) ?? f)
}

async function choicesFrom(cd: Cd, items: JellyfinItem[]): Promise<Choice[]> {
  if (isFilmBox(cd)) {
    const { films, collection } = boxFilms(cd, items)
    const listed = collection ? (await inside('/Items', { parentId: collection.Id })).filter((i) => i.Type === 'Movie') : []
    const list = listed.length ? listed : films
    if (list.length) return (await fresh(list)).map(filmChoice)
  }
  const item = matchItem(cd, items)
  if (!item) return []
  return item.Type === 'Series'
    ? episodeChoices(await inside(`/Shows/${encodeURIComponent(item.Id)}/Episodes`))
    : (await fresh([item])).map(filmChoice)
}

/** Ce que Jellyfin a de cette fiche. Absent, la bibliothèque est relue une fois : le film vient peut-être d'y être ajouté. */
export async function findAtHome(cd: Cd): Promise<AtHome | undefined> {
  const types = jellyfinTypes(cd)
  if (!types) return undefined
  const cached = library.has(types)
  let choices = await choicesFrom(cd, await itemsOf(types))
  if (!choices.length && cached) {
    library.delete(types)
    choices = await choicesFrom(cd, await itemsOf(types))
  }
  const first = firstChoice(choices, seasonsOfItem(cd))
  return first && { choices, first }
}

// --- Ouvrir sur ce téléphone, dans une autre appli (services/openMedia.ts) ---

/**
 * L'adresse du fichier d'un film, SANS le jeton : elle part dans une autre appli. Jellyfin 12.4 la sert telle quelle.
 * Essayée d'abord : un serveur qui la refuserait laisserait l'appli vidéo sur un écran noir, sans explication.
 */
export async function videoAddress(id: string): Promise<string> {
  const url = `${account().url}/Videos/${encodeURIComponent(id)}/stream?static=true`
  const r = await CapacitorHttp.request({ method: 'HEAD', url, disableRedirects: true, connectTimeout: 6_000, readTimeout: 10_000 }).catch(
    () => {
      throw unreachable()
    },
  )
  if (r.status === 401 || r.status === 403) throw new JellyfinError(t('Ton serveur ne laisse pas une autre appli lire ce film.'))
  if (r.status < 200 || r.status >= 300) throw new JellyfinError(t('Jellyfin ne trouve plus ce fichier.'))
  return url
}

/** Dit au serveur où le film s'est arrêté, comme le fait tout lecteur : c'est lui qui note « vu », ou l'endroit où reprendre. */
export async function reportStopped(id: string, position: number): Promise<void> {
  const body = { ItemId: id, PositionTicks: Math.round(position) }
  await call(account(), 'POST', '/Sessions/Playing', body)
  await call(account(), 'POST', '/Sessions/Playing/Stopped', body)
}

export interface BookChoice {
  id: string
  label: string
  /** Nom du fichier, avec son extension. */
  file: string
}

/** Les fichiers de ce livre ; plusieurs pour une intégrale. Un doute ne propose rien : il se règle dans l'écran Jellyfin. */
export async function booksAtHome(cd: Cd): Promise<BookChoice[]> {
  const look = async () => compareBooks([cd], await homeItems('livre')).links.map((l) => homeBook(l.item))
  const cached = library.has(BOOKS)
  let books = await look()
  if (!books.length && cached) {
    library.delete(BOOKS)
    books = await look()
  }
  return books
    .sort((a, b) => (a.volume ?? 0) - (b.volume ?? 0))
    .map((b) => ({
      id: b.item.Id,
      label: [b.volume === undefined ? '' : t('Tome {n}', { n: b.volume }), b.title || b.series].filter(Boolean).join(' · '),
      file: bookFileName(b.item),
    }))
}

/** De quoi télécharger un livre ; l'en-tête reste entre MediaMwa et le serveur. */
export function bookAccess(id: string): { url: string; authorization: string } {
  const a = account()
  return { url: `${a.url}/Items/${encodeURIComponent(id)}/Download`, authorization: authorization(a) }
}

/** Les films et épisodes vus, le dernier vu d'abord. */
export const playedAtHome = (limit?: number): Promise<JellyfinItem[]> =>
  inside('/Items', {
    recursive: 'true',
    includeItemTypes: 'Movie,Episode',
    isPlayed: 'true',
    sortBy: 'DatePlayed',
    sortOrder: 'Descending',
    ...(limit ? { limit: String(limit) } : {}),
  })

/** Les films commencés et pas finis, le dernier regardé d'abord. */
export const startedAtHome = (): Promise<JellyfinItem[]> =>
  inside('/UserItems/Resume', { mediaTypes: 'Video', includeItemTypes: 'Movie', fields: 'ProviderIds,OriginalTitle', limit: '12' })

export async function listPlayers(cd: Pick<Cd, 'media'>): Promise<Player[]> {
  const a = account()
  const sessions = await call<JellyfinSession[]>(a, 'GET', `/Sessions?controllableByUserId=${encodeURIComponent(a.userId)}`)
  return playersOf(Array.isArray(sessions) ? sessions : [], mediaOf(cd) === 'cd' ? 'Audio' : 'Video', a.device)
}

/** De quoi parler au serveur sans la page : la notification de lecture (PlayerNotice.java). */
export function directAccess(): { url: string; authorization: string; user: string } {
  const a = account()
  return { url: a.url, authorization: authorization(a), user: a.userId }
}

/**
 * Lance un film, un épisode ou un album entier sur un lecteur. `at` : d'où le prendre (0 : du début).
 * Sans lui, chaque appli fait à sa façon : celle de la télé reprend seule, celle du navigateur repart du début.
 */
export function playOn(player: string, itemId: string, at?: number): Promise<void> {
  const query = new URLSearchParams({ playCommand: 'PlayNow', itemIds: itemId })
  if (at !== undefined) query.set('startPositionTicks', String(Math.round(at)))
  return call(account(), 'POST', `/Sessions/${encodeURIComponent(player)}/Playing?${query}`)
}

export function command(player: string, what: 'PlayPause' | 'Stop' | 'NextTrack' | 'PreviousTrack'): Promise<void> {
  return call(account(), 'POST', `/Sessions/${encodeURIComponent(player)}/Playing/${what}`)
}

/** Va à cet endroit du film. */
export function seek(player: string, at: number): Promise<void> {
  const query = new URLSearchParams({ seekPositionTicks: String(Math.round(at)) })
  return call(account(), 'POST', `/Sessions/${encodeURIComponent(player)}/Playing/Seek?${query}`)
}

/** Volume, langue, sous-titres. (La forme « /Command/SetVolume » de Jellyfin ne prend pas de valeur : tout va dans le corps.) */
export function tune(player: string, what: 'SetVolume' | 'SetAudioStreamIndex' | 'SetSubtitleStreamIndex', value: number): Promise<void> {
  const Arguments = { [what === 'SetVolume' ? 'Volume' : 'Index']: String(value) }
  return call(account(), 'POST', `/Sessions/${encodeURIComponent(player)}/Command`, { Name: what, Arguments })
}
