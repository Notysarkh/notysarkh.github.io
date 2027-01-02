import type { ExactLinks } from '../lib/streaming'
import type { Candidate, CdDraft, Platform, Sure } from '../db/types'
import { platformFromText } from '../lib/platforms'
import { invertPersonName } from './books'
import { Throttle, throttledJson, type Priority } from '../lib/throttle'
import { gameSize } from './games'
import { videoSize } from '../lib/videoFormats'
import { settings } from './settings'
import { BOARD_BOX } from '../lib/boardGames'
import { fuzzyScore, fuzzyTerms } from '../lib/fuzzy'
import { normalizeText, similarity } from '../lib/text'
import { barcodeVariants } from '../lib/barcode'

// Wikidata (préparation publique, étape 3) : recherche de films, séries et jeux par leur titre, SANS clé.
// Base libre (CC0), mondiale, qui accepte les appels d'une appli web. Pas d'affiche (les affiches ne sont pas libres) :
// la clé TMDB ou RAWG reste un bonus pour les images.
// Deux demandes : 1. la recherche du texte tapé (wbsearchentities) ; 2. les détails des objets trouvés (SPARQL),
// où seuls des identifiants « Q… » sont insérés (jamais le texte tapé).

const SEARCH = 'https://www.wikidata.org/w/api.php'
const SPARQL = 'https://query.wikidata.org/sparql'
// Trois demandes à la fois au plus (conseil de Wikimedia), 150 par minute : la limite d'un navigateur est de 200.
const throttle = new Throttle(400, { maxInFlight: 3 })
/** Détails (SPARQL) : un autre service, avec sa propre limite. Ils n'attendent pas derrière les recherches d'une rangée. */
const detailsThrottle = new Throttle(400, { maxInFlight: 2 })

/** Objets par demande de détails : au-delà, la réponse devient lourde. */
const GROUPED_IDS = 100

/**
 * Détails demandés pour plusieurs recherches à la fois (rangée lue sur une photo) : la première demande part tout de
 * suite, celles qui arrivent pendant qu'elle est en cours partent ensemble ensuite. Une recherche seule n'attend rien.
 */
function grouped<V>(ask: (ids: string[], lang: 'fr' | 'en', priority: Priority) => Promise<Map<string, V>>) {
  interface Wanted {
    ids: string[]
    resolve: (found: Map<string, V>) => void
    reject: (e: unknown) => void
  }
  const waiting = new Map<string, Wanted[]>()
  async function send(key: string, list: Wanted[], lang: 'fr' | 'en', priority: Priority): Promise<void> {
    while (list.length) {
      const group = [list.shift()!]
      let size = group[0].ids.length
      while (list.length && size + list[0].ids.length <= GROUPED_IDS) {
        size += list[0].ids.length
        group.push(list.shift()!)
      }
      try {
        const found = await ask([...new Set(group.flatMap((w) => w.ids))], lang, priority)
        for (const w of group) w.resolve(found)
      } catch (e) {
        // Le groupe a échoué : chacun est redemandé seul, pour qu'une demande trop lourde ne prive pas les autres.
        if (group.length === 1) group[0].reject(e)
        else await Promise.all(group.map((w) => ask(w.ids, lang, priority).then(w.resolve, w.reject)))
      }
    }
    // Tout de suite après la dernière vérification : une demande arrivée entre les deux resterait sans réponse.
    waiting.delete(key)
  }
  return (ids: string[], lang: 'fr' | 'en', priority: Priority): Promise<Map<string, V>> =>
    new Promise((resolve, reject) => {
      const key = `${lang} ${priority}`
      const list = waiting.get(key)
      if (list) return void list.push({ ids, resolve, reject })
      const fresh = [{ ids, resolve, reject }]
      waiting.set(key, fresh)
      void send(key, fresh, lang, priority)
    })
}

/** Types Wikidata retenus (vérifiés le 05/12/2026 : Inception, Friends, Toy Story, Halo 3…). */
const FILM_TYPES = {
  Q11424: 'film', // film
  Q202866: 'film', // film d'animation
  Q506240: 'film', // téléfilm
  Q5398426: 'serie', // série télévisée
  Q581714: 'serie', // série d'animation
  Q1259759: 'serie', // mini-série
} as const
const GAME_TYPES = { Q7889: 'jeu' } as const

interface Hit {
  id: string
  label?: string
  description?: string
  /** Nom ou autre nom qui correspond au texte tapé (« Catan » pour « Les Colons de Catane »). */
  match?: { text?: string }
}
export interface WdDetails {
  id: string
  kind: 'film' | 'serie' | 'jeu'
  /** Nom dans la langue de l'appli (sert quand la recherche avec fautes ne donne que l'identifiant). */
  label?: string
  year?: number
  creators: string[]
  genres: string[]
  platforms: string[]
  publishers: string[]
}

/** 1. Les objets dont le nom ressemble au texte tapé, dans la langue de l'appli. */
async function searchHits(text: string, priority: Priority, lang: 'fr' | 'en' = settings.language): Promise<Hit[]> {
  const params = new URLSearchParams({
    action: 'wbsearchentities',
    search: text,
    language: lang,
    uselang: lang,
    type: 'item',
    limit: '20',
    format: 'json',
    origin: '*',
  })
  const data = await throttledJson<{ search?: Hit[] }>(throttle, `${SEARCH}?${params}`, {}, priority, 0)
  return data.search ?? []
}

