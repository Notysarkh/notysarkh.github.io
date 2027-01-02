import { UNCLASSIFIED_THEME } from '../classification/engine'
import { db } from '../db/database'
import type {
  BookKind,
  Cd,
  CdDraft,
  CdFormat,
  CdStatus,
  BoardCondition,
  GameCondition,
  GameRegion,
  MusicFormat,
  Platform,
  PlayStatus,
  VideoFormat,
} from '../db/types'
import { CONDITION_LABELS, PLAY_LABELS, REGION_LABELS } from '../lib/gameInfo'
import { conditionCell, playCell, regionCell } from './listImport'
import { MUSIC_FORMAT_LABELS, musicSize } from '../lib/musicFormats'
import { digitsOnly } from '../lib/barcode'
import { parseCsv, toCsv } from '../lib/csv'
import { placementOf } from './classification'
import { toList } from '../lib/formInput'
import { BOOK_KIND_LABELS, FORMAT_LABELS } from '../lib/formats'
import { MEDIA, mediaOf, type MediaKind } from '../lib/media'
import { isTv } from '../lib/seriesKind'
import { BOARD_BOX, BOARD_CONDITION_LABELS } from '../lib/boardGames'
import { PLATFORMS, platformInfo } from '../lib/platforms'
import { VIDEO_FORMAT_LABELS, videoSize } from './films'
import { gameSize } from './games'
import { guessSortName } from '../lib/sortName'
import { normalizeText } from '../lib/text'
import { currencySymbol } from '../lib/region'
import { labels, lang, rawLabels, t, tEn } from '../i18n'
import { addCd, updateCd, withoutBarcode } from './collection'
import { locationLabel } from './layout'
import { rulesFor, settings } from './settings'
import { hasPile, pileCell, pileLabel, pileStatusesFor } from './pile'
import { conditionShort, SUGGESTED_CONDITIONS } from './prices'
import { withTag } from '../lib/tags'
import { cleanStore, storeLabel } from '../lib/digital'
import { setDigital } from './digital'

// Export de TOUTE la collection en CSV (CD, livres, films, jeux : colonne « Univers »), à ouvrir dans
// Excel / LibreOffice, et import d'un CSV.
//
// À l'import :
// - une ligne dont l'« id » existe déjà met à jour cet objet (les cellules vides ne changent rien) ;
// - une ligne sans id connu crée un nouvel objet (dans l'univers de la colonne « Univers », CD sinon) ;
// - les colonnes Thème, Emplacement et Confiance sont ignorées (elles sont recalculées par l'appli).

const STATUS_LABELS: Record<CdStatus, string> = labels({ identifie: 'Identifié', a_verifier: 'À vérifier', manuel: 'Manuel' })
/** « oui » / « non » dans la langue choisie (à l'import, oui, yes, 1, vrai, true et x valent oui). */
const yesNo = (b: boolean | undefined) => (b ? t('oui') : t('non'))

const num = (v: string): number | undefined => {
  const n = Number(v.replace(',', '.').trim())
  return v.trim() && Number.isFinite(n) ? n : undefined
}
const yes = (v: string) => /^(oui|yes|1|vrai|true|x)$/i.test(v.trim())
const NO = /^(non|no|0|faux|false)$/i
/** Case « oui » / « non » : « non » l'efface de la fiche ; une valeur incompréhensible ne change rien. */
const setFlag = (
  d: Partial<CdDraft>,
  k: 'noBarcode' | 'personalCompilation' | 'boxSet' | 'noBox' | 'forTrade' | 'isExpansion',
  v: string,
) => {
  if (yes(v)) d[k] = true
  else if (NO.test(v.trim())) d[k] = undefined
}
/** Liste écrite par l'appli : « | » entre les valeurs, et à la fin d'une valeur seule qui contient une virgule. */
const listCell = (items: string[]) => items.join(' | ') + (items.length === 1 && items[0].includes(',') ? ' |' : '')
/** Liste lue : séparée par « | » s'il y en a (les virgules font alors partie des valeurs), sinon par des virgules. */
const list = (v: string) =>
  v.includes('|')
    ? v
        .split('|')
        .map((s) => s.trim())
        .filter(Boolean)
    : toList(v)
