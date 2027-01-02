import { reactive, watch } from 'vue'
import { lang, type Lang } from '../i18n/lang'
import { db } from '../db/database'
import {
  defaultBookRules,
  defaultGameRules,
  defaultRules,
  defaultVideoRules,
  defaultBoardRules,
  migrateRules,
  withNewPlatforms,
  type ClassificationRules,
} from '../classification/themes'
import type { VisionSpend } from '../lib/visionCost'
import { DEFAULT_THICKNESS, type ThicknessTable } from '../lib/formats'
import type { MediaKind } from '../lib/media'
import type { Platform, SoldItem, ValuePoint } from '../db/types'
import type { JellyfinAccount } from './jellyfin'
import type { SeenState } from './jellyfinSeen'
import type { Launched } from './nowPlaying'
import type { Wish } from './wishlist'
import type { GapsOnline } from '../lib/gapsOnline'
import type { ReleasesState } from '../lib/releases'
import { defaultLanguage, defaultRegion, deviceTimeZone, type Country, type Currency } from '../lib/region'
import { MY_PLATFORMS, PLATFORMS, PLATFORMS_VERSION } from '../lib/platforms'
import { DEFAULT_LAYOUT_OPTIONS, defaultFurniture, furnitureAtV2, type Furniture, type LayoutOptions } from '../layout/furniture'

// Les réglages de l'appli, gardés dans la base locale.
// Le jeton Discogs est saisi dans l'écran Réglages : il n'est JAMAIS écrit dans le code,
// et il n'est pas inclus dans les sauvegardes (exports).

export type Appearance = 'auto' | 'clair' | 'sombre'
type CollectionView = 'liste' | 'pochettes'

export type ScanSound = 'bip' | 'mwa' | 'aucun'