/** 2. Les détails (type, date, réalisateur ou créateur, genres, consoles, éditeur) des objets trouvés. */
export function detailsQuery(ids: string[], types: string[], lang: 'fr' | 'en' = 'fr'): string {
  const q = (list: string[]) =>
    list
      .filter((x) => /^Q\d+$/.test(x))
      .map((x) => `wd:${x}`)
      .join(' ')
  return `SELECT ?item ?itemLabel ?type ?date ?creatorLabel ?genreLabel ?platformLabel ?publisherLabel WHERE {
  VALUES ?item { ${q(ids)} }
  VALUES ?type { ${q(types)} }
  ?item wdt:P31 ?type .
  OPTIONAL { ?item wdt:P577|wdt:P580 ?date }
  OPTIONAL { ?item wdt:P57|wdt:P170 ?creator }
  OPTIONAL { ?item wdt:P136 ?genre }
  OPTIONAL { ?item wdt:P400 ?platform }
  OPTIONAL { ?item wdt:P123 ?publisher }
  SERVICE wikibase:label { bd:serviceParam wikibase:language "${lang === 'en' ? 'en,fr,mul' : 'fr,en,mul'}". }
}`
}

interface SparqlRow {
  item: { value: string }
  itemLabel?: { value: string }
  type: { value: string }
  date?: { value: string }
  creatorLabel?: { value: string }
  genreLabel?: { value: string }
  platformLabel?: { value: string }
  publisherLabel?: { value: string }
}

/** Regroupe les lignes SPARQL par objet (une ligne par combinaison genre × console × date…). */
export function groupDetails(rows: SparqlRow[], kinds: Record<string, WdDetails['kind']>): Map<string, WdDetails> {
  const out = new Map<string, WdDetails>()
  const add = (list: string[], v?: { value: string }) => {
    // Une valeur sans libellé revient sous forme d'adresse ou de « Q123 » : on l'ignore.
    if (v && !/^(Q\d+|https?:)/.test(v.value) && !list.includes(v.value)) list.push(v.value)
  }
  for (const r of rows) {
    const id = r.item.value.split('/').pop()!
    const kind = kinds[r.type.value.split('/').pop()!]
    if (!kind) continue
    const d = out.get(id) ?? { id, kind, creators: [], genres: [], platforms: [], publishers: [] }
    // Une série l'emporte sur « film » si l'objet a les deux types.
    if (kind === 'serie') d.kind = 'serie'
    if (r.itemLabel && !/^Q\d+$/.test(r.itemLabel.value)) d.label = r.itemLabel.value
    const year = r.date ? Number(r.date.value.slice(0, 4)) : undefined
    if (year && year > 1800 && (!d.year || year < d.year)) d.year = year
    add(d.creators, r.creatorLabel)
    add(d.genres, r.genreLabel)
    add(d.platforms, r.platformLabel)
    add(d.publishers, r.publisherLabel)
    out.set(id, d)
  }
  // Appli tout public : les contenus pour adultes sont écartés.
  for (const [id, d] of out) if (d.genres.some((g) => /porn/i.test(g))) out.delete(id)
  return out
}

const detailsOf = (kinds: Record<string, WdDetails['kind']>) =>
  grouped(async (ids, lang, priority) =>
    groupDetails(await sparql<SparqlRow>(detailsQuery(ids, Object.keys(kinds), lang), priority), kinds),
  )
const filmDetails = detailsOf(FILM_TYPES)
const gameDetails = detailsOf(GAME_TYPES)

/** Fiche d'un film ou d'une série trouvé sur Wikidata. */
export function filmDraftFromWikidata(hit: Hit, d: WdDetails): CdDraft {
  const director = d.creators[0]
  const tv = d.kind === 'serie'
  return {
    media: 'video',
    artist: director ?? 'Réalisateur inconnu',
    artistSort: director ? invertPersonName(director) : 'Inconnu',
    title: hit.label ?? d.label ?? hit.id,
    year: d.year,
    // « Série TV » : le mot qui fait ranger les saisons et coffrets ensemble (comme avec TMDB).
    genres: [...(tv ? ['Série TV'] : []), ...d.genres.slice(0, 4)],
    styles: [],
    videoFormat: 'dvd',
    series: tv ? (hit.label ?? d.label) : undefined,
    format: 'autre',
    discCount: 1,
    ...videoSize('dvd', 1),
    coverUrls: [],
    isCompilation: false,
    status: 'identifie',
    confidence: 85,
    confidenceReasons: ['Choisi par toi (Wikidata)'],
    source: 'manuel',
  }
}

