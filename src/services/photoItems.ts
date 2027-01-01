import type { Candidate, Cd, CdDraft, MusicFormat, Platform, Sure, VideoFormat } from '../db/types'
import { mediaOf, type MediaKind } from '../lib/media'
import { musicSize } from '../lib/musicFormats'
import { normalizeText, similarity } from '../lib/text'
import { videoSize } from '../lib/videoFormats'
import { searchBooks } from './books'
import { searchFilms } from './films'
import { gameSize, searchGames } from './games'
import { searchByText, searchManyByText } from './identify'
import { withSupport } from './scanQueue'
import { recordPhotoSearch } from './perf'
import { settings } from './settings'
import type { SeenItem } from './vision'
import { numbersOf } from './gaps'
import { sameSeries } from '../lib/releases'
import { t } from '../i18n'
import { boardDraft } from '../lib/boardGames'
import { searchBoardGames } from './boardSearch'
import { editionDoubt, modernSpelling, plainLetters, publisherMatch, publisherRank, sameOpening } from '../lib/oldBooks'

// Objets lus sur une photo → fiches, dans les 4 univers. Chaque objet lu est cherché dans les bases de son univers
// (jeux : RAWG + BnF ; livres : BnF + Open Library ; musique : MusicBrainz + Discogs ; films : TMDB + BnF),
// le résultat le plus proche est retenu (tu peux en choisir un autre), puis ajouté à la collection.

/** Titre sans accents, ponctuation, article initial ni mention d'édition : vide s'il n'est fait que de cela (« Best Of »). */
export function bareKey(title: string): string {
  return normalizeText(title)
    .replace(
      /\b(platinum|essentials|player s choice|greatest hits|nintendo selects|classics|best of|edition|collector|remastered|remaster|deluxe|steelbook|limited)\b/g,
      '',
    )
    .replace(/^(the|le|la|les|l) /, '')
    .replace(/\s+/g, ' ')
    .trim()
}

/** Titre comparable ; « Greatest Hits » ou « Best Of » restent entiers, sinon ils se vaudraient tous. */
export const key = (title: string): string => bareKey(title) || normalizeText(title)

const sameCreator = (a?: string, b?: string) => !a || !b || similarity(normalizeText(a), normalizeText(b)) >= 0.6

/** Numéro de tome d'une fiche, ou écrit dans son titre (« One Piece T03 », liste importée). */
export function volumeOf(c: { title: string; volume?: number }): number | undefined {
  const written = normalizeText(c.title).match(/\b(?:t|tome|vol|volume|n)\s?0*(\d{1,3})\b/)?.[1]
  return c.volume ?? (written ? Number(written) : undefined)
}

type Numbered = Pick<Cd, 'volume' | 'seasons'>
/** Deux numéros différents d'une même série (tome 2 et tome 3) : jamais le même objet. Un numéro inconnu n'exclut rien. */
export function otherVolume(a: Numbered, b: Numbered): boolean {
  const [x, y] = [numbersOf(a), numbersOf(b)]
  return x.length > 0 && y.length > 0 && !x.some((n) => y.includes(n))
}

/** Livre ancien : la notice décrit souvent l'ensemble des volumes, le tome lu n'y est pas. */
const isOld = (seen: Pick<SeenItem, 'year'>) => (seen.year ?? 9999) < 1900

/** Le titre du catalogue est-il celui qui a été lu, au besoin allongé (« De l'esprit. [Par C.-A. Helvétius.] ») ? */
function sameWork(read: string, found: string, close = 0.8): boolean {
  const [t, k] = [key(plainLetters(read)), key(plainLetters(found))]
  return k === t || k.startsWith(`${t} `) || similarity(k, t) >= close || sameOpening(read, found)
}

/**
 * Le résultat le plus proche de ce qui a été lu : titre identique (et, à égalité, auteur / artiste le plus proche),
 * sinon le plus ressemblant s'il l'est assez.
 */