/** La clé d'un libellé, écrit en français ou en anglais (un fichier peut venir de l'autre langue). */
const findKey = <K extends string>(map: Record<K, string>, v: string): K | undefined => {
  const raw = rawLabels(map)
  const x = normalizeText(v)
  return (Object.keys(map) as K[]).find(
    (k) => normalizeText(k) === x || normalizeText(map[k]) === x || normalizeText(raw[k]) === x || normalizeText(tEn(raw[k])) === x,
  )
}

interface Column {
  /** Nom de la colonne en français (sert aussi d'identifiant) ; exporté dans la langue choisie. */
  header: string
  /** Nom anglais propre au tableur, quand celui de l'écran ne convient pas (ex. « Univers » → « Media »). */
  en?: string
  /** Date écrite « 05/12/2026 » (un classeur la rend « 2026-12-05 »). */
  date?: boolean
  /** Montant : la monnaie de la collection est ajoutée au nom de la colonne. */
  money?: boolean
  get: (cd: Cd) => string | number | undefined
  /** Absent : colonne exportée seulement (pas relue à l'import). `media` : univers de la ligne. */
  set?: (d: Partial<CdDraft>, value: string, media: MediaKind) => void
}

const themeName = (cd: Cd) =>
  cd.themeId ? (rulesFor(mediaOf(cd)).themes.find((t) => t.id === cd.themeId)?.name ?? UNCLASSIFIED_THEME.name) : ''

/** « Jeux vidéo », « jeu », « video », « Video games »… → univers (en français ou en anglais). */
function mediaFromText(v: string): MediaKind | undefined {
  const x = normalizeText(v)
  return MEDIA.find((m) => [m.id, m.label, m.one, m.many, ...m.allWords].some((w) => normalizeText(w) === x))?.id
}
/** Le nom d'une colonne dans le fichier, selon la langue choisie. */
function columnTitle(c: Column): string {
  const base = lang.current === 'en' ? (c.en ?? tEn(c.header)) : c.header
  return c.money ? `${base} (${currencySymbol(settings.currency)})` : base
}
/** Une colonne reconnue par son nom français ou anglais (le symbole de monnaie est ignoré). */
const columnMatches = (c: Column, h: string) => normalizeText(c.header) === h || normalizeText(c.en ?? tEn(c.header)) === h
const platformFromCell = (v: string): Platform | undefined =>
  PLATFORMS.find((p) => normalizeText(p.label) === normalizeText(v) || p.id === v.trim().toLowerCase())?.id