/** Fiche d'un jeu trouvé sur Wikidata (la console choisie pour la recherche, sinon celle de Wikidata s'il n'y en a qu'une). */
export function gameDraftFromWikidata(hit: Hit, d: WdDetails, platform?: Platform): CdDraft {
  const known = [...new Set(d.platforms.map((p) => platformFromText(p)).filter((p): p is Platform => !!p))]
  const p = platform ?? (known.length === 1 ? known[0] : undefined)
  const publisher = d.publishers[0]
  return {
    media: 'jeu',
    artist: publisher ?? 'Éditeur inconnu',
    artistSort: publisher ?? 'Inconnu',
    label: publisher,
    title: hit.label ?? d.label ?? hit.id,
    year: d.year,
    releaseYear: d.year,
    genres: d.genres.slice(0, 4),
    styles: [],
    platform: p,
    format: 'autre',
    discCount: 1,
    ...gameSize(p, 1),
    coverUrls: [],
    isCompilation: false,
    status: 'identifie',
    confidence: p ? 85 : 70,
    confidenceReasons: ['Choisi par toi (Wikidata)', ...(p ? [] : ['Console à choisir sur la fiche'])],
    source: 'manuel',
  }
}

/**
 * Films et séries par leur titre. Si les détails ne répondent pas, rien n'est proposé (sans détails, impossible de
 * savoir si c'est un film).
 */
export async function searchWikidataFilms(title: string, priority: Priority = 'high'): Promise<Candidate[]> {
  if (!title.trim()) return []
  const found = await filmCandidates(await searchHits(title, priority), priority)
  if (found.length) return found
  // Rien avec le titre exact : on retente en acceptant des fautes de frappe (« Incepton » → Inception).
  const fuzzy = await fuzzyHits(title, typeStatements(FILM_TYPES), priority).catch(() => [] as Hit[])
  return byResemblance(title, await filmCandidates(fuzzy, priority))
}

export interface FilmYearQuery {
  title: string
  director?: string
  /** Année du DVD : le film n'est pas sorti après. */
  edition?: number
  /** Année approchée déjà connue (copyright de la jaquette). */
  near?: number
}

/** Le film cherché parmi ceux trouvés ; rien si deux films du même titre restent possibles. */
export function pickFilm(films: { titles: (string | undefined)[]; d: WdDetails }[], q: FilmYearQuery): WdDetails | undefined {
  const title = normalizeText(q.title)
  let same = films.filter(
    ({ titles, d }) =>
      d.kind === 'film' && d.year && (!q.edition || d.year <= q.edition) && titles.some((x) => x && normalizeText(x) === title),
  )
  if (q.director) {
    const mine = normalizeText(q.director)
    const by = same.filter(({ d }) => d.creators.some((c) => similarity(normalizeText(c), mine) >= 0.6))
    // Un autre réalisateur : c'est un autre film du même titre.
    same = by.length ? by : same.filter(({ d }) => !d.creators.length)
  }
  const near = q.near ? same.filter(({ d }) => Math.abs(d.year! - q.near!) <= 1) : []
  const list = (near.length ? near : same).map(({ d }) => d).sort((x, y) => x.year! - y.year!)
  if (!list.length || list.at(-1)!.year! - list[0].year! > 1) return undefined
  return list[0]
}

async function wikidataFilm(q: FilmYearQuery, priority: Priority): Promise<WdDetails | undefined> {
  if (!q.title.trim()) return undefined
  const hits = await searchHits(q.title, priority)
  if (!hits.length) return undefined
  const info = await filmDetails(
    hits.map((h) => h.id),
    settings.language,
    priority,
  )
  const films = hits.filter((h) => info.has(h.id)).map((h) => ({ titles: [h.label, h.match?.text], d: info.get(h.id)! }))
  return pickFilm(films, q)
}

/** Année de sortie d'un film dont on a le titre (et, si possible, le réalisateur). Une panne est une erreur, pas « inconnu ». */
export const wikidataFilmYear = async (q: FilmYearQuery, priority: Priority = 'normal') => (await wikidataFilm(q, priority))?.year

/** Acteurs et durée d'un film. */
export async function wikidataFilmDetails(
  q: FilmYearQuery,
  priority: Priority = 'normal',
): Promise<{ actors?: string[]; durationMin?: number } | undefined> {
  const film = await wikidataFilm(q, priority)
  return film && /^Q\d+$/.test(film.id) ? castOf(film, priority) : undefined
}

/** Un film d'un coffret, dont on n'a que le titre : année, réalisateur et genres en plus. */
export async function wikidataFilmInfo(q: FilmYearQuery, priority: Priority = 'normal') {
  const film = await wikidataFilm(q, priority)
  if (!film || !/^Q\d+$/.test(film.id)) return undefined
  return { year: film.year, director: film.creators[0], genres: film.genres.slice(0, 4), ...(await castOf(film, priority)) }
}

/** Les acteurs les plus connus d'abord : Wikidata ne dit pas qui a le premier rôle. */
async function castOf(film: WdDetails, priority: Priority): Promise<{ actors?: string[]; durationMin?: number }> {
  const rows = await sparql<{ actorLabel?: { value: string }; dur?: { value: string } }>(
    filmCastQuery(film.id, settings.language),
    priority,
  )
  const actors = [...new Set(rows.map((r) => r.actorLabel?.value ?? '').filter((x) => x && !/^(Q\d+$|https?:)/.test(x)))].slice(0, 6)
  const min = Math.round(Number(rows.find((r) => r.dur)?.dur?.value))
  return { ...(actors.length ? { actors } : {}), ...(min > 0 ? { durationMin: min } : {}) }
}