export function bestCandidate(
  cands: Candidate[],
  seen: Pick<SeenItem, 'title' | 'creator' | 'year' | 'publisher' | 'volume'>,
): Candidate | undefined {
  const t = key(plainLetters(seen.title))
  const creatorScore = (c: Candidate) => (seen.creator ? similarity(normalizeText(c.draft.artist), normalizeText(seen.creator)) : 0)
  // Tome lu (« One Piece 12 ») : ce tome de cette série d'abord, sous son propre titre ; jamais un autre tome.
  if (seen.volume && !isOld(seen)) {
    const right = cands.filter(
      (c) =>
        volumeOf(c.draft) === seen.volume &&
        (key(c.draft.series ?? '') === t || sameWork(seen.title, c.draft.title)) &&
        (sameCreator(c.draft.artist, seen.creator) || normalizeText(c.draft.artist).includes(normalizeText(seen.creator!))),
    )
    // La première base qui l'a (celle du pays de la collection) ; chez elle, une notice avec code-barres de préférence.
    const source = (c: Candidate) => c.key.split(':')[0]
    if (right.length) return right.find((c) => c.draft.barcode && source(c) === source(right[0])) ?? right[0]
    cands = cands.filter((c) => (volumeOf(c.draft) ?? seen.volume) === seen.volume)
  }
  const maker = (c: Candidate) => publisherMatch(seen.publisher, c.draft.label) ?? 0
  // Livre dont l'année est lue : une notice de cette année passe avant un titre identique d'une autre édition. Les
  // catalogues allongent les titres anciens (« Dictionnaire de cas de conscience, ou Décisions… ») : le début suffit.
  if (seen.year) {
    const [same] = cands
      .filter((c) => c.draft.year === seen.year && sameWork(seen.title, c.draft.title) && sameCreator(c.draft.artist, seen.creator))
      .sort((a, b) => publisherRank(seen.publisher, b.draft.label) - publisherRank(seen.publisher, a.draft.label))
    if (same) return same
  }
  const exact = cands.filter((c) => key(plainLetters(c.draft.title)) === t)
  // À titre égal : l'auteur / artiste le plus proche, puis une édition avec un numéro de tome (utile pour les séries), puis l'éditeur lu.
  const numbered = (c: Candidate) => (c.draft.series && c.draft.volume ? 1 : 0)
  if (exact.length)
    return [...exact].sort((a, b) => creatorScore(b) - creatorScore(a) || numbered(b) - numbered(a) || maker(b) - maker(a))[0]
  const scored = cands
    .map((c) => {
      const title = Math.max(similarity(key(c.draft.title), t), key(c.draft.title).startsWith(t) ? 0.8 : 0)
      return { c, s: title + 0.2 * creatorScore(c), title }
    })
    .sort((a, b) => b.s - a.s)
  return scored[0] && scored[0].title >= 0.6 ? scored[0].c : undefined
}

/** Deux objets lus sont-ils le même (même titre, et pas un autre tome ; même console, ou même auteur / artiste s'ils sont connus) ? */
export function sameItem(
  a: { title: string; platform?: Platform; creator?: string; volume?: number },
  b: { title: string; platform?: Platform; creator?: string; volume?: number },
): boolean {
  if (otherVolume(a, b)) return false
  return key(a.title) === key(b.title) && (!a.platform || !b.platform || a.platform === b.platform) && sameCreator(a.creator, b.creator)
}

type Owned = { title: string; platform?: Platform; creator?: string; series?: string; volume?: number }

/**
 * Prépare la recherche d'un objet dans la collection : même univers, même titre (et pas un autre tome), même console ou même auteur.
 * Livre d'une série : le même numéro suffit, quel que soit son titre (« One Piece T03 » et « Une vérité »).
 * Les titres sont préparés une fois, pour chercher toute une liste de résultats.
 */
export function ownedFinder(all: readonly Cd[], media: MediaKind): (item: Owned) => Cd | undefined {
  const byTitle = new Map<string, Cd[]>()
  const byVolume = new Map<number, Cd[]>()
  for (const c of all) {
    if (mediaOf(c) !== media) continue
    if (media === 'livre' && c.series && c.volume) byVolume.set(c.volume, [...(byVolume.get(c.volume) ?? []), c])
    const k = key(c.title)
    const same = byTitle.get(k)
    if (same) same.push(c)
    else byTitle.set(k, [c])
  }
  return (item) =>
    byTitle
      .get(key(item.title))
      ?.find(
        (c) =>
          !otherVolume(item, c) &&
          (media !== 'jeu' || !item.platform || !c.platform || c.platform === item.platform) &&
          (media === 'jeu' || sameCreator(item.creator, c.artist)),
      ) ??
    (item.series && item.volume
      ? byVolume.get(item.volume)?.find((c) => sameSeries(c.series!, item.series!) && sameCreator(item.creator, c.artist))
      : undefined)
}

