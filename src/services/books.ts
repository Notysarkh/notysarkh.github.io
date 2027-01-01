import type { BookKind, Candidate, CdDraft, Sure } from '../db/types'
import { bnfEanVariants, canonicalBarcode, isbn10 } from '../lib/barcode'
import { normalizeText } from '../lib/text'
import { Throttle, throttledJson, throttledText, type Priority } from '../lib/throttle'
import { frenchFirst } from '../lib/region'
import { googleBookByIsbn, isKeylessQuota, searchGoogleBooks } from './googleBooks'
import { settings } from './settings'
import { fuzzyTerms } from '../lib/fuzzy'
import { publisherRank, sameOpening, shortTitle, type Edition } from '../lib/oldBooks'

// Livres et BD (v2, étape B) : identification par ISBN et recherche par titre / auteur.
//
// Sources (gratuites, sans compte, utilisables directement depuis le navigateur) :
// 1. Catalogue de la BnF (dépôt légal : tout ce qui est publié en France, BD, mangas et comics compris).
//    Il donne l'auteur déjà au format « Nom, Prénom », la série et le tome, le nombre de pages,
//    la hauteur en cm, l'éditeur, la collection, le genre « Bandes dessinées », la langue d'origine…
// 2. Open Library, quand la BnF ne connaît pas l'ISBN (livres publiés à l'étranger), et pour les couvertures.
// 3. Google Books (googleBooks.ts), avec la clé de l'utilisateur ; sans clé, son quota gratuit est souvent épuisé.

const BNF_SRU = 'https://catalogue.bnf.fr/api/SRU'
// La BnF refuse parfois quelques demandes (429) quand une rangée entière est cherchée : plusieurs essais, même si tu attends.
const bnfThrottle = new Throttle(300, { maxInFlight: 4, busyDelaysMs: { high: [1500, 3000, 5000], normal: [2000, 4000, 6000] } })
const olThrottle = new Throttle(1000)

/** Un ISBN imprimé en code-barres : EAN-13 commençant par 978 ou 979 (sauf 9790 = partitions). */
export function isIsbn(code: string): boolean {
  const c = canonicalBarcode(code)
  return /^97[89]\d{10}$/.test(c) && !c.startsWith('9790')
}

// ---------------------------------------------------------------------------
// Lecture des notices BnF (format UNIMARC, en XML)
// ---------------------------------------------------------------------------

export interface MarcField {
  tag: string
  sub: Record<string, string[]>
}

export interface BnfRecord {
  ark?: string
  /** Type de notice (UNIMARC, position 6 de l'en-tête) : a = texte imprimé, j = enregistrement sonore, g = vidéo… */
  type?: string
  /** Niveau (position 7) : m = monographie (un livre), s = périodique (journal, revue)… */
  level?: string
  fields: MarcField[]
}