/** La durée n'est lue qu'en minutes (Q7727). La durée sort en premier, pour rester dans la limite. Le tri par nombre de Wikipédias met les acteurs connus devant. */
export function filmCastQuery(id: string, lang: 'fr' | 'en'): string {
  return `SELECT ?actorLabel ?dur WHERE {
  { wd:${id} wdt:P161 ?actor. ?actor wikibase:sitelinks ?known } UNION
  { SELECT (MIN(?d) AS ?dur) WHERE { wd:${id} p:P2047/psv:P2047 [ wikibase:quantityAmount ?d; wikibase:quantityUnit wd:Q7727 ] } }
  SERVICE wikibase:label { bd:serviceParam wikibase:language "${lang === 'en' ? 'en,fr,mul' : 'fr,en,mul'}". }
} ORDER BY DESC(COALESCE(?known, 9999)) LIMIT 12`
}

const typeStatements = (types: Record<string, string>) => Object.keys(types).map((q) => `P31=${q}`)

async function filmCandidates(hits: Hit[], priority: Priority): Promise<Candidate[]> {
  if (!hits.length) return []
  const info = await filmDetails(
    hits.map((h) => h.id),
    settings.language,
    priority,
  )
  return hits
    .filter((h) => info.has(h.id))
    .map((h) => ({ key: `wd:${h.id}`, draft: filmDraftFromWikidata(h, info.get(h.id)!), enriched: true }))
}

/** Jeux par leur titre ; une console choisie ne garde que les jeux sortis sur elle (ou de console inconnue). */
export async function searchWikidataGames(title: string, platform?: Platform, priority: Priority = 'high'): Promise<Candidate[]> {
  if (!title.trim()) return []
  const found = await gameCandidates(await searchHits(title, priority), platform, priority)
  if (found.length) return found
  // Rien avec le titre exact : on retente en acceptant des fautes de frappe (« Zelda Breth of the Wild »).
  const fuzzy = await fuzzyHits(title, typeStatements(GAME_TYPES), priority).catch(() => [] as Hit[])
  return byResemblance(title, await gameCandidates(fuzzy, platform, priority))
}

async function gameCandidates(hits: Hit[], platform: Platform | undefined, priority: Priority): Promise<Candidate[]> {
  if (!hits.length) return []
  const info = await gameDetails(
    hits.map((h) => h.id),
    settings.language,
    priority,
  )
  return hits
    .filter((h) => info.has(h.id))
    .filter((h) => {
      if (!platform || platform === 'autre') return true
      const known = info.get(h.id)!.platforms.map((p) => platformFromText(p))
      return !known.some(Boolean) || known.includes(platform)
    })
    .map((h) => ({ key: `wd:${h.id}`, draft: gameDraftFromWikidata(h, info.get(h.id)!, platform), enriched: true }))
}

// ---------------------------------------------------------------------------
// Jeux de société (13/12/2026) : titres en français ET en anglais, joueurs, durée, âge, éditeur, auteur.
// ---------------------------------------------------------------------------

/**
 * Un jeu de société sur Wikidata : un objet qui a un identifiant BoardGameGeek (P2339), ou dont le type descend de
 * « jeu de société » (Q131436, Q3244175 : type de Carcassonne, vérifié le 13/12/2026 avec P1872, P1873 et P2339)
 * ou « jeu de cartes » (Q142714). Une série de jeux (Q28114062) n'est pas une boîte : sans elle, « 7 Wonders » ou
 * « Catan » sortirait deux fois, dont une fiche vide.
 */
export function boardQuery(ids: string[], lang: 'fr' | 'en' = 'fr'): string {
  const values = ids
    .filter((x) => /^Q\d+$/.test(x))
    .map((x) => `wd:${x}`)
    .join(' ')
  return `SELECT ?item ?itemLabel ?date ?minP ?maxP ?age ?dur ?unit ?publisherLabel ?publisherCountry ?designerLabel ?bgg ?image ?enTitle WHERE {
  VALUES ?item { ${values} }
  { ?item wdt:P2339 ?bgg } UNION { ?item wdt:P31/wdt:P279* wd:Q131436 } UNION { ?item wdt:P31/wdt:P279* wd:Q142714 } UNION { ?item wdt:P31/wdt:P279* wd:Q3244175 }
  MINUS { ?item wdt:P31 wd:Q28114062 }
  OPTIONAL { ?item wdt:P577 ?date }
  OPTIONAL { ?item wdt:P1872 ?minP }
  OPTIONAL { ?item wdt:P1873 ?maxP }
  OPTIONAL { ?item wdt:P2899 ?age }
  OPTIONAL { ?item p:P2047/psv:P2047 [ wikibase:quantityAmount ?dur; wikibase:quantityUnit ?unit ] }
  OPTIONAL { ?item wdt:P123 ?publisher OPTIONAL { ?publisher wdt:P17 ?publisherCountry } }
  OPTIONAL { ?item wdt:P287 ?designer }
  OPTIONAL { ?item wdt:P18 ?image }
  OPTIONAL { ?enArticle schema:about ?item; schema:isPartOf <https://en.wikipedia.org/>; schema:name ?enTitle }
  SERVICE wikibase:label { bd:serviceParam wikibase:language "${lang === 'en' ? 'en,fr,mul' : 'fr,en,mul'}". }
}`
}

