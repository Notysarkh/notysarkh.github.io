import type { Candidate, CdDraft, Platform } from '../db/types'
import { platformFromText } from '../lib/platforms'
import { invertPersonName } from './books'
import { Throttle, throttledJson, type Priority } from '../lib/throttle'
import { gameSize } from './games'
import { videoSize } from '../lib/videoFormats'
import { settings } from './settings'

// Wikidata (préparation publique, étape 3) : recherche de films, séries et jeux par leur titre, SANS clé.
// Base libre (CC0), mondiale, qui accepte les appels d'une appli web. Pas d'affiche (les affiches ne sont pas libres) :
// la clé TMDB ou RAWG reste un bonus pour les images.
// Deux demandes : 1. la recherche du texte tapé (wbsearchentities) ; 2. les détails des objets trouvés (SPARQL),
// où seuls des identifiants « Q… » sont insérés (jamais le texte tapé).

const SEARCH = 'https://www.wikidata.org/w/api.php'
const SPARQL = 'https://query.wikidata.org/sparql'
const throttle = new Throttle(400)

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
}
export interface WdDetails {
  id: string
  kind: 'film' | 'serie' | 'jeu'
  year?: number
  creators: string[]
  genres: string[]
  platforms: string[]
  publishers: string[]
}

/** 1. Les objets dont le nom ressemble au texte tapé, dans la langue de l'appli. */
async function searchHits(text: string, priority: Priority): Promise<Hit[]> {
  const lang = settings.language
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
  return `SELECT ?item ?type ?date ?creatorLabel ?genreLabel ?platformLabel ?publisherLabel WHERE {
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

async function details(ids: string[], kinds: Record<string, WdDetails['kind']>, priority: Priority): Promise<Map<string, WdDetails>> {
  if (!ids.length) return new Map()
  const params = new URLSearchParams({ query: detailsQuery(ids, Object.keys(kinds), settings.language), format: 'json' })
  const data = await throttledJson<{ results?: { bindings?: SparqlRow[] } }>(throttle, `${SPARQL}?${params}`, {}, priority, 0)
  return groupDetails(data.results?.bindings ?? [], kinds)
}

/** Fiche d'un film ou d'une série trouvé sur Wikidata. */
export function filmDraftFromWikidata(hit: Hit, d: WdDetails): CdDraft {
  const director = d.creators[0]
  const tv = d.kind === 'serie'
  return {
    media: 'video',
    artist: director ?? 'Réalisateur inconnu',
    artistSort: director ? invertPersonName(director) : 'Inconnu',
    title: hit.label ?? hit.id,
    year: d.year,
    // « Série TV » : le mot qui fait ranger les saisons et coffrets ensemble (comme avec TMDB).
    genres: [...(tv ? ['Série TV'] : []), ...d.genres.slice(0, 4)],
    styles: [],
    videoFormat: 'dvd',
    series: tv ? hit.label : undefined,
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
    title: hit.label ?? hit.id,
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
  const hits = await searchHits(title, priority)
  const info = await details(
    hits.map((h) => h.id),
    FILM_TYPES,
    priority,
  )
  return hits
    .filter((h) => info.has(h.id))
    .map((h) => ({ key: `wd:${h.id}`, draft: filmDraftFromWikidata(h, info.get(h.id)!), enriched: true }))
}

/** Jeux par leur titre ; une console choisie ne garde que les jeux sortis sur elle (ou de console inconnue). */
export async function searchWikidataGames(title: string, platform?: Platform, priority: Priority = 'high'): Promise<Candidate[]> {
  if (!title.trim()) return []
  const hits = await searchHits(title, priority)
  const info = await details(
    hits.map((h) => h.id),
    GAME_TYPES,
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
