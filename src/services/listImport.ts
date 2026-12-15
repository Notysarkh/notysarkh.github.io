import { BOARD_BOX } from '../lib/boardGames'
import type { BoardCondition, CdDraft, GameCondition, GameRegion, Platform, PlayStatus } from '../db/types'
import { digitsOnly, isValidGtin } from '../lib/barcode'
import { parseCsv } from '../lib/csv'
import type { SheetImage } from '../lib/xlsx'
import { discogsFormatFields } from './discogsFormat'
import { platformFromText, PLATFORMS } from '../lib/platforms'
import type { MediaKind } from '../lib/media'
import { normalizeText } from '../lib/text'
import { musicSize } from '../lib/musicFormats'
import { guessSortName } from '../lib/sortName'
import { videoSize } from './films'
import { gameSize } from './games'
import { key as titleKey } from './photoItems'
import { settings } from './settings'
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

/** Les champs proposés, dans l'ordre de l'écran, avec les noms de colonnes qu'on reconnaît (sans accents). */
/** `games` : jeux vidéo seulement ; `board` : jeux de société seulement ; `music` : musique seulement. */
export const LIST_FIELDS: { field: ListField; label: string; games?: boolean; board?: boolean; music?: boolean; names: string[] }[] = [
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
    names: ['artiste', 'artist', 'auteur', 'author', 'editeur', 'publisher', 'realisateur', 'director', 'studio', 'groupe', 'band'],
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
    names: ['annee', 'year', 'sortie', 'release year', 'date de sortie', 'release date', 'edition'],
  },
  { field: 'barcode', label: 'Code-barres', names: ['code barres', 'code-barres', 'codebarre', 'barcode', 'ean', 'upc', 'isbn', 'gtin'] },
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
    names: ['etat', 'condition', 'condition-string', 'condition string', 'complet', 'completude', 'cib', 'state'],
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
  { field: 'place', label: "Lieu d'achat", names: ['lieu', 'lieu d achat', 'ou', 'magasin', 'shop', 'store', 'where', 'source'] },
  {
    field: 'playStatus',
    label: 'Où j’en suis',
    games: true,
    names: ['statut', 'status', 'termine', 'fini', 'progression', 'progress', 'joue'],
  },
  { field: 'quantity', label: 'Quantité', names: ['quantite', 'quantity', 'qty', 'qte', 'nombre', 'exemplaires', 'count'] },
  { field: 'notes', label: 'Notes', names: ['notes', 'note', 'remarque', 'remarques', 'commentaire', 'comments', 'comment'] },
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
  { field: 'myRating', label: 'Ma note (sur 10)', board: true, names: ['note personnelle', 'ma note', 'my rating'] },
  { field: 'mechanics', label: 'Mécanismes', board: true, names: ['mecanisme s', 'mecanismes', 'mechanics', 'mechanism'] },
  // Photo de l'objet : image dans la cellule (classeur Excel) ou adresse d'une image. Sert de pochette
  // seulement si la recherche en ligne n'en trouve aucune.
  { field: 'photo', label: 'Photo', names: ['photo', 'photos', 'image', 'images', 'picture', 'cover', 'pochette', 'visuel'] },
]

/** Ce champ existe-t-il dans cet univers ? */
export const fieldIn = (f: { games?: boolean; board?: boolean; music?: boolean }, media: MediaKind): boolean =>
  (!f.games || media === 'jeu') && (!f.board || media === 'societe') && (!f.music || media === 'cd')

export type Mapping = Partial<Record<ListField, number>>

const norm = (s: string) =>
  normalizeText(s)
    .replace(/[_.()[\]$€£:]/g, ' ')
    .replace(/\s+/g, ' ')
    .trim()

/** Lit le fichier ou le texte collé : lignes et cellules (séparateur « ; », « , » ou tabulation, deviné). */
export function readTable(text: string): { headers: string[]; rows: string[][] } {
  const all = parseCsv(text)
  if (!all.length) return { headers: [], rows: [] }
  return { headers: all[0].map((h) => h.trim()), rows: all.slice(1) }
}

