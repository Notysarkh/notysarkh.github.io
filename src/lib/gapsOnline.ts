import type { Cd, Platform } from '../db/types'
import { mediaOf } from './media'
import { platformFromText, platformInfo } from './platforms'
import { normalizeText, remembering, stripEditionNotes } from './text'

// Mes manques, recherche en ligne (2.1, lot F, 19/12/2026) : la partie sans réseau (requêtes, lecture des réponses,
// comparaison avec ta collection). Les appels eux-mêmes sont dans services/gapsOnline.ts.
//
// Ce que les bases savent (vérifié le 19/12/2026) :
// - Wikidata connaît le nombre de tomes des grandes séries de BD (Thorgal, Astérix, Blacksad…), avec souvent un ou deux
//   tomes de retard ; pour les mangas c'est inutilisable (épisodes, arcs) : ils sont écartés. Ce n'est qu'une suggestion.
// - Wikidata connaît les séries de jeux vidéo (« The Legend of Zelda » : ~50 jeux, avec consoles et années), avec du
//   bruit (jeux dérivés, rééditions) : on ne garde que tes consoles, et tu écartes le reste d'un ✕.
// - MusicBrainz connaît les albums d'un artiste ; on ne garde que les albums « studio » (ni live, ni compilation…).

/** Un titre trouvé en ligne : un jeu d'une série, ou un album d'un artiste. */
export interface OnlineEntry {
  /** « Q12395 » (Wikidata) ou identifiant d'album MusicBrainz. */
  id: string
  title: string
  /** Autres noms (français, anglais) : servent à reconnaître le titre dans ta collection. */
  alt?: string[]
  year?: number
  /** Jeux : consoles connues (vide = inconnues). */
  platforms?: Platform[]
  /** Films : affiche. */
  coverUrl?: string
}

/** Une série de jeux, la discographie d'un artiste ou une saga de films (services/sagas.ts). */
export interface OnlineList {
  /** « jeu:Q12393 », « cd:<identifiant MusicBrainz de l'artiste> », ou la clé de la saga (« video:harry potter »). */
  key: string
  media: 'jeu' | 'cd' | 'video'
  name: string
  entries: OnlineEntry[]
  /** Films : date de la réponse de TMDB (gardée 6 mois au plus). */
  at?: number
}

export interface GapsOnline {
  /** Date de la dernière recherche (0 = jamais). */
  at: number
  /** Nombre total de tomes suggéré (clé : « livre:thorgal », comme les totaux que tu indiques). */
  totals: Record<string, number>
  /** Séries TV : la base qui a donné leur nombre de saisons, et quand. */
  totalsFrom?: Record<string, { source: 'TMDB' | 'TVmaze'; at: number }>
  lists: OnlineList[]
  /** Musique : date de la dernière vérification de chaque artiste (nom simplifié), trouvé ou non. Évite de tout redemander. */
  checked?: Record<string, number>
}

/** Les manques d'une liste, comparée à ta collection. */
export interface OnlineGaps {
  key: string
  media: 'jeu' | 'cd' | 'video'
  name: string
  /** Titres que tu as (parmi ceux retenus). */
  owned: number
  /** Titres retenus (ta part + les manques). */
  total: number
  missing: OnlineEntry[]
}

/** Ordre alphabétique français (bien plus rapide que localeCompare, qui se prépare à chaque comparaison). */
export const byName = new Intl.Collator('fr')

const QID = /^Q\d+$/

/** Texte sûr dans une requête SPARQL (entre guillemets). */
export function sparqlString(text: string): string {
  return `"${text.replace(/[\\"]/g, '\\$&').replace(/[\r\n]+/g, ' ')}"`
}

/** Clé de comparaison d'un titre : sans accents, ponctuation, mentions d'édition ni « The » au début. */
export const titleKey = remembering((title) => normalizeText(stripEditionNotes(title)).replace(/^the /, ''))

// ---------------------------------------------------------------------------
// 1. Nombre total de tomes (livres et BD, hors mangas)
// ---------------------------------------------------------------------------

