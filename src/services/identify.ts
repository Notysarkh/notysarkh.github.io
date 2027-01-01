import type { Candidate, CdDraft, ConfidenceFactors, ScanState } from '../db/types'
import { enrichFilm } from './films'
import { enrichGame } from './games'
import { canonicalBarcode, sameBarcode } from '../lib/barcode'
import { formatFromDiscogs, formatFromMusicBrainz } from '../lib/formats'
import { musicFormatFromMb, musicFormatFromText, musicSize } from '../lib/musicFormats'
import { cleanDiscogsArtist, guessSortName } from '../lib/sortName'
import { isJunkTag, latinArtistName } from '../lib/cleanup'
import { normalizeText, similarity, titleCase, yearFrom } from '../lib/text'
import { HttpError, type Priority } from '../lib/throttle'
import * as discogs from './discogs'
import * as mb from './musicbrainz'
import { settings } from './settings'
import { t } from '../i18n'

// Le « cerveau » de l'identification : interroge MusicBrainz puis Discogs,
// fusionne les réponses et calcule un indice de confiance.

/** À partir de ce score, un CD est considéré comme identifié ; en dessous, il va dans « à vérifier ». */
export const CONFIDENCE_THRESHOLD = 80

/**
 * Indice de confiance (0 à 100). HYPOTHÈSE : barème choisi par bon sens, à ajuster à l'usage.
 *
 *   Code trouvé sur MusicBrainz ............ 65   (Discogs seul : 60)
 *   Un seul album pour ce code ............. +20  (plusieurs albums : -20)
 *   Discogs trouve le même album ........... +10
 *   Discogs propose un autre album ......... -15
 *   Genre inconnu .......................... -10
 *
 * Exemples : MusicBrainz + Discogs d'accord = 95 ; MusicBrainz seul avec genre = 85 ;
 * MusicBrainz seul sans genre = 75 → « à vérifier » (sans 2e source ni genre, rien ne permet
 * de repérer une erreur de la base, et le CD ne pourra pas être classé sans toi de toute façon) ;
 * MusicBrainz et Discogs en désaccord = 60 à 70 → « à vérifier ».
 */
function computeConfidence(f: ConfidenceFactors): { confidence: number; reasons: string[] } {
  const reasons: string[] = []
  let score: number
  if (f.source === 'musicbrainz') {
    score = 65
    reasons.push('Code-barres trouvé sur MusicBrainz')
  } else {
    score = 60
    reasons.push('Code-barres trouvé uniquement sur Discogs')
  }
  if (f.albumsForBarcode <= 1) {
    score += 20
    reasons.push('Un seul album correspond à ce code')
  } else {
    score -= 20
    reasons.push(`${f.albumsForBarcode} albums différents pour ce code`)
  }
  switch (f.discogs) {
    case 'confirme':
      score += 10
      reasons.push('Discogs confirme')
      break
    case 'contredit':
      score -= 15
      reasons.push('Discogs propose un autre album')
      break
    case 'absent':
      reasons.push('Inconnu de Discogs')
      break
    case 'non_configure':
      reasons.push('Discogs non configuré (genres moins précis)')
      break
    case 'indisponible':
      reasons.push('Discogs injoignable')
      break
  }
  if (!f.hasGenre) {
    score -= 10
    reasons.push('Genre inconnu')
  }
  return { confidence: Math.max(0, Math.min(100, score)), reasons }
}

/** Fabrique une proposition en y appliquant l'indice de confiance. */
function makeCandidate(key: string, draft: CdDraft, factors?: ConfidenceFactors): Candidate {
  if (factors) {
    const { confidence, reasons } = computeConfidence(factors)
    draft.confidence = confidence
    draft.confidenceReasons = reasons
    draft.status = confidence >= CONFIDENCE_THRESHOLD ? 'identifie' : 'a_verifier'
  }
  return { key, draft, enriched: false, factors }
}

