import { Capacitor } from '@capacitor/core'
import { db } from '../db/database'
import type { Cd } from '../db/types'
import { plural } from '../i18n'
import { isAppHidden, onAppVisibility } from '../lib/appVisible'
import { boxTitles } from '../lib/boxTitles'
import { seasonsOfItem, TICKS, type JellyfinItem } from '../lib/jellyfin'
import { compareWithJellyfin, type Comparison } from '../lib/jellyfinCompare'
import { mediaOf } from '../lib/media'
import { allItemsNow } from './allItems'
import { episodeChanges, seenIn, statusIn } from './episodes'
import { enjoymentsOf } from './history'
import { playedAtHome, readLibrary, seasonsNow, startedAtHome } from './jellyfin'
import { saveSetting, settings } from './settings'
import { titleDb } from './titleDb'
import { titleId } from './titleInfo'
import { offerUndo } from './undo'

// Les « Vu » de Jellyfin (option B du 02/01/2027, étape 2), dans un seul sens : du serveur vers mes fiches.
// - Jellyfin ajoute, il n'efface jamais : décoché là-bas, un film reste « Vu » ici ;
// - la première fois, la liste est montrée et je choisis ; ensuite, un réglage permet de les reprendre tout seuls ;
// - ce qui a été traité (repris ou écarté) n'est plus proposé, sauf s'il est regardé de nouveau.

export interface SeenState {
  /** Les reprendre tout seuls à l'ouverture de l'appli. */
  auto: boolean
  /** Par ligne (SeenRow.id) : la date de la dernière lecture déjà traitée. */
  handled: Record<string, number>
}

/** Ce que Jellyfin dit vu, et que la fiche ne dit pas encore. */
export interface SeenRow {
  /** La fiche, ou la fiche et le titre du coffret. */
  id: string
  cd: Cd
  /** Film ou saison d'un coffret, ou saison seule (repère de lib/boxTitles.ts). */
  key?: string
  season?: number
  /** Saison : les épisodes à cocher ; `done` : tous ceux du serveur sont vus. */
  episodes?: number[]
  done?: boolean
  /** Dernière lecture (0 : pas de date). */
  at: number
}

const dateOf = (i: JellyfinItem) => Date.parse(i.UserData?.LastPlayedDate ?? '') || 0

export function seenRows(
  links: Comparison['links'],
  played: readonly JellyfinItem[],
  seasons: readonly JellyfinItem[],
  handled: SeenState['handled'] = {},
): SeenRow[] {
  const films = new Map(played.filter((i) => i.Type !== 'Episode' && i.UserData?.Played).map((i) => [i.Id, i]))
  const episodes = new Map<string, JellyfinItem[]>()
  for (const e of played) {
    if (e.Type !== 'Episode' || !e.SeriesId || !e.UserData?.Played) continue
    const key = `${e.SeriesId}/${e.ParentIndexNumber}`
    episodes.set(key, [...(episodes.get(key) ?? []), e])
  }
  const whole = new Set(seasons.filter((s) => s.UserData?.Played).map((s) => `${s.SeriesId}/${s.IndexNumber}`))

  const rows = new Map<string, SeenRow>()
  const add = (row: SeenRow) => {
    const known = rows.get(row.id)
    // Un film en deux exemplaires sur le serveur : sa dernière lecture.
    if (!known || known.at < row.at) rows.set(row.id, row)
  }
  for (const { cd, item, title } of links) {
    if (item.Type === 'Series') {
      for (const n of seasonsOfItem(cd).filter((x) => x > 0)) {
        const list = episodes.get(`${item.Id}/${n}`)
        const key = `saison-${n}`
        if (!list || statusIn(cd, key) === 'fini') continue
        const numbers = list.flatMap((e) =>
          e.IndexNumber == null
            ? []
            : Array.from({ length: (e.IndexNumberEnd ?? e.IndexNumber) - e.IndexNumber + 1 }, (_, i) => e.IndexNumber! + i),
        )
        const mine = seenIn(cd, key, [])
        const done = whole.has(`${item.Id}/${n}`)
        const fresh = [...new Set(numbers)].filter((x) => !mine.has(x)).sort((a, b) => a - b)
        if (!fresh.length && !done) continue
        add({ id: `${cd.id}/${key}`, cd, key, season: n, episodes: fresh, done, at: Math.max(...list.map(dateOf)) })
      }
      continue
    }
    const film = films.get(item.Id)
    if (!film || (!title && boxTitles(cd).length)) continue
    if (title ? statusIn(cd, title) === 'fini' : statusIn(cd, '') === 'fini') continue
    add({ id: title ? `${cd.id}/${title}` : cd.id, cd, key: title, at: dateOf(film) })
  }
  return [...rows.values()].filter((r) => !(r.id in handled) || r.at > handled[r.id]).sort((a, b) => b.at - a.at)
}

/** Lit le serveur et rend ce qui est vu là-bas et pas ici. */
export async function readSeen(cds: readonly Cd[], again = false): Promise<SeenRow[]> {
  const played = await playedAtHome()
  if (!played.length) return []
  const library = await readLibrary(again, ['video'])
  const seasons = played.some((i) => i.Type === 'Episode') ? await seasonsNow() : []
  const { links } = compareWithJellyfin(
    cds.filter((c) => mediaOf(c) === 'video'),
    library.items.video ?? [],
    seasons,
  )
  return seenRows(links, played, seasons, settings.jellyfinSeen?.handled)
}

