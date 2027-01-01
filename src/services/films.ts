import { seriesLabel } from '../classification/engine'
import { sagaFromBoxTitle } from '../lib/saga'
import type { Candidate, CdDraft, Sure, VideoFormat } from '../db/types'
import { canonicalBarcode } from '../lib/barcode'
import { normalizeText, similarity } from '../lib/text'
import { tmdbMarks } from '../lib/tmdbAge'
import type { Priority } from '../lib/throttle'
import { all, bnfByEan, bnfUntil, cleanResponsibility, cql, first, invertPersonName, num, person, settled, type BnfRecord } from './books'
import {
  bestTmdbMatch,
  hasTmdbKey,
  sagaName,
  searchTmdb,
  searchTmdbSaga,
  tmdbDirector,
  tmdbDetails,
  tmdbMovieDetails,
  tmdbSagaOfMovie,
  type TmdbResult,
  type TmdbShow,
} from './tmdb'
import { hasOmdbKey, omdbScores } from './omdb'
import { searchWikidataFilms, wikidataFilmYear } from './wikidata'

// Films : DVD, Blu-ray, HD DVD, VHS, LaserDisc… (v2, étape C).
//
// 1. Code-barres → catalogue de la BnF (dépôt légal des vidéos éditées en France) : titre, réalisateur,
//    éditeur, DVD ou Blu-ray (« BD vidéo »), nombre de disques, genre (« film policier, thriller »…).
//    Mesuré le 14/11/2026 sur 193 DVD / Blu-ray de grands éditeurs : 81 % ont un genre, 87 % un réalisateur.
// 2. Avec une clé TMDB (facultative) : affiche, année de sortie du film, genres manquants ;
//    et recherche par titre pour les films que la BnF ne connaît pas.

// Supports et dimensions : voir lib/videoFormats.ts.
import { videoSize } from '../lib/videoFormats'
import { seasonContent } from '../lib/seasons'
export { VIDEO_FORMAT_LABELS, videoSize } from '../lib/videoFormats'

/**
 * Support et nombre de disques (ou de cassettes), d'après la description physique BnF
 * (« 2 DVD vidéo… », « 5 BD vidéo », « 1 vidéocassette (VHS) », « 1 vidéodisque »…).
 */
export function videoFormatFrom(physical: string | undefined): { format: VideoFormat; discCount: number } {
  const p = physical ?? ''
  const format: VideoFormat = /hd[\s-]?dvd/i.test(p)
    ? 'hddvd'
    : /4k|uhd|ultra hd/i.test(p)
      ? 'uhd'
      : /\bBD vid|blu[- ]?ray/i.test(p)
        ? 'bluray'
        : /betamax|\bbeta\b/i.test(p)
          ? 'betamax'
          : /vid[ée]ocassette|\bVHS\b/i.test(p)
            ? 'vhs'
            : /laser\s?dis[ck]|vid[ée]odisque/i.test(p)
              ? 'laserdisc'
              : /cl[ée]\s+USB|\bUSB\b/i.test(p)
                ? 'usb'
                : 'dvd'
  const n = p.match(/(\d+)\s*(?:DVD|BD|HD[\s-]?DVD|disques?|vid[ée]ocassettes?|cassettes?|vid[ée]odisques?|laser\s?dis[ck]s?)/i)?.[1]
  return { format, discCount: n ? Number(n) : 1 }
}

/** Mentions de la BnF qui ne disent rien du genre du film. */
const NOISE =
  /^(fiction|adaptation|edition video commerciale|document d origine|oeuvre d origine|presence d un public|associatif|enregistrement evenement)/

/**
 * Genres d'un film d'après la BnF (champ 608). Une série télévisée → « Série TV ».
 * HYPOTHÈSE : « diffusé à la télévision » sur un seul disque = un film ou téléfilm (pas une série) ;
 * sur 2 disques ou plus = une saison de série.
 */
export function filmGenres(forms: string[], discCount = 1): string[] {
  const n = forms.map(normalizeText)
  const tv = n.some((f) => /diffusion a la television/.test(f))
  if (n.some((f) => f === 'serie' || /serie televisee/.test(f)) || (tv && discCount >= 2)) return ['Série TV']
  return forms.filter((f) => !NOISE.test(normalizeText(f)))
}