/** Membres d'une série portant un numéro (P179 + P1545), hors épisodes, films et jeux ; noms exacts en français ou anglais. */
export function totalsQuery(names: string[]): string {
  const values = names.flatMap((n) => [`${sparqlString(n)}@fr`, `${sparqlString(n)}@en`]).join(' ')
  return `SELECT ?name ?s (MAX(?o) AS ?total) (COUNT(DISTINCT ?p) AS ?n) WHERE {
  VALUES ?name { ${values} }
  ?s rdfs:label ?name .
  ?p p:P179 ?st . ?st ps:P179 ?s ; pq:P1545 ?os .
  BIND(xsd:integer(?os) AS ?o)
  FILTER(?o > 0 && ?o < 500)
  ?p wdt:P31 ?pt .
  FILTER(?pt NOT IN (wd:Q21191270, wd:Q1983062, wd:Q11424, wd:Q7889, wd:Q24856, wd:Q1259759, wd:Q581714))
} GROUP BY ?name ?s`
}

export interface TotalsRow {
  name: { value: string }
  s: { value: string }
  total: { value: string }
  n: { value: string }
}

/**
 * Un total par nom de série, seulement si une seule série de ce nom a au moins 3 tomes numérotés
 * (« One Piece » : plusieurs objets, manga, animé… → rien plutôt qu'un chiffre faux).
 */
export function readTotals(rows: TotalsRow[]): Map<string, number> {
  const byName = new Map<string, Map<string, number>>()
  for (const r of rows) {
    const n = Number(r.n.value)
    const total = Number(r.total.value)
    if (!(n >= 3) || !(total > 0)) continue
    const key = normalizeText(r.name.value)
    const series = byName.get(key) ?? new Map<string, number>()
    series.set(r.s.value, total)
    byName.set(key, series)
  }
  const out = new Map<string, number>()
  for (const [name, series] of byName) if (series.size === 1) out.set(name, [...series.values()][0])
  return out
}

// ---------------------------------------------------------------------------
// 2. Séries de jeux vidéo
// ---------------------------------------------------------------------------

/** Façons d'écrire un titre telles que Wikidata les a (« Zelda : Ocarina » / « Zelda: Ocarina »). */
export function titleVariants(title: string): string[] {
  const t = title.trim().replace(/\s+/g, ' ')
  return [...new Set([t, t.replace(/\s+:/g, ':'), t.replace(/(\S):\s*/g, '$1 : ')])]
}

/** Les séries (P179) des jeux de ta collection, trouvés par leur nom exact. */
export function gameSeriesQuery(titles: string[]): string {
  const values = titles
    .flatMap(titleVariants)
    .flatMap((t) => [`${sparqlString(t)}@en`, `${sparqlString(t)}@fr`])
    .join(' ')
  return `SELECT DISTINCT ?title ?s WHERE {
  VALUES ?title { ${values} }
  ?g rdfs:label ?title ; wdt:P31 wd:Q7889 ; wdt:P179 ?s .
}`
}

export interface GameSeriesRow {
  title: { value: string }
  s: { value: string }
}

/**
 * Les jeux d'une liste de séries : noms français et anglais, première date, consoles (noms anglais).
 * Une ligne par jeu (regroupée sur le serveur) : sans cela, Final Fantasy donnait plus de 1 000 lignes et ~13 s.
 */
export function seriesMembersQuery(seriesIds: string[]): string {
  const values = seriesIds
    .filter((id) => QID.test(id))
    .map((id) => `wd:${id}`)
    .join(' ')
  return `SELECT ?s ?g (SAMPLE(?sfr) AS ?sFr) (SAMPLE(?sen) AS ?sEn) (SAMPLE(?fr) AS ?gFr) (SAMPLE(?en) AS ?gEn) (MIN(?d) AS ?date)
  (GROUP_CONCAT(DISTINCT ?pl; separator="|") AS ?plats) WHERE {
  VALUES ?s { ${values} }
  ?g wdt:P179 ?s ; wdt:P31 wd:Q7889 .
  OPTIONAL { ?s rdfs:label ?sfr . FILTER(LANG(?sfr) = "fr") }
  OPTIONAL { ?s rdfs:label ?sen . FILTER(LANG(?sen) = "en") }
  OPTIONAL { ?g rdfs:label ?fr . FILTER(LANG(?fr) = "fr") }
  OPTIONAL { ?g rdfs:label ?en . FILTER(LANG(?en) = "en") }
  OPTIONAL { ?g wdt:P577 ?d }
  OPTIONAL { ?g wdt:P400 ?p . ?p rdfs:label ?pl . FILTER(LANG(?pl) = "en") }
} GROUP BY ?s ?g`
}