function hasGenre(d: CdDraft): boolean {
  return d.genres.length > 0 || d.styles.length > 0
}

/** Les noms les plus votés d'une liste de tags/genres MusicBrainz. */
export function topNames(tags: mb.MbTag[] | undefined, max: number): string[] {
  return [...(tags ?? [])]
    .filter((t) => t.count > 0 && !isJunkTag(t.name))
    .sort((a, b) => b.count - a.count)
    .slice(0, max)
    .map((t) => titleCase(t.name))
}

// ---------------------------------------------------------------------------
// Conversion des réponses MusicBrainz / Discogs en fiche CD
// ---------------------------------------------------------------------------

function emptyDraft(): CdDraft {
  return {
    artist: '',
    artistSort: '',
    title: '',
    genres: [],
    styles: [],
    format: 'standard',
    discCount: 1,
    thicknessMm: settings.thickness.standard,
    coverUrls: [],
    isCompilation: false,
    status: 'a_verifier',
    confidence: 0,
    confidenceReasons: [],
    source: 'manuel',
  }
}

/** Note MusicBrainz d'un album, ramenée sur 100 (rien s'il n'a pas de vote). */
export function mbScores(rg: Pick<mb.MbReleaseGroup, 'rating'>): { musicbrainz?: number; musicbrainzVotes?: number } {
  const r = rg.rating
  if (!r || r.value == null || !r['votes-count']) return {}
  return { musicbrainz: Math.round(r.value * 20), musicbrainzVotes: r['votes-count'] }
}

/** Fiche CD à partir d'une édition MusicBrainz. */
export function draftFromMbRelease(r: mb.MbRelease, barcode?: string): CdDraft {
  const credits = r['artist-credit'] ?? []
  const first = credits[0]?.artist
  const isCompilation = credits.some((c) => c.artist.id === mb.VARIOUS_ARTISTS_ID)
  const discCount = Math.max(1, r.media?.length ?? 1)
  const format = formatFromMusicBrainz(r.packaging, discCount)
  // Vinyle, cassette… : dimensions du support (CD et SA-CD : selon le boîtier).
  const musicFormat = musicFormatFromMb(r.media)
  const size = musicSize(musicFormat, discCount)
  const labelInfo = r['label-info']?.find((l) => l.label?.name)
  const credited = mb.creditText(credits) || 'Artiste inconnu'
  const artistSort = first?.['sort-name'] || guessSortName(credited)
  // Artiste écrit dans un autre alphabet (ex. japonais) : on l'affiche en lettres latines si possible.
  const artist = latinArtistName(credited, artistSort) ?? credited
  return {
    ...emptyDraft(),
    barcode: barcode ? canonicalBarcode(barcode) : r.barcode ? canonicalBarcode(r.barcode) : undefined,
    artist,
    artistOriginal: artist !== credited ? credited : undefined,
    artistSort,
    title: r.title,
    // Année de l'édition pour l'instant ; remplacée par l'année d'origine lors de l'enrichissement.
    year: yearFrom(r.date),
    releaseYear: yearFrom(r.date),
    label: labelInfo?.label?.name,
    catalogNumber: labelInfo?.['catalog-number'] ?? undefined,
    country: r.country,
    styles: topNames(r.tags, 5),
    format,
    discCount,
    thicknessMm: settings.thickness[format],
    ...(musicFormat && musicFormat !== 'cd' ? { musicFormat } : {}),
    ...(size ?? {}),
    coverUrls: mb.coverArtUrls(r.id, r['release-group']?.id),
    isCompilation,
    language: r['text-representation']?.language ?? undefined,
    releaseTypes: r['release-group']?.['secondary-types'] ?? [],
    source: 'musicbrainz',
    mbReleaseId: r.id,
    mbReleaseGroupId: r['release-group']?.id,
    mbArtistId: first?.id,
  }
}