/** Mots qui signalent un coffret dans le titre (« l'intégrale », « trilogie », « années 1-5 », « 5 films »…). */
const BOX_WORDS =
  /coffret|int[ée]grale|trilogie|t[ée]tralogie|quadrilogie|hexalogie|\bsaga\b|\bcollection\b|ann[ée]es\s*\d+\s*(?:[-–à]|a)\s*\d+|\b\d+\s*films\b/i

/**
 * Les films d'un coffret d'après la note de contenu de la BnF (champ 327, ex. « Harry Potter et la coupe de feu /
 * Mike Newell, réal »). Moins de 2 titres : pas une vraie liste (souvent le titre du coffret lui-même).
 */
function boxContents(r: BnfRecord): string[] {
  const items = all(r, '327', 'a')
    .map((s) =>
      s
        .replace(/\s+\/.*$/, '')
        .replace(/[\s.,;:]+$/, '')
        .trim(),
    )
    .filter(Boolean)
  const unique = [...new Set(items)]
  return unique.length >= 2 ? unique : []
}

/** Saisons citées dans le titre d'un coffret : « saisons 1 à 3 », « saisons 1 et 2 », « saisons 1-4 ». */
export function seasonsOf(text: string): { seasons?: number[] } {
  const m = text.match(/saisons?\s*(\d+)\s*(à|a|-|–|et|&)\s*(\d+)/i)
  if (!m) return {}
  const [from, to] = [Number(m[1]), Number(m[3])]
  if (!(to >= from) || to - from > 60) return {}
  if (/et|&/i.test(m[2]) && to > from) return { seasons: [from, to] }
  return { seasons: Array.from({ length: to - from + 1 }, (_, i) => from + i) }
}

const ORDINALS = ['premiere', 'deuxieme', 'troisieme', 'quatrieme', 'cinquieme', 'sixieme', 'septieme', 'huitieme', 'neuvieme', 'dixieme']
const ROMAN = ['i', 'ii', 'iii', 'iv', 'v', 'vi', 'vii', 'viii', 'ix', 'x']
const numberWord = (w = '') => num(w) ?? (ROMAN.indexOf(w) + 1 || undefined)

/** Une seule saison, comme la BnF l'écrit : « Saison 5 », « L'intégrale de la sixième saison », « 8ème et dernière saison ». */
export function seasonOf(text: string): number | undefined {
  const t = normalizeText(text)
  const after = t.match(/\bsaison (\d+|[ivx]+)\b/)?.[1]
  if (after) return numberWord(after)
  const before = t.match(/\b(\w+)(?: et derniere)? saison\b/)?.[1]
  if (!before) return undefined
  if (/^seconde?$/.test(before)) return 2
  return ORDINALS.indexOf(before) + 1 || num(before.match(/^\d+(?:e|eme|re|ere)$/)?.[0])
}

/** Numéro d'une partie : « Volume II », « Livre 1 », « 3 ». */
function partNumberOf(text: string | undefined, tv: boolean): number | undefined {
  const t = normalizeText(text ?? '')
  const named = t.match(/^(?:(?:volume|vol|partie|part|episode|chapitre|livre|n) )?(\d+|[ivx]+)\b(?! (?:et )?[ivx\d]+\b)/)?.[1]
  return numberWord(named) ?? (tv ? num(text) : undefined)
}

/** Première année écrite dans un texte (« cop. 1982-1992 » → 1982). */
const yearsIn = (s: string) => (s.match(/\b(?:18[89]|19\d|20\d)\d\b/g) ?? []).map(Number)

/**
 * Année du film (et non du DVD) d'après la BnF : le film lié à la notice (champ 500, « film, 1982 »), sûr mais rare ;
 * sinon le plus ancien copyright (champ 306), à un an près dans 41 cas sur 42 (mesuré le 01/01/2027).
 */