export interface MembersRow {
  s: { value: string }
  g: { value: string }
  sFr?: { value: string }
  sEn?: { value: string }
  gFr?: { value: string }
  gEn?: { value: string }
  date?: { value: string }
  /** Consoles, séparées par « | ». */
  plats?: { value: string }
}

const qidOf = (uri: string) => uri.split('/').pop() ?? uri

/** Regroupe les jeux par série ; un jeu sans nom est écarté, deux jeux du même nom n'en font qu'un. */
export function readMembers(rows: MembersRow[], lang: 'fr' | 'en' = 'fr'): OnlineList[] {
  const pick = (fr?: { value: string }, en?: { value: string }) => (lang === 'en' ? (en ?? fr) : (fr ?? en))?.value ?? ''
  const lists = new Map<string, { name: string; games: OnlineEntry[] }>()
  for (const r of rows) {
    const sid = qidOf(r.s.value)
    const list = lists.get(sid) ?? { name: '', games: [] }
    list.name ||= pick(r.sFr, r.sEn)
    const title = pick(r.gFr, r.gEn)
    lists.set(sid, list)
    if (!title) continue
    // Pas encore sorti : ce n'est pas un manque.
    if (r.date && r.date.value.slice(0, 10) > new Date().toISOString().slice(0, 10)) continue
    const year = r.date ? Number(r.date.value.slice(0, 4)) : undefined
    const names = (r.plats?.value ?? '').split('|').filter(Boolean)
    const known = [...new Set(names.map((p) => platformFromText(p)))].filter((p): p is Platform => !!p)
    // Consoles nommées mais inconnues de l'appli (téléphone, Satellaview…) : « autre ».
    const platforms: Platform[] = known.length || !names.length ? known : ['autre']
    list.games.push({
      id: qidOf(r.g.value),
      title,
      alt: [...new Set([r.gFr?.value, r.gEn?.value].filter((x): x is string => !!x && x !== title))],
      ...(year && year > 1950 ? { year } : {}),
      platforms,
    })
  }
  const out: OnlineList[] = []
  for (const [sid, list] of lists) {
    if (!list.name) continue
    // Même nom = même jeu (fiches en double sur Wikidata) : consoles réunies, année la plus ancienne.
    const byTitle = new Map<string, OnlineEntry>()
    for (const g of list.games) {
      const k = titleKey(g.title)
      const same = byTitle.get(k)
      if (!same) {
        byTitle.set(k, g)
        continue
      }
      same.platforms = [...new Set([...(same.platforms ?? []), ...(g.platforms ?? [])])]
      same.alt = [...new Set([...(same.alt ?? []), ...(g.alt ?? [])])]
      if (g.year && (!same.year || g.year < same.year)) same.year = g.year
    }
    const entries = [...byTitle.values()].sort((a, b) => (a.year ?? 9999) - (b.year ?? 9999) || a.title.localeCompare(b.title))
    if (entries.length >= 2) out.push({ key: `jeu:${sid}`, media: 'jeu', name: list.name, entries })
  }
  return out
}

/**
 * Un jeu peut appartenir à plusieurs séries (Final Fantasy X : « Final Fantasy » et « Final Fantasy X »).
 * On garde, pour chaque jeu, la série où tu as le plus de jeux ; à égalité, la plus petite (la moins bruyante).
 */
export function pickSeries(lists: OnlineList[], games: Cd[]): OnlineList[] {
  const owned = keysOf(games)
  const ownedIn = (l: OnlineList) => l.entries.filter((e) => ownsTitle(owned, e)).length
  /** Titre (tous ses noms) → les listes où il figure. */
  const byTitle = new Map<string, Set<OnlineList>>()
  for (const l of lists)
    for (const e of l.entries) for (const k of entryKeys(e)) byTitle.set(k, (byTitle.get(k) ?? new Set<OnlineList>()).add(l))
  const score = new Map(lists.map((l) => [l.key, ownedIn(l)]))
  const kept = new Set<string>()
  for (const k of owned) {
    // Dans l'ordre des listes, pour que les égalités se règlent comme avant.
    const mine = lists.filter((l) => byTitle.get(k)?.has(l))
    mine.sort((a, b) => score.get(b.key)! - score.get(a.key)! || a.entries.length - b.entries.length)
    if (mine[0]) kept.add(mine[0].key)
  }
  return lists.filter((l) => kept.has(l.key))
}

// ---------------------------------------------------------------------------
// 3. Comparaison avec ta collection
// ---------------------------------------------------------------------------