/** Fiche CD à partir d'un album MusicBrainz (recherche texte, sans édition précise). */
function draftFromMbReleaseGroup(rg: mb.MbReleaseGroup): CdDraft {
  const credits = rg['artist-credit'] ?? []
  const first = credits[0]?.artist
  const artist = mb.creditText(credits) || 'Artiste inconnu'
  return {
    ...emptyDraft(),
    artist,
    artistSort: first?.['sort-name'] || guessSortName(artist),
    title: rg.title,
    year: yearFrom(rg['first-release-date']),
    genres: topNames(rg.genres, 3),
    styles: topNames(rg.tags, 5),
    coverUrls: mb.coverArtUrls(undefined, rg.id).concat(mb.coverArtUrls(rg.releases?.[0]?.id, undefined)),
    isCompilation: credits.some((c) => c.artist.id === mb.VARIOUS_ARTISTS_ID),
    releaseTypes: rg['secondary-types'] ?? [],
    source: 'musicbrainz',
    mbReleaseGroupId: rg.id,
    mbArtistId: first?.id,
  }
}

/** Fiche CD à partir d'un résultat de recherche Discogs. */
export function draftFromDiscogs(d: discogs.DgSearchResult, barcode?: string): CdDraft {
  const split = discogs.splitDiscogsTitle(d.title)
  const isCompilation = /^various$/i.test(cleanDiscogsArtist(split.artist))
  const artist = isCompilation ? 'Various Artists' : cleanDiscogsArtist(split.artist) || 'Artiste inconnu'
  const discCount = Math.max(1, d.format_quantity ?? 1)
  const format = formatFromDiscogs(d.format, discCount)
  const musicFormat = musicFormatFromText((d.format ?? []).join(' '))
  const size = musicSize(musicFormat, discCount)
  const cover = discogs.usableCover(d.cover_image)
  return {
    ...emptyDraft(),
    barcode: barcode ? canonicalBarcode(barcode) : undefined,
    artist,
    artistSort: guessSortName(artist),
    title: split.title,
    year: yearFrom(d.year),
    releaseYear: d.type === 'release' ? yearFrom(d.year) : undefined,
    label: d.label?.[0],
    catalogNumber: d.catno,
    country: d.country,
    genres: d.genre ?? [],
    styles: d.style ?? [],
    format,
    discCount,
    thicknessMm: settings.thickness[format],
    ...(musicFormat && musicFormat !== 'cd' ? { musicFormat } : {}),
    ...(size ?? {}),
    coverUrls: cover ? [cover] : [],
    isCompilation,
    source: 'discogs',
    discogsReleaseId: d.type === 'release' ? d.id : undefined,
    discogsMasterId: d.type === 'master' ? d.id : d.master_id || undefined,
  }
}

/** Le résultat Discogs qui correspond au même album (même titre et même artiste), s'il existe. */
function findDiscogsMatch(draft: CdDraft, results: discogs.DgSearchResult[]) {
  return results.find((d) => {
    const { artist, title } = discogs.splitDiscogsTitle(d.title)
    const artistOk = draft.isCompilation ? /^various/i.test(artist) : similarity(cleanDiscogsArtist(artist), draft.artist) >= 0.5
    return artistOk && similarity(title, draft.title) >= 0.6
  })
}

/** Complète une fiche MusicBrainz avec les genres/styles de Discogs (plus précis). */
function mergeDiscogs(draft: CdDraft, d: discogs.DgSearchResult): void {
  if (d.genre?.length) draft.genres = d.genre
  if (d.style?.length) draft.styles = d.style
  draft.label ??= d.label?.[0]
  draft.discogsReleaseId = d.type === 'release' ? d.id : draft.discogsReleaseId
  draft.discogsMasterId = (d.type === 'master' ? d.id : d.master_id) || draft.discogsMasterId
  const cover = discogs.usableCover(d.cover_image)
  if (cover) draft.coverUrls = [...draft.coverUrls, cover]
}

