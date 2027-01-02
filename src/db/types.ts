import type { MediaKind } from '../lib/media'

// Description des données manipulées par l'appli.
// Tout est stocké dans le navigateur (IndexedDB), rien ne part sur un serveur.

/** Où en est l'identification d'un CD de la collection. */
export type CdStatus =
  | 'identifie' // trouvé automatiquement avec une bonne confiance (ou confirmé par toi)
  | 'a_verifier' // trouvé mais douteux, ou pas trouvé du tout : à regarder
  | 'manuel' // saisi à la main

/** Format physique du boîtier : sert à estimer la place occupée dans les meubles. */
export type CdFormat =
  | 'standard' // boîtier cristal classique
  | 'slim' // boîtier fin
  | 'double' // boîtier double épais (« fatbox »)
  | 'digipak' // carton + plateau plastique
  | 'carton' // simple pochette carton
  | 'coffret' // box set
  | 'autre'

type CdSource = 'musicbrainz' | 'discogs' | 'manuel' | 'bnf' | 'openlibrary' | 'googlebooks' | 'rawg'

/** Support d'un film (v2) : DVD et Blu-ray sont rangés ensemble. */
/** Mon achat : prix payé, date et lieu (brocante, magasin…). */
export interface Purchase {
  /** Prix payé, en euros. */
  price?: number
  /** Date de l'achat (horodatage). */
  date?: number
  /** Lieu : « Brocante », « Brocante de Vincennes », « Cash Converters »… */
  place?: string
}

/** Valeur sur le marché (Discogs), au moment de la dernière mise à jour. */
export interface MarketPrice {
  /**
   * Prix conseillé par Discogs : état « Very Good (VG) », sinon « Good Plus (G+) », sinon « Good (G) »
   * (depuis le 09/12/2026 ; avant : G seul, et VG+ avant le 08/12/2026).
   */
  suggested?: number
  suggestedCurrency?: string
  /** État du prix conseillé ; absent = ancien prix VG+, ignoré et remis à jour. */
  suggestedCondition?: string
  /** Version de la règle de choix de l'état (2 = VG, sinon G+, sinon G) ; plus ancienne = prix remis à jour. */
  suggestedRule?: number
  /** Prix le plus bas actuellement en vente. */
  lowest?: number
  /** Monnaie du prix le plus bas (absent = euros, prix récupérés avant la version internationale). */
  lowestCurrency?: string
  /** Nombre d'exemplaires en vente. */
  forSale?: number
  at: number
}

/** Avis extérieurs, tels que donnés par chaque source. */
interface ExternalScores {
  /** Metacritic, sur 100 (jeux : via RAWG ; films : via OMDb). */
  metacritic?: number
  /** IMDb, sur 10. */
  imdb?: number
  /** Rotten Tomatoes, en %. */
  rottenTomatoes?: number
  /** MusicBrainz : note des utilisateurs ramenée sur 100, et nombre de votes. */
  musicbrainz?: number
  musicbrainzVotes?: number
  /** MyLudo (jeux de société) : note moyenne des joueurs, sur 10, reprise de l'export MyLudo. */
  myludo?: number
}

/** Support d'un disque de musique (absent = CD). */
export type MusicFormat = 'cd' | 'vinyle' | 'vinyle45' | 'cassette' | 'minidisc' | 'sacd' | 'dvda' | 'bdaudio'

export type VideoFormat = 'dvd' | 'bluray' | 'uhd' | 'hddvd' | 'usb' | 'laserdisc' | 'vhs' | 'betamax'

/** Type de livre : chacun a sa place (BD, mangas et comics à part). */
export type BookKind = 'livre' | 'bd' | 'manga' | 'comics'

