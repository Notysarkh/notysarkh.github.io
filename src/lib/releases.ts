import type { Cd, CdDraft } from '../db/types'
import { mediaOf } from './media'
import { normalizeText, remembering } from './text'
import { sparqlString, titleKey } from './gapsOnline'

// Nouveautés (2.2, 20/12/2026) : le prochain tome, la prochaine saison, le prochain jeu ou film de tes séries.
// La partie sans réseau : quelles séries suivre, lecture des réponses, ce qui reste à afficher.
// Les appels sont dans services/releases.ts. Sources choisies après l'étude du 20/12/2026 (toutes gratuites, sans clé) :
// - BD, mangas, livres : catalogue de la BnF (série et n° de tome dans la notice, champ 461). Elle connaît surtout
//   un tome au moment de sa sortie (dépôt légal), parfois quelques semaines ou mois avant.
// - Séries TV : TVmaze (saisons annoncées, même sans date). Données CC BY-SA : TVmaze est cité, avec un lien.
// - Jeux vidéo et sagas de films : Wikidata (jeux et films annoncés, avec leur date quand elle est connue).

type ReleaseSource = 'bnf' | 'tvmaze' | 'wikidata'
type ReleaseMedia = 'livre' | 'video' | 'jeu'

/** Une nouveauté trouvée en ligne pour une de tes séries. */
export interface Release {
  /** Identifiant stable : « bnf:livre:largo winch:25 », « tvmaze:83867:3 », « wd:Q1234 ». */
  id: string
  /** La série suivie (« livre:largo winch », « video:the last of us », « jeu:Q12393 »). */
  series: string
  media: ReleaseMedia
  /** Nom de la série, pour l'affichage. */
  seriesName: string
  /** Titre de la nouveauté (titre du tome, nom du jeu ou du film ; vide pour une saison). */
  title: string
  /** Tome ou saison. */
  number?: number
  /** Date de sortie connue : « 2026-11-19 » (jour), « 2026-11 » (mois) ou « 2026 » (année). */
  date?: string
  creator?: string
  /** ISBN (livres) : sert à reconnaître le tome en brocante une fois en envie. */
  barcode?: string
  source: ReleaseSource
  /** Page de la source (TVmaze demande un lien). */
  url?: string
}

/** Ce qui est gardé sur l'appareil (réglage « releases »). */
export interface ReleasesState {
  /** Dernière vérification de chaque série suivie (clé de série → date). */
  checked: Record<string, number>
  found: Release[]
}

/** Une série à surveiller : au moins 2 objets à toi (choix du 20/12/2026). */
export interface FollowedSeries {
  key: string
  media: ReleaseMedia
  /** Où chercher : BnF (livres), TVmaze (séries TV) ou Wikidata (sagas de films). Jeux : à part (voir followedGames). */
  source: ReleaseSource
  name: string
  /** Le plus grand numéro que tu as (tome, saison) ; 0 si la série n'est pas numérotée. */
  last: number
  creator?: string
  /** Titres que tu as (films d'une saga). */
  titles: string[]
}

/** Une série peut être revérifiée au bout de 7 jours. */
export const RECHECK_MS = 7 * 86_400_000

/** Séries numérotées où tu as au moins 2 objets (tomes, films, saisons). */
export function followedSeries(
  series: { key: string; media: string; name: string; creator?: string; owned: number[]; items: Cd[] }[],
): FollowedSeries[] {
  const out: FollowedSeries[] = []
  for (const s of series) {
    if (s.media !== 'livre' && s.media !== 'video') continue
    // 2 numéros différents (ou un coffret de 2 saisons) : une série que tu suis vraiment.
    if (s.owned.length < 2) continue
    const tv = s.media === 'video' && s.items.some((c) => c.genres.includes('Série TV') || c.seasons?.length)
    out.push({
      key: s.key,
      media: s.media,
      source: s.media === 'livre' ? 'bnf' : tv ? 'tvmaze' : 'wikidata',
      name: s.name,
      last: s.owned[s.owned.length - 1],
      creator: s.creator,
      titles: s.items.map((c) => c.title),
    })
  }
  return out
}