export interface Settings {
  /** Dernier univers ouvert (rouvert au démarrage) ; vide = jamais choisi, on montre l'accueil. */
  lastMedia: MediaKind | ''
  discogsToken: string
  /** Clé personnelle TMDB (films) : comme le jeton Discogs, jamais dans le code ni dans les sauvegardes. */
  tmdbKey: string
  /** Clé personnelle RAWG (jeux vidéo) : jamais dans le code ni dans les sauvegardes. */
  rawgKey: string
  /** Clé OMDb (notes Metacritic, IMDb, Rotten Tomatoes des films) : reste sur l'appareil. */
  omdbKey: string
  /** Clé Steam (lecture de mes jeux, applis seulement) et profil Steam : propres à l'appareil, jamais sauvegardés. */
  steamKey: string
  steamId: string
  /** Clé API Anthropic (reconnaissance des jeux sur photo) : reste sur l'appareil. */
  anthropicKey: string
  /** Dépense estimée des lectures de photos sur cet appareil (pas dans les sauvegardes). */
  visionSpend: VisionSpend
  /** Clé Google Books (livres anglais et américains) : facultative, reste sur l'appareil. */
  googleBooksKey: string
  /** Langue de l'appli (français par défaut ; l'anglais se choisit dans les Réglages). */
  language: Lang
  /** Apparence : suit le téléphone (auto), ou toujours claire / sombre. Propre à l'appareil (pas dans les sauvegardes). */
  appearance: Appearance
  /** Collection : liste compacte ou grandes pochettes. */
  collectionView: CollectionView
  /** Pays de la collection : ordre des sources et sites de vente (toutes les sources restent interrogées). */
  country: Country
  /** Monnaie des montants saisis et des prix Discogs. */
  currency: Currency
  thickness: ThicknessTable
  /** Mode rafale : la caméra reste allumée et les scans s'enchaînent. */
  burstMode: boolean
  /** Son à chaque code lu : bip, voix de Mwa (la mascotte), ou rien. */
  scanSound: ScanSound
  /** Vibration à chaque code lu (les iPhone ne savent pas vibrer depuis une page web). */
  scanVibration: boolean
  /** Fiche « Où le ranger » : nombre de CD affichés avant et après dans la liste théorique. */
  whereWindow: number
  /** Règles de classement (thèmes, artistes forcés…). */
  classification: ClassificationRules
  /** Date du dernier classement appliqué (0 = jamais). */
  classificationAppliedAt: number
  /** Règles de classement des livres / BD (v2). */
  bookClassification: ClassificationRules
  bookClassificationAppliedAt: number
  /** Règles de classement des films (v2). */
  videoClassification: ClassificationRules
  videoClassificationAppliedAt: number
  /** Règles de classement des jeux vidéo (v2) : une console par thème. */
  gameClassification: ClassificationRules
  gameClassificationAppliedAt: number
  /** Règles de classement des jeux de société (13/12/2026) : par type de jeu. */
  boardClassification: ClassificationRules
  boardClassificationAppliedAt: number
  /** Console choisie sur l'écran Scanner (jeux dont la notice n'indique pas la console). */
  scanPlatform: Platform | ''
  /** Qui lit les photos : le téléphone (ML Kit, appli Android), Claude (clé), ou '' = au mieux (téléphone s'il sait lire). Propre à l'appareil. */
  photoReader: '' | 'telephone' | 'claude'
  /** Photos à lire en 2160p au lieu de 1080p (jamais en lecture offerte). Propre à l'appareil. */
  photo2160: boolean
  /** Tes consoles, dans l'ordre de rangement (écran « Mes consoles »). */
  myPlatforms: Platform[]
  /** Dernière sauvegarde exportée depuis cet appareil (0 = jamais). Propre à l'appareil. */
  lastBackupAt: number
  /** Sauvegarde auto (2.0, lot B, appli Android) : fichier choisi une fois (Drive…), réécrit tout seul. Propre à l'appareil. */
  autoBackupOn: boolean
  autoBackupUri: string
  autoBackupName: string
  autoBackupProvider: string
  /** Dernière écriture réussie dans le fichier choisi (0 = jamais). */
  autoBackupAt: number
  /** Dernière erreur d'écriture ('' = aucune) : 'permission', 'missing' ou autre. */
  autoBackupError: string
  /** Empreinte de la dernière collection sauvegardée (rien n'est réécrit si elle n'a pas changé). */
  autoBackupHash: string
  /** Dernière copie écrite dans l'appli pour la sauvegarde Google du téléphone (0 = jamais). */
  localBackupAt: number
  localBackupHash: string
  /** Nombre d'objets dans la dernière sauvegarde auto (0 = pas encore noté). Propre à l'appareil. */
  backupCount: number
  /** Sauvegarde auto en attente d'un accord : elle garde ce nombre d'objets, la collection en a bien moins (0 = rien en attente). */
  backupHeld: number
  /** Appli Android native (2.0) : écran « Récupère ta collection » passé (collection transférée, ou départ à vide). */
  nativeWelcomeDone: boolean
  /** « Partager ma collection » : prénom affiché chez le proche, et identifiant de l'envoyeur (créé au premier envoi). */
  shareName: string
  shareId: string
  /** Rappel de sauvegarde : mis en place le… (0 = pas encore). */
  backupWatchSince: number
  /** Rappel de sauvegarde : « Plus tard » jusqu'au… */
  backupSnoozedUntil: number
  /** Prêts (2.1, lot G) : bandeau de rappel sur l'accueil après ce nombre de semaines (0 = jamais). */
  loanRemindWeeks: number
  /** Prêts : bandeau fermé (✕) jusqu'au… */
  loanSnoozedUntil: number
  /** Liste d'envies (mode Brocante). */
  wishlist: Wish[]
  /** Objets vendus (sortis de la collection), du plus récent au plus ancien. */
  soldItems: SoldItem[]
  /**
   * Objets supprimés (identifiant + date) : la suppression est transmise aux autres téléphones du foyer
   * par la synchro (sinon l'objet reviendrait au prochain échange).
   */
  deletedItems: { id: string; at: number }[]
  /** Synchro du foyer : dernier envoi et dernière réception (0 = jamais). Propres à cet appareil, pas sauvegardés. */
  householdSentAt: number
  householdReceivedAt: number
  /** Ancienne carte « Bienvenue » fermée (1) : pas de « Premiers pas » non plus. N'est plus écrit depuis le 31/12/2026. */
  welcomeDone: number
  /** Carte « Premiers pas » de l'accueil (FIRST_STEPS) : 0 = à décider au démarrage, 1 = à montrer, 2 = fermée ou finie. */
  firstSteps: number
  /** Un objet a déjà été vérifié en Brocante (1). */
  brocanteTried: number
  /** Valeur de la collection mois par mois, par univers. */
  valueHistory: ValuePoint[]
  /** Manques : nombre total de tomes / saisons / films indiqué pour une série (clé : « livre:asterix »). */
  seriesTotals: Record<string, number>
  /** Mes manques, recherche en ligne (lot F, 19/12/2026) : totaux suggérés, séries de jeux et discographies trouvées. */
  gapsOnline: GapsOnline
  /** Mes manques : titres trouvés en ligne que tu as écartés (✕ « ne m'intéresse pas »). */
  gapsIgnored: string[]
  /** « Écouter / Regarder / Lire » : mes services en ligne, tous univers confondus. Propre à l'appareil (pas dans les sauvegardes). */
  streamServices: string[]
  /** Serveur Jellyfin de la maison, avec son jeton : comme une clé, reste sur l'appareil (ni sauvegarde, ni foyer). */
  jellyfin: JellyfinAccount | null
  /** « Vu » repris de Jellyfin : ce qui a déjà été traité. Propre à l'appareil : un seul téléphone du foyer les reprend. */
  jellyfinSeen: SeenState | null
  /** Dernière lecture lancée chez soi, tant qu'elle dure (mini lecteur de l'accueil). Propre à l'appareil. */
  launched: Launched | null
  /** Nouveautés de tes séries (20/12/2026) : dernières vérifications et nouveautés trouvées. Propres à l'appareil. */
  releases: ReleasesState
  /** Nouveautés écartées (« r:<id> ») et séries que tu ne suis plus (« s:<clé> »). Gardées dans la sauvegarde. */
  releasesIgnored: string[]
  /** « Mes consoles » réglé : 0 = à demander à la première ouverture de l'univers Jeux vidéo. */
  platformsSetupDone: number
  /** Les meubles, dans l'ordre de remplissage (le premier est rempli en premier). */
  furniture: Furniture[]
  /** Options de répartition des CD (marge de croissance…). */
  layout: LayoutOptions
  /** Options de répartition des autres univers (v2, étape E) : indépendantes de celles des CD. */
  bookLayout: LayoutOptions
  videoLayout: LayoutOptions
  gameLayout: LayoutOptions
  boardLayout: LayoutOptions
  /** Date de la dernière répartition des CD appliquée (0 = jamais). */
  layoutAppliedAt: number
  /** Dates des dernières répartitions des autres univers (v2, étape E). */
  bookLayoutAppliedAt: number
  videoLayoutAppliedAt: number
  gameLayoutAppliedAt: number
  boardLayoutAppliedAt: number
  /** Meubles des livres, films et jeux ajoutés (v2, étape E) : 0 = pas encore fait sur cet appareil. */
  furnitureV2: number
  /** Version de la liste des consoles déjà intégrée aux thèmes des jeux (2 = 60 consoles, le 16/11/2026). */
  platformsVersion: number
}