/** Console d'un jeu vidéo (v2) : les jeux sont rangés par console, puis par titre. */
export type Platform =
  | 'ps1'
  | 'ps2'
  | 'ps3'
  | 'ps4'
  | 'ps5'
  | 'psp'
  | 'vita'
  | 'nds'
  | '3ds'
  | 'switch'
  | 'switch2'
  | 'snes'
  | 'nes'
  | 'n64'
  | 'gc'
  | 'wii'
  | 'wiiu'
  | 'gb'
  | 'gbc'
  | 'gba'
  | 'vb'
  | 'xbox'
  | 'x360'
  | 'xone'
  | 'xsx'
  | 'sg1000'
  | 'sms'
  | 'md'
  | 'megacd'
  | 's32x'
  | 'saturn'
  | 'dc'
  | 'gg'
  | 'pce'
  | 'pcecd'
  | 'sgx'
  | 'pcfx'
  | 'neogeo'
  | 'neogeocd'
  | 'ngp'
  | 'ngpc'
  | 'ws'
  | 'wsc'
  | 'playdia'
  | 'a2600'
  | 'a7800'
  | 'lynx'
  | 'jaguar'
  | 'atarist'
  | 'amiga'
  | 'cd32'
  | 'c64'
  | '3do'
  | 'cdi'
  | 'fmtowns'
  | 'vectrex'
  | 'odyssey'
  | 'coleco'
  | 'intv'
  | 'pippin'
  | 'loopy'
  | 'ngage'
  | 'cpc'
  | 'msx'
  | 'zx'
  | 'pc'
  | 'autre'

/** Un objet de la collection (CD, et en v2 : livre, film, jeu). */
export interface Cd {
  id: string
  /** Univers de la fiche (absent = CD, fiches d'avant la v2). */
  media?: MediaKind
  barcode?: string
  artist: string
  /** Nom d'artiste d'origine quand il a été remplacé par sa forme en lettres latines (ex. « 植松伸夫 »). */
  artistOriginal?: string
  /** Date de la vérification du nom de tri sur MusicBrainz (« Compléter ma collection »). */
  sortCheckedAt?: number
  /** Nom utilisé pour le tri alphabétique, ex. « Beatles, The » ou « Brassens, Georges ». */
  artistSort: string
  title: string
  /** Année de première sortie de l'album ou du film (sert au tri chronologique des albums d'un artiste). */
  year?: number
  /** Année de cette édition précise (réédition, remaster…). */
  releaseYear?: number
  label?: string
  catalogNumber?: string
  country?: string
  /** Grands genres (ex. Rock, Jazz). */
  genres: string[]
  /** Styles plus fins (ex. Pop Rock, Bebop). */
  styles: string[]
  format: CdFormat
  discCount: number
  /** Épaisseur estimée en millimètres. */
  thicknessMm: number
  /** Adresses possibles de la pochette, essayées dans l'ordre. */
  coverUrls: string[]
  /** Photo de pochette prise avec le téléphone (petite image), si besoin. */
  coverPhoto?: string
  /** Vrai pour les compilations multi-artistes. */
  isCompilation: boolean
  /** CD sans code-barres (ancien pressage, promo, import, CD gravé…). */
  noBarcode?: boolean
  /** Ma note personnelle, sur 100. */
  rating?: number
  /** Ma valeur (en euros), saisie à la main : prioritaire sur l'estimation. */
  myValue?: number
  /** Valeur sur le marché (Discogs, musique). */
  market?: MarketPrice
  /** Mon achat (prix payé, date, lieu). */
  purchase?: Purchase
  /** Avis extérieurs (Metacritic, IMDb, Rotten Tomatoes, MusicBrainz). */
  scores?: ExternalScores
  /** Date de la dernière recherche des avis extérieurs (pour ne pas refaire la demande). */
  scoresAt?: number
  /** Film : identifiant IMDb (« tt0078748 »), pour les notes OMDb. */
  imdbId?: string
  /** Musique : support (vinyle, cassette…) ; absent = CD. */
  musicFormat?: MusicFormat
  /** Sans boîte (jeu ou disque en vrac) : rangé à part, il ne prend pas de place dans les meubles. */
  noBox?: boolean
  /** Compilation personnelle (CD gravé, mix…) : rangée à la fin de son thème, sous le nom donné (titre). */
  personalCompilation?: boolean
  /** Thème choisi par toi sur la fiche du CD (prioritaire sur le classement automatique). */
  themeOverride?: string
  /** Compositeur (musique classique) : sert de clé de tri dans le thème Classique. */
  composer?: string
  /** Langue des textes selon MusicBrainz (code ISO, ex. « fra », « eng »). */
  language?: string
  /** Types secondaires de l'album selon MusicBrainz (ex. « Soundtrack », « Live », « Compilation »). */
  releaseTypes?: string[]
  status: CdStatus
  /** Indice de confiance de 0 à 100. */
  confidence: number
  /** Explications lisibles de l'indice de confiance. */
  confidenceReasons: string[]
  source: CdSource
  mbReleaseId?: string
  mbReleaseGroupId?: string
  mbArtistId?: string
  discogsReleaseId?: number
  discogsMasterId?: number
  /** Date de la récupération des détails de l'édition sur MusicBrainz (langue, type d'album). */
  mbDetailsCheckedAt?: number
  /** Date de la dernière recherche Discogs par artiste + titre (pour ne pas la refaire). */
  discogsCheckedAt?: number
  /** Envoi vers Discogs : ce code-barres n'y est pas connu (on ne le recherche plus tant qu'il ne change pas). */
  discogsUnknownBarcode?: string
  /** Thème attribué lors du dernier classement appliqué. */
  themeId?: string
  /** Rang du CD dans l'ordre de rangement global (0 = premier CD du premier thème). */
  shelfOrder?: number
  /** Emplacement dans les meubles (rempli à l'étape 3). */
  location?: { furnitureId: string; slotId: string; position: number }
  /** Date à laquelle le CD a été physiquement posé à son emplacement (mode rangement du scanner). */
  shelvedAt?: number
  notes?: string
  /** Date de la dernière recherche automatique de pochette restée sans résultat (pas recherchée à nouveau d’office). */
  coverSearchedAt?: number
  /**
   * Dernière recherche automatique des infos manquantes ; `key` : faite avec la clé facultative de l'univers ;
   * `filmYear` : l'année du film a été cherchée (avant le 01/01/2027, c'était celle du DVD).
   */
  infoSearched?: { at: number; key: boolean; filmYear?: true }