/** Décode les entités XML (« &amp; », « &#136; »…). */
function decode(text: string): string {
  return text
    .replace(/&#x([0-9a-f]+);/gi, (_, h: string) => String.fromCodePoint(parseInt(h, 16)))
    .replace(/&#(\d+);/g, (_, d: string) => String.fromCodePoint(Number(d)))
    .replace(/&lt;/g, '<')
    .replace(/&gt;/g, '>')
    .replace(/&quot;/g, '"')
    .replace(/&apos;/g, "'")
    .replace(/&amp;/g, '&')
}

/** Découpe une réponse SRU de la BnF en notices. */
export function parseSru(xml: string): { total: number; records: BnfRecord[] } {
  const total = Number(xml.match(/<srw:numberOfRecords>(\d+)/)?.[1] ?? 0)
  const records = xml
    .split('<srw:record>')
    .slice(1)
    .map((chunk) => {
      const fields: MarcField[] = []
      const fieldRe = /<mxc:datafield tag="(\d{3})"[^>]*>([\s\S]*?)<\/mxc:datafield>/g
      let m: RegExpExecArray | null
      while ((m = fieldRe.exec(chunk))) {
        const sub: Record<string, string[]> = {}
        const subRe = /<mxc:subfield code="(.)">([\s\S]*?)<\/mxc:subfield>/g
        let s: RegExpExecArray | null
        while ((s = subRe.exec(m[2]))) (sub[s[1]] ??= []).push(decode(s[2]).trim())
        fields.push({ tag: m[1], sub })
      }
      // Date (champ 100, positions 9 à 12) gardée comme champ « 100 » ; l'ark sert à la couverture.
      const ark = chunk.match(/ark:\/12148\/[a-z0-9]+/)?.[0]
      const leader = chunk.match(/<mxc:leader>([^<]*)<\/mxc:leader>/)?.[1]
      return { ark, type: leader?.[6]?.trim() || undefined, level: leader?.[7]?.trim() || undefined, fields }
    })
  return { total, records }
}

export const all = (r: BnfRecord, tag: string, code: string) => r.fields.filter((f) => f.tag === tag).flatMap((f) => f.sub[code] ?? [])
export const first = (r: BnfRecord, tag: string, code: string) => all(r, tag, code)[0]

/** La notice décrit-elle un livre (et non un DVD, un CD, une carte…) ? */
export function isPrintedText(r: BnfRecord): boolean {
  // L'en-tête dit le type (a = texte imprimé, b = manuscrit) ; les morceaux de musique en ligne n'ont pas de 200$b.
  if (r.type) return r.type === 'a' || r.type === 'b'
  const kind = first(r, '200', 'b')
  return !kind || /texte imprim/i.test(kind)
}

// ---------------------------------------------------------------------------
// Type de livre et genre (HYPOTHÈSES, corrigeables par auteur ou sur la fiche)
// ---------------------------------------------------------------------------

const MANGA_PUBLISHERS = [
  'kana',
  'pika',
  'ki oon',
  'kurokawa',
  'kaze',
  'tonkam',
  'akata',
  'doki doki',
  'soleil manga',
  'glenat manga',
  'panini manga',
  'noeve',
  'meian',
  'mangetsu',
  'vega',
  'nobi nobi',
  'kioon',
  'crunchyroll',
  'taifu',
  'ototo',
]
const COMICS_PUBLISHERS = [
  'urban comics',
  'panini comics',
  'marvel',
  'dc comics',
  'delcourt comics',
  'hi comics',
  'semic',
  'bliss comics',
  'glenat comics',
]
const BD_PUBLISHERS = [
  'dupuis',
  'dargaud',
  'lombard',
  'casterman',
  'delcourt',
  'soleil',
  'bamboo',
  'glenat',
  'humanoides',
  'futuropolis',
  'fluide glacial',
  'vents d ouest',
  'rue de sevres',
  'grand angle',
  'albert rene',
  'lucky comics',
  'blake et mortimer',
]

const has = (text: string, words: string[]) => words.some((w) => ` ${text} `.includes(` ${w} `))

export interface BookHints {
  publisher?: string
  collection?: string
  /** Genres BnF (champ 608), ex. « Bandes dessinées ». */
  forms: string[]
  dewey?: string
  /** Langue d'origine (traductions), ex. « jpn », « eng ». */
  originalLanguage?: string
  /** Complément du titre (« roman », « nouvelles »…). */
  complement?: string
  /** Public jeunesse signalé (« À partir de 11 ans »). */
  youth: boolean
  /** « Sens de lecture japonais ». */
  japaneseReading: boolean
  heightCm?: number
  pages?: number
  /** Sujets Open Library (en anglais). */
  subjects?: string[]
  /** Résumé de l'éditeur (champ 330) : seuls des mots sans ambiguïté y sont cherchés. */
  summary?: string
}

/** Livre, BD, manga ou comics ? */
export function guessBookKind(h: BookHints): BookKind {
  const pub = normalizeText(h.publisher ?? '')
  const forms = normalizeText(h.forms.join(' '))
  // Sujets Open Library : seulement les catégories nettes (« Comics & graphic novels, literary » désigne aussi des romans adaptés).
  const subjects = (h.subjects ?? []).map(normalizeText)
  const bdPublisher = has(pub, BD_PUBLISHERS) && ((h.heightCm ?? 0) >= 24 || (h.pages ?? 999) <= 100)
  const bd =
    forms.includes('bandes dessinees') ||
    !!h.dewey?.startsWith('741.5') ||
    // Catégorie Google Books « Comics & Graphic Novels » (avec, parfois, « / Manga »).
    subjects.some(
      (s) => s === 'comic books strips' || s === 'graphic novels' || (s.startsWith('comics and graphic novels') && !s.includes('literary')),
    ) ||
    bdPublisher
  if (h.japaneseReading || has(pub, MANGA_PUBLISHERS)) return 'manga'
  if (bd && subjects.some((s) => s.startsWith('comics and graphic novels manga'))) return 'manga'
  if (bd && ['jpn', 'kor', 'chi'].includes(h.originalLanguage ?? '')) return 'manga'
  if (bd && pub.includes('glenat') && (h.heightCm ?? 99) <= 19) return 'manga'
  if (has(pub, COMICS_PUBLISHERS) || (bd && h.originalLanguage === 'eng')) return 'comics'
  return bd ? 'bd' : 'livre'
}

/** Genres d'un livre (mots qui correspondent aux thèmes par défaut des livres). */
export function guessBookGenres(kind: BookKind, h: BookHints): string[] {
  if (kind === 'bd') return ['BD']
  if (kind === 'manga') return ['Manga']
  if (kind === 'comics') return ['Comics']
  const text = normalizeText([h.publisher, h.collection, h.complement, ...h.forms, ...(h.subjects ?? [])].join(' '))
  const genres: string[] = []
  if (
    h.youth ||
    /^809/.test(h.dewey ?? '') ||
    /jeunesse|junior|bibliotheque (rose|verte)|castor poche|folio cadet|livres pour enfants|juvenile|children/.test(text)
  ) {
    genres.push('Jeunesse')
  }
  const summary = normalizeText(h.summary ?? '')
  if (
    /polic|thriller|roman noir|serie noire|suspense|espionnage|detective|mystery|crime|masque/.test(text) ||
    /\b(thriller|polar|roman policier|roman noir)\b/.test(summary)
  ) {
    genres.push('Polar')
  }
  if (
    /science fiction|fantasy|fantastique|anticipation|lune d encre|presence du futur|ailleurs et demain|bragelonne|mnemos|atalante/.test(
      text,
    ) ||
    /\b(science fiction|sf|fantasy|space opera)\b/.test(summary)
  ) {
    genres.push('Science-fiction')
  }
  const dewey = h.dewey ?? ''
  // Une œuvre de fiction n'est ni un livre d'histoire, ni un livre pratique (même si ses sujets en parlent).
  const fiction = /^8/.test(dewey) || /\b(roman|romans|nouvelles|fiction|recit|novel|novels)\b/.test(text)
  if (!fiction) {
    if (/^79/.test(dewey)) genres.push('Loisirs')
    else if (/^6/.test(dewey) || /\b(cooking|cuisine)\b/.test(text)) genres.push('Pratique')
    else if (/^7/.test(dewey)) genres.push('Art')
    else if (/^9/.test(dewey) || /\b(history|biography)\b/.test(text)) genres.push('Histoire')
    else if (/^[0-5]/.test(dewey)) genres.push('Essai')
  }
  if (!genres.length && fiction) genres.push('Roman')
  return genres
}

/**
 * Épaisseur estimée (mm) d'après le nombre de pages. HYPOTHÈSES à mesurer sur ta bibliothèque :
 * album de BD cartonné ≈ 0,11 mm / page + 4,5 mm de couverture (48 p. ≈ 10 mm) ;
 * manga ≈ 0,065 mm / page + 1 mm (200 p. ≈ 14 mm) ; poche ≈ 0,055 mm / page + 1 mm (300 p. ≈ 18 mm) ;
 * grand format ≈ 0,07 mm / page + 3 mm (300 p. ≈ 24 mm).
 */
export function estimateBookThickness(kind: BookKind, pages?: number, heightCm?: number): number {
  const album = (kind === 'bd' || kind === 'comics') && (heightCm ?? 30) >= 24
  if (!pages) return album ? 10 : kind === 'manga' ? 14 : (heightCm ?? 20) <= 18.5 ? 15 : 25
  const mm = album
    ? pages * 0.11 + 4.5
    : kind === 'manga'
      ? pages * 0.065 + 1
      : (heightCm ?? 20) <= 18.5
        ? pages * 0.055 + 1
        : pages * 0.07 + 3
  return Math.round(mm * 10) / 10
}

/** Hauteur par défaut quand la notice ne la donne pas. */
function defaultHeight(kind: BookKind): number {
  return kind === 'bd' ? 30 : kind === 'comics' ? 26 : kind === 'manga' ? 18 : 20
}

// ---------------------------------------------------------------------------
// Notice BnF → fiche
// ---------------------------------------------------------------------------

/** « Oda » + « Eiichirō » → affiché « Eiichirō Oda », trié « Oda, Eiichirō ». */
export function person(f: MarcField): { display: string; sort: string } | null {
  const last = f.sub.a?.[0]?.trim()
  if (!last) return null
  const firstName = f.sub.b?.[0]?.trim()
  return firstName ? { display: `${firstName} ${last}`, sort: `${last}, ${firstName}` } : { display: last, sort: last }
}

/** « Albert Camus » → « Camus, Albert » (sources qui ne donnent pas le nom de tri). */
export function invertPersonName(name: string): string {
  const words = name.trim().split(/\s+/)
  if (name.includes(',') || words.length < 2) return name.trim()
  return `${words.at(-1)}, ${words.slice(0, -1).join(' ')}`
}

export const num = (text?: string) => {
  const n = text?.match(/\d+/)?.[0]
  return n ? Number(n) : undefined
}

function pagesFrom(text?: string): number | undefined {
  const all = [...(text ?? '').matchAll(/(\d+)\s*(?:p\b|pages)/g)].map((m) => Number(m[1]))
  return all.length ? Math.max(...all) : undefined
}

function heightFrom(text?: string): number | undefined {
  const m = text?.match(/(\d+(?:[.,]\d+)?)\s*(?:x\s*\d+(?:[.,]\d+)?\s*)?cm/)
  return m ? Number(m[1].replace(',', '.')) : undefined
}

/** « [d'après Antoine de Saint-Exupéry] » → « Antoine de Saint-Exupéry ». */
export function cleanResponsibility(text: string | undefined): string | undefined {
  const name = text
    ?.replace(/[[\]]/g, '')
    .split(/\s*[;,]\s*|\s+et\s+/)[0]
    ?.replace(/^(d['’]apr[eè]s|par|texte(s)? de|r[ée]cit de|illustr[ée]e?s? par|traduit par|adapt[ée] par)\s+/i, '')
    .trim()
  return name || undefined
}

/** « De l'Esprit. [Par C.-A. Helvétius.] » → « De l'Esprit » : note du catalogue, pas imprimée sur le livre. */
export function withoutAuthorNote(title: string): string {
  return title.replace(/[\s.]*\[\s*par\s[^\]]*\]\s*\.?\s*$/i, '') || title
}

export function bookDraftFromBnf(r: BnfRecord, isbn?: string): CdDraft {
  const field = (tag: string) => r.fields.find((f) => f.tag === tag)
  // Auteurs : auteur principal (700), puis co-auteurs (701), sans les traducteurs ni préfaciers (702).
  const people = r.fields
    .filter((f) => f.tag === '700' || f.tag === '701')
    .map(person)
    .filter((p): p is { display: string; sort: string } => !!p)
  const responsibility = cleanResponsibility(first(r, '200', 'f'))
  // Ni personne ni mention d'auteur : l'institution (« Ministère des affaires étrangères »), si la BnF la donne comme auteur.
  const body = r.fields.find((f) => f.tag === '710' && (!f.sub['4'] || f.sub['4'].includes('070')))
  const bodyName = (body?.sub.b?.at(-1) ?? body?.sub.a?.[0])?.trim()
  const author =
    people[0] ??
    (responsibility
      ? { display: responsibility, sort: invertPersonName(responsibility) }
      : bodyName
        ? { display: bodyName, sort: bodyName }
        : null)
  const authors = people.length > 1 ? `${people[0].display} & ${people[1].display}` : (author?.display ?? 'Auteur inconnu')

  const publisher = first(r, '214', 'c') ?? first(r, '210', 'c')
  const collection = first(r, '225', 'a')
  const heightCm = heightFrom(first(r, '215', 'd'))
  const pages = pagesFrom(first(r, '215', 'a'))
  const hints: BookHints = {
    publisher,
    collection,
    forms: all(r, '608', 'a'),
    // Indice Dewey, sinon « cadre de classement » de la BnF (mêmes centaines : 803 roman, 809 jeunesse, 640 cuisine…).
    dewey: first(r, '676', 'a') ?? first(r, '686', 'a'),
    originalLanguage: first(r, '101', 'c'),
    complement: first(r, '200', 'e'),
    youth: r.fields.some((f) => f.tag === '333') || all(r, '329', '2').includes('CNLJ'),
    japaneseReading: all(r, '307', 'a').some((t) => /sens de lecture japonais/i.test(t)),
    summary: first(r, '330', 'a'),
    heightCm,
    pages,
  }
  const kind = guessBookKind(hints)

  // Série et tome : lien vers la série (461), sinon (BD) la collection numérotée, sinon le n° de partie (200 $h).
  const s461 = field('461')
  const s225 = field('225')
  const partNumber = num(first(r, '200', 'h'))
  let series = s461?.sub.t?.[0]
  let volume = num(s461?.sub.v?.[0]) ?? partNumber
  if (!series && kind !== 'livre' && s225?.sub.v?.[0] && (num(s225.sub.v[0]) ?? 999) <= 200) {
    series = s225.sub.a?.[0]
    volume = num(s225.sub.v[0])
  }
  const rawTitle = first(r, '200', 'a') ?? 'Titre inconnu'
  // L'auteur est déjà sur la fiche : la note du catalogue ne le répète pas dans le titre.
  const mainTitle = author ? withoutAuthorNote(rawTitle) : rawTitle
  if (!series && partNumber && kind !== 'livre') series = mainTitle
  const partTitle = first(r, '200', 'i')
  // « One Piece » + tome 56 → « One Piece, tome 56 » (le titre seul ne dirait pas quel tome c'est).
  const sameAsSeries = !series || normalizeText(series) === normalizeText(mainTitle)
  const title = partTitle ?? (partNumber && sameAsSeries ? `${mainTitle}, tome ${partNumber}` : mainTitle)

  const year = num(first(r, '100', 'a')?.slice(9, 13)) ?? num(first(r, '214', 'd') ?? first(r, '210', 'd'))
  const ean = first(r, '073', 'a') ?? first(r, '010', 'a')?.replace(/[^\dX]/gi, '')
  const code = isbn ?? (ean && /^97[89]\d{10}$/.test(ean) ? ean : undefined)
  const genres = guessBookGenres(kind, hints)
  const hasCover = all(r, '856', 'b').some((b) => /couverture/i.test(b))
  return {
    media: 'livre',
    barcode: code,
    artist: authors,
    artistSort: author?.sort ?? 'Inconnu',
    title: title.replace(/\s+/g, ' ').trim(),
    year: year && year > 1400 && year < 2100 ? year : undefined,
    releaseYear: year,
    label: publisher,
    bookCollection: collection ? `${collection}${s225?.sub.v?.[0] ? ` n° ${s225.sub.v[0]}` : ''}` : undefined,
    genres,
    styles: hints.forms.filter((f) => !/bandes dessin/i.test(f)),
    bookKind: kind,
    // « Blacksad. » → « Blacksad » (ponctuation finale du catalogue)
    series: series?.replace(/[\s.,;:]+$/, '').trim() || undefined,
    volume,
    pages,
    heightCm: heightCm ?? defaultHeight(kind),
    format: 'autre',
    discCount: 1,
    thicknessMm: estimateBookThickness(kind, pages, heightCm),
    coverUrls: [
      ...(code ? [`https://covers.openlibrary.org/b/isbn/${code}-M.jpg?default=false`] : []),
      ...(hasCover && r.ark ? [`https://catalogue.bnf.fr/couverture?&appName=NE&idArk=${r.ark}&couverture=1`] : []),
    ],
    isCompilation: false,
    status: 'identifie',
    confidence: genres.length ? 95 : 85,
    confidenceReasons: [
      code ? 'Reconnu par la BnF (ISBN)' : 'Trouvé dans le catalogue de la BnF',
      ...(genres.length ? [] : ['Genre non trouvé : choisis-le dans « Ordre »']),
    ],
    source: 'bnf',
    bnfArk: r.ark,
  }
}

// ---------------------------------------------------------------------------
// Open Library
// ---------------------------------------------------------------------------

interface OlBook {
  title?: string
  subtitle?: string
  authors?: { name: string }[]
  publishers?: { name: string }[]
  publish_date?: string
  number_of_pages?: number
  subjects?: { name: string }[]
  cover?: { medium?: string; large?: string }
}

export function bookDraftFromOpenLibrary(b: OlBook, isbn: string): CdDraft {
  const subjects = (b.subjects ?? []).map((s) => s.name)
  const seriesTag = subjects.find((s) => s.startsWith('series:'))
  const hints: BookHints = {
    publisher: b.publishers?.[0]?.name,
    forms: [],
    youth: false,
    japaneseReading: false,
    pages: b.number_of_pages,
    subjects,
  }
  const kind = guessBookKind(hints)
  const genres = guessBookGenres(kind, hints)
  const authors = (b.authors ?? []).map((a) => a.name)
  return {
    media: 'livre',
    barcode: isbn,
    artist: authors.slice(0, 2).join(' & ') || 'Auteur inconnu',
    artistSort: authors[0] ? invertPersonName(authors[0]) : 'Inconnu',
    title: b.title ?? 'Titre inconnu',
    year: num(b.publish_date?.match(/\d{4}/)?.[0]),
    releaseYear: num(b.publish_date?.match(/\d{4}/)?.[0]),
    label: hints.publisher,
    genres,
    styles: subjects.filter((s) => !s.startsWith('series:')).slice(0, 5),
    bookKind: kind,
    series: seriesTag?.slice('series:'.length).replace(/_/g, ' '),
    pages: b.number_of_pages,
    heightCm: defaultHeight(kind),
    format: 'autre',
    discCount: 1,
    thicknessMm: estimateBookThickness(kind, b.number_of_pages),
    coverUrls: [b.cover?.medium, `https://covers.openlibrary.org/b/isbn/${isbn}-M.jpg?default=false`].filter((u): u is string => !!u),
    isCompilation: false,
    // Open Library est moins fiable (fiches saisies par des bénévoles) : à vérifier.
    status: 'a_verifier',
    confidence: 75,
    confidenceReasons: [
      'Reconnu par Open Library (inconnu de la BnF) : vérifie la fiche',
      ...(genres.length ? [] : ['Genre non trouvé : choisis-le dans « Ordre »']),
    ],
    source: 'openlibrary',
  }
}

// ---------------------------------------------------------------------------
// Requêtes
// ---------------------------------------------------------------------------

/** Interroge le catalogue de la BnF (toutes notices : livres, DVD…). */
export async function bnfRecords(query: string, max: number, priority: Priority, start = 1): Promise<BnfRecord[]> {
  const params = new URLSearchParams({
    version: '1.2',
    operation: 'searchRetrieve',
    query,
    recordSchema: 'unimarcxchange',
    maximumRecords: String(max),
    ...(start > 1 ? { startRecord: String(start) } : {}),
  })
  const xml = await throttledText(bnfThrottle, `${BNF_SRU}?${params}`, {}, priority)
  return parseSru(xml).records
}

/** Notices demandées d'abord pour un objet d'une rangée lue sur une photo. */
const BNF_FEW = 10

/**
 * Recherche par titre à la BnF. Elle met environ 0,1 s par notice envoyée (mesuré le 01/01/2027 : 5 s pour 30, 2 à 3 s
 * pour 10). Pour une rangée lue sur une photo (`good`), dix notices sont donc demandées, puis `max` si elles ne suffisent pas.
 */
export async function bnfUntil(query: string, max: number, good?: (records: BnfRecord[]) => Promise<boolean>): Promise<BnfRecord[]> {
  if (!good) return bnfRecords(query, max, 'high')
  const few = await bnfRecords(query, BNF_FEW, 'high')
  if (few.length < BNF_FEW || (await good(few))) return few
  return bnfRecords(query, max, 'high').catch(() => few)
}

/** La réponse d'une base, ou rien si elle est en panne. */
export const settled = <T>(r: PromiseSettledResult<T[]>): T[] => (r.status === 'fulfilled' ? r.value : [])

/** Réponses récentes de la BnF par code-barres : la même demande (film et jeu en Brocante, code relu) ne part qu'une fois. */
const eanAnswers = new Map<string, { at: number; records: Promise<BnfRecord[]> }>()
const EAN_KEEP_MS = 10 * 60_000

/**
 * Notices BnF (tous types) d'un code-barres, dans toutes ses écritures : un DVD américain y est noté sur 12 chiffres
 * (mesuré le 23/12/2026 : 21 % des vidéos des grands studios, introuvables avec les 13 chiffres seuls).
 */
export function bnfByEan(ean: string, priority: Priority): Promise<BnfRecord[]> {
  const code = canonicalBarcode(ean)
  const key = `${priority} ${code}`
  const now = Date.now()
  for (const [k, a] of eanAnswers) if (now - a.at > EAN_KEEP_MS) eanAnswers.delete(k)
  const known = eanAnswers.get(key)
  if (known) return known.records
  const query = bnfEanVariants(code)
    .map((v) => `bib.ean adj ${cql(v)}`)
    .join(' or ')
  const records = bnfRecords(query || `bib.ean adj ${cql(code)}`, 5, priority)
  eanAnswers.set(key, { at: now, records })
  // Une panne n'est pas gardée : le prochain essai repart. Un code inconnu non plus.
  records.then(
    (r) => r.length || eanAnswers.delete(key),
    () => eanAnswers.delete(key),
  )
  return records
}

async function bnfSearch(query: string, max: number, priority: Priority): Promise<BnfRecord[]> {
  return (await bnfRecords(query, max, priority)).filter(isPrintedText)
}

export const cql = (text: string) => `"${text.replace(/["\\]/g, ' ').trim()}"`

export interface BookIdentifyResult {
  state: 'trouve' | 'a_choisir' | 'introuvable'
  candidates: Candidate[]
}

/** Open Library par ISBN (fiches saisies par des bénévoles : à vérifier). */
async function openLibraryByIsbn(code: string, priority: Priority): Promise<Candidate[]> {
  const data = await throttledJson<Record<string, OlBook>>(
    olThrottle,
    `https://openlibrary.org/api/books?bibkeys=ISBN:${code}&format=json&jscmd=data`,
    {},
    priority,
  )
  const book = Object.values(data)[0]
  return book ? [{ key: `ol:${code}`, draft: bookDraftFromOpenLibrary(book, code), enriched: true }] : []
}

/**
 * Identifie un livre par son ISBN. Toutes les bases sont essayées, l'une après l'autre, jusqu'à la première qui
 * le connaît : la BnF d'abord pour une collection française, Google Books d'abord pour une collection américaine
 * ou britannique ; Open Library en dernier (fiches moins fiables).
 */
export async function identifyBook(isbn: string, priority: Priority = 'normal'): Promise<BookIdentifyResult> {
  const code = canonicalBarcode(isbn)
  const short = isbn10(code)
  const bnf = async () => {
    const query = short ? `bib.isbn adj ${cql(code)} or bib.isbn adj ${cql(short)}` : `bib.isbn adj ${cql(code)}`
    const records = await bnfSearch(query, 5, priority)
    return records.map((r, i) => ({ key: `bnf:${r.ark ?? i}`, draft: bookDraftFromBnf(r, code), enriched: true }))
  }
  // Quota Google sans clé épuisé (fréquent) : ce n'est pas une panne, juste « pas de réponse ».
  const google = () => googleBookByIsbn(code, priority).catch((e: unknown) => (isKeylessQuota(e) ? [] : Promise.reject(e)))
  const ol = () => openLibraryByIsbn(code, priority)
  const sources = frenchFirst(settings.country) ? [bnf, google, ol] : [google, bnf, ol]
  const errors: unknown[] = []
  for (const source of sources) {
    try {
      const candidates = await source()
      if (candidates.length) return { state: candidates.length === 1 ? 'trouve' : 'a_choisir', candidates }
    } catch (e) {
      // Base indisponible (ou quota Google épuisé) : on passe à la suivante.
      errors.push(e)
    }
  }
  // Une base en panne (ou trop lente) et aucune ne le connaît : erreur, le livre pourra être réessayé ;
  // toutes ont répondu sans le connaître : vraiment inconnu.
  if (errors.length) throw errors[0]
  return { state: 'introuvable', candidates: [] }
}

interface OlDoc {
  key: string
  title?: string
  subtitle?: string
  author_name?: string[]
  first_publish_year?: number
  publisher?: string[]
  number_of_pages_median?: number
  cover_i?: number
  subject?: string[]
  isbn?: string[]
}

/** Fiche à partir d'un résultat de recherche Open Library. */
function bookDraftFromOlDoc(d: OlDoc): CdDraft {
  const isbn = d.isbn?.find((x) => x.length === 13 && /^97[89]/.test(x))
  const subjects = (d.subject ?? []).slice(0, 30)
  const hints: BookHints = {
    publisher: d.publisher?.[0],
    forms: [],
    youth: false,
    japaneseReading: false,
    pages: d.number_of_pages_median,
    subjects,
  }
  const kind = guessBookKind(hints)
  const genres = guessBookGenres(kind, hints)
  const authors = d.author_name ?? []
  return {
    media: 'livre',
    barcode: isbn,
    artist: authors.slice(0, 2).join(' & ') || 'Auteur inconnu',
    artistSort: authors[0] ? invertPersonName(authors[0]) : 'Inconnu',
    title: d.title ?? 'Titre inconnu',
    year: d.first_publish_year,
    releaseYear: d.first_publish_year,
    label: hints.publisher,
    genres,
    styles: subjects.slice(0, 5),
    bookKind: kind,
    pages: d.number_of_pages_median,
    heightCm: defaultHeight(kind),
    format: 'autre',
    discCount: 1,
    thicknessMm: estimateBookThickness(kind, d.number_of_pages_median),
    coverUrls: d.cover_i ? [`https://covers.openlibrary.org/b/id/${d.cover_i}-M.jpg?default=false`] : [],
    isCompilation: false,
    status: 'identifie',
    confidence: 85,
    confidenceReasons: ['Choisi par toi dans Open Library'],
    source: 'openlibrary',
  }
}

/** Résultats d'une recherche Open Library, pour les champs donnés (`title` et `author`, ou une requête `q`). */
async function openLibrarySearch(fields: Record<string, string>): Promise<Candidate[]> {
  const params = new URLSearchParams({
    limit: '15',
    fields: 'key,title,subtitle,author_name,first_publish_year,publisher,number_of_pages_median,cover_i,subject,isbn',
    ...fields,
  })
  const data = await throttledJson<{ docs?: OlDoc[] }>(olThrottle, `https://openlibrary.org/search.json?${params}`, {}, 'high')
  return (data.docs ?? []).map((d) => ({ key: `ol:${d.key}`, draft: bookDraftFromOlDoc(d), enriched: true }))
}

export function searchOpenLibrary(title: string, author: string): Promise<Candidate[]> {
  return openLibrarySearch({
    ...(title.trim() ? { title: title.trim() } : {}),
    ...(author.trim() ? { author: author.trim() } : {}),
  })
}

/** Open Library « avec fautes » : chaque mot de 4 lettres ou plus accepte jusqu'à 2 lettres de différence. */
export function fuzzyOpenLibraryQuery(title: string, author: string): string {
  const field = (name: string, text: string) => {
    const words = fuzzyTerms(text)
    return words.length ? `${name}:(${words.join(' AND ')})` : ''
  }
  return [field('title', title), field('author', author)].filter(Boolean).join(' AND ')
}

async function fuzzyOpenLibrary(title: string, author: string): Promise<Candidate[]> {
  const q = fuzzyOpenLibraryQuery(title, author)
  return q ? openLibrarySearch({ q }) : []
}

/** Une notice en plusieurs volumes couvre des années (« 1610-1611 ») : dernière année, ou la première s'il n'y en a qu'une. */
function lastYear(r: BnfRecord): number | undefined {
  return num(first(r, '100', 'a')?.slice(13, 17)) ?? num(first(r, '100', 'a')?.slice(9, 13))
}

async function searchBnfBooks(
  title: string,
  author: string,
  year?: number,
  good?: (found: Candidate[]) => Promise<boolean>,
): Promise<Candidate[]> {
  const parts = [title.trim() && `bib.title all ${cql(title)}`, author.trim() && `bib.author all ${cql(author)}`].filter(Boolean)
  if (!parts.length) return []
  if (year) parts.push(`bib.publicationdate all ${cql(String(year))}`)
  // Dix notices seulement : toutes des livres (« a » : texte imprimé).
  if (good) parts.push('bib.doctype any "a"')
  const records = await bnfUntil(parts.join(' and '), 30, good && ((rs) => good(bnfBooks(rs, year))))
  return bnfBooks(records, year)
}

export function bnfBooks(records: BnfRecord[], year?: number): Candidate[] {
  // Recherche par titre : pas les journaux ni les revues (« Sunday Times » pour « Sunday »).
  const books = records.filter((r) => isPrintedText(r) && r.level !== 's')
  return books.map((r, i) => {
    const draft = bookDraftFromBnf(r)
    draft.confidenceReasons = ['Choisi par toi dans le catalogue de la BnF']
    // L'exemplaire en main est de cette année, comprise dans celles de la notice.
    if (year && draft.year && draft.year < year && year <= (lastYear(r) ?? 0)) draft.year = year
    return { key: `bnf:${r.ark ?? i}`, draft, enriched: true }
  })
}

/**
 * Recherche un livre par titre (et auteur) dans toutes les bases à la fois : BnF, Google Books et Open Library.
 * Les résultats Google Books restent tels quels, dans leur ordre et en un seul bloc (règle de Google : ne pas les
 * réordonner ni les modifier) ; ceux de la BnF et d'Open Library sont triés titre exact d'abord, sans répéter un livre
 * déjà proposé par Google. Collection française : BnF, puis Google, puis Open Library ; sinon Google d'abord.
 * `edition` (année lue sur la photo) : la BnF est aussi interrogée pour cette année, et ces notices passent devant,
 * l'éditeur lu en premier.
 * `sure` (rangée lue sur une photo) : les deux premières bases du pays suffisent si elles ont déjà le livre. Open Library
 * n'accepte qu'une demande par seconde, et la BnF est lente (voir `bnfUntil`).
 */
export async function searchBooks(title: string, author: string, edition: Edition = {}, sure?: Sure): Promise<Candidate[]> {
  if (!title.trim() && !author.trim()) return []
  const googleAnswer = searchGoogleBooks(title, author)
  const french = frenchFirst(settings.country)
  const arrange = (bnf: Candidate[], google: Candidate[], ol: Candidate[]) => arrangeBooks(title, edition, bnf, google, ol, [])
  let firstAnswer: Promise<Candidate[]> | undefined
  if (sure && !edition.year) {
    firstAnswer = french
      ? searchBnfBooks(title, author, undefined, async (bnf) => sure(arrange(bnf, await googleAnswer.catch(() => []), [])))
      : searchOpenLibrary(title, author)
    const [first, google] = (await Promise.allSettled([firstAnswer, googleAnswer])).map(settled)
    const found = french ? arrange(first, google, []) : arrange([], google, first)
    if (sure(found)) return found
  }
  const [bnf, google, ol, dated] = await Promise.allSettled([
    (french && firstAnswer) || searchBnfBooks(title, author),
    googleAnswer,
    (!french && firstAnswer) || searchOpenLibrary(title, author),
    edition.year ? searchBnfBooks(shortTitle(title), author, edition.year) : Promise.resolve([]),
  ])
  if ([bnf, google, ol].every((r) => r.status === 'rejected') && !(dated.status === 'fulfilled' && dated.value.length))
    throw new Error('Aucune base de livres ne répond pour le moment.')
  if (![bnf, google, ol, dated].some((r) => settled(r).length)) {
    // Rien avec l'orthographe exacte : on retente sur Open Library en acceptant des fautes (« Harry Poter »).
    return fuzzyOpenLibrary(title, author).catch(() => [])
  }
  return arrangeBooks(title, edition, settled(bnf), settled(google), settled(ol), settled(dated))
}

/** Les réponses des bases de livres dans une seule liste (ordre : voir `searchBooks`). */
function arrangeBooks(
  title: string,
  edition: Edition,
  bnf: Candidate[],
  fromGoogle: Candidate[],
  ol: Candidate[],
  dated: Candidate[],
): Candidate[] {
  const wanted = normalizeText(title)
  // Le titre exact d'abord (« Le Petit Prince » avant « Le Petit Prince pour les bébés »), puis les titres qui commencent pareil.
  const score = (t: string) => {
    const n = normalizeText(t)
    return !wanted
      ? 0
      : n === wanted || (n.endsWith(` ${wanted}`) && n.split(' ').length - wanted.split(' ').length <= 1)
        ? 2
        : n.includes(wanted)
          ? 1
          : 0
  }
  // Le même livre (même ISBN) dans plusieurs bases : une seule fois (celui de Google est gardé).
  const seen = new Set(fromGoogle.map((c) => c.draft.barcode).filter(Boolean))
  const sorted = (list: Candidate[]) =>
    list
      .filter((c) => !c.draft.barcode || (!seen.has(c.draft.barcode) && !!seen.add(c.draft.barcode)))
      .map((c, i) => ({ c, i, s: score(c.draft.title) }))
      .sort((a, b) => b.s - a.s || a.i - b.i)
      .map((x) => x.c)
  // Même année et titre ressemblant : devant, l'éditeur lu en premier (tri stable : l'ordre du titre reste à égalité).
  // Même année mais autre titre (« Esprit de Marivaux ») : après les autres éditions du livre.
  const maker = (c: Candidate) => publisherRank(edition.publisher, c.draft.label)
  const ofYear = sorted(dated)
  const sameTitle = (c: Candidate) => score(c.draft.title) > 0 || sameOpening(title, c.draft.title)
  const sameEdition = ofYear.filter(sameTitle).sort((a, b) => maker(b) - maker(a))
  const others = ofYear.filter((c) => !sameTitle(c))
  const already = new Set(ofYear.map((c) => c.key))
  const fromBnf = bnf.filter((c) => !already.has(c.key))
  if (frenchFirst(settings.country)) return [...sameEdition, ...sorted(fromBnf), ...others, ...fromGoogle, ...sorted(ol)]
  return [...sameEdition, ...fromGoogle, ...sorted([...ol, ...fromBnf]), ...others]
}