/** Cet objet est-il déjà dans la collection ? */
export const alreadyOwnedItem = (all: readonly Cd[], media: MediaKind, item: Owned): Cd | undefined => ownedFinder(all, media)(item)

export interface PhotoItem {
  seen: SeenItem
  candidates: Candidate[]
  chosen?: Candidate
  error?: string
}

/** L'artiste lu, sauf « Compilation » : on cherche alors par le titre seul. */
const artistRead = (seen: SeenItem) => (seen.creator && !/^compilation$/i.test(seen.creator) ? seen.creator : '')

/** Propositions gardées pour un objet lu. */
const KEPT = 8

/** Le titre lu (et son auteur, son tome) est-il déjà dans les résultats, à l'identique ? */
const surely =
  (seen: SeenItem): Sure =>
  (found) => {
    const best = bestCandidate(found.slice(0, KEPT), seen)?.draft
    if (!best || !sameCreator(best.artist, seen.creator)) return false
    if (seen.volume) return volumeOf(best) === seen.volume
    return key(plainLetters(best.title)) === key(plainLetters(seen.title))
  }

/**
 * Recherche dans les bases de l'univers, avec un 2e essai plus large si rien n'est trouvé.
 * `inRow` : objet d'une rangée ; les bases lentes ne sont interrogées que si les autres n'ont pas le titre exact.
 */
export async function searchItems(seen: SeenItem, media: MediaKind, code?: string, inRow = false): Promise<Candidate[]> {
  const sure = inRow ? surely(seen) : undefined
  if (media === 'jeu') {
    const found = await searchGames(seen.title, seen.platform, sure)
    // Rien sur cette console : on réessaie sans (la console lue a pu être fausse).
    return found.length || !seen.platform ? found : searchGames(seen.title, undefined, sure)
  }
  if (media === 'video') return searchFilms(seen.title, sure)
  if (media === 'societe') return searchBoardGames(seen.title, seen.creator, seen.board, 'high', code, sure)
  if (media === 'livre') {
    const title = plainLetters(seen.title)
    // Tome lu : la BnF le trouve avec son numéro (« One Piece 12 »), sinon elle donne d'autres tomes de la série.
    if (seen.volume && !isOld(seen)) {
      const numbered = await searchBooks(`${title} ${seen.volume}`, seen.creator ?? '', seen, sure)
      const right = bestCandidate(numbered, seen)
      if (right && volumeOf(right.draft) === seen.volume) return [right, ...numbered.filter((c) => c !== right)]
    }
    const found = await searchBooks(title, seen.creator ?? '', seen, sure)
    // L'auteur lu a pu être mal écrit : on réessaie avec le titre seul.
    return found.length || !seen.creator ? found : searchBooks(title, '', seen, sure)
  }
  const artist = artistRead(seen)
  const found = (await searchByText(artist, seen.title)).candidates
  return found.length || !artist || !seen.title ? found : (await searchByText('', seen.title)).candidates
}

/** Cherche un objet lu sur la photo. `code` : code-barres déjà scanné de cet objet (jeux de société). */
export async function resolveSeenItem(seen: SeenItem, media: MediaKind, code?: string, inRow = false): Promise<PhotoItem> {
  try {
    let candidates = (await searchItems(seen, media, code, inRow)).slice(0, KEPT)
    // Livre ancien recopié lettre à lettre (« BIBLIORVM », « confcience ») : 2e essai avec l'écriture d'aujourd'hui.
    if (media === 'livre' && !candidates.length) {
      const title = modernSpelling(seen.title)
      if (title !== plainLetters(seen.title)) {
        const other = (await searchItems({ ...seen, title }, media, undefined, inRow)).slice(0, KEPT)
        if (other.length) {
          seen = { ...seen, title }
          candidates = other
        }
      }
    }
    // Lecture sans clé : « ARMST™ », « FINAL FANTASY XI » (pour XII)… On essaie les autres lectures, et on garde
    // la première qui trouve un titre identique (ou, si rien n'avait été trouvé, la première qui trouve quelque chose).
    const exactly = (cands: Candidate[], title: string) => cands.some((c) => key(c.draft.title) === key(title))
    if (seen.retries?.length && !exactly(candidates, seen.title)) {
      let fallback: { seen: SeenItem; candidates: Candidate[] } | undefined
      for (const title of seen.retries) {
        const fixed = { ...seen, title, retries: undefined }
        const other = (await searchItems(fixed, media, undefined, inRow)).slice(0, KEPT)
        if (exactly(other, title)) {
          fallback = undefined
          seen = fixed
          candidates = other
          break
        }
        if (!candidates.length && other.length) fallback ??= { seen: fixed, candidates: other }
      }
      if (fallback) ({ seen, candidates } = fallback)
    }
    return { seen, candidates, chosen: bestCandidate(candidates, seen) }
  } catch (e) {
    return { seen, candidates: [], error: e instanceof Error ? e.message : 'Recherche impossible.' }
  }
}