  // --- Livres & BD (v2) : « artist » = auteur, « artistSort » = « Nom, Prénom », « label » = éditeur ---
  /** Livre, BD, manga ou comics. */
  bookKind?: BookKind
  /** Série (« One Piece », « Spirou et Fantasio », « Le cycle de Dune »). */
  series?: string
  /** Numéro de tome dans la série. */
  volume?: number
  /** Nombre de pages. */
  pages?: number
  /** Hauteur en centimètres (sert à vérifier que le livre tient dans une étagère). */
  heightCm?: number
  /** Collection de l'éditeur (« Folio », « Pocket Science-fiction »…). */
  bookCollection?: string
  /** Identifiant de la notice BnF (ark:/12148/…). */
  bnfArk?: string

  // --- Films (v2) : « artist » = réalisateur, « series » + « volume » = série TV et saison ---
  videoFormat?: VideoFormat
  /** Coffret (plusieurs films dans une seule boîte) : rangé comme un seul objet. */
  boxSet?: boolean
  /** Coffret : titres des films qu'il contient, dans l'ordre (servent à la recherche). */
  contents?: string[]
  /** Coffret de série : numéros des saisons qu'il contient (0 = épisodes spéciaux). */
  seasons?: number[]
  /** Coffret : où j'en suis de chaque film ou saison (repère : lib/boxTitles.ts). Absent : comme le coffret. */
  titleStatus?: Record<string, PileStatus>
  /** Série TV : épisodes cochés d'une saison pas finie (même repère). Saison vue : rien ici, ils le sont tous. */
  episodesSeen?: Record<string, number[]>
  /** Acteurs principaux (6 au plus). */
  actors?: string[]
  synopsis?: string
  /** Dernière recherche des acteurs, du synopsis et de la durée ; `key` : faite avec la clé TMDB. */
  detailsAt?: { at: number; key: boolean }
  /** Infos reçues de TMDB, à rafraîchir ou effacer avant 6 mois (lib/tmdbAge.ts). */
  fromTmdb?: Partial<Record<'actors' | 'synopsis' | 'durationMin', { at: number; print: string }>>
  /** Film ou série sur TMDB (« movie:194 », « tv:1399 »). */
  tmdbId?: string

  // --- Jeux vidéo (v2) : « artist » = éditeur, « label » = éditeur / distributeur ---
  platform?: Platform
  /** Jeu sur RAWG (identifiant numérique). */
  rawgId?: number
  /** État de l'exemplaire (jeux) : complet, boîte sans notice, en vrac (= « Sans boîte »), neuf sous blister. */
  condition?: GameCondition
  /** Région de l'édition (jeux) : PAL (Europe), NTSC-U (Amérique), NTSC-J (Japon). */
  region?: GameRegion
  /** Où j'en suis (jeux) : jamais joué, en cours, terminé, fini à 100 %. */
  playStatus?: PlayStatus