export function filmYearFromBnf(r: BnfRecord): { year?: number; sure: boolean } {
  const edition = num(first(r, '100', 'a')?.slice(9, 13))
  const oldest = (texts: string[]) => {
    const years = texts.flatMap(yearsIn).filter((y) => !edition || y <= edition)
    return years.length ? Math.min(...years) : undefined
  }
  const film = oldest(all(r, '500', 'n'))
  return film ? { year: film, sure: true } : { year: oldest(all(r, '306', 'a')), sure: false }
}

/** Série ou saison : son année se lit sur l'édition, aucune base libre ne date chaque saison. */
export const isSeries = (d: Pick<CdDraft, 'genres' | 'title'>) => d.genres.includes('Série TV') || /\bsaisons?\s*\d/i.test(d.title)

/** Film seul dont l'année manque, ou n'est que celle du DVD reprise de la BnF (fiches d'avant le 01/01/2027). */
export function needsFilmYear(
  d: Pick<CdDraft, 'media' | 'boxSet' | 'genres' | 'title' | 'year' | 'releaseYear' | 'source' | 'tmdbId'>,
): boolean {
  if (d.media !== 'video' || d.boxSet || isSeries(d)) return false
  return !d.year || (d.source === 'bnf' && !d.tmdbId && d.year === d.releaseYear)
}

/** Année du film sur Wikidata (sans clé) : même titre, même réalisateur s'il est connu. */
export function findFilmYear(d: Pick<CdDraft, 'title' | 'artist' | 'releaseYear'>, priority: Priority = 'normal', near?: number) {
  const director = d.artist === 'Réalisateur inconnu' ? undefined : d.artist
  return wikidataFilmYear({ title: d.title, director, edition: d.releaseYear, near }, priority)
}

/** Acteurs d'après la BnF : la mention du titre (« Harrison Ford, Sean Young… [et al.], act. »), sinon les rôles 005. */
function actorsFromBnf(r: BnfRecord): string[] {
  const mention = all(r, '200', 'g').find((g) => /,\s*act\b/i.test(g))
  const named = mention
    ?.replace(/,\s*act\b.*$/i, '')
    .replace(/\s*(?:\.{3}|…)?\s*\[et al\.?\]?/gi, '')
    .split(/\s*,\s*/)
  const roles = () => r.fields.filter((f) => /^70[012]$/.test(f.tag) && f.sub['4']?.includes('005')).map((f) => person(f)?.display ?? '')
  const list = (named ?? roles()).map((x) => x.replace(/(?:\.{3}|…)\s*$/, '').trim()).filter(Boolean)
  return [...new Set(list)].slice(0, 6)
}

/** Durée du film d'après la BnF (« 1 h 52 min ») ; rien s'il y en a plusieurs (bonus, 2 films). */
function durationFromBnf(r: BnfRecord): number | undefined {
  const found = [...(first(r, '215', 'a') ?? '').matchAll(/(?:(\d+)\s*h(?:\s*(\d+)(?:\s*min)?)?|(\d+)\s*min)/g)]
  if (found.length !== 1) return undefined
  const [, h, m, only] = found[0]
  return (h ? Number(h) * 60 + Number(m ?? 0) : Number(only)) || undefined
}