/** Parmi plusieurs éditions d'un même album, garde la plus pertinente (CD officiel, de préférence français/européen). */
function pickBestRelease(releases: mb.MbRelease[]): mb.MbRelease {
  const rank = (r: mb.MbRelease) =>
    (r.media?.some((m) => m.format?.includes('CD')) ? 0 : 100) +
    (r.status === 'Official' ? 0 : 10) +
    (r.country === 'FR' ? 0 : r.country === 'XE' ? 1 : 2)
  return [...releases].sort((a, b) => rank(a) - rank(b))[0]
}

// ---------------------------------------------------------------------------
// Identification par code-barres
// ---------------------------------------------------------------------------

export interface IdentifyResult {
  state: Extract<ScanState, 'trouve' | 'a_choisir' | 'introuvable'>
  candidates: Candidate[]
}

export async function identifyBarcode(rawBarcode: string, priority: Priority = 'normal'): Promise<IdentifyResult> {
  const code = canonicalBarcode(rawBarcode)

  // 1. MusicBrainz : on ne garde que les éditions dont le code est exactement le bon.
  // 2. Discogs (si un jeton est configuré), interrogé EN MÊME TEMPS que MusicBrainz pour gagner du temps.
  //    La panne d'une base ne bloque pas l'identification : l'autre suffit si elle connaît le disque.
  type DiscogsAnswer = { status: 'ok' | 'non_configure' | 'indisponible'; results: discogs.DgSearchResult[] }
  const discogsSearch: Promise<DiscogsAnswer> = discogs.hasDiscogsToken()
    ? discogs.searchByBarcode(code, priority).then(
        (results) => ({ status: 'ok', results }),
        () => ({ status: 'indisponible', results: [] }),
      )
    : Promise.resolve({ status: 'non_configure', results: [] })
  const [mbAnswer, dg] = await Promise.all([
    mb.searchReleasesByBarcode(code, priority).then(
      (releases) => ({ releases, error: undefined }),
      (error: unknown) => ({ releases: [] as mb.MbRelease[], error }),
    ),
    discogsSearch,
  ])
  // MusicBrainz en panne et rien chez Discogs : c'est une panne (à réessayer), pas un disque inconnu.
  if (mbAnswer.error && !dg.results.length) throw mbAnswer.error
  const mbAll = mbAnswer.releases
  const dgResults = dg.results
  const discogsStatus = dg.status
  const mbReleases = mbAll.filter((r) => sameBarcode(r.barcode ?? '', code))

  const candidates: Candidate[] = []

  if (mbReleases.length) {
    // 3a. On regroupe les éditions par album (« release group ») : une proposition par album.
    const groups = new Map<string, mb.MbRelease[]>()
    for (const r of mbReleases) {
      const key = r['release-group']?.id ?? r.id
      groups.set(key, [...(groups.get(key) ?? []), r])
    }
    for (const releases of groups.values()) {
      const best = pickBestRelease(releases)
      const draft = draftFromMbRelease(best, code)
      let discogsOpinion: ConfidenceFactors['discogs'] =
        discogsStatus === 'ok' ? (dgResults.length ? 'contredit' : 'absent') : discogsStatus
      const match = findDiscogsMatch(draft, dgResults)
      if (match) {
        mergeDiscogs(draft, match)
        discogsOpinion = 'confirme'
      }
      candidates.push(
        makeCandidate(`mb:${best.id}`, draft, {
          source: 'musicbrainz',
          albumsForBarcode: groups.size,
          discogs: discogsOpinion,
          hasGenre: hasGenre(draft),
        }),
      )
    }
  } else if (dgResults.length) {
    // 3b. Inconnu de MusicBrainz mais connu de Discogs : une proposition par album Discogs.
    const groups = new Map<string, discogs.DgSearchResult>()
    for (const d of dgResults) {
      const key = d.master_id ? `m${d.master_id}` : normalizeText(d.title)
      if (!groups.has(key)) groups.set(key, d)
    }
    for (const d of groups.values()) {
      const draft = draftFromDiscogs(d, code)
      candidates.push(
        makeCandidate(`dg:${d.id}`, draft, {
          source: 'discogs',
          albumsForBarcode: groups.size,
          discogs: 'source',
          hasGenre: hasGenre(draft),
        }),
      )
    }
  }

  candidates.sort((a, b) => b.draft.confidence - a.draft.confidence)
  const state = candidates.length === 0 ? 'introuvable' : candidates.length === 1 ? 'trouve' : 'a_choisir'
  return { state, candidates }
}