/** Les séries à vérifier maintenant : jamais vérifiées d'abord, puis les plus anciennes ; pas avant 7 jours. */
export function dueSeries<T extends { key: string }>(list: T[], checked: Record<string, number>, now: number, max: number): T[] {
  return list
    .filter((s) => !(now - (checked[s.key] ?? 0) < RECHECK_MS))
    .sort((a, b) => (checked[a.key] ?? 0) - (checked[b.key] ?? 0))
    .slice(0, max)
}

const words = remembering((s) => ` ${normalizeText(s).replace(/^(les?|la|l|the) /, '')} `)

/**
 * Même série (« Largo Winch » / « Largo Winch. »), avec un peu de tolérance au début du nom (« Une aventure d'Astérix » /
 * « Astérix ») mais pas à la fin : « XIII Mystery » est une autre série que « XIII ».
 */
export function sameSeries(a: string, b: string): boolean {
  const x = words(a)
  const y = words(b)
  if (x === y) return true
  return Math.min(x.trim().length, y.trim().length) >= 4 && (x.endsWith(y) || y.endsWith(x))
}

// ---------------------------------------------------------------------------
// BnF (BD, mangas, livres)
// ---------------------------------------------------------------------------

/** Recherche BnF : livres imprimés au titre ou à la série de ce nom, parus cette année, l'an dernier ou l'an prochain. */
export function bnfReleaseQuery(name: string, now = new Date()): string {
  const y = now.getFullYear()
  const text = name.replace(/["\\]/g, ' ').trim()
  return `bib.title all "${text}" and bib.doctype any "a" and bib.date any "${y - 1} ${y} ${y + 1}"`
}

/**
 * Les tomes après le dernier que tu as, lus dans les notices BnF déjà converties en fiches.
 * Un même tome a souvent plusieurs notices (édition limitée, tirage de tête…) : on garde la plus simple (titre le plus
 * court, avec ISBN de préférence).
 */
export function bnfReleases(s: FollowedSeries, drafts: CdDraft[]): Release[] {
  const byNumber = new Map<number, CdDraft>()
  for (const d of drafts) {
    if (!d.series || !d.volume || d.volume <= s.last || d.volume > s.last + 20) continue
    if (!sameSeries(d.series, s.name)) continue
    const best = byNumber.get(d.volume)
    const score = (x: CdDraft) => (x.barcode ? 0 : 1000) + x.title.length + (/(éd|ed)\.|tirage|limit|luxe|coffret/i.test(x.title) ? 500 : 0)
    if (!best || score(d) < score(best)) byNumber.set(d.volume, d)
  }
  return [...byNumber.entries()]
    .sort((a, b) => a[0] - b[0])
    .map(([n, d]) => ({
      id: `bnf:${s.key}:${n}`,
      series: s.key,
      media: 'livre' as const,
      seriesName: s.name,
      // « Frieren, tome 15 » : le nom de la série est déjà affiché, le titre n'apporte rien.
      title: sameSeries(d.title.replace(/[,.]?\s*(tome|vol\.?|volume)\s*\d+$/i, ''), s.name) ? '' : d.title,
      number: n,
      ...(d.year ? { date: String(d.year) } : {}),
      ...(d.artist && !/inconnu/i.test(d.artist) ? { creator: d.artist } : {}),
      ...(d.barcode ? { barcode: d.barcode } : {}),
      source: 'bnf' as const,
    }))
}

// ---------------------------------------------------------------------------
// TVmaze (séries TV)
// ---------------------------------------------------------------------------

export interface TvmazeShow {
  id: number
  name: string
  url?: string
  status?: string
  _embedded?: { seasons?: { number: number; premiereDate?: string | null; url?: string }[] }
}

/**
 * Les saisons après la dernière que tu as : annoncées (même sans date) ou sorties depuis `since` (les plus anciennes
 * ne sont pas des nouveautés). Rien si le nom ne correspond pas.
 */
export function tvmazeReleases(s: FollowedSeries, show: TvmazeShow | null, since = ''): Release[] {
  if (!show || !sameSeries(show.name, s.name)) return []
  return (show._embedded?.seasons ?? [])
    .filter((x) => x.number > s.last && x.number <= s.last + 5 && (!x.premiereDate || x.premiereDate >= since))
    .map((x) => ({
      id: `tvmaze:${show.id}:${x.number}`,
      series: s.key,
      media: 'video' as const,
      seriesName: s.name,
      title: '',
      number: x.number,
      ...(x.premiereDate ? { date: x.premiereDate } : {}),
      source: 'tvmaze' as const,
      url: x.url ?? show.url,
    }))
}

// ---------------------------------------------------------------------------
// Wikidata (sagas de films, séries de jeux)
// ---------------------------------------------------------------------------

/** Wikidata : une date « 2028-01-01 » avec une précision à l'année devient « 2028 » (9 = année, 10 = mois, 11 = jour). */
export function wikidataDate(value?: string, precision?: string): string | undefined {
  if (!value) return undefined
  const p = Number(precision ?? 11)
  return p >= 11 ? value.slice(0, 10) : p === 10 ? value.slice(0, 7) : value.slice(0, 4)
}

/** Films d'une saga (par son nom exact) sortis depuis un an ou à venir. */
export function filmSagaQuery(names: string[], since: string): string {
  const values = names.flatMap((n) => [`${sparqlString(n)}@fr`, `${sparqlString(n)}@en`]).join(' ')
  return `SELECT ?name ?f (SAMPLE(?fr) AS ?fFr) (SAMPLE(?en) AS ?fEn) (SAMPLE(?mul) AS ?fMul) (MIN(?d) AS ?date) (MAX(?pr) AS ?prec) WHERE {
  VALUES ?name { ${values} }
  ?s rdfs:label ?name .
  ?f wdt:P179 ?s ; wdt:P31 ?type .
  VALUES ?type { wd:Q11424 wd:Q202866 wd:Q24869 }
  ?f p:P577/psv:P577 [ wikibase:timeValue ?d ; wikibase:timePrecision ?pr ] .
  FILTER(?d >= "${since}T00:00:00Z"^^xsd:dateTime)
  OPTIONAL { ?f rdfs:label ?fr . FILTER(LANG(?fr) = "fr") }
  OPTIONAL { ?f rdfs:label ?en . FILTER(LANG(?en) = "en") }
  OPTIONAL { ?f rdfs:label ?mul . FILTER(LANG(?mul) = "mul") }
} GROUP BY ?name ?f`
}

export interface FilmRow {
  name: { value: string }
  f: { value: string }
  fFr?: { value: string }
  fEn?: { value: string }
  /** Nom « toutes langues » (Wikidata en met de plus en plus à la place des noms français et anglais). */
  fMul?: { value: string }
  date?: { value: string }
  prec?: { value: string }
}

const qid = (uri: string) => uri.split('/').pop() ?? uri
const pick = (lang: 'fr' | 'en', fr?: { value: string }, en?: { value: string }, mul?: { value: string }) =>
  (lang === 'en' ? (en ?? fr ?? mul) : (fr ?? en ?? mul))?.value ?? ''

/** Les films de saga que tu n'as pas (titre différent de tes fiches). */
export function filmReleases(series: FollowedSeries[], rows: FilmRow[], lang: 'fr' | 'en' = 'fr'): Release[] {
  const out = new Map<string, Release>()
  for (const r of rows) {
    const s = series.find((x) => normalizeText(x.name) === normalizeText(r.name.value))
    const title = pick(lang, r.fFr, r.fEn, r.fMul)
    if (!s || !title) continue
    const names = [r.fFr?.value, r.fEn?.value, r.fMul?.value].filter((x): x is string => !!x)
    if (s.titles.some((t) => names.some((n) => titleKey(n) === titleKey(t)))) continue
    const id = `wd:${qid(r.f.value)}`
    out.set(id, {
      id,
      series: s.key,
      media: 'video',
      seriesName: s.name,
      title,
      ...(r.date ? { date: wikidataDate(r.date.value, r.prec?.value) } : {}),
      source: 'wikidata',
    })
  }
  return [...out.values()]
}

/** Séries des jeux de ta collection (par nom exact) : pour savoir lesquelles tu suis (au moins 2 jeux). */
export function gameSeriesOfTitlesQuery(values: string): string {
  return `SELECT DISTINCT ?title ?s ?sFr ?sEn ?sMul WHERE {
  VALUES ?title { ${values} }
  ?g rdfs:label ?title ; wdt:P31 wd:Q7889 ; wdt:P179 ?s .
  OPTIONAL { ?s rdfs:label ?sFr . FILTER(LANG(?sFr) = "fr") }
  OPTIONAL { ?s rdfs:label ?sEn . FILTER(LANG(?sEn) = "en") }
  OPTIONAL { ?s rdfs:label ?sMul . FILTER(LANG(?sMul) = "mul") }
}`
}

export interface GameTitleRow {
  title: { value: string }
  s: { value: string }
  sFr?: { value: string }
  sEn?: { value: string }
  sMul?: { value: string }
}

/** Les séries de jeux où tu as au moins 2 jeux. */
export function followedGames(rows: GameTitleRow[], lang: 'fr' | 'en' = 'fr'): { id: string; name: string; owned: number }[] {
  const by = new Map<string, { name: string; titles: Set<string> }>()
  for (const r of rows) {
    const id = qid(r.s.value)
    const e = by.get(id) ?? { name: pick(lang, r.sFr, r.sEn, r.sMul), titles: new Set<string>() }
    e.titles.add(titleKey(r.title.value))
    by.set(id, e)
  }
  return [...by.entries()].filter(([, e]) => e.name && e.titles.size >= 2).map(([id, e]) => ({ id, name: e.name, owned: e.titles.size }))
}

/**
 * Jeux de ces séries sortis depuis `since` ou annoncés. Les jeux sans date sont écartés : trop de bruit (packs, éditions).
 * Un jeu repoussé a plusieurs dates : la dernière est la bonne (GTA VI : 26/05/2026 puis 19/11/2026).
 */
export function upcomingGamesQuery(seriesIds: string[], since: string): string {
  const values = seriesIds
    .filter((id) => /^Q\d+$/.test(id))
    .map((id) => `wd:${id}`)
    .join(' ')
  return `SELECT ?s ?g (SAMPLE(?fr) AS ?gFr) (SAMPLE(?en) AS ?gEn) (SAMPLE(?mul) AS ?gMul) (MAX(?d) AS ?date) (MAX(?pr) AS ?prec) WHERE {
  VALUES ?s { ${values} }
  ?g wdt:P179 ?s ; wdt:P31 wd:Q7889 .
  ?g p:P577/psv:P577 [ wikibase:timeValue ?d ; wikibase:timePrecision ?pr ] .
  FILTER(?d >= "${since}T00:00:00Z"^^xsd:dateTime)
  OPTIONAL { ?g rdfs:label ?fr . FILTER(LANG(?fr) = "fr") }
  OPTIONAL { ?g rdfs:label ?en . FILTER(LANG(?en) = "en") }
  OPTIONAL { ?g rdfs:label ?mul . FILTER(LANG(?mul) = "mul") }
} GROUP BY ?s ?g`
}

export interface UpcomingGameRow {
  s: { value: string }
  g: { value: string }
  gFr?: { value: string }
  gEn?: { value: string }
  gMul?: { value: string }
  date?: { value: string }
  prec?: { value: string }
}

export function gameReleases(
  series: { id: string; name: string }[],
  rows: UpcomingGameRow[],
  owned: string[],
  lang: 'fr' | 'en' = 'fr',
): Release[] {
  const mine = new Set(owned.map(titleKey))
  const out = new Map<string, Release>()
  for (const r of rows) {
    const s = series.find((x) => x.id === qid(r.s.value))
    const title = pick(lang, r.gFr, r.gEn, r.gMul)
    if (!s || !title || [r.gFr?.value, r.gEn?.value, r.gMul?.value].some((n) => n && mine.has(titleKey(n)))) continue
    const id = `wd:${qid(r.g.value)}`
    // Un jeu dans deux séries suivies : une seule nouveauté.
    if (out.has(id)) continue
    out.set(id, {
      id,
      series: `jeu:${s.id}`,
      media: 'jeu',
      seriesName: s.name,
      title,
      ...(r.date ? { date: wikidataDate(r.date.value, r.prec?.value) } : {}),
      source: 'wikidata',
    })
  }
  return [...out.values()]
}

// ---------------------------------------------------------------------------
// Ce qui s'affiche
// ---------------------------------------------------------------------------

/** Ignorer : une nouveauté (« r:<id> ») ou toute une série (« s:<clé> », « Ne plus suivre »). */
export const ignoreKey = { release: (id: string) => `r:${id}`, series: (key: string) => `s:${key}` }

/** Les séries et artistes que tu ne suis plus (21/12/2026) : ni nouveautés, ni manques, ni alerte en brocante. */
export const unfollowedKeys = (ignored: string[]) => ignored.filter((x) => x.startsWith('s:')).map((x) => x.slice(2))

/** Ne garde que les séries, jeux et artistes encore suivis. */
export function followedOnly<T extends { key: string }>(list: T[], ignored: string[]): T[] {
  const skip = new Set(unfollowedKeys(ignored))
  return skip.size ? list.filter((s) => !skip.has(s.key)) : list
}

/**
 * Les nouveautés à montrer : ni écartées, ni d'une série que tu ne suis plus, ni déjà dans ta collection (tome ou saison
 * ajouté depuis). Les plus proches d'abord : à venir par date, puis celles sans date, puis celles déjà sorties.
 */
export function visibleReleases(found: Release[], ignored: string[], all: Cd[], today: string): Release[] {
  const skip = new Set(ignored)
  const owns = (r: Release) =>
    all.some((c) => {
      if (r.barcode && c.barcode === r.barcode) return true
      const m = mediaOf(c)
      if (r.media === 'jeu') return m === 'jeu' && titleKey(c.title) === titleKey(r.title)
      if (m !== r.media) return false
      if (r.number && c.series && sameSeries(c.series, r.seriesName)) return c.volume === r.number || (c.seasons ?? []).includes(r.number)
      return !r.number && !!r.title && titleKey(c.title) === titleKey(r.title)
    })
  const rank = (r: Release) => (!r.date ? 1 : isUpcoming(r, today) ? 0 : 2)
  return found
    .filter((r) => !skip.has(ignoreKey.release(r.id)) && !skip.has(ignoreKey.series(r.series)) && !owns(r))
    .sort((a, b) => {
      const d = rank(a) - rank(b)
      if (d) return d
      const x = a.date ?? ''
      const y = b.date ?? ''
      // À venir : la plus proche d'abord ; déjà sorties : la plus récente d'abord.
      return rank(a) === 2 ? y.localeCompare(x) : x.localeCompare(y)
    })
}

/** Une nouveauté est-elle à venir ? (sa date est après aujourd'hui, au jour, au mois ou à l'année près) */
export function isUpcoming(r: Pick<Release, 'date'>, today: string): boolean {
  return !r.date || r.date > today.slice(0, r.date.length)
}

/** L'envie créée depuis une nouveauté (bouton « Envie ») : le titre que tu verras en brocante, l'ISBN s'il est connu. */
export function wishFromRelease(r: Release, units: { volume: string; season: string }) {
  const numbered = r.number ? `${r.seriesName}, ${r.media === 'livre' ? units.volume : units.season} ${r.number}` : r.seriesName
  return {
    media: r.media,
    title: r.title || numbered,
    ...(r.creator ? { creator: r.creator } : {}),
    ...(r.barcode ? { barcode: r.barcode } : {}),
    // Le numéro aussi : reconnu en brocante dans toutes ses éditions, et par l'étoile des numéros de Mes manques.
    ...(r.number ? { series: r.seriesName, volume: r.number } : {}),
    ...(r.title && r.number ? { note: numbered } : {}),
  }
}