const COLUMNS: Column[] = [
  { header: 'id', get: (c) => c.id },
  {
    header: 'Univers',
    en: 'Media',
    get: (c) => MEDIA.find((m) => m.id === mediaOf(c))!.label,
    set: (d, v) => {
      const m = mediaFromText(v)
      if (m) d.media = m === 'cd' ? undefined : m
    },
  },
  { header: 'Artiste', get: (c) => c.artist, set: (d, v) => (d.artist = v) },
  { header: 'Nom de tri', get: (c) => c.artistSort, set: (d, v) => (d.artistSort = v) },
  { header: 'Titre', get: (c) => c.title, set: (d, v) => (d.title = v) },
  { header: 'Année', get: (c) => c.year, set: (d, v) => (d.year = num(v)) },
  { header: 'Année édition', get: (c) => c.releaseYear, set: (d, v) => (d.releaseYear = num(v)) },
  { header: 'Label', get: (c) => c.label, set: (d, v) => (d.label = v) },
  { header: 'Référence', get: (c) => c.catalogNumber, set: (d, v) => (d.catalogNumber = v) },
  { header: 'Pays', get: (c) => c.country, set: (d, v) => (d.country = v) },
  { header: 'Genres', get: (c) => listCell(c.genres), set: (d, v) => (d.genres = list(v)) },
  { header: 'Styles', get: (c) => listCell(c.styles), set: (d, v) => (d.styles = list(v)) },
  { header: 'Compositeur', get: (c) => c.composer, set: (d, v) => (d.composer = v) },
  {
    header: 'Sans code-barres',
    // Vide : pas de code et rien de coché (il reste à remplir).
    get: (c) => (c.noBarcode || c.barcode ? yesNo(c.noBarcode) : ''),
    set: (d, v) => setFlag(d, 'noBarcode', v),
  },
  {
    header: 'Compilation perso',
    get: (c) => yesNo(c.personalCompilation),
    set: (d, v) => setFlag(d, 'personalCompilation', v),
  },
  {
    // Thème choisi à la main (vide = automatique), relu à l'import d'après son nom.
    header: 'Thème choisi',
    get: (c) => rulesFor(mediaOf(c)).themes.find((th) => th.id === c.themeOverride)?.name ?? '',
    set: (d, v, media) => {
      const th = rulesFor(media).themes.find((x) => normalizeText(x.name) === normalizeText(v))
      if (th) d.themeOverride = th.id
    },
  },
  {
    header: 'Compilation',
    en: 'Various artists',
    get: (c) => yesNo(c.isCompilation),
    set: (d, v) => (d.isCompilation = /^(oui|yes|1|vrai|true)$/i.test(v.trim())),
  },
  {
    header: 'Format',
    en: 'Case',
    get: (c) => FORMAT_LABELS[c.format],
    set: (d, v) => {
      const f = findKey<CdFormat>(FORMAT_LABELS, v)
      if (f) d.format = f
    },
  },
  {
    header: 'Disques',
    get: (c) => c.discCount,
    set: (d, v) => {
      const n = num(v)
      if (n && n > 0) d.discCount = Math.round(n)
    },
  },
  {
    header: 'Épaisseur (mm)',
    get: (c) => String(c.thicknessMm).replace('.', ','),
    set: (d, v) => {
      const n = num(v)
      if (n && n > 0) d.thicknessMm = n
    },
  },
  {
    // Écrit sous la forme ="0077774644020" pour qu'Excel garde les zéros du début.
    header: 'Code-barres',
    get: (c) => (c.barcode ? `="${c.barcode}"` : ''),
    set: (d, v) => (d.barcode = digitsOnly(v) || undefined),
  },
  {
    header: 'Statut',
    get: (c) => STATUS_LABELS[c.status],
    set: (d, v) => {
      const s = findKey<CdStatus>(STATUS_LABELS, v)
      if (s) d.status = s
    },
  },
  { header: 'Confiance', get: (c) => c.confidence },
  // --- Livres, films, jeux (v2) ---
  {
    header: 'Type de livre',
    get: (c) => (mediaOf(c) === 'livre' ? BOOK_KIND_LABELS[c.bookKind ?? 'livre'] : ''),
    set: (d, v) => {
      const k = findKey<BookKind>(BOOK_KIND_LABELS, v)
      if (k) d.bookKind = k
    },
  },
  { header: 'Série', get: (c) => c.series, set: (d, v) => (d.series = v) },
  { header: 'Tome / saison', get: (c) => c.volume, set: (d, v) => (d.volume = num(v)) },
  { header: 'Collection', get: (c) => c.bookCollection, set: (d, v) => (d.bookCollection = v) },
  { header: 'Pages', get: (c) => c.pages, set: (d, v) => (d.pages = num(v)) },
  {
    header: 'Support musique',
    get: (c) => ((c.media ?? 'cd') === 'cd' ? MUSIC_FORMAT_LABELS[c.musicFormat ?? 'cd'] : ''),
    set: (d, v) => {
      const k = findKey<MusicFormat>(MUSIC_FORMAT_LABELS, v)
      if (k) d.musicFormat = k === 'cd' ? undefined : k
    },
  },
  {
    header: 'Support vidéo',
    get: (c) => (c.videoFormat ? VIDEO_FORMAT_LABELS[c.videoFormat] : ''),
    set: (d, v) => {
      const k = findKey<VideoFormat>(VIDEO_FORMAT_LABELS, v)
      if (k) d.videoFormat = k
    },
  },
  {
    header: 'Console',
    get: (c) => platformInfo(c.platform)?.label ?? '',
    set: (d, v) => {
      const p = platformFromCell(v)
      if (p) d.platform = p
    },
  },
  {
    header: 'Ma note',
    get: (c) => c.rating,
    set: (d, v) => {
      const n = num(v)
      if (n !== undefined && n >= 0 && n <= 100) d.rating = Math.round(n)
    },
  },
  {
    // La monnaie de la collection dans l'en-tête ; à l'import, le symbole est ignoré (« prix paye »).
    header: 'Prix payé',
    money: true,
    get: (c) => (c.purchase?.price != null ? String(c.purchase.price).replace('.', ',') : ''),
    set: (d, v) => {
      const n = num(v)
      if (n !== undefined && n >= 0) d.purchase = { ...d.purchase, price: n }
    },
  },
  {
    header: "Date d'achat",
    date: true,
    get: (c) => (c.purchase?.date ? new Date(c.purchase.date).toLocaleDateString('fr-FR') : ''),
    set: (d, v) => {
      const m = v.match(/^(\d{1,2})\/(\d{1,2})\/(\d{4})$/)
      if (m) d.purchase = { ...d.purchase, date: new Date(Number(m[3]), Number(m[2]) - 1, Number(m[1]), 12).getTime() }
    },
  },
  {
    header: "Lieu d'achat",
    get: (c) => c.purchase?.place,
    set: (d, v) => (d.purchase = { ...d.purchase, place: v }),
  },
  {
    header: 'Ma valeur',
    money: true,
    get: (c) => (c.myValue != null ? String(c.myValue).replace('.', ',') : ''),
    set: (d, v) => {
      const n = num(v)
      if (n !== undefined && n >= 0) d.myValue = n
    },
  },
  {
    header: 'Prix conseillé Discogs (VG, sinon G+ ou G)',
    get: (c) =>
      c.market?.suggested != null && c.market.suggestedCondition && SUGGESTED_CONDITIONS.includes(c.market.suggestedCondition)
        ? `${String(c.market.suggested).replace('.', ',')} ${c.market.suggestedCurrency ?? 'EUR'} (${conditionShort(c.market.suggestedCondition)})`
        : '',
  },
  {
    header: 'Prix le plus bas Discogs',
    get: (c) => (c.market?.lowest != null ? `${String(c.market.lowest).replace('.', ',')} ${c.market.lowestCurrency ?? 'EUR'}` : ''),
  },
  {
    header: 'En vente sur Discogs',
    get: (c) => c.market?.forSale,
  },
  {
    header: 'Metacritic',
    get: (c) => c.scores?.metacritic,
  },
  {
    header: 'IMDb',
    get: (c) => (c.scores?.imdb != null ? String(c.scores.imdb).replace('.', ',') : ''),
  },
  {
    header: 'Rotten Tomatoes',
    get: (c) => c.scores?.rottenTomatoes,
  },
  {
    header: 'Note MusicBrainz',
    get: (c) => c.scores?.musicbrainz,
  },
  {
    header: 'Note MyLudo (sur 10)',
    get: (c) => (c.scores?.myludo != null ? String(c.scores.myludo).replace('.', ',') : ''),
    set: (d, v) => {
      const n = Number(v.replace(',', '.'))
      if (v.trim() && n > 0 && n <= 10) d.scores = { ...d.scores, myludo: n }
    },
  },
  {
    header: 'Coffret',
    get: (c) => (c.boxSet ? 'oui' : 'non'),
    set: (d, v) => setFlag(d, 'boxSet', v),
  },
  {
    header: 'Contenu du coffret',
    get: (c) => listCell(c.contents ?? []),
    set: (d, v) => (d.contents = list(v).length ? list(v) : undefined),
  },
  {
    header: 'Saisons du coffret',
    get: (c) => listCell((c.seasons ?? []).map(String)),
    set: (d, v) => {
      const seasons = list(v)
        .map(Number)
        .filter((n) => Number.isInteger(n) && n >= 0)
      d.seasons = seasons.length ? seasons : undefined
    },
  },
  {
    header: 'Sans boîte',
    get: (c) => (c.noBox ? 'oui' : 'non'),
    set: (d, v) => setFlag(d, 'noBox', v),
  },
  {
    // « Kindle, Kobo » : en plus de l'objet ; « Kindle (seul) » : pas d'objet.
    header: 'En numérique',
    get: (c) => (c.digital ? listCell(c.digital.stores.map(storeLabel)) + (c.digital.only ? ` ${t('(seul)')}` : '') : ''),
    set: (d, v) => {
      const only = /\((seul|only)\)\s*$/i.test(v)
      const stores = [...new Set(list(only ? v.replace(/\([^()]*\)\s*$/, '') : v).map(cleanStore))].filter(Boolean)
      if (!stores.length) return
      d.digital = { stores, ...(only ? { only: true } : {}) }
      if (only) d.noBox = true
    },
  },
  // --- Jeux : état, région, où j'en suis ; tous univers : prêt, à échanger ---
  {
    header: 'État',
    get: (c) => (c.condition ? CONDITION_LABELS[c.condition] : c.boardCondition ? BOARD_CONDITION_LABELS[c.boardCondition] : ''),
    set: (d, v, media) => {
      if (media === 'societe') {
        d.boardCondition = findKey<BoardCondition>(BOARD_CONDITION_LABELS, v)
        return
      }
      const k = media === 'jeu' ? (findKey<GameCondition>(CONDITION_LABELS, v) ?? conditionCell(v)) : undefined
      if (k) {
        d.condition = k
        if (k === 'loose') d.noBox = true
      }
    },
  },
  {
    header: 'Région',
    get: (c) => (c.region ? REGION_LABELS[c.region] : ''),
    set: (d, v, media) => {
      const k = media === 'jeu' ? (findKey<GameRegion>(REGION_LABELS, v) ?? regionCell(v)) : undefined
      if (k) d.region = k
    },
  },
  {
    header: 'Où j’en suis',
    en: 'Progress',
    // Jeux : jamais joué, en cours… ; livres et films (« Ma pile ») : à lire, en cours, lu / à voir, vu.
    get: (c) => (c.playStatus ? PLAY_LABELS[c.playStatus] : c.pileStatus ? pileLabel(mediaOf(c), c.pileStatus) : ''),
    set: (d, v, media) => {
      if (hasPile(media)) {
        const p = pileCell(v)
        if (p && pileStatusesFor(media, isTv(d)).includes(p)) d.pileStatus = p
        return
      }
      const k = media === 'jeu' ? (findKey<PlayStatus>(PLAY_LABELS, v) ?? playCell(v)) : undefined
      if (k) d.playStatus = k
    },
  },
  {
    header: 'Prêté à',
    get: (c) => c.loan?.to,
    set: (d, v) => (d.loan = { to: v, at: d.loan?.at ?? 0 }),
  },
  {
    header: 'Prêté le',
    date: true,
    get: (c) => (c.loan ? new Date(c.loan.at).toLocaleDateString('fr-FR') : ''),
    set: (d, v) => {
      const m = v.match(/^(\d{1,2})\/(\d{1,2})\/(\d{4})$/)
      if (m) d.loan = { to: d.loan?.to ?? '', at: new Date(Number(m[3]), Number(m[2]) - 1, Number(m[1]), 12).getTime() }
    },
  },
  {
    header: 'À échanger / à vendre',
    get: (c) => yesNo(c.forTrade),
    set: (d, v) => setFlag(d, 'forTrade', v),
  },
  {
    header: 'Étiquettes',
    en: 'Tags',
    get: (c) => c.tags?.join(', '),
    set: (d, v) => {
      const tags = v.split(/[,;]/).reduce<string[]>((list, x) => withTag(list, x), [])
      d.tags = tags.length ? tags : undefined
    },
  },
  {
    header: 'Hauteur (cm)',
    get: (c) => (c.heightCm ? String(c.heightCm).replace('.', ',') : ''),
    set: (d, v) => {
      const n = num(v)
      if (n && n > 0) d.heightCm = n
    },
  },
  // --- Jeux de société (13/12/2026) ---
  { header: 'Joueurs min', get: (c) => c.playersMin, set: (d, v) => (d.playersMin = num(v)) },
  { header: 'Joueurs max', get: (c) => c.playersMax, set: (d, v) => (d.playersMax = num(v)) },
  { header: 'Durée (min)', get: (c) => c.durationMin, set: (d, v) => (d.durationMin = num(v)) },
  { header: 'Acteurs', get: (c) => listCell(c.actors ?? []), set: (d, v) => (d.actors = list(v).length ? list(v) : undefined) },
  { header: 'Synopsis', get: (c) => c.synopsis, set: (d, v) => (d.synopsis = v || undefined) },
  { header: 'Âge minimum', get: (c) => c.minAge, set: (d, v) => (d.minAge = num(v)) },
  {
    header: 'Extension',
    get: (c) => (mediaOf(c) === 'societe' ? yesNo(c.isExpansion) : ''),
    set: (d, v) => setFlag(d, 'isExpansion', v),
  },
  { header: 'Pièces manquantes', get: (c) => c.missingPieces, set: (d, v) => (d.missingPieces = v || undefined) },
  { header: 'Largeur (cm)', get: (c) => c.widthCm, set: (d, v) => (d.widthCm = num(v)) },
  { header: 'BoardGameGeek', get: (c) => c.bggId, set: (d, v) => (d.bggId = /^\d+$/.test(v.trim()) ? v.trim() : undefined) },
  { header: 'Thème', get: themeName },
  { header: 'Emplacement', get: (c) => locationLabel(c) ?? '' },
  { header: 'Rangé le', get: (c) => (c.shelvedAt ? new Date(c.shelvedAt).toLocaleDateString('fr-FR') : '') },
  { header: 'Notes', get: (c) => c.notes, set: (d, v) => (d.notes = v) },
]