  // --- Jeux de société (13/12/2026) : « artist » = éditeur, « durationMin » = durée d'une partie, « series » = jeu de base
  // d'une extension ; « heightCm » × « widthCm » = face de la boîte, « thicknessMm » = son épaisseur ---
  /** Nombre de joueurs : minimum et maximum. */
  playersMin?: number
  playersMax?: number
  /** Âge minimum conseillé (ans). */
  minAge?: number
  /** Extension d'un autre jeu (nommé dans « series ») : rangée juste après lui. */
  isExpansion?: boolean
  /** Pièces manquantes ou abîmées (texte libre). */
  missingPieces?: string
  /** État de l'exemplaire : neuf sous blister, complet, incomplet, abîmé. */
  boardCondition?: BoardCondition
  /** Largeur de la boîte (cm), le côté posé à plat s'il est couché. */
  widthCm?: number
  /** Identifiant BoardGameGeek (lu sur Wikidata) : lien vers sa page. */
  bggId?: string

  // --- Livres et films (2.1, lot E « Ma pile », 19/12/2026) ---
  /** Où j'en suis : à lire / à voir, en cours (livres seulement), lu / vu ; absent = rien de noté (hors de la pile). */
  pileStatus?: PileStatus

  // --- Tous les univers ---
  /** Prêté : à qui, et depuis quand. */
  loan?: { to: string; at: number }
  /** Foyer : à qui appartient l'objet (prénom) ; absent = commun ou non précisé. */
  owner?: string
  /** Dates où je l'ai vu, lu, écouté ou joué (bouton de la fiche), de la plus ancienne à la plus récente. */
  enjoyedAt?: number[]
  /** Fois plus anciennes dont on ne se rappelle que l'année (« 2015 ») ou le mois (« 2021-03 »). */
  enjoyedPast?: string[]
  /** Durée en minutes (film : TMDB ou OMDb ; album : somme des pistes MusicBrainz). */
  durationMin?: number
  /** Date de la dernière recherche de durée (pour ne pas la refaire, même sans résultat). */
  durationCheckedAt?: number
  /** Double ou objet dont je veux me séparer : apparaît dans la liste « À échanger / à vendre » à partager. */
  forTrade?: boolean
  /** Mes étiquettes libres (« Dédicacé », « Édition limitée »…), 2.2. Absent : aucune. */
  tags?: string[]
  /** Aussi (ou seulement) en numérique : Kindle, Steam, mes fichiers… (lib/digital.ts). Absent : objet seul. */
  digital?: Digital
  /** Livre trouvé sur Google Books : son identifiant (lien vers sa page, exigé par Google). */
  googleBooksId?: string
  createdAt: number
  updatedAt: number
}

/** Exemplaire numérique : où il est ; `only` : pas d'objet (alors `noBox` est vrai aussi, pour rester hors des meubles). */
export interface Digital {
  stores: string[]
  only?: true
}

/** État d'un jeu : complet (boîte + notice), boîte sans notice, en vrac (cartouche ou disque seul), neuf sous blister. */
export type GameCondition = 'cib' | 'boite' | 'loose' | 'neuf'
/** État d'un jeu de société. */
export type BoardCondition = 'neuf' | 'complet' | 'incomplet' | 'abime'
/** Région d'un jeu. */
export type GameRegion = 'pal' | 'ntscu' | 'ntscj'
/** Où j'en suis d'un jeu. */
export type PlayStatus = 'jamais' | 'en_cours' | 'termine' | 'cent'
/** Où j'en suis d'un livre ou d'un film (« Ma pile ») : à lire / à voir, en cours (livres), lu / vu. */
export type PileStatus = 'a_faire' | 'en_cours' | 'fini'

/** Objet vendu : il quitte la collection (comptes, rangement, statistiques) et reste dans l'historique des ventes. */
export interface SoldItem {
  /** Objet vendu, mais gardé en numérique : la fiche restée dans la collection (la vente a alors son propre identifiant). */
  digitalOf?: string
  /** La fiche telle qu'elle était au moment de la vente (sans sa place dans les meubles ni son prêt). */
  item: Cd
  /** Prix de vente, dans la monnaie de la collection. */
  price?: number
  soldAt: number
  /** À qui, où (facultatif). */
  to?: string
}