export function filmDraftFromBnf(r: BnfRecord, ean?: string): CdDraft {
  // Réalisateur : rôle 300 ; sinon auteur (070) ; sinon la mention de responsabilité du titre.
  const people = r.fields.filter((f) => /^70[012]$/.test(f.tag))
  const director = people.find((f) => f.sub['4']?.[0] === '300') ?? people.find((f) => f.sub['4']?.[0] === '070')
  const directorName = director ? person(director) : null
  const resp = cleanResponsibility(first(r, '200', 'f')?.replace(/,?\s*(réal|aut|sc[ée]nario).*$/i, ''))
  const name = directorName ?? (resp ? { display: resp, sort: invertPersonName(resp) } : null)

  const { format, discCount } = videoFormatFrom(first(r, '215', 'a'))
  const forms = all(r, '608', 'a')
  const genres = filmGenres(forms, discCount)
  const mainTitle = first(r, '200', 'a') ?? 'Titre inconnu'
  const partTitle = first(r, '200', 'i')
  const part = first(r, '200', 'h')
  const subtitles = all(r, '200', 'e').filter((e) => !/^[ée]dition/i.test(e))
  // La saison est écrite dans le numéro, le titre ou le sous-titre de la partie, selon les notices.
  const parts = [...all(r, '200', 'h'), ...all(r, '200', 'i'), ...subtitles]
  const manySeasons = parts.map((p) => seasonsOf(p).seasons).find((s) => s && s.length > 1)
  const season = manySeasons ? undefined : parts.map(seasonOf).find((n) => n)
  const tv = genres.includes('Série TV') || !!manySeasons || !!season
  const partNumber = manySeasons ? undefined : (season ?? partNumberOf(part, tv))
  const s461 = r.fields.find((f) => f.tag === '461')
  const series = s461?.sub.t?.[0] ?? (tv || partNumber ? mainTitle : undefined)
  const volume = num(s461?.sub.v?.[0]) ?? partNumber
  // Coffret : liste des films (BnF), ou titre de coffret sur plusieurs disques (une saison seule n'en est pas un).
  const contents = boxContents(r)
  const boxText = [mainTitle, ...(manySeasons ? parts : subtitles), ...all(r, '073', 'b')].join(' ')
  // Une seule saison (« l'intégrale de la saison 1 ») n'est pas un coffret.
  const tvSeason =
    (genres.includes('Série TV') && !/saisons|de la s[ée]rie|coffret/i.test(boxText)) ||
    (/\bsaison\s*\d+\b/i.test(boxText) && !/saisons/i.test(boxText))
  const boxSet = contents.length >= 2 || !!manySeasons || (discCount >= 2 && !tvSeason && BOX_WORDS.test(boxText))
  const partName = tv ? partNumber && `saison ${partNumber}` : part && part.charAt(0).toLowerCase() + part.slice(1)
  const baseTitle =
    partTitle && !seasonOf(partTitle) && !manySeasons ? `${mainTitle} — ${partTitle}` : partName ? `${mainTitle}, ${partName}` : mainTitle
  const boxName = manySeasons ? parts : subtitles
  const title = boxSet && boxName.length ? `${baseTitle} : ${boxName.join(' : ')}` : baseTitle
  // La saga d'un coffret : celle de la BnF, sinon le titre sans « l'intégrale »… (pour le ranger avec les films de la saga).
  const saga = series ?? (boxSet ? sagaFromBoxTitle(mainTitle) || undefined : undefined)
  // Coffret de série : ses saisons (d'après le titre), et la place de sa première saison.
  const boxSeasons = boxSet ? (manySeasons ?? seasonsOf(boxText).seasons) : undefined
  const edition = num(first(r, '100', 'a')?.slice(9, 13))
  // Coffret ou série : l'année de l'édition. Film : la sienne, ou rien (jamais celle du DVD à sa place).
  const filmYear = boxSet ? undefined : filmYearFromBnf(r).year
  const year = filmYear ?? (boxSet || isSeries({ genres, title }) ? edition : undefined)
  const actors = boxSet ? [] : actorsFromBnf(r)
  const durationMin = boxSet || isSeries({ genres, title }) ? undefined : durationFromBnf(r)
  const code = ean ?? first(r, '073', 'a')
  const hasCover = all(r, '856', 'b').some((b) => /couverture|jaquette/i.test(b))
  return {
    media: 'video',
    barcode: code ? canonicalBarcode(code) : undefined,
    artist: name?.display ?? 'Réalisateur inconnu',
    artistSort: name?.sort ?? 'Inconnu',
    title: title.replace(/\s+/g, ' ').trim(),
    year,
    releaseYear: edition,
    label: (first(r, '214', 'c') ?? first(r, '210', 'c'))
      ?.replace(/\s*\[[^\]]*\]\s*/g, ' ')
      .replace(/[[\]]/g, '')
      .trim(),
    genres,
    styles: [],
    videoFormat: format,
    ...(actors.length ? { actors } : {}),
    ...(durationMin ? { durationMin } : {}),
    series: saga?.replace(/[\s.,;:]+$/, '').trim() || undefined,
    volume: boxSeasons?.[0] ?? (series ? volume : undefined),
    ...(boxSet
      ? {
          boxSet: true,
          contents: contents.length || !boxSeasons || !saga ? contents : boxSeasons.map((n) => seasonContent(saga, n)),
          ...(boxSeasons ? { seasons: boxSeasons } : {}),
        }
      : {}),
    format: 'autre',
    discCount,
    ...videoSize(format, discCount),
    coverUrls: hasCover && r.ark ? [`https://catalogue.bnf.fr/couverture?&appName=NE&idArk=${r.ark}&couverture=1`] : [],
    isCompilation: false,
    status: 'identifie',
    confidence: genres.length ? 95 : 85,
    confidenceReasons: [
      code ? 'Reconnu par la BnF (code-barres)' : 'Trouvé dans le catalogue de la BnF',
      ...(genres.length ? [] : ['Genre non trouvé : choisis-le dans « Ordre » (ou ajoute ta clé TMDB)']),
    ],
    source: 'bnf',
    bnfArk: r.ark,
  }
}