/** Le titre de ta fiche est-il ce titre trouvé en ligne (un de ses noms) ? */
export function sameTitle(mine: string, entry: Pick<OnlineEntry, 'title' | 'alt'>): boolean {
  const k = titleKey(mine)
  return !!k && [entry.title, ...(entry.alt ?? [])].some((t) => titleKey(t) === k)
}

/** Clés de tous les noms d'un titre trouvé en ligne. */
const entryKeys = (e: Pick<OnlineEntry, 'title' | 'alt'>) => [e.title, ...(e.alt ?? [])].map(titleKey).filter(Boolean)
/** Clés des titres d'une liste de fiches : « l'ai-je ? » se répond d'un coup, sans comparer chaque fiche à chaque titre. */
const keysOf = (items: Cd[]) => new Set(items.map((c) => titleKey(c.title)).filter(Boolean))
const ownsTitle = (mine: Set<string>, e: Pick<OnlineEntry, 'title' | 'alt'>) => entryKeys(e).some((k) => mine.has(k))

/** Albums d'une recherche MusicBrainz par nom d'artiste : seulement ceux crédités à cet artiste seul. */
export function albumsOfArtist(
  groups: {
    id: string
    title: string
    'first-release-date'?: string
    'primary-type'?: string
    'secondary-types'?: string[]
    'artist-credit'?: { name: string; artist: { id: string; name: string } }[]
  }[],
  name: string,
): { artistId?: string; albums: typeof groups } {
  const k = normalizeText(name)
  const mine = groups.filter((g) => {
    const credits = g['artist-credit'] ?? []
    return credits.length === 1 && (normalizeText(credits[0].artist.name) === k || normalizeText(credits[0].name) === k)
  })
  // Deux artistes du même nom : on garde celui qui a le plus d'albums.
  const ids = new Map<string, number>()
  for (const g of mine) ids.set(g['artist-credit']![0].artist.id, (ids.get(g['artist-credit']![0].artist.id) ?? 0) + 1)
  const artistId = [...ids.entries()].sort((a, b) => b[1] - a[1])[0]?.[0]
  return { artistId, albums: mine.filter((g) => g['artist-credit']![0].artist.id === artistId) }
}

/** Albums « studio » seulement : ni live, ni compilation, ni remix, ni BO… et déjà sortis. */
export function studioAlbums(
  groups: { id: string; title: string; 'first-release-date'?: string; 'primary-type'?: string; 'secondary-types'?: string[] }[],
  now = new Date(),
): OnlineEntry[] {
  const today = now.toISOString().slice(0, 10)
  const seen = new Set<string>()
  return groups
    .filter((g) => (g['primary-type'] ?? 'Album') === 'Album' && !g['secondary-types']?.length)
    .filter((g) => !!g['first-release-date'] && g['first-release-date'] <= today)
    .sort((a, b) => a['first-release-date']!.localeCompare(b['first-release-date']!))
    .filter((g) => {
      const k = titleKey(g.title)
      if (seen.has(k)) return false
      seen.add(k)
      return true
    })
    .map((g) => ({ id: g.id, title: g.title, year: Number(g['first-release-date']!.slice(0, 4)) || undefined }))
}

/** Artistes à vérifier : au moins 2 albums chez toi (compilations et « Divers » exclus). */
export function artistsToCheck(all: Cd[]): { name: string; items: Cd[] }[] {
  const groups = new Map<string, Cd[]>()
  for (const cd of all) {
    if (mediaOf(cd) !== 'cd' || cd.isCompilation || !cd.artist?.trim() || /^(divers|various|inconnu|unknown)/i.test(cd.artist)) continue
    const k = normalizeText(cd.artist)
    groups.set(k, [...(groups.get(k) ?? []), cd])
  }
  return [...groups.values()]
    .filter((items) => new Set(items.map((c) => titleKey(c.title))).size >= 2)
    .map((items) => ({ name: items[0].artist, items }))
    .sort((a, b) => b.items.length - a.items.length)
}

/** Les jeux vidéo de ta collection. */
export const ownedGames = (all: Cd[]) => all.filter((c) => mediaOf(c) === 'jeu' && c.title.trim())