const DEFAULTS: Settings = {
  lastMedia: '',
  discogsToken: '',
  tmdbKey: '',
  rawgKey: '',
  omdbKey: '',
  steamKey: '',
  steamId: '',
  anthropicKey: '',
  visionSpend: { usd: 0, photos: 0, since: 0 },
  googleBooksKey: '',
  // Langue du téléphone si l'appli la propose (français ou anglais), sinon anglais.
  language: defaultLanguage(typeof navigator === 'undefined' ? [] : (navigator.languages ?? [navigator.language])),
  appearance: 'auto',
  collectionView: 'liste',
  // Pays et monnaie : d'après le fuseau horaire du téléphone, sinon sa langue (tant que tu n'en as pas choisi).
  ...defaultRegion(typeof navigator === 'undefined' ? [] : (navigator.languages ?? [navigator.language]), deviceTimeZone()),
  thickness: { ...DEFAULT_THICKNESS },
  burstMode: true,
  scanSound: 'bip',
  scanVibration: true,
  whereWindow: 2,
  classification: defaultRules(),
  classificationAppliedAt: 0,
  bookClassification: defaultBookRules(),
  bookClassificationAppliedAt: 0,
  videoClassification: defaultVideoRules(),
  videoClassificationAppliedAt: 0,
  gameClassification: defaultGameRules(),
  gameClassificationAppliedAt: 0,
  boardClassification: defaultBoardRules(),
  boardClassificationAppliedAt: 0,
  scanPlatform: '',
  photoReader: '',
  photo2160: false,
  myPlatforms: [],
  lastBackupAt: 0,
  autoBackupOn: false,
  autoBackupUri: '',
  autoBackupName: '',
  autoBackupProvider: '',
  autoBackupAt: 0,
  autoBackupError: '',
  autoBackupHash: '',
  localBackupAt: 0,
  localBackupHash: '',
  backupCount: 0,
  backupHeld: 0,
  nativeWelcomeDone: false,
  shareName: '',
  shareId: '',
  backupWatchSince: 0,
  backupSnoozedUntil: 0,
  loanRemindWeeks: 6,
  loanSnoozedUntil: 0,
  wishlist: [],
  soldItems: [],
  deletedItems: [],
  householdSentAt: 0,
  householdReceivedAt: 0,
  welcomeDone: 0,
  firstSteps: 0,
  brocanteTried: 0,
  valueHistory: [],
  seriesTotals: {},
  gapsOnline: { at: 0, totals: {}, lists: [] },
  gapsIgnored: [],
  streamServices: [],
  jellyfin: null,
  jellyfinSeen: null,
  launched: null,
  releases: { checked: {}, found: [] },
  releasesIgnored: [],
  platformsSetupDone: 0,
  furniture: defaultFurniture(),
  layout: { ...DEFAULT_LAYOUT_OPTIONS },
  bookLayout: { ...DEFAULT_LAYOUT_OPTIONS },
  videoLayout: { ...DEFAULT_LAYOUT_OPTIONS },
  gameLayout: { ...DEFAULT_LAYOUT_OPTIONS },
  boardLayout: { ...DEFAULT_LAYOUT_OPTIONS },
  layoutAppliedAt: 0,
  bookLayoutAppliedAt: 0,
  videoLayoutAppliedAt: 0,
  gameLayoutAppliedAt: 0,
  boardLayoutAppliedAt: 0,
  furnitureV2: 0,
  platformsVersion: 0,
}