/** La notice décrit-elle une vidéo (et non un livre ou un CD) ? */
export function isVideo(r: BnfRecord): boolean {
  // Un jeu (« Ressource électronique ») sur DVD-ROM ou Blu-ray n'est pas un film.
  if (/ressource [ée]lectronique/i.test(first(r, '200', 'b') ?? '')) return false
  return /images anim/i.test(first(r, '200', 'b') ?? '') || /DVD|BD vid|blu/i.test(first(r, '215', 'a') ?? '')
}

export interface FilmIdentifyResult {
  state: 'trouve' | 'a_choisir' | 'introuvable'
  candidates: Candidate[]
}

/** Sans clé TMDB, il ne reste à chercher que l'année du film, si la BnF ne la donne pas avec certitude. */
function bnfCandidate(r: BnfRecord, i: number, draft: CdDraft): Candidate {
  const done = draft.boxSet || isSeries(draft) || filmYearFromBnf(r).sure
  return { key: `bnf:${r.ark ?? i}`, draft, enriched: !hasTmdbKey() && done }
}

/** Identifie un DVD / Blu-ray par son code-barres dans le catalogue de la BnF. */
export async function identifyFilm(ean: string, priority: Priority = 'normal'): Promise<FilmIdentifyResult> {
  const code = canonicalBarcode(ean)
  const records = (await bnfByEan(code, priority)).filter(isVideo)
  if (!records.length) return { state: 'introuvable', candidates: [] }
  // Les détails (affiche et année du film) sont ajoutés ensuite, pour la proposition retenue seulement.
  const candidates = records.map((r, i) => bnfCandidate(r, i, filmDraftFromBnf(r, code)))
  return { state: candidates.length === 1 ? 'trouve' : 'a_choisir', candidates }
}

/** Un film ou une série de TMDB, comme résultat de recherche. */
export const filmCandidate = (r: TmdbResult): Candidate => ({ key: `tmdb:${r.kind}:${r.id}`, draft: filmDraftFromTmdb(r), enriched: false })

/** Une saison d'une série TV, nommée comme à la BnF (« The Witcher, saison 2 »). */
export function seasonCandidate(s: TmdbShow, season: TmdbShow['seasons'][number]): Candidate {
  const poster = season.posterUrl ?? s.posterUrl
  const result: TmdbResult = {
    id: s.id,
    kind: 'tv',
    title: s.name,
    year: season.year,
    genres: ['Série TV', ...s.genres],
    posterUrl: poster,
  }
  const draft = { ...filmDraftFromTmdb(result), title: `${s.name}, saison ${season.number}`, volume: season.number }
  if (s.creator) Object.assign(draft, { artist: s.creator, artistSort: invertPersonName(s.creator) })
  return { key: `tmdb:tv:${s.id}:${season.number}`, draft, enriched: false }
}