/**
 * Cherche tous les objets d'une photo, huit à la fois (chaque base garde son propre rythme). Une promesse par objet,
 * dans l'ordre de la photo. Musique : les disques sont cherchés ensemble (voir searchManyReleaseGroups).
 */
export function resolveSeenItems(seen: SeenItem[], media: MediaKind): Promise<PhotoItem>[] {
  const started = performance.now()
  const found = searchAll(seen, media)
  // Mesure pour le Diagnostic : ces promesses n'échouent jamais (l'erreur est dans l'objet).
  const since = () => Math.round(performance.now() - started)
  let firstMs = 0
  for (const p of found) void p.then(() => (firstMs ||= since()))
  void Promise.all(found).then((all) =>
    recordPhotoSearch({ what: media, items: all.length, found: all.filter((x) => x.chosen).length, firstMs, totalMs: since() }),
  )
  return found
}

function searchAll(seen: SeenItem[], media: MediaKind): Promise<PhotoItem>[] {
  if (media === 'cd' && seen.length > 1) return resolveAlbums(seen)
  // Huit à la fois : une base lente n'empêche pas d'interroger les autres, et Wikidata répond pour plusieurs d'un coup.
  const lanes: Promise<unknown>[] = Array.from({ length: 8 }, () => Promise.resolve())
  return seen.map((s, i) => {
    const lane = i % lanes.length
    const found = lanes[lane].then(() => resolveSeenItem(s, media, undefined, seen.length > 1))
    lanes[lane] = found
    return found
  })
}

function resolveAlbums(seen: SeenItem[]): Promise<PhotoItem>[] {
  const wanted = seen.map((s) => ({ artist: artistRead(s), title: s.title }))
  return searchManyByText(wanted, (found, i) => !!bestCandidate(found, seen[i])).map((answer, i) =>
    answer.then(
      (found) => {
        const candidates = found.slice(0, KEPT)
        const chosen = bestCandidate(candidates, seen[i])
        // Lu par le téléphone, avec d'autres lectures possibles : recherche à part, qui les essaie.
        return !chosen && seen[i].retries?.length ? resolveSeenItem(seen[i], 'cd') : { seen: seen[i], candidates, chosen }
      },
      (e: unknown) => ({ seen: seen[i], candidates: [], error: e instanceof Error ? e.message : 'Recherche impossible.' }),
    ),
  )
}

/** Fiche minimale quand rien n'a été trouvé : le titre lu, à vérifier. */
function emptyDraft(seen: SeenItem, media: MediaKind): CdDraft {
  const base = {
    title: seen.title,
    genres: [],
    styles: [],
    discCount: 1,
    coverUrls: [],
    isCompilation: false,
    status: 'a_verifier' as const,
    confidence: 0,
    confidenceReasons: [],
    source: 'manuel' as const,
  }
  if (media === 'jeu') return { ...base, media: 'jeu', artist: 'Éditeur inconnu', artistSort: 'Inconnu', format: 'autre', thicknessMm: 14 }
  if (media === 'societe') return { ...boardDraft(seen.title, seen.creator, seen.board), status: 'a_verifier', confidence: 0 }
  if (media === 'livre') {
    const author = seen.creator ?? 'Auteur inconnu'
    return {
      ...base,
      media: 'livre',
      bookKind: 'livre',
      artist: author,
      artistSort: author,
      format: 'autre',
      thicknessMm: 20,
      heightCm: 20,
      volume: seen.volume,
      year: seen.year,
      label: seen.publisher,
    }
  }
  if (media === 'video') {
    const f = (seen.support as VideoFormat | undefined) ?? 'dvd'
    return {
      ...base,
      media: 'video',
      videoFormat: f,
      artist: seen.creator ?? 'Réalisateur inconnu',
      artistSort: seen.creator ?? 'Inconnu',
      format: 'autre',
      ...videoSize(f, 1),
    }
  }
  const artist = seen.creator ?? 'Artiste inconnu'
  const compilation = /^compilation$/i.test(artist)
  return {
    ...base,
    artist: compilation ? 'Various Artists' : artist,
    artistSort: compilation ? 'Various Artists' : artist,
    isCompilation: compilation,
    format: 'standard',
    thicknessMm: settings.thickness.standard,
    ...(musicSize(seen.support as MusicFormat | undefined, 1) ?? {}),
    ...(seen.support && seen.support !== 'cd' ? { musicFormat: seen.support as MusicFormat } : {}),
  }
}