interface BoardRow {
  item: { value: string }
  itemLabel?: { value: string }
  date?: { value: string }
  minP?: { value: string }
  maxP?: { value: string }
  age?: { value: string }
  dur?: { value: string }
  unit?: { value: string }
  publisherLabel?: { value: string }
  publisherCountry?: { value: string }
  designerLabel?: { value: string }
  bgg?: { value: string }
  image?: { value: string }
  enTitle?: { value: string }
}

export interface WdBoard {
  id: string
  label?: string
  year?: number
  playersMin?: number
  playersMax?: number
  minAge?: number
  durationMin?: number
  publishers: string[]
  /** Le plus probable pour une boîte en français, d'après le pays de chaque éditeur (rang : 0 = France). */
  frenchEdition?: { name: string; rank: number }
  designers: string[]
  bggId?: string
  /** Image libre de Wikimedia Commons (P18 : souvent une photo du jeu, parfois la boîte). */
  image?: string
  /** Titre de l'article de la Wikipedia anglaise (son image d'en-tête est en général la boîte). */
  enTitle?: string
  /** Cette image, une fois lue. */
  boxImage?: string
}

const posInt = (v?: { value: string }) => {
  const n = v ? Math.round(Number(v.value)) : NaN
  return Number.isFinite(n) && n > 0 ? n : undefined
}
/** Durée en minutes (unités Wikidata : minute Q7727, heure Q25235 ; sans unité connue : minutes). */
function minutes(r: BoardRow): number | undefined {
  const n = posInt(r.dur)
  if (!n) return undefined
  return r.unit?.value.endsWith('/Q25235') ? n * 60 : n
}

/**
 * Pays des éditeurs, du plus au moins probable pour une boîte en français : France, Belgique (Repos Production),
 * Suisse, Canada, puis États-Unis, Allemagne, Royaume-Uni (souvent l'éditeur d'origine). Les autres sont des versions locales.
 */
const FRENCH_EDITION_COUNTRIES = ['Q142', 'Q31', 'Q39', 'Q16', 'Q30', 'Q183', 'Q145']

/** Regroupe les lignes SPARQL par jeu (une ligne par éditeur × auteur…). */
export function groupBoards(rows: BoardRow[]): Map<string, WdBoard> {
  const out = new Map<string, WdBoard>()
  const add = (list: string[], v?: { value: string }) => {
    if (v && !/^(Q\d+|https?:)/.test(v.value) && !list.includes(v.value)) list.push(v.value)
  }
  for (const r of rows) {
    const id = r.item.value.split('/').pop()!
    const d = out.get(id) ?? { id, publishers: [], designers: [] }
    if (r.itemLabel && !/^Q\d+$/.test(r.itemLabel.value)) d.label = r.itemLabel.value
    const year = r.date ? Number(r.date.value.slice(0, 4)) : undefined
    if (year && year > 1800 && (!d.year || year < d.year)) d.year = year
    d.playersMin ??= posInt(r.minP)
    d.playersMax ??= posInt(r.maxP)
    d.minAge ??= posInt(r.age)
    d.durationMin ??= minutes(r)
    // Plusieurs numéros BoardGameGeek (rééditions) : le plus petit, celui du jeu d'origine.
    if (r.bgg && (!d.bggId || Number(r.bgg.value) < Number(d.bggId))) d.bggId = r.bgg.value
    d.image ??= r.image?.value
    d.enTitle ??= r.enTitle?.value
    add(d.publishers, r.publisherLabel)
    const rank = FRENCH_EDITION_COUNTRIES.indexOf(r.publisherCountry?.value.split('/').pop() ?? '')
    if (r.publisherLabel && rank >= 0 && rank < (d.frenchEdition?.rank ?? Infinity))
      d.frenchEdition = { name: r.publisherLabel.value, rank }
    add(d.designers, r.designerLabel)
    out.set(id, d)
  }
  return out
}

/** Fiche d'un jeu de société trouvé sur Wikidata. */
function boardDraftFromWikidata(hit: Hit, d: WdBoard, boxImage?: string): CdDraft {
  // Un jeu connu a souvent dix éditeurs, un par pays.
  const publisher = (settings.language === 'fr' ? d.frenchEdition?.name : undefined) ?? d.publishers[0]
  return {
    media: 'societe',
    artist: publisher ?? 'Éditeur inconnu',
    artistSort: publisher ?? 'Inconnu',
    title: d.label ?? hit.label ?? hit.id,
    year: d.year,
    genres: [],
    styles: [],
    format: 'autre',
    discCount: 1,
    ...BOARD_BOX,
    ...(d.playersMin ? { playersMin: d.playersMin } : {}),
    ...(d.playersMax ? { playersMax: d.playersMax } : {}),
    ...(d.minAge ? { minAge: d.minAge } : {}),
    ...(d.durationMin ? { durationMin: d.durationMin } : {}),
    ...(d.designers.length ? { notes: `Auteur : ${d.designers.join(', ')}` } : {}),
    ...(d.bggId ? { bggId: d.bggId } : {}),
    coverUrls: [boxImage, commonsThumb(d.image)].filter((u): u is string => !!u),
    isCompilation: false,
    status: 'identifie',
    confidence: 85,
    confidenceReasons: ['Choisi par toi (Wikidata)'],
    source: 'manuel',
  }
}

