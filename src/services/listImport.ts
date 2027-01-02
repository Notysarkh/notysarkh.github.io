import { BOARD_BOX } from '../lib/boardGames'
import type { BoardCondition, Cd, CdDraft, GameCondition, GameRegion, Platform, PlayStatus } from '../db/types'
import { barcodeCell, isValidGtin } from '../lib/barcode'
import { parseCsv } from '../lib/csv'
import type { SheetImage } from '../lib/sheet'
import { discogsFormatFields } from './discogsFormat'
import { cleanStore, hasStore, OWN_FILES } from '../lib/digital'
import { platformFromText, PLATFORMS } from '../lib/platforms'
import type { MediaKind } from '../lib/media'
import { isTv } from '../lib/seriesKind'
import { normalizeText } from '../lib/text'
import { musicSize } from '../lib/musicFormats'
import { guessSortName } from '../lib/sortName'
import { videoSize } from './films'
import { gameSize } from './games'
import { pileCell, pileStatusesFor } from './pile'
import { key as titleKey, otherVolume } from './photoItems'
import { settings } from './settings'
import { sameCreator } from './wishlist'
import { t } from '../i18n'

// Importer une liste tenue ailleurs : tableur Excel / LibreOffice / Google Sheets (enregistré en CSV, ou cellules
// copiées-collées), export CSV de PriceCharting ou d'une autre appli.
// Les colonnes peuvent porter n'importe quel nom : l'appli devine laquelle est le titre, la console, l'état, le prix…
// et tu corriges si besoin. Chaque ligne devient une fiche ; elle peut ensuite être complétée en ligne
// (image, année, genres) en cherchant son titre, comme une recherche par titre.

export type ListField =
  | 'title'
  | 'creator'
  | 'platform'
  | 'year'
  | 'barcode'
  | 'condition'
  | 'region'
  | 'paid'
  | 'value'
  | 'date'
  | 'place'
  | 'playStatus'
  | 'quantity'
  | 'notes'
  | 'playersMin'
  | 'playersMax'
  | 'duration'
  | 'minAge'
  | 'players'
  | 'expansion'
  | 'boardCondition'
  | 'dimensions'
  | 'designer'
  | 'genres'
  | 'themes'
  | 'mechanics'
  | 'myludoScore'
  | 'myRating'
  | 'catalogNumber'
  | 'format'
  | 'photo'
  | 'description'
  | 'perfectFor'
  | 'pages'
  | 'shelf'
  | 'series'
  | 'volume'
  | 'store'

/** Les champs proposés, dans l'ordre de l'écran, avec les noms de colonnes qu'on reconnaît (sans accents). */
/** `games` : jeux vidéo seulement ; `board` : jeux de société seulement ; `music` : musique seulement ; `books` : livres ;
 *  `reading` : livres et films (étagères des applis de lecture et de films). */