/** Fichier CSV de toute la collection (tous les univers), univers par univers, dans l'ordre de rangement. */
export async function buildCsv(): Promise<File> {
  const order = (c: Cd) => MEDIA.findIndex((m) => m.id === mediaOf(c))
  const all = await db.cds.toArray()
  const artists = await db.artists.toArray()
  const placement = new Map(MEDIA.flatMap((m) => [...placementOf(all, m.id, artists)]))
  const cds = all
    .map((cd) => ({ ...cd, ...placement.get(cd.id) }))
    .sort(
      (a, b) =>
        order(a) - order(b) ||
        (a.shelfOrder ?? Infinity) - (b.shelfOrder ?? Infinity) ||
        a.artistSort.localeCompare(b.artistSort, 'fr', { sensitivity: 'base' }),
    )
  const rows = [COLUMNS.map(columnTitle), ...cds.map((cd) => COLUMNS.map((c) => c.get(cd)))]
  const date = new Date().toISOString().slice(0, 10)
  // Le caractère invisible (BOM) au début indique à Excel que le fichier est en UTF-8 (accents).
  return new File(['\uFEFF' + toCsv(rows)], `mediamwa-${date}.csv`, { type: 'text/csv' })
}

/** Le texte d'une cellule, sans la forme ="…" qui garde les zéros des codes-barres dans Excel. */
const cellText = (raw: string) => raw.replace(/^="(.*)"$/, '$1').trim()