/** Fiche à partir d'un résultat TMDB (recherche par titre). */
function filmDraftFromTmdb(t: TmdbResult): CdDraft {
  const tv = t.kind === 'tv'
  return {
    media: 'video',
    artist: 'Réalisateur inconnu',
    artistSort: 'Inconnu',
    title: t.title,
    year: t.year,
    genres: t.genres,
    styles: [],
    videoFormat: 'dvd',
    series: tv ? t.title : undefined,
    format: 'autre',
    discCount: 1,
    ...videoSize('dvd', 1),
    coverUrls: t.posterUrl ? [t.posterUrl] : [],
    isCompilation: false,
    status: 'identifie',
    confidence: 85,
    confidenceReasons: ['Choisi par toi (TMDB)'],
    source: 'manuel',
    tmdbId: `${t.kind}:${t.id}`,
  }
}

/**
 * Complète une fiche de film avec TMDB (si une clé est configurée) : année de sortie du film,
 * affiche, genres si la BnF n'en donne pas, réalisateur s'il manque. Sans TMDB, Wikidata donne l'année du film.
 */
export async function enrichFilm(draft: CdDraft, priority: Priority = 'normal'): Promise<CdDraft> {
  const d = hasTmdbKey() ? await enrichWithTmdb(draft, priority) : { ...draft }
  if (d.boxSet) return d
  if (d.source === 'bnf' && !d.tmdbId && !isSeries(d)) {
    // (Wikidata muet ou en panne : l'année lue à la BnF reste, ou la case reste vide)
    d.year = (await findFilmYear(d, priority, d.year).catch(() => undefined)) ?? d.year
  }
  return withOmdbScores(d, priority)
}

/**
 * Notes Metacritic, IMDb et Rotten Tomatoes (OMDb, si une clé est configurée) : par l'identifiant IMDb
 * donné par TMDB, sinon par le titre et l'année.
 */
export async function withOmdbScores(draft: CdDraft, priority: Priority = 'normal', throwOnError = false): Promise<CdDraft> {
  if (!hasOmdbKey()) return draft
  const d: CdDraft = { ...draft }
  if (!d.imdbId && d.tmdbId?.startsWith('movie:') && hasTmdbKey()) {
    const details = await tmdbMovieDetails(Number(d.tmdbId.split(':')[1]), priority).catch(() => undefined)
    if (details?.imdb_id) d.imdbId = details.imdb_id
  }
  let s: Awaited<ReturnType<typeof omdbScores>>
  try {
    s = await omdbScores(d.imdbId ? { imdbId: d.imdbId } : { title: d.title, year: d.year }, priority)
  } catch (e) {
    // Erreur réseau ou clé refusée (pas encore activée…) : pas de « vérifié », on retentera plus tard.
    if (throwOnError) throw e
    return d
  }
  // Réponse d'OMDb (avec ou sans note) : le film est vérifié.
  d.scoresAt = Date.now()
  if (!s) return d
  if (s.imdbId) d.imdbId = s.imdbId
  d.scores = { ...d.scores, metacritic: s.metacritic, imdb: s.imdb, rottenTomatoes: s.rottenTomatoes }
  // Durée donnée dans la même réponse (pour « Ce soir ? ») ; pas pour une série (durée d'un épisode).
  if (s.runtimeMin && !d.durationMin && !d.tmdbId?.startsWith('tv:')) d.durationMin = s.runtimeMin
  return d
}

/** Le film ou la série TMDB d'une fiche qui n'a pas son identifiant ; seulement si le titre est le même. */
export async function findTmdbMatch(d: CdDraft, priority: Priority = 'normal'): Promise<string | undefined> {
  const query = tmdbQuery(d)
  const match = await matchOf(d, await searchTmdb(query, priority), query, priority)
  const same = [match?.title, match?.originalTitle].some((x) => x && normalizeText(x) === normalizeText(query))
  return match && same ? `${match.kind}:${match.id}` : undefined
}
/** Série : son nom. Film : son titre, jamais le nom de sa saga (tous ses films deviendraient le premier). */
function tmdbQuery(d: CdDraft): string {
  const short = d.title.replace(/[—:,].*$/, '').trim()
  if (isSeries(d)) return d.series ?? short
  return d.series && normalizeText(short) === normalizeText(d.series) ? d.title : short
}