/** À nom égal, le premier nom de la liste l'emporte (« ISBN13 » avant « ISBN » dans l'export Goodreads). */
type FieldDef = {
  field: ListField
  label: string
  games?: boolean
  board?: boolean
  music?: boolean
  books?: boolean
  reading?: boolean
  /** Bibliothèques numériques : reconnu dans les exports connus, pas proposé à l'écran. */
  hidden?: boolean
  names: string[]
}
export const LIST_FIELDS: FieldDef[] = [
  {
    field: 'title',
    label: 'Titre',
    names: [
      'titre',
      'title',
      'nom',
      'name',
      'jeu',
      'game',
      'product name',
      'product-name',
      'produit',
      'album',
      'film',
      'livre',
      'oeuvre',
      // Export de collection BoardGameGeek.
      'objectname',
    ],
  },
  {
    field: 'creator',
    label: 'Artiste, auteur, éditeur',
    names: [
      'artiste',
      'artist',
      'auteur',
      'author',
      // Calibre : avant « publisher ».
      'authors',
      'editeur',
      'publisher',
      'realisateur',
      'director',
      // CLZ Movies, Letterboxd.
      'directors',
      'studio',
      'groupe',
      'band',
    ],
  },
  {
    field: 'platform',
    label: 'Console',
    games: true,
    names: ['console', 'console name', 'console-name', 'plateforme', 'platform', 'systeme', 'system', 'support', 'machine'],
  },
  {
    field: 'year',
    label: 'Année',
    // « Édition » : année d'édition dans l'export MyLudo.
    // Goodreads : « Year Published » (année de ton édition) avant « Original Publication Year ».
    names: [
      'annee',
      'year',
      'sortie',
      'release year',
      'date de sortie',
      'release date',
      'edition',
      'year published',
      'date de publication',
      'date de parution',
      'parution',
      'publication date',
      // Calibre, GOG Galaxy.
      'pubdate',
      'releasedate',
      'publication year',
      'original publication year',
    ],
  },
  {
    field: 'barcode',
    label: 'Code-barres',
    names: ['isbn13', 'code barres', 'code-barres', 'codebarre', 'barcode', 'ean', 'upc', 'isbn', 'gtin'],
  },
  {
    field: 'catalogNumber',
    label: 'N° de catalogue',
    music: true,
    // « Catalog# » : export Discogs et listes de vente de disques.
    names: ['catalog#', 'catalog', 'catalogue', 'catno', 'cat no', 'cat#', 'n de catalogue', 'numero de catalogue', 'reference', 'ref'],
  },
  {
    field: 'format',
    label: 'Format (ex. CD, Album, Dig)',
    music: true,
    names: ['format', 'formats', 'support', 'media'],
  },
  {
    field: 'condition',
    label: 'État',
    games: true,
    // « Completeness » : CLZ Games.
    names: ['etat', 'condition', 'condition-string', 'condition string', 'complet', 'completude', 'completeness', 'cib', 'state'],
  },
  { field: 'region', label: 'Région', games: true, names: ['region', 'zone', 'pal ntsc', 'version'] },
  {
    field: 'paid',
    label: 'Prix payé',
    names: ['prix paye', 'prix d achat', 'paye', 'achat', 'paid', 'price paid', 'purchase price', 'cost', 'cout', 'prix achat'],
  },
  {
    field: 'value',
    label: 'Ma valeur',
    names: [
      'valeur',
      'prix indicatif',
      'value',
      'cote',
      'estimation',
      'market value',
      'current value',
      'price',
      'prix',
      'loose price',
      'cib price',
    ],
  },
  {
    field: 'date',
    label: "Date d'achat",
    names: ['date d achat', 'date d acquisition', 'achete le', 'date', 'purchase date', 'date added', 'acquired'],
  },
  {
    field: 'place',
    label: "Lieu d'achat",
    names: ['lieu', 'lieu d achat', 'ou', 'magasin', 'shop', 'store', 'purchase store', 'where', 'source'],
  },
  {
    field: 'playStatus',
    label: 'Où j’en suis',
    games: true,
    names: ['statut', 'status', 'termine', 'fini', 'progression', 'progress', 'joue'],
  },
  { field: 'quantity', label: 'Quantité', names: ['quantite', 'quantity', 'qty', 'qte', 'nombre', 'exemplaires', 'count'] },
  // Toutes les applis : la note est ramenée sur 100 (sur 5, 10, 20 ou 100, deviné d'après les valeurs).
  { field: 'myRating', label: 'Ma note', names: ['note personnelle', 'ma note', 'my rating', 'rating', 'my score'] },
  {
    field: 'notes',
    label: 'Notes',
    names: ['notes', 'note', 'private notes', 'remarque', 'remarques', 'commentaire', 'comments', 'comment'],
  },
  // Goodreads, Babelio, CLZ : étagère ou statut de lecture. Sert à choisir, à l'import, ce qui va dans la
  // collection, dans les envies ou nulle part (pas de champ dans la fiche).
  {
    field: 'shelf',
    label: 'Étagère',
    reading: true,
    names: ['exclusive shelf', 'statut', 'status', 'shelf', 'etagere', 'read status', 'reading status'],
  },
  {
    field: 'pages',
    label: 'Pages',
    books: true,
    names: ['number of pages', 'nombre de pages', 'pages', 'page count', 'nb pages'],
  },
  // Avant « Série » : « Series index » commence comme « Series ».
  { field: 'volume', label: 'Tome', reading: true, names: ['tome', 'volume', 'series index', 'numero de tome', 'volume number'] },
  { field: 'series', label: 'Série', reading: true, names: ['serie', 'series'] },
  { field: 'store', label: 'Service', hidden: true, names: [] },
  // Pas de champ à part dans la fiche : ces deux colonnes vont dans les notes (choix de l'utilisateur, 15/12).
  { field: 'description', label: 'Description (dans les notes)', names: ['description', 'descriptif', 'resume', 'summary', 'synopsis'] },
  {
    field: 'perfectFor',
    label: 'Idéal pour (dans les notes)',
    names: ['perfect for', 'ideal pour', 'parfait pour', 'ideal for', 'great for'],
  },
  // Jeux de société : noms français, anglais et ceux des exports de collection BoardGameGeek et MyLudo.
  { field: 'players', label: 'Joueurs (ex. 2-4)', board: true, names: ['joueur s', 'joueurs', 'nombre de joueurs', 'players'] },
  { field: 'playersMin', label: 'Joueurs min', board: true, names: ['joueurs min', 'min joueurs', 'minplayers', 'min players'] },
  { field: 'playersMax', label: 'Joueurs max', board: true, names: ['joueurs max', 'max joueurs', 'maxplayers', 'max players'] },
  { field: 'duration', label: 'Durée (min)', board: true, names: ['duree', 'duree min', 'playingtime', 'playing time', 'temps de jeu'] },
  { field: 'minAge', label: 'Âge minimum', board: true, names: ['age', 'age s', 'ages', 'age minimum', 'age min', 'minage', 'min age'] },
  { field: 'expansion', label: 'Jeu de base ou extension', board: true, names: ['type', 'extension', 'expansion', 'itemtype'] },
  { field: 'boardCondition', label: 'État', board: true, names: ['etat', 'condition', 'state'] },
  { field: 'dimensions', label: 'Dimensions (cm)', board: true, names: ['dimensions', 'taille', 'size'] },
  { field: 'designer', label: 'Auteur du jeu', board: true, names: ['auteur s', 'auteurs', 'designer', 'designers'] },
  { field: 'genres', label: 'Catégories', board: true, names: ['categorie s', 'categories', 'categorie', 'category'] },
  { field: 'themes', label: 'Thèmes', board: true, names: ['theme s', 'themes', 'theme'] },
  {
    field: 'myludoScore',
    label: 'Note MyLudo (sur 10)',
    board: true,
    names: ['note moyenne', 'note myludo', 'note myludo sur 10', 'note ajustee'],
  },
  { field: 'mechanics', label: 'Mécanismes', board: true, names: ['mecanisme s', 'mecanismes', 'mechanics', 'mechanism'] },
  // Photo de l'objet : image dans la cellule (classeur Excel) ou adresse d'une image. Sert de pochette
  // seulement si la recherche en ligne n'en trouve aucune.
  { field: 'photo', label: 'Photo', names: ['photo', 'photos', 'image', 'images', 'picture', 'cover', 'pochette', 'visuel'] },
]

/** Ce champ existe-t-il dans cet univers ? */
export const fieldIn = (
  f: { games?: boolean; board?: boolean; music?: boolean; books?: boolean; reading?: boolean; hidden?: boolean },
  media: MediaKind,
): boolean =>
  !f.hidden &&
  (!f.games || media === 'jeu') &&
  (!f.board || media === 'societe') &&
  (!f.music || media === 'cd') &&
  (!f.books || media === 'livre') &&
  (!f.reading || media === 'livre' || media === 'video')

export type Mapping = Partial<Record<ListField, number>>

const norm = (s: string) =>
  normalizeText(s)
    .replace(/[_.()[\]$€£:]/g, ' ')
    .replace(/\s+/g, ' ')
    .trim()

/** Lit le fichier ou le texte collé : lignes et cellules (séparateur « ; », « , » ou tabulation, deviné). */
export function readTable(text: string): { headers: string[]; rows: string[][] } {
  // Liste Letterboxd : quelques lignes sur la liste elle-même, puis le tableau des films (« Position,Name,… »).
  if (/^\s*Letterboxd list export/i.test(text)) {
    const at = text.search(/^Position,/m)
    if (at >= 0) text = text.slice(at)
  }
  const all = parseCsv(text)
  if (!all.length) return { headers: [], rows: [] }
  return { headers: all[0].map((h) => h.trim()), rows: all.slice(1) }
}

/** Un nom de colonne connu, dans n'importe quel univers (« Titre », « Prix payé (€) ») : sert à trouver l'en-tête d'un PDF. */
export function isColumnName(text: string): boolean {
  const name = norm(text)
  // Nom exact seulement : « Game Boy » commence comme « Game », et une ligne prise pour un en-tête serait perdue.
  return LIST_FIELDS.some((f) => f.names.some((n) => name === norm(n)))
}

