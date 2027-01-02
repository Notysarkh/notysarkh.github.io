import type { Cd } from '../db/types'
import { mediaOf } from './media'
import { sagaFromBoxTitle } from './saga'
import { isTv } from './seriesKind'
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
  /** Épisode : sa saison et son numéro (et le dernier, pour un fichier de deux épisodes). */
  ParentIndexNumber?: number | null
  IndexNumber?: number | null
  IndexNumberEnd?: number | null
  /** Épisode : le numéro de sa série. */
  SeriesId?: string | null
  /** Livre : le dossier de sa série (ou de la bibliothèque), son fichier, ses auteurs. */
  SeriesName?: string | null
  Path?: string | null
  People?: { Name?: string; Type?: string }[] | null
  Overview?: string | null
  RunTimeTicks?: number | null
  /** « Virtual » : épisode annoncé, mais sans fichier. */
  LocationType?: string
  UserData?: { Played?: boolean; PlaybackPositionTicks?: number; LastPlayedDate?: string | null } | null
}

/** Les types à demander pour un univers ; vide = rien à lancer sur un lecteur de la maison. */
export function jellyfinTypes(cd: Cd): string {
  const media = mediaOf(cd)
  return media === 'video' ? 'Movie,Series,BoxSet' : media === 'cd' ? 'MusicAlbum' : ''
}

/** Nom comparable. Sans fiche trouvée en ligne, Jellyfin garde le nom du fichier : « Titre (2001) [tmdbid-1] ». */
export const cleanName = (name?: string | null): string => (name ?? '').replace(/\s*(\[[^\]]*\]|\(\d{4}\))/g, '').trim()
export const plain = (name?: string | null) => normalizeText(cleanName(name))
/** Comparer toute la collection relit chaque nom des milliers de fois : simplifié une seule fois. */
const known = new WeakMap<JellyfinItem, string[]>()
export function names(i: JellyfinItem): string[] {
  let list = known.get(i)
  if (!list) known.set(i, (list = [i.Name, i.OriginalTitle].map(plain).filter(Boolean)))
  return list
}
export const idOf = (i: JellyfinItem, key: string) => i.ProviderIds?.[key]?.toLowerCase()
/** Ses numéros, sous la forme gardée sur une fiche. */
export function idsForSheet(i: JellyfinItem): Partial<Pick<Cd, 'tmdbId' | 'imdbId' | 'mbReleaseId' | 'mbReleaseGroupId'>> {
  const tmdb = idOf(i, 'Tmdb')
  const [imdb, release, group] = [idOf(i, 'Imdb'), idOf(i, 'MusicBrainzAlbum'), idOf(i, 'MusicBrainzReleaseGroup')]
  return {
    ...(tmdb && /^\d+$/.test(tmdb) ? { tmdbId: `${i.Type === 'Series' ? 'tv' : 'movie'}:${tmdb}` } : {}),
    ...(imdb ? { imdbId: imdb } : {}),
    ...(release ? { mbReleaseId: release } : {}),
    ...(group ? { mbReleaseGroupId: group } : {}),
  }
}
const one = (list: JellyfinItem[]) => (list.length === 1 ? list[0] : undefined)