/**
 * Récupère les détails complémentaires d'une proposition :
 * l'année de première sortie de l'album (pour le tri chronologique) et ses genres.
 * Coûte une requête de plus, donc on ne le fait que pour la proposition retenue.
 */
export async function enrichCandidate(c: Candidate, priority: Priority = 'normal'): Promise<Candidate> {
  // Films : détails TMDB (affiche, année du film, réalisateur), si une clé est configurée.
  if (c.draft.media === 'video') return { ...c, draft: await enrichFilm(c.draft, priority), enriched: true }
  // Jeux : détails RAWG (image, année d'origine), si une clé est configurée.
  if (c.draft.media === 'jeu') return { ...c, draft: await enrichGame(c.draft, priority), enriched: true }
  const draft: CdDraft = { ...c.draft }
  // Les demandes à MusicBrainz et à Discogs partent en même temps ; on applique ensuite les réponses dans l'ordre.
  const [rg, master, dgText] = await Promise.all([
    draft.mbReleaseGroupId ? mb.lookupReleaseGroup(draft.mbReleaseGroupId, priority) : null,
    !draft.mbReleaseGroupId && draft.discogsMasterId && discogs.hasDiscogsToken()
      ? discogs.getMaster(draft.discogsMasterId, priority)
      : null,
    // Discogs ne connaît pas ce code-barres : on cherche l'album par artiste + titre pour ses styles.
    needsDiscogsText(draft) ? discogs.searchByText(draft.artist, draft.title, priority).catch(() => null) : null,
  ])
  if (rg) {
    draft.year = yearFrom(rg['first-release-date']) ?? draft.year
    if (rg['secondary-types']?.length) draft.releaseTypes = rg['secondary-types']
    if (!draft.genres.length) draft.genres = topNames(rg.genres, 3)
    if (!draft.styles.length) draft.styles = topNames(rg.tags, 5)
    draft.scores = { ...draft.scores, ...mbScores(rg) }
    draft.scoresAt = Date.now()
  }
  if (master) draft.year = master.year || draft.year
  if (dgText) applyDiscogsText(draft, dgText)
  // Le genre a pu être trouvé entre-temps : on recalcule la confiance.
  if (c.factors) return { ...makeCandidate(c.key, draft, { ...c.factors, hasGenre: hasGenre(draft) }), enriched: true }
  return { key: c.key, draft, enriched: true }
}

/**
 * Complète une fiche sans données Discogs en cherchant l'album par artiste + titre.
 * Discogs a des genres/styles plus fins, utiles au classement. Renvoie vrai si la fiche a été complétée.
 * Ne touche pas à l'indice de confiance (ce n'est pas une confirmation du code-barres).
 */
export async function completeWithDiscogs(draft: CdDraft): Promise<boolean> {
  if (!needsDiscogsText(draft)) return false
  try {
    return applyDiscogsText(draft, await discogs.searchByText(draft.artist, draft.title))
  } catch {
    return false
  }
}

/** Une recherche Discogs par artiste + titre serait-elle utile pour cette fiche ? */
function needsDiscogsText(draft: CdDraft): boolean {
  if (!discogs.hasDiscogsToken() || draft.discogsReleaseId || draft.discogsMasterId || draft.isCompilation) return false
  return !!draft.artist && draft.artist !== 'Inconnu'
}