/** Devine quelle colonne correspond à chaque champ, d'après le nom des colonnes. */
export function guessMapping(headers: string[], media: MediaKind): Mapping {
  const map: Mapping = {}
  const used = new Set<number>()
  const hs = headers.map(norm)
  for (const f of LIST_FIELDS) {
    if (!fieldIn(f, media)) continue
    const names = f.names.map(norm)
    // D'abord un nom exact (le premier de la liste l'emporte), puis une colonne qui commence par un des noms
    // (« Prix payé (€) »).
    let i = -1
    for (const n of names) {
      i = hs.findIndex((h, k) => !used.has(k) && h === n)
      if (i >= 0) break
    }
    if (i < 0) i = hs.findIndex((h, k) => !used.has(k) && names.some((n) => n.length > 3 && h.startsWith(n)))
    if (i >= 0) {
      map[f.field] = i
      used.add(i)
    }
  }
  // Pas de colonne « titre » reconnue : la première colonne.
  if (map.title === undefined && headers.length) map.title = [...Array(headers.length).keys()].find((k) => !used.has(k)) ?? 0
  const app = knownExport(headers)
  if (app) {
    // La date de ces exports est celle de l'ajout dans l'appli (ou du visionnage), pas celle de l'achat.
    delete map.date
    if (app.app === 'kindle') map.date = hs.findIndex((h) => h === 'orderdate' || h === 'order date')
    // Calibre : le résumé est en code de page web, inutile dans les notes.
    if (app.app === 'calibre') {
      delete map.notes
      delete map.photo
    }
    if (app.app === 'playnite') {
      map.store = hs.indexOf('source')
      if (map.place === map.store) delete map.place
    }
    if (app.app === 'galaxy') {
      map.store = hs.indexOf('platformlist')
      if (map.platform === map.store) delete map.platform
    }
    if (map.date === -1) delete map.date
    // Babelio : la colonne « Note » est ta note sur 5, pas des notes écrites.
    const note = hs.indexOf('note')
    if (app.app === 'babelio' && note >= 0) {
      if (map.notes === note) delete map.notes
      map.myRating = note
    }
  }
  return map
}

export type KnownApp = 'goodreads' | 'babelio' | 'letterboxd' | 'calibre' | 'kindle' | 'playnite' | 'galaxy' | 'steam'

/** Export d'une appli de suivi reconnu à ses colonnes : son nom et son univers (livres ou films). */
export function knownExport(headers: string[]): { app: KnownApp; media: MediaKind; store?: string } | undefined {
  const hs = headers.map(norm)
  const has = (...names: string[]) => names.every((n) => hs.includes(n))
  if (has('book id', 'exclusive shelf')) return { app: 'goodreads', media: 'livre' }
  if (has('letterboxd uri') || has('position', 'name', 'year', 'url')) return { app: 'letterboxd', media: 'video' }
  // Bibliothèques numériques (colonnes d'après la documentation des outils ; pas vérifié sur de vrais fichiers).
  if (has('asin', 'title') && hs.some((h) => /^(order ?id|order ?date|fulfilled ?date)$/.test(h)))
    return { app: 'kindle', media: 'livre', store: 'Kindle' }
  if (has('authors', 'title') && hs.some((h) => ['series index', 'author sort', 'title sort', 'uuid'].includes(h)))
    return { app: 'calibre', media: 'livre', store: OWN_FILES }
  if (has('steam appid')) return { app: 'steam', media: 'jeu', store: 'Steam' }
  if (has('title', 'platformlist')) return { app: 'galaxy', media: 'jeu', store: 'GOG' }
  if (has('name', 'source') && hs.some((h) => h === 'playtime' || h === 'time played'))
    return { app: 'playnite', media: 'jeu', store: 'Steam' }
  // Babelio (colonnes d'après la description de l'export : ISBN, titre, auteur, éditeur, date de publication,
  // date d'entrée, statut, note ; pas vérifié sur un vrai fichier).
  if (has('isbn', 'titre', 'statut')) return { app: 'babelio', media: 'livre' }
  return undefined
}

/** Étagère d'envies (« to-read » Goodreads, « Pense-bête » Babelio, watchlist Letterboxd) : va dans les envies. */
export function wishShelf(shelf: string): boolean {
  return /^(to ?read|want to read|wish ?list|watch ?list|pense ?bete|envies?|a acheter|a voir)$/.test(
    normalizeText(shelf).replace(/[-_]/g, ' ').trim(),
  )
}

const SHELF_LABELS: Record<string, string> = {
  read: 'Lu',
  'to read': 'À lire',
  'currently reading': 'Lecture en cours',
  watchlist: 'À voir',
  watched: 'Vu',
}
/** Nom d'une étagère à l'écran (« to-read » → « À lire »), sinon tel quel. */
export function shelfLabel(shelf: string): string {
  const k = normalizeText(shelf).replace(/[-_]/g, ' ').trim()
  return SHELF_LABELS[k] ? t(SHELF_LABELS[k]) : shelf || t('Sans étagère')
}