/** Devine quelle colonne correspond à chaque champ, d'après le nom des colonnes. */
export function guessMapping(headers: string[], media: MediaKind): Mapping {
  const map: Mapping = {}
  const used = new Set<number>()
  const hs = headers.map(norm)
  for (const f of LIST_FIELDS) {
    if (!fieldIn(f, media)) continue
    const names = f.names.map(norm)
    // D'abord un nom exact, puis une colonne qui commence par un des noms (« Prix payé (€) »).
    let i = hs.findIndex((h, k) => !used.has(k) && names.includes(h))
    if (i < 0) i = hs.findIndex((h, k) => !used.has(k) && names.some((n) => n.length > 3 && h.startsWith(n)))
    if (i >= 0) {
      map[f.field] = i
      used.add(i)
    }
  }
  // Pas de colonne « titre » reconnue : la première colonne.
  if (map.title === undefined && headers.length) map.title = [...Array(headers.length).keys()].find((k) => !used.has(k)) ?? 0
  return map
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

/** « 05/12/2026 », « 2026-12-05 », « 12/05/2026 » (format américain si le jour dépasse 12) → horodatage. */
export function dateCell(v: string): number | undefined {
  const x = v.trim()
  let m = x.match(/^(\d{4})-(\d{1,2})-(\d{1,2})/)
  if (m) return new Date(Number(m[1]), Number(m[2]) - 1, Number(m[3]), 12).getTime()
  m = x.match(/^(\d{1,2})[/.-](\d{1,2})[/.-](\d{4})$/)
  if (!m) return undefined
  let [d, mo] = [Number(m[1]), Number(m[2])]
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
    noBarcode: true,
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
  rows.forEach((row, i) => {
    const title = cell(row, 'title')
    if (!title) return
    const plat = media === 'jeu' ? platformCell(cell(row, 'platform')) : {}
    const draft = baseDraft(media, title, cell(row, 'creator') || undefined, plat.platform)
    const year = Number(cell(row, 'year').match(/\b(19|20)\d{2}\b/)?.[0])
    if (year) draft.year = year
    const code = digitsOnly(cell(row, 'barcode'))
    if (code.length >= 8) {
      draft.barcode = code
      draft.noBarcode = undefined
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
        draft.noBarcode = undefined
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
      // Note personnelle sur 10 → « Ma note » sur 100 ; 0 = pas notée (MyLudo met 0 par défaut).
      const mine = Number(cell(row, 'myRating').replace(',', '.'))
      if (mine > 0 && mine <= 10) draft.rating = Math.round(mine * 10)
      const designer = cell(row, 'designer')
      if (designer) draft.notes = `Auteur : ${designer}`
    }
    const paid = moneyCell(cell(row, 'paid'))
    const date = dateCell(cell(row, 'date'))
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
    out.push({ line: i + 1, draft, quantity: q >= 1 && q <= 50 ? q : 1, ...extra, ...(photo ? { photo } : {}) })
  })
  return out
}

/** Clé « même objet » pour repérer ce qui est déjà dans la collection : titre (sans mentions d'édition) + console. */
export function sameKey(d: Pick<CdDraft, 'title' | 'platform' | 'media'>): string {
  return `${d.media ?? 'cd'}|${titleKey(d.title)}|${d.platform ?? ''}`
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
    purchase: mine.purchase,
    myValue: mine.myValue,
    notes: mine.notes,
    noBox: mine.noBox,
    rating: mine.rating,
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
    ...(mine.barcode
      ? { barcode: mine.barcode, noBarcode: undefined }
      : { barcode: found.barcode, noBarcode: found.barcode ? undefined : true }),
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
  const sure = !!mine.platform || mine.media !== 'jeu'
  return {
    ...merged,
    status: sure ? 'identifie' : 'a_verifier',
    confidence: sure ? 80 : 50,
    confidenceReasons: [
      'Importé depuis une liste (tableur), complété par son titre',
      ...(sure ? [] : [merged.platform ? 'Console trouvée par la recherche : à vérifier' : 'Console à choisir']),
    ],
  }
}