/** Applique le résultat d'une recherche Discogs par artiste + titre. Renvoie vrai si la fiche a été complétée. */
function applyDiscogsText(draft: CdDraft, results: discogs.DgSearchResult[]): boolean {
  // Mémorise que la recherche a été faite, pour que « Compléter » ne la refasse pas.
  draft.discogsCheckedAt = Date.now()
  const match = findDiscogsMatch(draft, results)
  if (!match) return false
  mergeDiscogs(draft, match)
  return true
}

// ---------------------------------------------------------------------------
// Recherche texte (plan B quand il n'y a pas de code-barres)
// ---------------------------------------------------------------------------

export interface TextSearchResult {
  candidates: Candidate[]
  /** Problèmes rencontrés (ex. MusicBrainz surchargé), à afficher. */
  warnings: string[]
  /** Discogs refuse le jeton (mal copié, ou révoqué) : à vérifier dans les Réglages, réessayer n'y changera rien. */
  discogsRefused: boolean
}

export async function searchByText(artist: string, title: string): Promise<TextSearchResult> {
  // Les deux bases sont interrogées en même temps ; si l'une échoue, on garde les résultats de l'autre.
  const [mbAnswer, dgAnswer] = await Promise.allSettled([
    mb.searchReleaseGroups(artist, title),
    discogs.hasDiscogsToken() ? discogs.searchByText(artist, title, 'high') : Promise.resolve([]),
  ])
  const warnings: string[] = []
  const reason = (r: PromiseRejectedResult) => (r.reason instanceof Error ? r.reason.message : 'erreur')
  if (mbAnswer.status === 'rejected')
    warnings.push(t("{site} n'a pas répondu ({reason}).", { site: 'MusicBrainz', reason: t(reason(mbAnswer)) }))
  const discogsRefused = dgAnswer.status === 'rejected' && dgAnswer.reason instanceof HttpError && dgAnswer.reason.status === 401
  if (dgAnswer.status === 'rejected' && !discogsRefused)
    warnings.push(t("{site} n'a pas répondu ({reason}).", { site: 'Discogs', reason: t(reason(dgAnswer)) }))
  const mbGroups = mbAnswer.status === 'fulfilled' ? mbAnswer.value : []
  const dgResults = dgAnswer.status === 'fulfilled' ? dgAnswer.value : []
  // MusicBrainz en panne et rien chez Discogs (ou pas de jeton) : une panne, à réessayer, pas « aucun résultat ».
  if (mbAnswer.status === 'rejected' && !dgResults.length) {
    // Jeton refusé : sans le dire ici, on croirait que seul MusicBrainz est en cause.
    if (discogsRefused) warnings.push(t('Discogs refuse ton jeton : vérifie-le dans les Réglages.'))
    throw new Error(warnings.join(' '))
  }
  return { candidates: textCandidates(mbGroups, dgResults), warnings, discogsRefused }
}

/** Les résultats des deux bases, réunis : ceux de MusicBrainz (complétés par Discogs), puis ceux que seul Discogs connaît. */
function textCandidates(mbGroups: mb.MbReleaseGroup[], dgResults: discogs.DgSearchResult[]): Candidate[] {
  const candidates: Candidate[] = []
  const usedDiscogs = new Set<number>()
  for (const rg of mbGroups) {
    const draft = draftFromMbReleaseGroup(rg)
    const match = findDiscogsMatch(
      draft,
      dgResults.filter((d) => !usedDiscogs.has(d.id)),
    )
    if (match) {
      mergeDiscogs(draft, match)
      usedDiscogs.add(match.id)
    }
    candidates.push(makeCandidate(`mb:${rg.id}`, draft))
  }
  // Les albums que seul Discogs connaît viennent ensuite.
  for (const d of dgResults) {
    if (!usedDiscogs.has(d.id)) candidates.push(makeCandidate(`dg:${d.id}`, draftFromDiscogs(d)))
  }
  return candidates
}