/** Les réglages en mémoire ; l'interface se met à jour toute seule quand ils changent. */
export const settings = reactive<Settings>(structuredClone(DEFAULTS))

// La langue et le pays alimentent les traductions et le format des dates.
watch(
  () => [settings.language, settings.country] as const,
  ([l, c]) => {
    lang.current = l
    lang.country = c
    if (typeof document !== 'undefined') document.documentElement.lang = l
  },
  { immediate: true },
)

let loaded: Promise<void> | null = null

/** Charge les réglages depuis la base (une seule fois). */
export function loadSettings(): Promise<void> {
  loaded ??= (async () => {
    const rows = await db.settings.toArray()
    const storedKeys = new Set(rows.map((r) => r.key))
    for (const row of rows) {
      if (row.key in DEFAULTS) (settings as Record<string, unknown>)[row.key] = row.value
    }
    // 29/12/2026 : « Bip et vibration » devient deux réglages ; qui avait tout coupé garde le silence.
    if (!storedKeys.has('scanSound') && rows.some((r) => r.key === 'feedback' && r.value === false)) {
      await saveSetting('scanSound', 'aucun')
      await saveSetting('scanVibration', false)
    }
    // Si un nouveau format a été ajouté depuis, on complète avec la valeur par défaut.
    settings.thickness = { ...DEFAULT_THICKNESS, ...settings.thickness }
    // v1.2 : boîtier double épais mesuré à 22 mm (au lieu des 24 mm estimés).
    if (settings.thickness.double === 24) await saveSetting('thickness', { ...settings.thickness, double: 22 })
    // v1.2 : règles de classement mises à jour (BO & jeux vidéo, musique française, Folk avec le Monde).
    const migrated = migrateRules(settings.classification)
    if (migrated) {
      // Thème choisi sur la fiche d'un CD : il suit le thème fusionné (Folk / Country → Musiques du monde).
      if (!migrated.themes.some((t) => t.id === 'folk') && migrated.themes.some((t) => t.id === 'monde')) {
        await db.cds.filter((c) => c.themeOverride === 'folk').modify({ themeOverride: 'monde' })
      }
      await saveSetting('classification', migrated)
    }
    // Consoles : sur un appareil qui a déjà des jeux (ou un classement des jeux), on garde les consoles
    // de ses thèmes, dans leur ordre ; sinon, l'écran « Mes consoles » s'ouvrira au premier passage.
    if (!settings.platformsSetupDone) {
      const hasGames = settings.gameClassificationAppliedAt || (await db.cds.filter((c) => c.media === 'jeu').count())
      if (hasGames) {
        const ids = new Set<string>(PLATFORMS.map((p) => p.id))
        await saveSetting(
          'myPlatforms',
          settings.gameClassification.themes.map((t) => t.id).filter((id): id is Platform => ids.has(id)),
        )
        await saveSetting('platformsSetupDone', 1)
      }
    }
    // v2, étape E : meubles des livres, des films (Billy niveau 1) et des jeux, ajoutés une seule fois.
    // Profil neuf : aucun meuble (l'écran Rangement propose d'en décrire un).
    if (!settings.furnitureV2) {
      const hasItems = (await db.cds.count()) > 0
      await saveSetting('furniture', furnitureAtV2(settings.furniture, storedKeys.has('furniture'), hasItems))
      await saveSetting('furnitureV2', 1)
    }
    // « Premiers pas » : pour un nouvel utilisateur seulement, pas pour qui a déjà une collection.
    if (!settings.firstSteps) {
      const known = settings.welcomeDone || (await db.cds.count()) > 0
      await saveSetting('firstSteps', known ? 2 : 1)
    }
    // Consoles ajoutées à l'appli (Saturn, Neo Geo, PC Engine…) : leur nom rejoint « Autres consoles »
    // si aucun de tes thèmes ne le cite. Une seule fois (tu peux ensuite retirer un nom à la main).
    if (settings.platformsVersion < PLATFORMS_VERSION) {
      await saveSetting('gameClassification', withNewPlatforms(settings.gameClassification))
      await saveSetting('platformsVersion', PLATFORMS_VERSION)
    }
  })()
  return loaded
}