const sameDay = (a: number, b: number) => new Date(a).toDateString() === new Date(b).toDateString()

/** Ce qu'une ligne change dans sa fiche. `numbers` : les épisodes connus de la saison. */
export function changesOf(cd: Cd, row: SeenRow, numbers: readonly number[]): Partial<Cd> {
  // Le serveur n'a peut-être qu'une partie de la saison : la liste des épisodes, si on l'a, a le dernier mot.
  const done = !!row.done && !numbers.length
  const changes: Partial<Cd> = row.episodes
    ? episodeChanges(cd, row.key!, row.episodes, true, numbers, done)
    : row.key
      ? { titleStatus: { ...cd.titleStatus, [row.key]: 'fini' } }
      : { pileStatus: 'fini' }
  // La date va dans l'historique d'une fiche entière : un coffret n'est pas vu parce qu'un de ses films l'est.
  if (row.at && changes.pileStatus === 'fini' && !enjoymentsOf(cd).some((e) => e.kind === 'exact' && sameDay(e.at, row.at)))
    changes.enjoyedAt = [...(cd.enjoyedAt ?? []), row.at].sort((a, b) => a - b)
  return changes
}

const handledWith = (rows: readonly SeenRow[]) => ({
  ...settings.jellyfinSeen?.handled,
  ...Object.fromEntries(rows.map((r) => [r.id, r.at])),
})
export const setAuto = (auto: boolean): Promise<void> =>
  saveSetting('jellyfinSeen', { handled: settings.jellyfinSeen?.handled ?? {}, auto })

/** Note les lignes choisies, retient que les autres sont écartées. Rend de quoi annuler. */
export async function takeSeen(chosen: readonly SeenRow[], refused: readonly SeenRow[] = []): Promise<() => Promise<void>> {
  const numbers = new Map<string, number[]>()
  for (const r of chosen) {
    if (r.episodes) numbers.set(r.id, (await titleDb.infos.get(titleId(r.cd.id, r.key!)))?.episodes?.map((e) => e.number) ?? [])
  }
  const stateBefore = settings.jellyfinSeen?.handled ?? {}
  const before: Cd[] = []
  await db.transaction('rw', db.cds, async () => {
    for (const r of chosen) {
      const cd = await db.cds.get(r.cd.id)
      if (!cd) continue
      if (!before.some((c) => c.id === cd.id)) before.push(cd)
      await db.cds.update(cd.id, { ...changesOf(cd, r, numbers.get(r.id) ?? []), updatedAt: Date.now() })
    }
  })
  await saveSetting('jellyfinSeen', {
    auto: settings.jellyfinSeen?.auto ?? false,
    handled: handledWith([...chosen, ...refused]),
  })
  return async () => {
    for (const { id, pileStatus, titleStatus, episodesSeen, enjoyedAt } of before)
      await db.cds.update(id, { pileStatus, titleStatus, episodesSeen, enjoyedAt, updatedAt: Date.now() })
    await saveSetting('jellyfinSeen', { auto: settings.jellyfinSeen?.auto ?? false, handled: stateBefore })
  }
}

// --- « À continuer » (Ce soir) : les films commencés là-bas ---

export interface StartedFilm {
  cd: Cd
  /** Film d'un coffret. */
  key?: string
  /** Où il s'est arrêté, en minutes. */
  minutes: number
}

export async function startedFilms(cds: readonly Cd[]): Promise<StartedFilm[]> {
  const started = await startedAtHome()
  if (!started.length) return []
  const videos = cds.filter((c) => mediaOf(c) === 'video')
  const { links } = compareWithJellyfin(videos, started)
  return started.flatMap((item) => {
    const link = links.find((l) => l.item === item && (l.title || !boxTitles(l.cd).length) && !l.cd.loan)
    const minutes = Math.floor((item.UserData?.PlaybackPositionTicks ?? 0) / TICKS / 60)
    return link && minutes ? [{ cd: link.cd, key: link.title, minutes }] : []
  })
}

// --- Tout seuls ---

/** Au plus une fois par quart d'heure. */
const PAUSE = 15 * 60_000
let lastLook = 0
/** La dernière lecture connue du serveur : tant qu'elle ne change pas, rien d'autre n'est demandé. */
let lastPlayed = ''

export async function takeSeenAlone(now = Date.now()): Promise<number> {
  if (!settings.jellyfin || !settings.jellyfinSeen?.auto || isAppHidden() || now - lastLook < PAUSE) return 0
  lastLook = now
  const [latest] = await playedAtHome(1)
  const mark = latest ? `${latest.Id} ${latest.UserData?.LastPlayedDate}` : ''
  if (!mark || mark === lastPlayed) return 0
  const rows = await readSeen(await allItemsNow(), true)
  lastPlayed = mark
  if (!rows.length) return 0
  const undo = await takeSeen(rows)
  offerUndo(plural(rows.length, '{n} « Vu » repris de Jellyfin', '{n} « Vu » repris de Jellyfin'), undo)
  return rows.length
}

/** Appli ouverte ou rouverte. Loin de la maison, le serveur ne répond pas : on n'en dit rien. */
export function startJellyfinSeen(): void {
  if (!Capacitor.isNativePlatform()) return
  const look = () => void takeSeenAlone().catch(() => {})
  setTimeout(look, 5000)
  onAppVisibility(look)
}