/** Livre : le résultat retenu est peut-être une autre édition que celle lue sur la photo (autre année, ou autre libraire). */
export function otherEdition({ seen, chosen }: PhotoItem): boolean {
  if (chosen?.draft.media !== 'livre') return false
  // Titre seulement ressemblant, et un autre éditeur : sans doute un autre livre.
  const otherBook = !sameWork(seen.title, chosen.draft.title, 0.9) && publisherMatch(seen.publisher, chosen.draft.label) === 0
  return otherBook || editionDoubt(seen, chosen.draft)
}

/**
 * Le numéro lu (tome, saison), porté sur le résultat trouvé. Notice d'un livre sans numéro : elle peut être celle d'un
 * autre tome ; son code-barres, ses pages et sa couverture ne sont pas repris, et `doubt` le dit.
 */
export function withReadVolume(
  draft: CdDraft,
  seen: Pick<SeenItem, 'title' | 'volume' | 'year'>,
  media: MediaKind,
): { draft: CdDraft; doubt: boolean } {
  if (!seen.volume || (media !== 'livre' && media !== 'video') || draft.volume != null) return { draft, doubt: false }
  if (media === 'livre' && isOld(seen)) return { draft: { ...draft, volume: seen.volume }, doubt: false }
  // Une saison porte son numéro dans son titre, comme par code-barres : sinon deux saisons se ressemblent partout.
  const season = media === 'video' && draft.genres.includes('Série TV') && !/saison/i.test(draft.title)
  const numbered = {
    ...draft,
    ...(season ? { title: `${draft.title}, saison ${seen.volume}` } : {}),
    series: draft.series ?? seen.title,
    volume: seen.volume,
  }
  if (media === 'video' || volumeOf(draft) === seen.volume) return { draft: numbered, doubt: false }
  const { barcode: _barcode, pages: _pages, ...rest } = numbered
  return { draft: { ...rest, coverUrls: [] }, doubt: true }
}

/**
 * La fiche à ajouter : le résultat retenu (ou le titre lu seul), avec la console (jeux) ou le support (films,
 * musique) choisis. Identifiée si la lecture est sûre et un résultat trouvé ; sinon « à vérifier ».
 */
export function draftForPhotoItem(
  item: PhotoItem,
  media: MediaKind,
  choice: { platform?: Platform; support?: VideoFormat | MusicFormat } = {},
): CdDraft {
  let base: CdDraft = item.chosen ? JSON.parse(JSON.stringify(item.chosen.draft)) : emptyDraft(item.seen, media)
  let missing: string | undefined
  if (media === 'jeu') {
    const p = choice.platform ?? base.platform
    base = { ...base, platform: p, ...gameSize(p, base.discCount) }
    if (!p) missing = 'Console à choisir'
  } else if (media === 'video' || media === 'cd') {
    const support = choice.support ?? item.seen.support
    if (support) base = withSupport(base, support)
  }
  const numbered = withReadVolume(base, item.seen, media)
  base = numbered.draft
  if (numbered.doubt) missing = 'Tome à vérifier'
  if (otherEdition(item)) missing = 'Édition à vérifier'
  const sure = !!item.chosen && item.seen.confidence !== 'basse' && !missing
  return {
    ...base,
    status: sure ? 'identifie' : 'a_verifier',
    confidence: sure ? Math.max(base.confidence, 85) : Math.min(base.confidence, 60),
    confidenceReasons: [
      item.chosen
        ? t('Reconnu sur photo (lecture {level}) puis trouvé par son titre', { level: t(item.seen.confidence) })
        : t('Reconnu sur photo (lecture {level}), aucun résultat trouvé', { level: t(item.seen.confidence) }),
      ...(missing ? [missing] : []),
    ],
  }
}