const frenchDate = (v: string) => v.replace(/^(\d{4})-(\d{2})-(\d{2})$/, '$3/$2/$1')

/** Champs qu'un « non » (ou le retour à la valeur de départ : musique, CD) efface vraiment. */
const CLEARABLE = new Set(['media', 'musicFormat', 'noBarcode', 'personalCompilation', 'boxSet', 'noBox', 'forTrade', 'isExpansion'])

export interface CsvReport {
  added: number
  updated: number
  unchanged: number
  skipped: number
}

/**
 * Fichier exporté par MediaMwa (colonne « id » + colonne « Univers », ou « Artiste » et « Titre ») :
 * l'écran « Importer une liste » le réimporte tel quel, en mettant à jour les fiches existantes.
 */
export function isOwnExport(text: string): boolean {
  const header = (parseCsv(text)[0] ?? []).map((h) => normalizeText(h))
  // L'export MyLudo a aussi « ID » et « Univers » : reconnu à ses colonnes « Joueur(s) » et « Mécanisme(s) ».
  if (header.includes('joueur s') && header.includes('mecanisme s')) return false
  const has = (name: string) => header.some((h) => COLUMNS.some((c) => c.header === name && columnMatches(c, h)))
  return header.includes('id') && (has('Univers') || (has('Artiste') && has('Titre')))
}