type RulesKey = 'classification' | 'bookClassification' | 'videoClassification' | 'gameClassification' | 'boardClassification'
type AppliedAtKey = `${RulesKey}AppliedAt`
const RULES_KEYS: Record<MediaKind, RulesKey> = {
  cd: 'classification',
  livre: 'bookClassification',
  video: 'videoClassification',
  jeu: 'gameClassification',
  societe: 'boardClassification',
}

/** Les règles de classement d'un univers. */
export function rulesFor(media: MediaKind): ClassificationRules {
  return settings[RULES_KEYS[media]]
}

/** Le réglage qui garde les règles de classement d'un univers. */
export function rulesKey(media: MediaKind): RulesKey {
  return RULES_KEYS[media]
}

/** Le réglage qui garde la date du dernier classement appliqué dans un univers. */
export function appliedAtKey(media: MediaKind): AppliedAtKey {
  return `${RULES_KEYS[media]}AppliedAt`
}

/** Date du dernier classement appliqué dans un univers (0 = jamais). */
export function appliedAtFor(media: MediaKind): number {
  return settings[appliedAtKey(media)]
}

type LayoutKey = 'layoutAppliedAt' | 'bookLayoutAppliedAt' | 'videoLayoutAppliedAt' | 'gameLayoutAppliedAt' | 'boardLayoutAppliedAt'
const LAYOUT_KEYS: Record<MediaKind, LayoutKey> = {
  cd: 'layoutAppliedAt',
  livre: 'bookLayoutAppliedAt',
  video: 'videoLayoutAppliedAt',
  jeu: 'gameLayoutAppliedAt',
  societe: 'boardLayoutAppliedAt',
}