/** Fichiers d'une archive ZIP qu'on sait lire (export Letterboxd…), avec un nom parlant, les plus utiles d'abord. */
export function zipCsvFiles(names: string[]): { name: string; label: string }[] {
  const order = (n: string) => (/(^|\/)watched\.csv$/.test(n) ? 0 : /(^|\/)watchlist\.csv$/.test(n) ? 1 : /lists\//.test(n) ? 2 : 3)
  // Amazon (« Demander mes données ») : des centaines de fichiers, un seul liste les livres Kindle.
  const kindle = names.find((n) => /(^|\/)Digital Items\.csv$/i.test(n))
  if (kindle) return [{ name: kindle, label: 'Kindle' }]
  return names
    .filter((n) => /\.(csv|tsv|txt)$/i.test(n) && !/^__MACOSX\//.test(n))
    .filter((n) => !/(^|\/)(profile|comments|likes\/.*|deleted\/.*|orphaned\/.*)\.csv$/i.test(n))
    .sort((a, b) => order(a) - order(b) || a.localeCompare(b))
    .map((name) => {
      const base = name.replace(/^.*\//, '').replace(/\.\w+$/, '')
      const label =
        base === 'watched'
          ? t('Films vus')
          : base === 'watchlist'
            ? t('À voir (watchlist)')
            : /lists\//.test(name)
              ? t('Liste : {name}', { name: base.replace(/-/g, ' ') })
              : base
      return { name, label }
    })
}

/**
 * Fichier Letterboxd : on marque la watchlist (→ envies, ou « À voir » si on la met dans la collection) et les
 * films vus (→ « Vu »), et on ajoute à « Films vus » les notes de ratings.csv.
 */
export function letterboxdTable(
  name: string,
  tbl: { headers: string[]; rows: string[][] },
  ratings?: { headers: string[]; rows: string[][] },
): { headers: string[]; rows: string[][] } {
  const mark = (shelf: string) => ({ headers: [...tbl.headers, 'Shelf'], rows: tbl.rows.map((r) => [...r, shelf]) })
  if (/(^|\/)watchlist\.csv$/.test(name)) return mark('watchlist')
  if (/(^|\/)watched\.csv$/.test(name) && !tbl.headers.map(norm).includes('shelf')) tbl = mark('watched')
  const uri = tbl.headers.map(norm).indexOf('letterboxd uri')
  const rUri = ratings?.headers.map(norm).indexOf('letterboxd uri') ?? -1
  const rVal = ratings?.headers.map(norm).indexOf('rating') ?? -1
  if (!ratings || uri < 0 || rUri < 0 || rVal < 0 || tbl.headers.map(norm).includes('rating')) return tbl
  const byUri = new Map(ratings.rows.map((r) => [r[rUri], r[rVal]]))
  return { headers: [...tbl.headers, 'Rating'], rows: tbl.rows.map((r) => [...r, byUri.get(r[uri]) ?? '']) }
}

/** Texte d'un fichier : UTF-8, ou Windows-1252 (Excel, anciens exports) si ce n'en est pas. */
export function decodeText(buffer: ArrayBuffer | Uint8Array): string {
  try {
    return new TextDecoder('utf-8', { fatal: true }).decode(buffer)
  } catch {
    return new TextDecoder('windows-1252').decode(buffer)
  }
}

// --- Lecture des cellules ---

/** Abréviations courantes des consoles (« SNES », « N64 », « PS2 »…). */
const SHORT: Record<string, Platform> = {
  nes: 'nes',
  snes: 'snes',
  sfc: 'snes',
  n64: 'n64',
  gc: 'gc',
  ngc: 'gc',
  gb: 'gb',
  gbc: 'gbc',
  gba: 'gba',
  ds: 'nds',
  nds: 'nds',
  '3ds': '3ds',
  wii: 'wii',
  'wii u': 'wiiu',
  wiiu: 'wiiu',
  switch: 'switch',
  ns: 'switch',
  'switch 2': 'switch2',
  ps: 'ps1',
  ps1: 'ps1',
  psx: 'ps1',
  'ps one': 'ps1',
  ps2: 'ps2',
  ps3: 'ps3',
  ps4: 'ps4',
  ps5: 'ps5',
  psp: 'psp',
  vita: 'vita',
  psv: 'vita',
  xbox: 'xbox',
  x360: 'x360',
  'xbox 360': 'x360',
  xb1: 'xone',
  xone: 'xone',
  'xbox one': 'xone',
  xsx: 'xsx',
  'xbox series x': 'xsx',
  md: 'md',
  genesis: 'md',
  sms: 'sms',
  ms: 'sms',
  gg: 'gg',
  dc: 'dc',
  saturn: 'saturn',
  'mega cd': 'megacd',
  pce: 'pce',
  'neo geo': 'neogeo',
}

/** « PAL Super Nintendo », « JP Nintendo 64 », « SNES », « PlayStation 2 » → console et région éventuelle. */
export function platformCell(v: string): { platform?: Platform; region?: GameRegion } {
  const raw = v.trim()
  if (!raw) return {}
  let rest = norm(raw)
  let region: GameRegion | undefined
  const m = rest.match(/^(pal|eur|jp|jap|japan|japon|ntsc j|ntsc u|ntsc|us|usa)\s+(.*)$/)
  if (m) {
    region = /^(jp|jap|japan|japon|ntsc j)$/.test(m[1]) ? 'ntscj' : /^(pal|eur)$/.test(m[1]) ? 'pal' : 'ntscu'
    rest = m[2]
  }
  const byShort = SHORT[rest]
  const byLabel = PLATFORMS.find((p) => norm(p.label) === rest || p.id === rest)?.id
  return { platform: byShort ?? byLabel ?? platformFromText(rest) ?? platformFromText(raw), region }
}

/** « Complet », « CIB », « loose », « neuf », « boîte sans notice »… → état. */
export function conditionCell(v: string): GameCondition | undefined {
  const x = norm(v)
  if (!x) return undefined
  if (/\b(neuf|new|sealed|blister|scelle)\b/.test(x)) return 'neuf'
  if (/\b(sans notice|no manual|box only|boite seule|boite sans)\b/.test(x)) return 'boite'
  if (/\b(loose|vrac|cartouche seule|disque seul|disc only|cart only|sans boite|nu|game only)\b/.test(x)) return 'loose'
  if (/\b(cib|complet|complete|boite notice|boite et notice|box manual)\b/.test(x)) return 'cib'
  return undefined
}

export function regionCell(v: string): GameRegion | undefined {
  const x = norm(v)
  if (!x) return undefined
  if (/\b(ntsc j|jp|jap|japon|japan|japonais)\b/.test(x)) return 'ntscj'
  if (/\b(pal|eur|europe|fr|fra|uk)\b/.test(x)) return 'pal'
  if (/\b(ntsc u|ntsc|us|usa|amerique)\b/.test(x)) return 'ntscu'
  return undefined
}

export function playCell(v: string): PlayStatus | undefined {
  const x = norm(v)
  if (!x) return undefined
  if (/100|platine|platinum|completed 100/.test(x)) return 'cent'
  // « pas fini », « non terminé », « not finished » : on ne devine pas (ni terminé, ni forcément commencé).
  if (/\b(pas|non|not|un)\s?(fini|termine|finished|beaten|completed)\b/.test(x)) return undefined
  if (/\b(en cours|playing|in progress|commence)\b/.test(x)) return 'en_cours'
  if (/\b(jamais|pas joue|not played|unplayed|backlog|a faire)\b/.test(x)) return 'jamais'
  if (/\b(termine|fini|finished|beaten|completed|oui|yes|x)\b/.test(x)) return 'termine'
  return undefined
}

/** « 12,50 € », « $12.50 », « 1 234,5 » → 12.5 / 1234.5. */
export function moneyCell(v: string): number | undefined {
  let x = v.replace(/[^\d,.-]/g, '')
  if (!x) return undefined
  // Deux séparateurs : le dernier est celui des décimales.
  if (x.includes(',') && x.includes('.'))
    x = x.lastIndexOf(',') > x.lastIndexOf('.') ? x.replace(/\./g, '').replace(',', '.') : x.replace(/,/g, '')
  // Un seul type de séparateur suivi de groupes de 3 chiffres : des milliers (« 1,234 » ou « 1.234 » → 1234).
  else if (/^\d{1,3}([,.])\d{3}(\1\d{3})*$/.test(x)) x = x.replace(/[,.]/g, '')
  else x = x.replace(',', '.')
  const n = Number(x)
  return Number.isFinite(n) && n >= 0 ? Math.round(n * 100) / 100 : undefined
}

/**
 * Les dates d'une colonne commencent-elles par le mois (« 12/25/2026 ») ? Une date sans ambiguïté le dit pour toute la
 * colonne ; sinon, l'usage du pays de la collection.
 */
function monthFirst(cells: string[]): boolean {
  for (const c of cells) {
    const m = c.trim().match(/^(\d{1,2})[/.-](\d{1,2})[/.-]\d{4}$/)
    if (m && Number(m[1]) > 12) return false
    if (m && Number(m[2]) > 12) return true
  }
  return settings.country === 'US'
}

/** « 05/12/2026 », « 2026-12-05 », « 12/05/2026 » (format américain si le jour dépasse 12) → horodatage. */
export function dateCell(v: string, usStyle = monthFirst([v])): number | undefined {
  const x = v.trim()
  let m = x.match(/^(\d{4})-(\d{1,2})-(\d{1,2})/)
  if (m) return new Date(Number(m[1]), Number(m[2]) - 1, Number(m[3]), 12).getTime()
  m = x.match(/^(\d{1,2})[/.-](\d{1,2})[/.-](\d{4})$/)
  if (!m) return undefined
  let [d, mo] = usStyle ? [Number(m[2]), Number(m[1])] : [Number(m[1]), Number(m[2])]
  if (mo > 12 && d <= 12) [d, mo] = [mo, d]
  return mo >= 1 && mo <= 12 && d >= 1 && d <= 31 ? new Date(Number(m[3]), mo - 1, d, 12).getTime() : undefined
}

// --- Lignes → fiches ---

export interface ListRow {
  /** Numéro de la ligne dans le fichier (1 = première ligne après les en-têtes). */
  line: number
  draft: CdDraft
  quantity: number
  /** Photo de la ligne : image du classeur, ou adresse d'une image. Pochette de secours. */
  photo?: SheetImage | string
  /** Musique : tous les numéros de catalogue de la cellule, pour la recherche en ligne. */
  catalogNumbers?: string[]
  /** Musique : le format (boîtier, nombre de disques) vient de la liste et prime sur la recherche. */
  listFormat?: boolean
  /** Services en ligne écrits dans la ligne (« Steam, GOG »). */
  stores?: string[]
  /** Étagère ou statut dans l'appli d'origine (« to-read », « Lu »…), pour choisir où va la ligne. */
  shelf?: string
}

/**
 * Cellule « Catalog# » d'une liste de disques : un ou plusieurs numéros (« 548 895-2, 548 902-2 »). Un numéro
 * qui est en fait un code-barres valide (12 ou 13 chiffres) est rangé à part.
 */
export function catalogCell(v: string): { catalogNumbers: string[]; barcode?: string } {
  const parts = v
    .split(/[,;|]\s*/)
    .map((p) => p.trim())
    .filter((p) => p && !/^(none|n\/?a|-)$/i.test(p))
  const catalogNumbers: string[] = []
  let barcode: string | undefined
  for (const p of parts) {
    const d = p.replace(/[\s-]/g, '')
    if (/^\d{12,13}$/.test(d) && isValidGtin(d)) barcode ??= d
    else if (!catalogNumbers.includes(p)) catalogNumbers.push(p)
  }
  return { catalogNumbers, ...(barcode ? { barcode } : {}) }
}

/** Adresse web d'une image (pas un lien de partage privé, qu'on ne saurait de toute façon pas ouvrir). */
export function photoUrlCell(v: string): string | undefined {
  const url = v.trim().match(/^https?:\/\/\S+$/i)?.[0]
  return url && !/sharepoint\.com|onedrive\.live\.com|1drv\.ms/i.test(url) ? url : undefined
}

/** Fiche de base d'un univers (dimensions par défaut du boîtier). */
function baseDraft(media: MediaKind, title: string, creator: string | undefined, platform?: Platform): CdDraft {
  const artist =
    creator ||
    (media === 'jeu' || media === 'societe'
      ? 'Éditeur inconnu'
      : media === 'livre'
        ? 'Auteur inconnu'
        : media === 'video'
          ? 'Réalisateur inconnu'
          : 'Artiste inconnu')
  const size =
    media === 'societe'
      ? { ...BOARD_BOX }
      : media === 'jeu'
        ? gameSize(platform, 1)
        : media === 'video'
          ? videoSize('dvd', 1)
          : media === 'livre'
            ? { thicknessMm: 25, heightCm: 20 }
            : (musicSize(undefined, 1) ?? { thicknessMm: settings.thickness.standard })
  return {
    media: media === 'cd' ? undefined : media,
    ...(media === 'livre' ? { bookKind: 'livre' as const } : {}),
    ...(media === 'video' ? { videoFormat: 'dvd' as const } : {}),
    title,
    artist,
    artistSort: creator ? guessSortName(creator) : 'Inconnu',
    platform,
    genres: [],
    styles: [],
    format: media === 'cd' ? 'standard' : 'autre',
    discCount: 1,
    ...size,
    coverUrls: [],
    isCompilation: false,
    status: 'a_verifier',
    confidence: 50,
    confidenceReasons: ['Importé depuis une liste (tableur)'],
    source: 'manuel',
  }
}

/** Joueurs « 3 — 20 », « 2-4 », « 2 à 5 », « 2 », « 2+ » → min et max. */
export function playersCell(v: string): { playersMin?: number; playersMax?: number } {
  const n = (v.match(/\d+/g) ?? []).map(Number).filter((x) => x > 0 && x < 100)
  if (!n.length) return {}
  if (n.length === 1) return /\+/.test(v) ? { playersMin: n[0] } : { playersMin: n[0], playersMax: n[0] }
  return { playersMin: Math.min(n[0], n[1]), playersMax: Math.max(n[0], n[1]) }
}

/** « expansion », « extension » → extension ; « basegame », « jeu de base » → jeu de base. */
export function expansionCell(v: string): boolean | undefined {
  const s = normalizeText(v)
  if (!s) return undefined
  if (/expansion|extension|\bext\b|add ?on/.test(s)) return true
  if (/base|standalone|\bjeu\b/.test(s)) return false
  return undefined
}

/** État d'un jeu de société, en français ou en anglais. */
export function boardConditionCell(v: string): BoardCondition | undefined {
  const s = normalizeText(v)
  if (!s) return undefined
  if (/incomplet|manque|incomplete|missing/.test(s)) return 'incomplet'
  if (/abime|use|damaged|worn|mauvais/.test(s)) return 'abime'
  if (/neuf|blister|new|sealed/.test(s)) return 'neuf'
  if (/complet|complete|bon|good|tres bon/.test(s)) return 'complet'
  return undefined
}

/** Dimensions « 10x21x6 » (cm) → face de la boîte (les deux plus grandes) et épaisseur (la plus petite). */
export function dimensionsCell(v: string): { widthCm: number; heightCm: number; thicknessMm: number } | undefined {
  const n = (v.replace(/,/g, '.').match(/\d+(\.\d+)?/g) ?? []).map(Number).filter((x) => x > 0 && x < 200)
  if (n.length !== 3) return undefined
  const [a, b, c] = [...n].sort((x, y) => y - x)
  return { widthCm: a, heightCm: b, thicknessMm: Math.round(c * 10) }
}

/** Export MyLudo : reconnu à ses colonnes, pour choisir tout seul l'univers « Jeux de société ». */
export function looksLikeBoardGameExport(headers: string[]): boolean {
  const hs = headers.map(norm)
  return (hs.includes('joueur s') && hs.includes('mecanisme s')) || (hs.includes('objectname') && hs.includes('minplayers'))
}

/** Mentions d'édition des formats Discogs (abréviations de l'export) → texte de la note « Édition ». */
const EDITION_WORDS: Record<string, string> = {
  re: 'réédition',
  reissue: 'réédition',
  rm: 'remaster',
  remastered: 'remaster',
  rp: 'repressage',
  repress: 'repressage',
  ltd: 'édition limitée',
  limited: 'édition limitée',
  'limited edition': 'édition limitée',
  num: 'numérotée',
  numbered: 'numérotée',
  dlx: 'édition deluxe',
  deluxe: 'édition deluxe',
  'deluxe edition': 'édition deluxe',
  's/edition': 'édition spéciale',
  'special edition': 'édition spéciale',
  enh: 'CD enrichi',
  enhanced: 'CD enrichi',
  promo: 'promo',
  unofficial: 'non officielle',
  'unofficial release': 'non officielle',
  'copy prot.': 'protégé contre la copie',
  'copy protected': 'protégé contre la copie',
  gat: 'pochette ouvrante',
  gatefold: 'pochette ouvrante',
  mono: 'mono',
}

/** « CD, Album, RE, RM + DVD, Ltd » → « Édition : réédition, remaster, édition limitée » (rien si aucune mention connue). */
export function editionLine(format: string): string | undefined {
  const words = format
    .split(/[,+]/)
    .map((w) => EDITION_WORDS[w.trim().toLowerCase()])
    .filter((w): w is string => !!w)
  const unique = [...new Set(words)].map((w) => t(w))
  return unique.length ? t('Édition : {list}', { list: unique.join(', ') }) : undefined
}

/** Liste de disques (export Discogs sans « release_id », liste de vente…) : reconnue à ses colonnes. */
export function looksLikeMusicList(headers: string[]): boolean {
  const hs = headers.map(norm)
  const has = (...names: string[]) => hs.some((h) => names.includes(h))
  return has('catalog#', 'catno', 'cat no', 'catalog') && has('artist', 'artiste') && has('format', 'formats')
}

/** Transforme les lignes du tableau en fiches (sans rien enregistrer). Les lignes sans titre sont ignorées. */
export function rowsToDrafts(rows: string[][], mapping: Mapping, media: MediaKind, images: (SheetImage | undefined)[] = []): ListRow[] {
  const cell = (row: string[], f: ListField) => (mapping[f] !== undefined ? (row[mapping[f]!] ?? '').replace(/^="(.*)"$/, '$1').trim() : '')
  const out: ListRow[] = []
  // Notes sur 5 (Goodreads, Babelio, Letterboxd), sur 10 (MyLudo, BoardGameGeek, CLZ), 20 ou 100 : deviné d'après la plus haute.
  const ratingOf = (row: string[]) => Number(cell(row, 'myRating').replace(',', '.'))
  const best = rows.map(ratingOf).reduce((max, n) => (n > max && n <= 100 ? n : max), media === 'societe' ? 10 : 0)
  const ratingScale = [5, 10, 20].find((scale) => best <= scale) ?? 100
  const usDates = monthFirst(rows.map((r) => cell(r, 'date')))
  rows.forEach((row, i) => {
    const title = cell(row, 'title')
    if (!title) return
    const plat = media === 'jeu' ? platformCell(cell(row, 'platform')) : {}
    const draft = baseDraft(media, title, cell(row, 'creator') || undefined, plat.platform)
    const year = Number(cell(row, 'year').match(/\b(19|20)\d{2}\b/)?.[0])
    if (year) draft.year = year
    const code = barcodeCell(cell(row, 'barcode'))
    if (code.length >= 8) {
      draft.barcode = code
    }
    const extra: Pick<ListRow, 'catalogNumbers' | 'listFormat'> = {}
    let edition: string | undefined
    if (media === 'cd') {
      const cat = catalogCell(cell(row, 'catalogNumber'))
      if (cat.catalogNumbers.length) {
        draft.catalogNumber = cat.catalogNumbers[0]
        extra.catalogNumbers = cat.catalogNumbers
      }
      if (cat.barcode && !draft.barcode) {
        draft.barcode = cat.barcode
      }
      const format = cell(row, 'format')
      if (format) {
        Object.assign(draft, discogsFormatFields(format))
        extra.listFormat = true
        edition = editionLine(format)
      }
    }
    if (media === 'jeu') {
      const condition = conditionCell(cell(row, 'condition'))
      if (condition) {
        draft.condition = condition
        if (condition === 'loose') draft.noBox = true
      }
      const region = regionCell(cell(row, 'region')) ?? plat.region
      if (region) draft.region = region
      const play = playCell(cell(row, 'playStatus'))
      if (play) draft.playStatus = play
      if (!plat.platform) draft.confidenceReasons = [...draft.confidenceReasons, 'Console à choisir']
    }
    if (media === 'societe') {
      const n = (f: ListField) => {
        const v = Number.parseInt(cell(row, f), 10)
        return Number.isFinite(v) && v > 0 ? v : undefined
      }
      const range = playersCell(cell(row, 'players'))
      const info = {
        playersMin: n('playersMin') ?? range.playersMin,
        playersMax: n('playersMax') ?? range.playersMax,
        durationMin: n('duration'),
        minAge: n('minAge'),
      }
      for (const [k, v] of Object.entries(info)) if (v) Object.assign(draft, { [k]: v })
      const expansion = expansionCell(cell(row, 'expansion'))
      if (expansion) draft.isExpansion = true
      const condition = boardConditionCell(cell(row, 'boardCondition'))
      if (condition) draft.boardCondition = condition
      const dims = dimensionsCell(cell(row, 'dimensions'))
      if (dims) Object.assign(draft, dims)
      // Catégories, thèmes et mécanismes : servent au classement (Ambiance, Coopératifs…).
      const list = (f: ListField) =>
        cell(row, f)
          .split(/[,;|]/)
          .map((x) => x.trim())
          .filter(Boolean)
      draft.genres = [...new Set([...list('genres'), ...list('themes'), ...list('mechanics')])]
      // Note moyenne MyLudo, sur 10 (« 5,1 ») : rangée avec les avis extérieurs. 0 = pas de note.
      const score = Number(cell(row, 'myludoScore').replace(',', '.'))
      if (score > 0 && score <= 10) draft.scores = { myludo: Math.round(score * 10) / 10 }
      const designer = cell(row, 'designer')
      if (designer) draft.notes = `Auteur : ${designer}`
    }
    // Ma note → sur 100 ; 0 = pas notée (MyLudo et Goodreads mettent 0 par défaut).
    const mine = ratingOf(row)
    if (mine > 0 && mine <= ratingScale) draft.rating = Math.round((mine * 100) / ratingScale)
    if (media === 'livre') {
      const pages = Number.parseInt(cell(row, 'pages'), 10)
      if (pages > 0 && pages < 20000) draft.pages = pages
    }
    if (media === 'livre' || media === 'video') {
      const series = cell(row, 'series')
      const volume = Number(cell(row, 'volume').replace(',', '.'))
      if (series) {
        draft.series = series
        if (Number.isInteger(volume) && volume > 0) draft.volume = volume
      }
    }
    const stores = storeCell(cell(row, 'store'))
    const paid = moneyCell(cell(row, 'paid'))
    const date = dateCell(cell(row, 'date'), usDates)
    const place = cell(row, 'place')
    if (paid != null || date || place)
      draft.purchase = { ...(paid != null ? { price: paid } : {}), ...(date ? { date } : {}), ...(place ? { place } : {}) }
    const value = moneyCell(cell(row, 'value'))
    if (value != null) draft.myValue = value
    // Notes : mentions d'édition d'abord, puis description, « idéal pour » et la colonne Notes.
    const perfect = cell(row, 'perfectFor')
    const notes = [
      draft.notes,
      edition,
      cell(row, 'description'),
      perfect && t('Idéal pour : {text}', { text: perfect }),
      cell(row, 'notes'),
    ].filter(Boolean)
    if (notes.length) draft.notes = notes.join('\n')
    const q = Math.round(Number(cell(row, 'quantity').replace(',', '.')))
    const photo = images[i] ?? photoUrlCell(cell(row, 'photo'))
    const shelf = mapping.shelf !== undefined ? cell(row, 'shelf') : undefined
    // Ma pile (lot E) : l'étagère de l'appli d'origine dit où j'en suis (« read » → Lu, « watchlist » → À voir…).
    const pile = shelf ? pileCell(shelf.replace(/[-_]/g, ' ')) : undefined
    if (pile && pileStatusesFor(media, isTv(draft)).includes(pile)) draft.pileStatus = pile
    out.push({
      line: i + 1,
      draft,
      quantity: q >= 1 && q <= 50 ? q : 1,
      ...extra,
      ...(photo ? { photo } : {}),
      ...(stores.length ? { stores } : {}),
      ...(shelf !== undefined ? { shelf } : {}),
    })
  })
  return out
}

/** « Steam », « ['steam', 'gog'] » (GOG Galaxy) → noms de services. */
export function storeCell(v: string): string[] {
  return [
    ...new Set(
      v
        .replace(/[[\]{}"']/g, '')
        .split(/[,;|]/)
        .map(cleanStore)
        .filter(Boolean),
    ),
  ]
}

/** Magasins de jeux pour ordinateur : la console va de soi. */
const PC_STORES = ['Steam', 'GOG', 'Epic Games']

/** « Dune (French Edition) » (Kindle) → « Dune ». */
const withoutEdition = (title: string) => title.replace(/\s*\([^()]*\bedition\b[^()]*\)\s*$/i, '').trim() || title

/** Une ligne lue dans une bibliothèque numérique : fiche « Numérique seul », dans son service (celui de la ligne, sinon `store`). */
export function asDigital(row: ListRow, store: string): ListRow {
  const { condition: _condition, region: _region, noBox: _noBox, ...draft } = row.draft
  const stores = row.stores ?? [store]
  const pc = draft.media === 'jeu' && !draft.platform && stores.some((s) => PC_STORES.includes(s))
  return {
    ...row,
    quantity: 1,
    draft: {
      ...draft,
      title: withoutEdition(draft.title),
      // Calibre sépare les auteurs par « & ».
      artist: draft.media === 'livre' ? draft.artist.replace(/\s+&\s+/g, ', ') : draft.artist,
      ...(pc ? { platform: 'pc' as const, confidenceReasons: draft.confidenceReasons.filter((r) => r !== 'Console à choisir') } : {}),
      digital: { stores, only: true },
      noBox: true,
    },
  }
}

/** Ce que devient une ligne numérique : fiche à créer, fiche que j'ai à compléter, ou déjà notée. */
export interface DigitalRow extends ListRow {
  /** La fiche que j'ai déjà (même œuvre, même console). */
  mine?: Cd
  /** Jeu : aussi possédé sur ces consoles (autres fiches). */
  elsewhere: Platform[]
}

/** Prépare une liste numérique : doublons du fichier retirés, fiches déjà notées dans ce service écartées. */
export function digitalRows(rows: ListRow[], store: string, all: Cd[]): { rows: DigitalRow[]; known: number } {
  const find = ownedFinder(all)
  const consoles = new Map<string, Set<Platform>>()
  for (const c of all) {
    if (c.media !== 'jeu' || !c.platform) continue
    const k = titleKey(c.title)
    consoles.set(k, (consoles.get(k) ?? new Set()).add(c.platform))
  }
  const seen = new Set<string>()
  const out: DigitalRow[] = []
  let known = 0
  for (const raw of rows) {
    const row = asDigital(raw, store)
    const k = `${sameKey(row.draft)}|${row.draft.media === 'jeu' ? '' : wordsOf(row.draft.artist)}|${row.draft.volume ?? ''}`
    if (seen.has(k)) continue
    seen.add(k)
    const matches = find(row.draft)
    const missing = (c: Cd) => row.draft.digital!.stores.some((s) => !hasStore(c.digital, s))
    if (matches.some((c) => !missing(c))) {
      known++
      continue
    }
    const elsewhere = row.draft.media === 'jeu' && !matches.length ? [...(consoles.get(titleKey(row.draft.title)) ?? [])] : []
    out.push({ ...row, mine: matches[0], elsewhere })
  }
  return { rows: out, known }
}

/** Clé « même objet » : titre (sans mentions d'édition) + console. */
export function sameKey(d: Pick<CdDraft, 'title' | 'platform' | 'media'>): string {
  return `${d.media ?? 'cd'}|${titleKey(d.title)}|${d.platform ?? ''}`
}

/** « Rowling, J.K. » et « J.K. Rowling » : les mêmes mots, dans un autre ordre. */
const wordsOf = (name: string) => normalizeText(name).split(' ').sort().join(' ')

/**
 * Repère ce qui est déjà dans la collection. Musique, livres et films : l'artiste ou l'auteur compte aussi (deux groupes
 * ont chacun leur « Greatest Hits »). Un autre tome de la même série
 * n'est pas le même objet. Jeux : la console suffit, l'éditeur change d'un pays à l'autre.
 */
export function ownedIn(all: Pick<Cd, 'title' | 'platform' | 'media' | 'artist' | 'volume' | 'seasons'>[]): (d: CdDraft) => boolean {
  const find = ownedFinder(all)
  return (d) => find(d).length > 0
}

/** Les fiches trouvées. Auteur inconnu dans la liste (Kindle ne le donne pas) : le titre seul compte. */
function ownedFinder<T extends Pick<Cd, 'title' | 'platform' | 'media' | 'artist' | 'volume' | 'seasons'>>(all: T[]): (d: CdDraft) => T[] {
  const byKey = new Map<string, T[]>()
  for (const c of all) {
    const k = sameKey(c)
    const list = byKey.get(k)
    if (list) list.push(c)
    else byKey.set(k, [c])
  }
  return (d) => {
    const mine = (byKey.get(sameKey(d)) ?? []).filter((c) => !otherVolume(c, d))
    if (d.media === 'jeu' || d.media === 'societe' || (d.digital && /inconnu/i.test(d.artist))) return mine
    return mine.filter((c) => sameCreator(c.artist, d.artist) || sameCreator(wordsOf(c.artist), wordsOf(d.artist)))
  }
}

/**
 * Complète une fiche importée avec ce que la recherche par titre a trouvé (image, année, genres, éditeur…),
 * en gardant tout ce qui vient de ta liste (titre, console, état, prix, notes).
 */
export function mergeFound(mine: CdDraft, found: CdDraft | undefined, keepFormat = false): CdDraft {
  if (!found) return mine
  const keep: Partial<CdDraft> = {
    title: mine.title,
    catalogNumber: mine.catalogNumber ?? found.catalogNumber,
    // Musique : le format écrit dans la liste (« 2xCD, Dig ») décrit TON exemplaire.
    ...(keepFormat
      ? {
          format: mine.format,
          discCount: mine.discCount,
          thicknessMm: mine.thicknessMm,
          musicFormat: mine.musicFormat,
          heightCm: mine.heightCm,
          widthCm: mine.widthCm,
        }
      : {}),
    platform: mine.platform ?? found.platform,
    condition: mine.condition,
    region: mine.region,
    playStatus: mine.playStatus,
    pileStatus: mine.pileStatus,
    purchase: mine.purchase,
    myValue: mine.myValue,
    notes: mine.notes,
    noBox: mine.noBox,
    digital: mine.digital,
    series: mine.series,
    volume: mine.volume,
    rating: mine.rating,
    pages: mine.pages,
    ...(mine.year ? { year: mine.year } : {}),
    ...(mine.genres.length ? { genres: mine.genres } : {}),
    // Jeux de société : ce que dit ta liste (joueurs, durée, boîte…) l'emporte sur la recherche en ligne.
    ...(mine.media === 'societe'
      ? {
          playersMin: mine.playersMin,
          playersMax: mine.playersMax,
          durationMin: mine.durationMin,
          minAge: mine.minAge,
          isExpansion: mine.isExpansion,
          boardCondition: mine.boardCondition,
          widthCm: mine.widthCm,
          heightCm: mine.heightCm,
          thicknessMm: mine.thicknessMm,
          ...(mine.scores ? { scores: { ...found.scores, ...mine.scores } } : {}),
        }
      : {}),
    barcode: mine.barcode ?? found.barcode,
  }
  const creatorKnown = !/inconnu/i.test(mine.artist)
  const merged: CdDraft = {
    ...found,
    ...Object.fromEntries(Object.entries(keep).filter(([, v]) => v !== undefined)),
    ...(creatorKnown ? { artist: mine.artist, artistSort: mine.artistSort } : {}),
    ...(mine.platform ? gameSize(mine.platform, found.discCount ?? 1) : {}),
    media: mine.media,
  } as CdDraft
  if (mine.media !== 'jeu') {
    delete merged.platform
  }
  // Jeu : sûr seulement si la console vient de ta liste ; une console trouvée par la recherche reste à vérifier.
  // Trouvé par le code-barres de la liste : c'est la bonne édition, sa console aussi est sûre.
  const byCode = !!mine.barcode && found.barcode === mine.barcode
  const sure = !!mine.platform || mine.media !== 'jeu' || (byCode && !!found.platform)
  return {
    ...merged,
    status: sure ? 'identifie' : 'a_verifier',
    confidence: sure ? 80 : 50,
    confidenceReasons: [
      byCode
        ? 'Importé depuis une liste (tableur), complété par son code-barres'
        : 'Importé depuis une liste (tableur), complété par son titre',
      ...(sure ? [] : [merged.platform ? 'Console trouvée par la recherche : à vérifier' : 'Console à choisir']),
    ],
  }
}
