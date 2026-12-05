import type { Candidate, CdDraft } from '../db/types'
import { HttpError, Throttle, throttledJson, type Priority } from '../lib/throttle'
import { estimateBookThickness, guessBookGenres, guessBookKind, invertPersonName, num, type BookHints } from './books'
import { settings } from './settings'

// Google Books (version internationale, étape 1) : très complet pour les livres américains et britanniques.
// Marche sans clé, mais le quota « anonyme » est partagé par tous les sites du monde et souvent épuisé
// (constaté le 05/12/2026) : une clé gratuite et personnelle le rend fiable. Elle reste sur l'appareil.

const API = 'https://www.googleapis.com/books/v1/volumes'
const throttle = new Throttle(300)

export function hasGoogleBooksKey(): boolean {
  return !!settings.googleBooksKey.trim()
}

/** Refus « quota dépassé » du quota anonyme (sans clé) : il dure jusqu'au lendemain, inutile d'insister. */
export function isKeylessQuota(e: unknown): boolean {
  return !hasGoogleBooksKey() && e instanceof HttpError && (e.status === 429 || e.status === 403)
}

export interface GbVolume {
  id: string
  volumeInfo: {
    title?: string
    subtitle?: string
    authors?: string[]
    publisher?: string
    publishedDate?: string
    pageCount?: number
    categories?: string[]
    language?: string
    imageLinks?: { thumbnail?: string; smallThumbnail?: string }
    industryIdentifiers?: { type: string; identifier: string }[]
    dimensions?: { height?: string }
    seriesInfo?: { volumeSeries?: { seriesId: string; orderNumber?: number }[] }
  }
}

async function query(q: string, max: number, priority: Priority): Promise<GbVolume[]> {
  const key = settings.googleBooksKey.trim()
  const params = new URLSearchParams({ q, maxResults: String(max), printType: 'books', ...(key ? { key } : {}) })
  // Sans clé, un quota épuisé ne se libère pas en quelques secondes : on passe tout de suite à la base suivante.
  const data = await throttledJson<{ items?: GbVolume[] }>(throttle, `${API}?${params}`, {}, priority, key ? undefined : 0)
  return data.items ?? []
}

/** Adresse d'image en https, sans l'effet « page cornée » ajouté par Google. */
function cover(url: string | undefined): string | undefined {
  return url?.replace(/^http:/, 'https:').replace('&edge=curl', '')
}

/** « 24 cm » ou « 24.00 cm » → 24. */
function heightOf(text: string | undefined): number | undefined {
  const n = Number(text?.match(/[\d.]+/)?.[0])
  return n > 5 && n < 60 ? n : undefined
}

/** Fiche à partir d'un livre Google Books (code-barres scanné, ou trouvé par titre). */
export function bookDraftFromGoogle(v: GbVolume, isbn?: string): CdDraft {
  const i = v.volumeInfo
  const isbns = i.industryIdentifiers ?? []
  const code = isbn ?? isbns.find((x) => x.type === 'ISBN_13')?.identifier
  const heightCm = heightOf(i.dimensions?.height)
  const hints: BookHints = {
    publisher: i.publisher,
    forms: [],
    youth: false,
    japaneseReading: false,
    pages: i.pageCount,
    heightCm,
    subjects: i.categories ?? [],
    // Un livre en anglais : une BD y est plutôt un comics.
    originalLanguage: i.language === 'en' ? 'eng' : i.language === 'ja' ? 'jpn' : undefined,
  }
  const kind = guessBookKind(hints)
  const genres = guessBookGenres(kind, hints)
  const authors = i.authors ?? []
  const year = num(i.publishedDate?.match(/\d{4}/)?.[0])
  return {
    media: 'livre',
    barcode: code,
    artist: authors.slice(0, 2).join(' & ') || 'Auteur inconnu',
    artistSort: authors[0] ? invertPersonName(authors[0]) : 'Inconnu',
    title: [i.title, i.subtitle && i.subtitle.length < 40 ? i.subtitle : undefined].filter(Boolean).join(' : ') || 'Titre inconnu',
    year,
    releaseYear: year,
    label: i.publisher,
    genres,
    styles: (i.categories ?? []).slice(0, 5),
    bookKind: kind,
    volume: i.seriesInfo?.volumeSeries?.[0]?.orderNumber,
    pages: i.pageCount,
    heightCm: heightCm ?? (kind === 'bd' || kind === 'comics' ? 26 : kind === 'manga' ? 18 : 22),
    format: 'autre',
    discCount: 1,
    thicknessMm: estimateBookThickness(kind, i.pageCount, heightCm),
    coverUrls: [
      cover(i.imageLinks?.thumbnail),
      ...(code ? [`https://covers.openlibrary.org/b/isbn/${code}-M.jpg?default=false`] : []),
    ].filter((u): u is string => !!u),
    isCompilation: false,
    status: 'identifie',
    confidence: genres.length ? 90 : 82,
    confidenceReasons: ['Reconnu par Google Books', ...(genres.length ? [] : ['Genre non trouvé : choisis-le dans Classement'])],
    source: 'googlebooks',
    googleBooksId: v.id,
  }
}

/** Livre par son ISBN (vide si inconnu, ou si le quota sans clé est épuisé). */
export async function googleBookByIsbn(isbn: string, priority: Priority = 'normal'): Promise<Candidate[]> {
  const items = await query(`isbn:${isbn}`, 3, priority)
  return items.map((v) => ({ key: `gb:${v.id}`, draft: bookDraftFromGoogle(v, isbn), enriched: true }))
}

/** Livres par titre (et auteur). */
export async function searchGoogleBooks(title: string, author: string): Promise<Candidate[]> {
  const q = [title.trim() && `intitle:${title.trim()}`, author.trim() && `inauthor:${author.trim()}`].filter(Boolean).join(' ')
  if (!q) return []
  const items = await query(q, 20, 'high')
  return items.map((v) => {
    const draft = bookDraftFromGoogle(v)
    draft.confidenceReasons = ['Choisi par toi dans Google Books']
    return { key: `gb:${v.id}`, draft, enriched: true }
  })
}

/** Teste la clé (une recherche minuscule). */
export async function testGoogleBooksKey(): Promise<boolean> {
  try {
    await query('isbn:9780747532699', 1, 'high')
    return true
  } catch {
    return false
  }
}