/** Le réglage qui garde la date du dernier rangement appliqué dans un univers. */
export function layoutKey(media: MediaKind): LayoutKey {
  return LAYOUT_KEYS[media]
}

type LayoutOptionsKey = 'layout' | 'bookLayout' | 'videoLayout' | 'gameLayout' | 'boardLayout'
const LAYOUT_OPTIONS_KEYS: Record<MediaKind, LayoutOptionsKey> = {
  cd: 'layout',
  livre: 'bookLayout',
  video: 'videoLayout',
  jeu: 'gameLayout',
  societe: 'boardLayout',
}

/** Le réglage qui garde les options de répartition d'un univers (marge, nouvelle rangée par thème). */
export function layoutOptionsKey(media: MediaKind): LayoutOptionsKey {
  return LAYOUT_OPTIONS_KEYS[media]
}

/** Options de répartition d'un univers : changer celles des jeux ne touche jamais au plan des CD. */
export function layoutOptionsFor(media: MediaKind): LayoutOptions {
  return settings[LAYOUT_OPTIONS_KEYS[media]]
}

/** Date du dernier rangement appliqué dans un univers (0 = jamais). */
export function layoutAppliedAtFor(media: MediaKind): number {
  return settings[LAYOUT_KEYS[media]]
}

/** Tes consoles (celles de l'écran « Mes consoles » ; avant ce choix, la liste de départ ; aucune après « Plus tard »). */
export function myPlatforms(): Platform[] {
  return settings.myPlatforms.length || settings.platformsSetupDone ? settings.myPlatforms : MY_PLATFORMS
}

/** L'univers en cours (CD par défaut). */
export function currentMedia(): MediaKind {
  return settings.lastMedia || 'cd'
}

/** Modifie et enregistre un réglage. */
export async function saveSetting<K extends keyof Settings>(key: K, value: Settings[K]): Promise<void> {
  const before = settings[key]
  settings[key] = value
  try {
    // La copie JSON retire la « réactivité » de Vue, que la base ne sait pas stocker.
    await db.settings.put({ key, value: JSON.parse(JSON.stringify(value)) })
  } catch (e) {
    // Pas enregistré (stockage plein…) : l'écran ne doit pas montrer le contraire.
    settings[key] = before
    throw e
  }
  otherWindows?.postMessage(key)
}

// --- Plusieurs fenêtres ouvertes (deux onglets, ou le site et l'appli installée) ---
// Les listes (ventes, envies, suppressions…) sont enregistrées en entier : une fenêtre restée sur une ancienne copie
// effacerait ce que l'autre vient d'y ajouter. Chaque fenêtre relit donc un réglage dès qu'une autre l'a changé.
let otherWindows: BroadcastChannel | undefined

/** Propre à chaque fenêtre : l'une peut montrer les livres pendant que l'autre montre les disques. */
const PER_WINDOW: (keyof Settings)[] = ['lastMedia']

/** Relit un réglage changé par une autre fenêtre. */
export async function reloadSetting(key: string): Promise<void> {
  if (!(key in DEFAULTS) || PER_WINDOW.includes(key as keyof Settings)) return
  const row = await db.settings.get(key)
  if (row) (settings as Record<string, unknown>)[key] = row.value
}

/** À appeler une fois les réglages chargés (seulement dans l'appli, pas dans les tests). */
export function followOtherWindows(): void {
  if (otherWindows || typeof BroadcastChannel === 'undefined') return
  otherWindows = new BroadcastChannel('mediamwa-reglages')
  otherWindows.onmessage = (e: MessageEvent<string>) => void reloadSetting(e.data)
}