export async function importCsv(file: File): Promise<CsvReport> {
  return importCsvText(await file.text())
}

export async function importCsvText(text: string): Promise<CsvReport> {
  const rows = parseCsv(text)
  if (rows.length < 2) throw new Error('Le fichier ne contient aucune ligne.')
  const header = rows[0].map((h) => normalizeText(h))
  const columns = header.map((h) => COLUMNS.find((c) => columnMatches(c, h)))
  const idIndex = header.indexOf('id')
  if (!columns.some((c) => c?.header === 'Titre') && !columns.some((c) => c?.header === 'Artiste')) {
    throw new Error('Colonnes « Artiste » et « Titre » introuvables : vérifie la première ligne du fichier.')
  }

  const report: CsvReport = { added: 0, updated: 0, unchanged: 0, skipped: 0 }
  const mediaIndex = columns.findIndex((c) => c?.header === 'Univers')
  for (const row of rows.slice(1)) {
    const id = idIndex >= 0 ? row[idIndex]?.trim() : ''
    const existing = id ? await db.cds.get(id) : undefined
    // Univers de la ligne : colonne « Univers », sinon celui de l'objet existant, sinon CD (anciens fichiers).
    const media = (mediaIndex >= 0 && mediaFromText(row[mediaIndex] ?? '')) || (existing ? mediaOf(existing) : 'cd')
    const changes: Partial<CdDraft> = {}
    row.forEach((raw, i) => {
      const value = columns[i]?.date ? frenchDate(cellText(raw)) : cellText(raw)
      // Cellule laissée telle que l'appli l'a écrite : rien à relire (une date perdrait son heure, etc.).
      if (value === '' || (existing && value === cellText(String(columns[i]?.get(existing) ?? '')))) return
      columns[i]?.set?.(changes, value, media)
    })
    // Une seule partie de l'achat, des notes ou du prêt a changé : le reste est gardé.
    if (existing?.purchase && changes.purchase) changes.purchase = { ...existing.purchase, ...changes.purchase }
    if (existing?.scores && changes.scores) changes.scores = { ...existing.scores, ...changes.scores }
    if (existing?.loan && changes.loan) {
      changes.loan = { to: changes.loan.to || existing.loan.to, at: changes.loan.at || existing.loan.at }
    }
    // Prêt : il faut le nom ; sans date, celle déjà connue pour ce prêt, sinon aujourd'hui.
    if (changes.loan) {
      if (!changes.loan.to) delete changes.loan
      else if (!changes.loan.at) changes.loan.at = Date.now()
    }
    if (existing) {
      // On ne garde que ce qui change vraiment : un CD identique n'est pas touché
      // (sa date de modification reste la même, ce qui compte pour la synchro téléphone ↔ PC).
      const diff = Object.fromEntries(
        Object.entries(changes).filter(([k, v]) => {
          const mine = existing[k as keyof Cd]
          // Valeur vide : une case passée à « non » (ou un support revenu à CD) ; le reste n'est jamais effacé.
          if (v === undefined) return CLEARABLE.has(k) && !!mine
          // « Sans code-barres » est souvent déduit (pas de code enregistré) : pas un vrai changement.
          return k === 'noBarcode' ? !withoutBarcode(existing) : JSON.stringify(v) !== JSON.stringify(mine)
        }),
      ) as Partial<CdDraft>
      if (Object.keys(diff).length) {
        // Place, prêt et « sans boîte » suivent le passage d'objet à numérique seul, ou l'inverse.
        if (diff.digital) {
          await setDigital(existing.id, diff.digital)
          delete diff.digital
          delete diff.noBox
        }
        await updateCd(existing.id, diff)
        const cleared = Object.keys(diff).filter((k) => diff[k as keyof CdDraft] === undefined)
        if (cleared.length) await db.cds.update(existing.id, Object.fromEntries(cleared.map((k) => [k, undefined])))
        report.updated++
      } else {
        report.unchanged++
      }
    } else if (changes.title || changes.artist) {
      const artist = changes.artist ?? 'Inconnu'
      const format = changes.format ?? (media === 'cd' ? 'standard' : 'autre')
      // Épaisseur et hauteur par défaut selon l'univers et le support (CD, vinyle, livre, film, boîte de jeu).
      const size =
        media === 'livre'
          ? { thicknessMm: 25, heightCm: 20 }
          : media === 'video'
            ? videoSize(changes.videoFormat ?? 'dvd', changes.discCount ?? 1)
            : media === 'jeu'
              ? gameSize(changes.platform, changes.discCount ?? 1)
              : media === 'societe'
                ? { ...BOARD_BOX }
                : (musicSize(changes.musicFormat, changes.discCount ?? 1) ?? { thicknessMm: settings.thickness[format] })
      const draft = {
        artist,
        artistSort: changes.artistSort ?? guessSortName(artist),
        title: changes.title ?? 'Sans titre',
        genres: [],
        styles: [],
        format,
        discCount: 1,
        ...size,
        coverUrls: [],
        isCompilation: false,
        status: 'manuel',
        confidence: 100,
        confidenceReasons: ['Importé depuis un fichier CSV'],
        source: 'manuel',
        ...changes,
      } as CdDraft
      // On garde l'id du fichier : réimporter le même CSV ne créera pas de doublons.
      await addCd(draft, id || undefined)
      report.added++
    } else {
      report.skipped++
    }
  }
  return report
}

/** Pour les tests : le nom français de chaque colonne, et son nom anglais propre au tableur s'il en a un. */
export function csvColumnNames(): { header: string; en?: string }[] {
  return COLUMNS.map((c) => ({ header: c.header, en: c.en }))
}