/** Mots ajoutés au titre sur la boîte ou par une boutique, absents de Wikidata. */
const BOARD_EXTRA_WORDS =
  /(?<![\p{L}\d])((le\s+)?jeu\s+de\s+(base|soci[ée]t[ée]|plateau|cartes)|(board|card|base)\s+game|version\s+fran[cç]aise|vf|(nouvelle\s+)?[ée]dition|classique|classic)(?![\p{L}\d])/giu

/**
 * Titres plus courts à essayer quand le titre entier ne donne rien : sans les mots de boutique
 * (« Catan le jeu de base » → « Catan »), puis sans le sous-titre (« Catan : Marins » → « Catan »).
 */
export function shorterBoardTitles(title: string): string[] {
  const clean = (x: string) => x.replace(/\s+/g, ' ').replace(/^[\s:–(-]+|[\s:–(-]+$/g, '')
  const plain = clean(title.replace(BOARD_EXTRA_WORDS, ' '))
  const main = clean(plain.split(/\s*[:(]\s*|\s+[–-]\s+/)[0])
  return [...new Set([plain, main])].filter((x) => x.length > 1 && normalizeText(x) !== normalizeText(title))
}

/**
 * Jeux de société par leur titre, cherché en français ET en anglais (« Les Aventuriers du Rail » comme
 * « Ticket to Ride »). Les noms affichés sont dans la langue de l'appli.
 * `sure` (rangée lue sur une photo) : la recherche parmi les seuls jeux suffit si elle donne déjà le bon.
 */
export async function searchWikidataBoardGames(title: string, priority: Priority = 'high', sure?: Sure): Promise<Candidate[]> {
  if (!title.trim()) return []
  const games = textHits(boardSearchText(title), priority).catch(() => [] as Hit[])
  if (sure) {
    const list = sameTitleFirst(title, await boardCandidates(await games, settings.language, priority))
    if (sure(list)) return list
  }
  const found = await boardsByTitle(title, priority, games)
  if (found.length) return found
  // Rien avec le titre exact : on retente en acceptant des fautes de frappe (« Carcassone » → Carcassonne).
  const lang = settings.language
  const fuzzy = await textHits(fuzzyBoardSearchText(title), priority).catch(() => [] as Hit[])
  const close = byResemblance(title, await boardCandidates(fuzzy, lang, priority))
  if (close.length) return close
  for (const shorter of shorterBoardTitles(title)) {
    const other = await boardsByTitle(shorter, priority)
    if (other.length) return other
  }
  return []
}

/**
 * Deux recherches se complètent : celle qui ne regarde que les jeux de société (un titre courant comme « Heat » ou
 * « Azul » n'y est pas noyé parmi des dizaines d'homonymes), et celle qui comprend un titre en cours de frappe.
 */
async function boardsByTitle(
  title: string,
  priority: Priority,
  onlyGames = textHits(boardSearchText(title), priority).catch(() => [] as Hit[]),
): Promise<Candidate[]> {
  const lang = settings.language
  const [games, a, b] = await Promise.all([
    onlyGames,
    searchHits(title, priority, lang),
    searchHits(title, priority, lang === 'fr' ? 'en' : 'fr').catch(() => [] as Hit[]),
  ])
  const hits = new Map<string, Hit>()
  for (const h of [...a, ...b, ...games]) if (!hits.has(h.id)) hits.set(h.id, h)
  // Les jeux d'abord : la liste est coupée, et les homonymes ne doivent pas prendre leur place.
  const order = [...new Set([...games, ...a, ...b].map((h) => h.id))].slice(0, 40)
  const list = await boardCandidates(
    order.map((id) => hits.get(id)!),
    lang,
    priority,
  )
  const typed = normalizeText(title)
  const named = list.map((c) => {
    // Le nom tapé est un autre nom du jeu : c'est celui de la boîte que tu as en main.
    const match = hits.get(c.key.slice(3))?.match?.text
    return match && normalizeText(match) === typed ? { ...c, draft: { ...c.draft, title: match } } : c
  })
  return sameTitleFirst(title, named)
}

function sameTitleFirst(title: string, list: Candidate[]): Candidate[] {
  const typed = normalizeText(title)
  const same = (c: Candidate) => normalizeText(c.draft.title) === typed
  return [...list.filter(same), ...list.filter((c) => !same(c))]
}

/** Jeux de société par leur code-barres (P3962) : peu de jeux l'ont sur Wikidata, mais la réponse est sûre. */
export async function searchWikidataBoardsByCode(code: string, priority: Priority = 'normal'): Promise<Candidate[]> {
  const codes = barcodeVariants(code)
  if (!codes.length || codes.some((c) => !/^\d{8,14}$/.test(c))) return []
  const query = `SELECT DISTINCT ?item WHERE { VALUES ?code { ${codes.map((c) => `"${c}"`).join(' ')} } ?item wdt:P3962 ?code }`
  const data = await sparql<{ item: { value: string } }>(query, priority)
  const hits = data.map((r) => ({ id: r.item.value.split('/').pop()! }))
  const found = await boardCandidates(hits, settings.language, priority)
  return found.map((c) => ({ ...c, draft: { ...c.draft, barcode: code, confidenceReasons: ['Trouvé par le code-barres (Wikidata)'] } }))
}

/** Jeux de société par leur identifiant BoardGameGeek (P2339) : identifiant → fiche Wikidata. */
export async function wikidataBoardsByBgg(bggIds: string[], priority: Priority = 'normal'): Promise<Map<string, Candidate>> {
  const ids = [...new Set(bggIds)].filter((x) => /^\d+$/.test(x))
  const out = new Map<string, Candidate>()
  if (!ids.length) return out
  const query = `SELECT DISTINCT ?item ?bgg WHERE { VALUES ?bgg { ${ids.map((x) => `"${x}"`).join(' ')} } ?item wdt:P2339 ?bgg }`
  const rows = await sparql<{ item: { value: string }; bgg: { value: string } }>(query, priority)
  const byItem = rows.map((r) => ({ id: r.item.value.split('/').pop()!, bgg: r.bgg.value }))
  const found = await boardCandidates(
    [...new Set(byItem.map((r) => r.id))].map((id) => ({ id })),
    settings.language,
    priority,
  )
  for (const { id, bgg } of byItem) {
    const c = found.find((x) => x.key === `wd:${id}`)
    // Un objet Wikidata peut porter deux identifiants (deux éditions) : la fiche garde celui demandé.
    if (c && !out.has(bgg)) out.set(bgg, { ...c, draft: { ...c.draft, bggId: bgg } })
  }
  return out
}

async function sparql<Row>(query: string, priority: Priority): Promise<Row[]> {
  const params = new URLSearchParams({ query, format: 'json' })
  const data = await throttledJson<{ results?: { bindings?: Row[] } }>(detailsThrottle, `${SPARQL}?${params}`, {}, priority, 0)
  return data.results?.bindings ?? []
}

/** Pages d'un film ou d'une série chez Netflix, Disney+ et Prime Video. Elles ne disent pas s'il y est visible aujourd'hui. */
export async function filmPages(tmdbId: string, priority: Priority = 'high'): Promise<ExactLinks> {
  const [, kind, id] = /^(movie|tv):(\d+)$/.exec(tmdbId) ?? []
  if (!id) return {}
  const rows = await sparql<Partial<Record<'netflix' | 'disney' | 'prime', { value: string }>>>(
    `SELECT ?netflix ?disney ?prime WHERE { ?i wdt:${kind === 'tv' ? 'P4983' : 'P4947'} "${id}". ` +
      'OPTIONAL { ?i wdt:P1874 ?netflix } OPTIONAL { ?i wdt:P13902 ?disney } OPTIONAL { ?i wdt:P14462 ?prime } } LIMIT 1',
    priority,
  )
  const page = (key: 'netflix' | 'disney' | 'prime', shape: RegExp, base: string) => {
    const v = rows[0]?.[key]?.value
    return v && shape.test(v) ? { [key]: base + v } : {}
  }
  return {
    ...page('netflix', /^\d+$/, 'https://www.netflix.com/title/'),
    ...page('disney', /^entity-[\w-]+$/, 'https://www.disneyplus.com/browse/'),
    ...page('prime', /^amzn1\.dv\.gti\.[\w-]+$/, 'https://www.primevideo.com/detail/'),
  }
}

const boardDetails = grouped(async (ids, lang, priority) => {
  const info = groupBoards(await sparql<BoardRow>(boardQuery(ids, lang), priority))
  // Image de l'article Wikipedia anglais : sans elle, la fiche garde l'image Commons, ou rien.
  const titles = [...info.values()].map((d) => d.enTitle).filter((x): x is string => !!x)
  const boxes = await enwikiImages(titles, priority)
  for (const d of info.values()) if (d.enTitle) d.boxImage = boxes.get(d.enTitle)
  return info
})

/** Les détails (SPARQL) des objets trouvés, en ne gardant que les jeux de société. */
async function boardCandidates(hits: Hit[], lang: 'fr' | 'en', priority: Priority): Promise<Candidate[]> {
  if (!hits.length) return []
  const info = await boardDetails(
    hits.map((h) => h.id),
    lang,
    priority,
  )
  // (un objet sans nom en français ni en anglais s'afficherait « Q123 »)
  const kept = hits.filter((h) => info.has(h.id) && (info.get(h.id)!.label ?? h.label))
  return kept.map((h) => {
    const d = info.get(h.id)!
    return { key: `wd:${h.id}`, draft: boardDraftFromWikidata(h, d, d.boxImage), enriched: true }
  })
}

// ---------------------------------------------------------------------------
// Images des jeux de société (14/12/2026).
// La Wikipedia anglaise montre la boîte en tête de l'article des jeux connus (image « non libre », que la Wikipedia
// française n'a pas) : l'API « pageimages » la donne avec pilicense=any (par défaut : images libres seulement).
// Sinon, l'image libre de Wikidata (P18, Wikimedia Commons). Pour un jeu inconnu des deux : rien (la photo de la boîte).
// ---------------------------------------------------------------------------

const ENWIKI = 'https://en.wikipedia.org/w/api.php'

/** Miniature (400 px) d'un fichier Commons donné par Wikidata (http://commons.wikimedia.org/wiki/Special:FilePath/…). */
export function commonsThumb(url?: string): string | undefined {
  const file = url?.match(/Special:FilePath\/(.+)$/)?.[1]
  if (!file) return undefined
  return `https://commons.wikimedia.org/wiki/Special:FilePath/${file}?width=400`
}

/** Paramètres de la demande d'images d'en-tête (au plus 50 articles par demande). */
export function enwikiImagesParams(titles: string[]): URLSearchParams {
  return new URLSearchParams({
    action: 'query',
    prop: 'pageimages',
    titles: titles.slice(0, 50).join('|'),
    pithumbsize: '400',
    pilicense: 'any',
    redirects: '1',
    format: 'json',
    formatversion: '2',
    origin: '*',
  })
}

interface PageImagesAnswer {
  query?: {
    normalized?: { from: string; to: string }[]
    redirects?: { from: string; to: string }[]
    pages?: { title: string; thumbnail?: { source: string } }[]
  }
}

/** Titre demandé → adresse de l'image (en suivant les titres normalisés et les redirections). */
export function readEnwikiImages(titles: string[], data: PageImagesAnswer): Map<string, string> {
  const q = data.query ?? {}
  const byTitle = new Map((q.pages ?? []).filter((p) => p.thumbnail?.source).map((p) => [p.title, p.thumbnail!.source]))
  const follow = (t: string) => {
    let x = t
    for (const step of [q.normalized ?? [], q.redirects ?? []]) x = step.find((s) => s.from === x)?.to ?? x
    return x
  }
  const out = new Map<string, string>()
  for (const t of titles) {
    const img = byTitle.get(follow(t))
    if (img) out.set(t, img)
  }
  return out
}

async function enwikiImages(titles: string[], priority: Priority): Promise<Map<string, string>> {
  const unique = [...new Set(titles)]
  const images = new Map<string, string>()
  for (let i = 0; i < unique.length; i += 50) {
    const part = unique.slice(i, i + 50)
    const data = await throttledJson<PageImagesAnswer>(throttle, `${ENWIKI}?${enwikiImagesParams(part)}`, {}, priority, 0).catch(() => ({}))
    for (const [title, image] of readEnwikiImages(part, data)) images.set(title, image)
  }
  return images
}

/**
 * Texte de la recherche « avec fautes » de Wikidata (moteur CirrusSearch) : les mots tapés avec « ~ » (voir
 * fuzzyTerms), et seulement les objets qui ont l'un des types (ou propriétés) donnés.
 */
function fuzzySearchText(title: string, statements: string[]): string {
  const words = fuzzyTerms(title)
  if (!words.length) return ''
  return `${words.join(' ')} haswbstatement:${statements.join('|')}`
}

const BOARD_STATEMENTS = ['P2339', 'P31=Q131436', 'P31=Q142714', 'P31=Q3244175']
export const fuzzyBoardSearchText = (title: string) => fuzzySearchText(title, BOARD_STATEMENTS)
/** La même, sans tolérer de fautes. */
const boardSearchText = (title: string) => fuzzyBoardSearchText(title).replace(/~/g, '')

/** Recherche « avec fautes », utilisée quand le titre exact ne donne rien (« Carcassone » → Carcassonne). */
async function fuzzyHits(title: string, statements: string[], priority: Priority): Promise<Hit[]> {
  return textHits(fuzzySearchText(title, statements), priority)
}

/** Les objets qui répondent à un texte de recherche CirrusSearch. */
async function textHits(text: string, priority: Priority): Promise<Hit[]> {
  if (!text) return []
  const params = new URLSearchParams({
    action: 'query',
    list: 'search',
    srsearch: text,
    srnamespace: '0',
    srlimit: '20',
    srprop: '',
    format: 'json',
    origin: '*',
  })
  const data = await throttledJson<{ query?: { search?: { title: string }[] } }>(throttle, `${SEARCH}?${params}`, {}, priority, 0)
  return (data.query?.search ?? []).filter((r) => /^Q\d+$/.test(r.title)).map((r) => ({ id: r.title }))
}

/** Les meilleures ressemblances avec le texte tapé d'abord. */
function byResemblance(title: string, list: Candidate[]): Candidate[] {
  return list
    .map((c, i) => ({ c, i, score: fuzzyScore(title, c.draft.title) ?? 99 }))
    .sort((x, y) => x.score - y.score || x.i - y.i)
    .map((x) => x.c)
}