/**
 * Recherche de plusieurs albums à la fois (les disques d'une photo) : MusicBrainz en demandes groupées, et Discogs
 * (une demande par seconde, sans groupement possible) seulement pour un album que MusicBrainz n'a pas (`good` dit si
 * un résultat convient). Les styles de Discogs des autres arrivent ensuite, avec le remplissage à l'ouverture.
 */
export function searchManyByText(wanted: mb.WantedAlbum[], good: (found: Candidate[], index: number) => boolean): Promise<Candidate[]>[] {
  return mb.searchManyReleaseGroups(wanted).map(async (answer, i) => {
    const { groups, error } = await answer.then(
      (groups) => ({ groups, error: undefined }),
      (error: unknown) => ({ groups: [] as mb.MbReleaseGroup[], error }),
    )
    const found = textCandidates(groups, [])
    if (good(found, i)) return found
    const { artist, title } = wanted[i]
    const fromDiscogs = async () => {
      if (!discogs.hasDiscogsToken()) return []
      const results = await discogs.searchByText(artist, title, 'high')
      return results.length || !artist ? results : discogs.searchByText('', title, 'high')
    }
    const results = await fromDiscogs().catch(() => [])
    // MusicBrainz en panne et rien chez Discogs : une panne, à dire, pas « aucun résultat ».
    if (error && !results.length)
      throw new Error(
        t("{site} n'a pas répondu ({reason}).", { site: 'MusicBrainz', reason: t(error instanceof Error ? error.message : 'erreur') }),
      )
    return textCandidates(groups, results)
  })
}

// ---------------------------------------------------------------------------
// Numéro de catalogue (listes de disques importées : « WIGCD162 », « 548 895-2 »)
// ---------------------------------------------------------------------------

/** Forme comparable d'un numéro de catalogue : « XL CD 318 » = « XLCD318 », « 548 895-2 » = « 5488952 ». */
export function catnoKey(s: string): string {
  return normalizeText(s).replace(/[^a-z0-9]/g, '')
}

/**
 * Retrouve un disque par son numéro de catalogue, bien plus sûr qu'un titre seul : MusicBrainz (sans clé),
 * puis Discogs si le jeton est saisi. On ne garde qu'une édition au même numéro ET au titre proche
 * (un même numéro peut servir à deux labels). Renvoie la proposition complétée (année d'origine, genres).
 */
export async function identifyByCatalog(catnos: string[], artist: string | undefined, title: string): Promise<Candidate | undefined> {
  const artistOk = (name: string, compilation: boolean) =>
    !artist || compilation ? true : similarity(name, artist) >= 0.5 || similarity(cleanDiscogsArtist(name), artist) >= 0.5
  for (const catno of catnos) {
    const k = catnoKey(catno)
    if (k.length < 3) continue
    const releases = await mb.searchReleasesByCatno(catno, artist).catch(() => [] as mb.MbRelease[])
    const same = releases.filter(
      (r) => r['label-info']?.some((l) => catnoKey(l['catalog-number'] ?? '') === k) && similarity(r.title, title) >= 0.6,
    )
    if (same.length) {
      const best = pickBestRelease(same)
      const draft = draftFromMbRelease(best)
      if (artistOk(draft.artist, draft.isCompilation)) return enrichCandidate(makeCandidate(`mb:${best.id}`, draft))
    }
    if (!discogs.hasDiscogsToken()) continue
    const results = await discogs.searchByCatno(catno, artist).catch(() => [] as discogs.DgSearchResult[])
    const match = results.find((d) => {
      const split = discogs.splitDiscogsTitle(d.title)
      return (
        catnoKey(d.catno ?? '') === k && similarity(split.title, title) >= 0.6 && artistOk(split.artist, /^various/i.test(split.artist))
      )
    })
    if (match) return enrichCandidate(makeCandidate(`dg:${match.id}`, draftFromDiscogs(match)))
  }
  return undefined
}