/** Les manques de chaque liste : titres que tu n'as pas, ni écartés, et (jeux) sur une de tes consoles. */
export function onlineGaps(all: Cd[], online: Pick<GapsOnline, 'lists'>, ignored: string[], platforms: Platform[]): OnlineGaps[] {
  const games = ownedGames(all)
  const music = all.filter((c) => mediaOf(c) === 'cd')
  const skip = new Set(ignored)
  const consoles = new Set<Platform>([...platforms, ...games.map((g) => g.platform).filter((p): p is Platform => !!p)])
  // Les consoles d'un jeu sont souvent incomplètes sur Wikidata (Spyro 2 : PSP seulement, pas PS1) : on garde un jeu
  // sorti chez le même fabricant qu'une de tes consoles (Sony, Nintendo…), et celui dont on ne sait rien.
  const makers = new Set([...consoles].filter((p) => p !== 'autre').map((p) => platformInfo(p)?.maker))
  const onMine = (e: OnlineEntry) =>
    !e.platforms?.length || e.platforms.some((p) => consoles.has(p) || (p !== 'autre' && makers.has(platformInfo(p)?.maker)))
  // Tout ce qui sert à comparer est préparé une fois : avec 1 000 manques, comparer chaque titre à chaque fiche
  // bloquait l'écran plusieurs secondes à chaque ouverture (24/12/2026).
  const gameKeys = keysOf(games)
  const byArtist = new Map<string, Cd[]>()
  const byAlbum = new Map<string, Cd[]>()
  const file = (map: Map<string, Cd[]>, k: string, c: Cd) => {
    const list = map.get(k)
    if (list) list.push(c)
    else map.set(k, [c])
  }
  for (const c of music) {
    file(byArtist, normalizeText(c.artist), c)
    if (c.mbReleaseGroupId) file(byAlbum, c.mbReleaseGroupId, c)
  }
  const out: OnlineGaps[] = []
  for (const list of online.lists) {
    // Les sagas de films se comparent à part (services/sagas.ts).
    if (list.media === 'video') continue
    const mine =
      list.media === 'jeu'
        ? gameKeys
        : keysOf([...(byArtist.get(normalizeText(list.name)) ?? []), ...list.entries.flatMap((e) => byAlbum.get(e.id) ?? [])])
    const ownedIds = new Set(list.entries.filter((e) => (list.media === 'cd' && byAlbum.has(e.id)) || ownsTitle(mine, e)).map((e) => e.id))
    const has = (e: OnlineEntry) => ownedIds.has(e.id)
    const kept = list.entries.filter((e) => {
      if (has(e)) return true
      if (skip.has(`${list.key}/${e.id}`)) return false
      return list.media !== 'jeu' || onMine(e)
    })
    const owned = kept.filter(has).length
    if (!owned) continue
    // Jeux sur une de tes consoles d'abord, puis par date.
    const exact = (e: OnlineEntry) => (list.media === 'jeu' && e.platforms?.some((p) => consoles.has(p)) ? 0 : 1)
    const missing = kept.filter((e) => !has(e)).sort((a, b) => exact(a) - exact(b))
    out.push({ key: list.key, media: list.media, name: list.name, owned, total: kept.length, missing })
  }
  return out.sort((a, b) => b.missing.length - a.missing.length || byName.compare(a.name, b.name))
}

/** L'envie créée depuis un manque (étoile) : le jeu sur la console affichée, ou l'album de cet artiste. */
export function wishFromEntry(list: Pick<OnlineGaps, 'media' | 'name'>, e: OnlineEntry, platform?: Platform) {
  if (list.media === 'video')
    return {
      media: list.media,
      title: e.title,
      series: list.name,
      tmdbId: `movie:${e.id}`,
      ...(e.year ? { year: e.year } : {}),
      ...(e.coverUrl ? { coverUrl: e.coverUrl } : {}),
    }
  return list.media === 'jeu'
    ? { media: list.media, title: e.title, ...(platform ? { platform } : {}) }
    : { media: list.media, title: e.title, creator: list.name, mbReleaseGroupId: e.id }
}

/** En brocante : ce jeu ou cet album est-il un titre qui te manque dans une de tes listes ? */
export function onlineGapForItem(
  gaps: OnlineGaps[],
  draft: { title: string; artist?: string },
  media: 'jeu' | 'cd',
): { name: string; media: 'jeu' | 'cd' } | undefined {
  const hit = gaps.find(
    (g) =>
      g.media === media &&
      (media === 'jeu' || normalizeText(g.name) === normalizeText(draft.artist ?? '')) &&
      g.missing.some((e) => sameTitle(draft.title, e)),
  )
  return hit && { name: hit.name, media }
}