/** Le bon film quand plusieurs portent ce titre (« Dune », 1984 et 2021) : jamais sorti après le DVD, puis l'année, puis le réalisateur. */
async function matchOf(d: CdDraft, results: TmdbResult[], query: string, priority: Priority): Promise<TmdbResult | undefined> {
  // Une saison de « Fargo » n'est pas le film « Fargo ».
  const inTime = results.filter((r) =>
    isSeries(d) ? r.kind === 'tv' : r.kind === 'tv' || !d.releaseYear || !r.year || r.year <= d.releaseYear,
  )
  const best = bestTmdbMatch(inTime, query)
  if (best?.kind !== 'movie') return best
  const same = inTime.filter((r) => r.kind === 'movie' && bestTmdbMatch([r], query) && normalizeText(r.title) === normalizeText(best.title))
  if (same.length < 2) return best
  const near = d.year && !isSeries(d) ? same.filter((r) => r.year && Math.abs(r.year - d.year!) <= 1) : []
  if (near.length === 1) return near[0]
  if (!d.artist || d.artist === 'Réalisateur inconnu') return near[0] ?? best
  for (const r of (near.length ? near : same).slice(0, 4)) {
    const director = await tmdbDirector(r, priority).catch(() => undefined)
    if (director && similarity(normalizeText(director), normalizeText(d.artist)) >= 0.6) return r
  }
  return near[0] ?? best
}

async function enrichWithTmdb(draft: CdDraft, priority: Priority): Promise<CdDraft> {
  const d: CdDraft = { ...draft }
  if (d.boxSet) return enrichBoxSet(d, priority)
  let match: TmdbResult | undefined
  if (d.tmdbId) {
    const [kind, id] = d.tmdbId.split(':')
    match = { id: Number(id), kind: kind as 'movie' | 'tv', title: d.title, genres: [] }
  } else {
    const query = tmdbQuery(d)
    match = await matchOf(d, await searchTmdb(query, priority), query, priority)
    if (match) {
      d.tmdbId = `${match.kind}:${match.id}`
      // Saison : TMDB donne l'année de la première ; celle de l'édition reste.
      if (match.year && !(isSeries(d) && d.year)) d.year = match.year
      if (!d.genres.length) d.genres = match.genres
      if (match.posterUrl) d.coverUrls = [match.posterUrl, ...d.coverUrls]
    }
  }
  if (match && (d.artist === 'Réalisateur inconnu' || !d.artist)) {
    const director = await tmdbDirector(match, priority).catch(() => undefined)
    if (director) {
      d.artist = director
      d.artistSort = invertPersonName(director)
    }
  }
  if (match) {
    const more = await tmdbDetails(`${match.kind}:${match.id}`, priority).catch(() => undefined)
    if (more) {
      if (more.actors?.length) d.actors = more.actors
      if (more.synopsis) d.synopsis = more.synopsis
      d.detailsAt = { at: Date.now(), key: true }
      d.fromTmdb = tmdbMarks({ actors: more.actors, synopsis: more.synopsis })
    }
  }
  // Saga (Harry Potter, Star Wars…) : le film sera rangé avec les autres films de la saga, à son numéro.
  if (match?.kind === 'movie') {
    // Durée (pour « Ce soir ? ») : déjà dans les détails du film, lus une seule fois pour la saga.
    const details = await tmdbMovieDetails(match.id, priority).catch(() => undefined)
    if (details?.runtime) {
      d.durationMin = details.runtime
      d.fromTmdb = { ...d.fromTmdb, ...tmdbMarks({ durationMin: details.runtime }) }
    }
  }
  if (match?.kind === 'movie' && (!d.series || !d.volume)) {
    const saga = await tmdbSagaOfMovie(match.id, priority).catch(() => undefined)
    const n = saga ? saga.parts.findIndex((p) => p.id === match.id) : -1
    const name = saga && sagaName(saga.name)
    // Série déjà donnée : le numéro seulement si c'est bien cette saga.
    if (name && n >= 0 && saga.parts.length >= 2 && (!d.series || normalizeText(seriesLabel(d.series)) === normalizeText(name))) {
      d.series ??= name
      d.volume = n + 1
    }
  }
  return d
}