/** Nom de la série, sans ce qui dit l'édition : « The Witcher, saison 2 », « Friends, l'intégrale des saisons 1 à 5 ». */
export const showName = (name: string) =>
  plain(name.replace(/[\s,:·\-–—(]*(?:(?:l['’])?int[ée]grale\b.*|coffret\b.*|saisons?\s*\d.*)$/i, ''))

/** Les films de ce titre ; à défaut, ceux dont il est la fin (« La Communauté de l'anneau »). Un mot seul : dans la saga seulement. */
function filmsTitled(title: string, movies: readonly JellyfinItem[], sagas: readonly string[]): JellyfinItem[] {
  const c = plain(title)
  if (!c) return []
  const exact = movies.filter((m) => names(m).includes(c))
  if (exact.length) return exact
  const long = c.includes(' ')
  return movies.filter((m) => names(m).some((n) => n.endsWith(` ${c}`) && (long || sagas.some((s) => n.startsWith(`${s} `)))))
}

/** Les saisons de la fiche ([] = toutes, ou on ne sait pas). */
export function seasonsOfItem(cd: Cd): number[] {
  if (cd.seasons?.length) return cd.seasons
  const n = cd.volume ?? Number(/\bsaison\s*(\d+)/i.exec(cd.title)?.[1])
  return isTv(cd) && Number.isFinite(n) ? [n] : []
}

/**
 * L'objet dans la bibliothèque : par son numéro (TMDB, IMDb, MusicBrainz), sinon par le même titre, et l'année ou l'artiste.
 * Au moindre doute (deux candidats), rien : mieux vaut « pas trouvé » que le mauvais film. Coffret de films : voir boxFilms.
 */
export function matchItem(cd: Cd, items: readonly JellyfinItem[]): JellyfinItem | undefined {
  const title = plain(cd.title)

  if (mediaOf(cd) === 'cd') {
    const group = cd.mbReleaseGroupId?.toLowerCase()
    const release = cd.mbReleaseId?.toLowerCase()
    const exact =
      items.find((i) => release && idOf(i, 'MusicBrainzAlbum') === release) ??
      items.find((i) => group && idOf(i, 'MusicBrainzReleaseGroup') === group)
    if (exact || !title) return exact
    const artist = normalizeText(cd.artist)
    return one(items.filter((i) => names(i).includes(title) && normalizeText(i.AlbumArtist ?? '') === artist))
  }

  // Chez TMDB, un film et une série peuvent porter le même numéro.
  const [, kind, tmdb] = /^(movie|tv):(\d+)$/.exec(cd.tmdbId ?? '') ?? []
  const show = isTv(cd)
  const type = show ? 'Series' : kind || cd.boxSet ? 'Movie' : undefined
  const imdb = cd.imdbId?.toLowerCase()
  const playable = items.filter((i) => i.Type !== 'BoxSet' && (!type || i.Type === type))
  const exact =
    playable.find((i) => tmdb && (kind === 'tv') === (i.Type === 'Series') && idOf(i, 'Tmdb') === tmdb) ??
    playable.find((i) => imdb && idOf(i, 'Imdb') === imdb)
  if (exact) return exact
  // Une saison : « The Witcher, saison 2 » est dans la série « The Witcher ». Son année n'est pas celle de la série.
  if (show) {
    const series = [cd.series ?? '', cd.title].flatMap((n) => [plain(n), showName(n)]).filter(Boolean)
    return one(playable.filter((i) => names(i).some((n) => series.includes(n))))
  }
  // Un coffret contient plusieurs films : son titre ne dit pas lequel lire.
  if (cd.boxSet) return undefined
  const same = filmsTitled(
    cd.title,
    playable.filter((i) => cd.series || names(i).includes(title)),
    [plain(cd.series)],
  )
  // Deux films du même nom : l'année tranche. Une année qui ne va pas veut dire un autre film.
  return one(same.filter((i) => !cd.year || !i.ProductionYear || Math.abs(i.ProductionYear - cd.year) <= 1))
}

/** Un coffret de films (ou une saga) : il se lit film par film. */
export const isFilmBox = (cd: Cd): boolean => mediaOf(cd) === 'video' && !!cd.boxSet && !isTv(cd)

const sagasOf = (cd: Cd) => [cd.series, cd.title].map((n) => plain(sagaFromBoxTitle(n ?? ''))).filter(Boolean)

/** Pour chaque titre écrit dans le coffret, ses films dans Jellyfin (vide : il n'y est pas). */
export const filmsOfTitles = (cd: Cd, movies: readonly JellyfinItem[]): JellyfinItem[][] =>
  (cd.contents ?? []).filter((c) => c.trim()).map((content) => filmsTitled(content, movies, sagasOf(cd)))

/**
 * Les films d'un coffret, dans son ordre. Ses titres d'abord (« La Communauté de l'anneau » est aussi la fin d'un titre plus long) ;
 * à défaut, la collection Jellyfin de la saga (à ouvrir), ou les films dont le titre commence par son nom.
 * La personne choisit ensuite : deux versions d'un film sont montrées toutes les deux.
 */
export function boxFilms(cd: Cd, items: readonly JellyfinItem[]): { films: JellyfinItem[]; collection?: JellyfinItem } {
  const movies = items.filter((i) => i.Type === 'Movie')
  const sagas = sagasOf(cd)
  const found = filmsOfTitles(cd, movies).flat()
  if (found.length) return { films: [...new Set(found)] }
  const collection = one(items.filter((i) => i.Type === 'BoxSet' && sagas.includes(plain(sagaFromBoxTitle(i.Name ?? '')))))
  const films = movies.filter((m) => names(m).some((n) => sagas.some((s) => n === s || n.startsWith(`${s} `))))
  return { films: films.sort((a, b) => (a.ProductionYear ?? 0) - (b.ProductionYear ?? 0)), ...(collection ? { collection } : {}) }
}

/** Ce qui peut être lancé depuis une fiche : un film, un album, un film de la saga, un épisode. */
export interface Choice {
  id: string
  label: string
  season?: number
  /** Numéros d'épisode du fichier (deux pour un épisode double). */
  from?: number
  to?: number
  /** Épisode : le numéro de sa série dans Jellyfin. */
  series?: string
  seen: boolean
  /** Commencé : où on en est, en unités Jellyfin (voir TICKS). */
  at?: number
  length?: number
}

/** Jellyfin compte le temps en dix-millionièmes de seconde. */
export const TICKS = 10_000_000
const startedAt = (i: JellyfinItem) => ({
  ...(i.UserData?.PlaybackPositionTicks ? { at: i.UserData.PlaybackPositionTicks } : {}),
  ...(i.RunTimeTicks ? { length: i.RunTimeTicks } : {}),
})

export const filmChoice = (i: JellyfinItem): Choice => ({
  id: i.Id,
  label: [i.Name ?? '', i.ProductionYear && !i.Name?.includes(String(i.ProductionYear)) ? `(${i.ProductionYear})` : '']
    .filter(Boolean)
    .join(' '),
  seen: !!i.UserData?.Played,
  ...startedAt(i),
})

export function episodeChoices(episodes: readonly JellyfinItem[]): Choice[] {
  return episodes
    .filter((e) => e.LocationType !== 'Virtual')
    .map((e) => {
      const number = e.IndexNumber == null ? '' : e.IndexNumberEnd ? `${e.IndexNumber}-${e.IndexNumberEnd}` : String(e.IndexNumber)
      return {
        id: e.Id,
        label: [number, e.Name].filter(Boolean).join('. '),
        season: e.ParentIndexNumber ?? 0,
        ...(e.IndexNumber == null ? {} : { from: e.IndexNumber, to: e.IndexNumberEnd ?? e.IndexNumber }),
        ...(e.SeriesId ? { series: e.SeriesId } : {}),
        seen: !!e.UserData?.Played,
        ...startedAt(e),
      }
    })
}

/** L'épisode touché sur la fiche, s'il est dans Jellyfin. */
export const episodeChoice = (choices: readonly Choice[], season: number, episode: number): Choice | undefined =>
  choices.find((c) => c.season === season && c.from !== undefined && c.from <= episode && episode <= c.to!)

/** Le choix proposé d'abord : celui qui est commencé, sinon le suivant du dernier vu, sinon le premier pas encore vu ; dans les saisons de la fiche si Jellyfin les a. */
export function firstChoice(choices: readonly Choice[], seasons: readonly number[] = []): Choice | undefined {
  const mine = choices.filter((c) => c.season !== undefined && seasons.includes(c.season))
  // Sans saison précise, les épisodes spéciaux (saison 0) passent après.
  const regular = choices.filter((c) => c.season !== 0)
  const list = mine.length ? mine : regular.length ? regular : choices
  const last = list.map((c) => c.seen).lastIndexOf(true)
  return list.find((c) => c.at) ?? list.slice(last + 1).find((c) => !c.seen) ?? list.find((c) => !c.seen) ?? list[0]
}

/** Un appareil où Jellyfin est ouvert, tel que le serveur le décrit. */
export interface JellyfinSession {
  Id?: string
  DeviceId?: string
  DeviceName?: string
  Client?: string
  SupportsRemoteControl?: boolean
  PlayableMediaTypes?: string[]
  SupportedCommands?: string[]
  NowPlayingItem?: {
    Id?: string
    Name?: string
    SeriesId?: string
    SeriesName?: string
    AlbumId?: string
    RunTimeTicks?: number
    MediaStreams?: { Type?: string; Index?: number; Language?: string | null; DisplayTitle?: string | null }[]
  } | null
  PlayState?: {
    IsPaused?: boolean
    CanSeek?: boolean
    PositionTicks?: number
    VolumeLevel?: number | null
    AudioStreamIndex?: number | null
    SubtitleStreamIndex?: number | null
  } | null
}

/** Une piste de langue ou de sous-titres du fichier. */
export interface Track {
  index: number
  /** Code de langue (« fra ») et nom donné par Jellyfin. */
  language: string
  title: string
}

/** Ce que le lecteur accepte de régler pendant la lecture. Une liste vide : rien à choisir. */
export interface Tuning {
  /** De 0 à 100 ; absent : le lecteur ne le laisse pas régler, ou ne le dit pas. */
  volume?: number
  audio: Track[]
  audioNow?: number
  subtitles: Track[]
  /** NO_SUBTITLE : aucun. */
  subtitleNow: number
}
export const NO_SUBTITLE = -1

function tuningOf(s: JellyfinSession): Tuning {
  const can = (command: string) => !!s.SupportedCommands?.includes(command)
  const tracks = (type: string): Track[] =>
    (s.NowPlayingItem?.MediaStreams ?? [])
      .filter((m) => m.Type === type && m.Index !== undefined)
      .map((m) => ({ index: m.Index!, language: m.Language ?? '', title: m.DisplayTitle ?? '' }))
  const audio = can('SetAudioStreamIndex') ? tracks('Audio') : []
  return {
    ...(can('SetVolume') && s.PlayState?.VolumeLevel != null ? { volume: s.PlayState.VolumeLevel } : {}),
    // Une seule langue : rien à choisir.
    audio: audio.length > 1 ? audio : [],
    audioNow: s.PlayState?.AudioStreamIndex ?? undefined,
    subtitles: can('SetSubtitleStreamIndex') ? tracks('Subtitle') : [],
    subtitleNow: s.PlayState?.SubtitleStreamIndex ?? NO_SUBTITLE,
  }
}

export const canTune = (t: Tuning): boolean => t.volume !== undefined || !!t.audio.length || !!t.subtitles.length

export interface Player {
  id: string
  name: string
  /** Ce qui y passe en ce moment ('' = rien). */
  playing: string
  /** Ce qui passe : le film, l'épisode et sa série, ou le titre et son album. */
  ids: string[]
  paused: boolean
  /** Où en est la lecture, de 0 à 1 (absent : durée inconnue). */
  done?: number
  /** De quoi avancer et reculer ; absent : le lecteur ne le permet pas, ou ne dit pas où il en est. */
  time?: { at: number; length: number }
  tuning: Tuning
}

/** (Entre deux nouvelles du lecteur, le serveur fait avancer la position tout seul : vérifié sur un vrai 12.4.) */
function timeOf(s: JellyfinSession): Player['time'] {
  const [at, length] = [s.PlayState?.PositionTicks, s.NowPlayingItem?.RunTimeTicks]
  return at === undefined || !length || s.PlayState?.CanSeek === false ? undefined : { at: Math.min(length, at), length }
}

/** Les lecteurs qui acceptent une commande pour cet univers, sans cet appareil-ci. */
export function playersOf(sessions: readonly JellyfinSession[], media: 'Audio' | 'Video', ownDevice: string): Player[] {
  const usable = sessions.filter(
    (s) => s.Id && s.DeviceId !== ownDevice && s.SupportsRemoteControl && (!s.PlayableMediaTypes || s.PlayableMediaTypes.includes(media)),
  )
  return usable
    .map((s) => {
      const now = s.NowPlayingItem
      const [at, length] = [s.PlayState?.PositionTicks, now?.RunTimeTicks]
      const time = timeOf(s)
      const device = s.DeviceName || s.Client || 'Jellyfin'
      // Deux lecteurs du même nom (deux onglets « Chrome ») : le nom de l'appli les distingue.
      const twin = usable.some((o) => o !== s && o.DeviceName === s.DeviceName)
      return {
        id: s.Id!,
        name: twin && s.Client && s.Client !== device ? `${device} (${s.Client})` : device,
        playing: now ? [now.SeriesName, now.Name].filter(Boolean).join(' · ') || '…' : '',
        ids: [now?.Id, now?.AlbumId, now?.SeriesId].filter((x): x is string => !!x),
        paused: !!s.PlayState?.IsPaused,
        tuning: tuningOf(s),
        ...(time ? { time } : {}),
        ...(at !== undefined && length ? { done: Math.min(1, at / length) } : {}),
      }
    })
    .sort((a, b) => a.name.localeCompare(b.name) || a.id.localeCompare(b.id))
}