/** Valeur totale d'un univers à la fin d'un mois (la dernière relevée ce mois-là), pour la courbe des Statistiques. */
export interface ValuePoint {
  /** « 2026-12 ». */
  month: string
  media: MediaKind
  /** Valeur totale (dans la monnaie indiquée). */
  value: number
  /** Nombre d'objets qui ont une valeur. */
  counted: number
  currency: string
  /** Moment du relevé (le plus récent l'emporte à la fusion de deux sauvegardes). */
  at: number
}

/** Les informations d'un CD avant qu'il soit enregistré dans la collection. */
export type CdDraft = Omit<Cd, 'id' | 'createdAt' | 'updatedAt' | 'location'>

/** Les éléments qui composent l'indice de confiance (voir services/identify.ts). */
export interface ConfidenceFactors {
  /** Base qui a reconnu le code-barres. */
  source: 'musicbrainz' | 'discogs'
  /** Nombre d'albums différents qui portent ce code-barres. */
  albumsForBarcode: number
  /** Avis de Discogs sur cette proposition. */
  discogs: 'confirme' | 'contredit' | 'absent' | 'non_configure' | 'indisponible' | 'source'
  hasGenre: boolean
}

/** Une proposition d'identification (il peut y en avoir plusieurs pour un même code-barres). */
export interface Candidate {
  /** Identifiant unique de la proposition, ex. « mb:<id> » ou « dg:<id> ». */
  key: string
  draft: CdDraft
  /** Vrai une fois les détails complémentaires récupérés (année d'origine, genres…). */
  enriched: boolean
  /** Absent pour les résultats d'une recherche texte (c'est toi qui choisis). */
  factors?: ConfidenceFactors
}

/** Ces résultats contiennent-ils déjà l'objet lu sur la photo ? Sinon, la recherche continue plus loin. */
export type Sure = (found: Candidate[]) => boolean

/** État d'un code-barres dans la file d'attente du scan en rafale. */
export type ScanState =
  | 'en_attente' // pas encore cherché (ex. hors connexion)
  | 'recherche' // recherche en cours
  | 'trouve' // une proposition fiable est prête
  | 'a_choisir' // plusieurs albums possibles : à toi de choisir
  | 'introuvable' // aucune base ne connaît ce code-barres
  | 'erreur' // problème réseau ou service indisponible

export interface ScanItem {
  id: string
  barcode: string
  /** Univers dans lequel le code a été scanné (absent = CD). Un ISBN va toujours dans « Livres & BD ». */
  media?: MediaKind
  /** Jeux : console choisie sur l'écran Scanner au moment du scan (sert si la notice ne l'indique pas). */
  platform?: Platform
  scannedAt: number
  state: ScanState
  candidates: Candidate[]
  /** La proposition retenue (choisie automatiquement ou par toi). */
  chosenKey?: string
  /** Vrai si tu as choisi toi-même parmi plusieurs propositions. */
  chosenByUser: boolean
  /** CD déjà présents dans la collection avec le même code-barres. */
  duplicateOfIds: string[]
  /** Faut-il l'ajouter à la collection lors de la validation ? */
  include: boolean
  /** Jeux de société : GameUPC n'est pas sûr de ce code, ton choix lui sera renvoyé. */
  upcOpen?: boolean
  /** Résultat choisi par toi après une recherche par titre (et non lu sur une photo). */
  pickedByHand?: boolean
  error?: string
  attempts: number
  /** Films et jeux au code inconnu de la BnF : nom du produit trouvé ailleurs (Open Products Facts), pour la recherche par titre. */
  hint?: string
  /**
   * Scanné pendant le rangement sur place : sa place sur l'étagère, gardée pour lui. Il y est posé quand
   * tu le valides, sur l'écran de l'étagère ou dans le Scanner.
   */
  placeAt?: { furnitureId: string; slotId: string; position: number }
}

/** Informations sur un artiste récupérées sur MusicBrainz (mises en cache). */
export interface ArtistInfo {
  /** Identifiant MusicBrainz de l'artiste. */
  mbArtistId: string
  name: string
  /** Pays (code ISO, ex. « FR »). */
  country?: string
  genres: string[]
  tags: string[]
  fetchedAt: number
}

/** Une ligne de réglage (clé → valeur). */
export interface SettingRow {
  key: string
  value: unknown
}