/**
 * Coffret : la liste de ses films d'après la saga TMDB du même nom (si la BnF ne la donne pas),
 * l'affiche de la saga et ses genres s'il en manque. HYPOTHÈSE : la saga trouvée est la bonne (à vérifier sur la fiche).
 */
async function enrichBoxSet(d: CdDraft, priority: Priority): Promise<CdDraft> {
  const name = d.series ?? sagaFromBoxTitle(d.title.replace(/\s*:.*$/, ''))
  // Coffret de série TV : l'affiche de la série, jamais les films de la saga du même nom (« Star Trek »).
  if (isSeries(d) || d.seasons?.length) {
    const results = (await searchTmdb(name, priority).catch(() => [])).filter((r) => r.kind === 'tv')
    const show = bestTmdbMatch(results, name)
    if (show?.posterUrl) d.coverUrls = [show.posterUrl, ...d.coverUrls]
    if (!d.genres.length) d.genres = show?.genres ?? []
    return d
  }
  const saga = await searchTmdbSaga(name, priority).catch(() => undefined)
  if (!saga) return d
  d.series ??= sagaName(saga.name)
  if (!d.contents?.length) {
    d.contents = saga.parts.map((p) => p.title)
    d.confidenceReasons = [...d.confidenceReasons, `Films du coffret d'après la saga TMDB « ${saga.name} » : à vérifier`]
  }
  if (!d.genres.length) d.genres = saga.parts.find((p) => p.genres.length)?.genres ?? []
  if (saga.posterUrl) d.coverUrls = [saga.posterUrl, ...d.coverUrls]
  return d
}

/**
 * Recherche un film par son titre : TMDB (si clé) ou, sans clé, Wikidata (mondial et libre), puis le catalogue vidéo
 * de la BnF. Avec une clé, Wikidata sert de secours si TMDB et la BnF ne trouvent rien.
 * `sure` (rangée lue sur une photo) : la BnF n'est interrogée que si les autres bases n'ont pas le titre exact.
 */
export async function searchFilms(title: string, sure?: Sure): Promise<Candidate[]> {
  if (!title.trim()) return []
  const keyless = !hasTmdbKey()
  const fromRecords = (records: BnfRecord[]): Candidate[] =>
    records.filter(isVideo).map((r, i) => {
      const draft = filmDraftFromBnf(r)
      draft.confidenceReasons = ['Choisi par toi dans le catalogue de la BnF']
      return bnfCandidate(r, i, draft)
    })
  const others = Promise.allSettled([
    searchTmdb(title).then((list) => list.map(filmCandidate)),
    keyless ? searchWikidataFilms(title) : Promise.resolve([] as Candidate[]),
  ])
  // Seulement les images animées (« h ») : sinon les livres et les disques du même titre prennent toute la place.
  const query = `bib.title all ${cql(title)} and bib.doctype any "h"`
  // La BnF est lente : une rangée ne l'attend pas quand une autre base a le titre exact (c'est elle qui serait retenue).
  const known = sure ? (await others).flatMap(settled) : []
  if (sure?.(known)) return known
  const good = sure && (async (records: BnfRecord[]) => sure([...known, ...fromRecords(records)]))
  const [bnf] = await Promise.allSettled([bnfUntil(query, 30, good).then(fromRecords)])
  const [tmdb, wd] = await others
  const [fromTmdb, fromWd, fromBnf] = [settled(tmdb), settled(wd), settled(bnf)]
  if (keyless && bnf.status === 'rejected' && wd.status === 'rejected') {
    throw new Error('Aucune base de films ne répond pour le moment.')
  }
  const found = [...fromTmdb, ...fromWd, ...fromBnf]
  if (found.length || keyless) return found
  // Avec une clé mais rien trouvé : Wikidata en secours.
  return searchWikidataFilms(title).catch(() => {
    // Aucune base n'a répondu : c'est une panne, pas « introuvable ».
    if (tmdb.status === 'rejected' && bnf.status === 'rejected') throw new Error('Aucune base de films ne répond pour le moment.')
    return []
  })
}
