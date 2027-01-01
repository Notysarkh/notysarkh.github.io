import type { MusicFormat, Platform, VideoFormat } from '../db/types'
import type { MediaKind } from '../lib/media'
import { MUSIC_FORMAT_LABELS } from '../lib/musicFormats'
import { PLATFORMS, platformFromText } from '../lib/platforms'
import { VIDEO_FORMAT_LABELS } from '../lib/videoFormats'
import { parseBoardInfo, type BoardInfo } from '../lib/boardGames'
import { parseEdition } from '../lib/oldBooks'
import { addVisionCost, visionCostUsd, type VisionUsage } from '../lib/visionCost'
import { saveSetting, settings } from './settings'
import { demoReady, ensureKeyConsent, readPageWithDemo, readWithDemo } from './demo'
import { recoverIfUpdated } from './updates'
import { recordPhotoRead } from './perf'
import { rawLabels, t } from '../i18n'

// Reconnaissance par photo, par Claude (modèle Claude Haiku 5.5, choisi le 17/11/2026), dans les 5 univers :
// jeux vidéo, livres / BD, musique (CD, vinyles, cassettes…), films (DVD, Blu-ray, VHS…) et jeux de société.
//
// - Une photo de couverture / jaquette (un objet) ou d'une rangée vue par la tranche (20 à 30 d'un coup) :
//   Claude lit les titres (et l'auteur, l'artiste, la console ou le support) ; l'appli cherche ensuite chaque
//   objet dans les bases habituelles de l'univers.
// - Il faut une clé API Anthropic personnelle (payante, moins de 1 centime pour 10 photos), saisie dans
//   les Réglages : elle reste sur l'appareil (jamais dans le code, jamais dans les sauvegardes).
// - La photo est envoyée à Anthropic pour être lue ; rien n'est envoyé sans que tu prennes une photo.
// - Le SDK n'est chargé qu'au premier usage (il ne ralentit pas l'ouverture de l'appli).

export const VISION_MODEL = 'claude-haiku-5-5'

export function hasAnthropicKey(): boolean {
  return !!settings.anthropicKey.trim()
}

/** Claude peut lire ici : avec la clé de l'utilisateur, ou avec une lecture offerte (mode démo). */
export function canReadWithClaude(): boolean {
  return hasAnthropicKey() || demoReady()
}

/** Un objet lu sur la photo. */
export interface SeenItem {
  /** Titre tel qu'écrit (jeu, livre, album, film), sans mention d'édition. */
  title: string
  /** Auteur (livre), artiste (musique) ou réalisateur (film), s'il est lisible. */
  creator?: string
  /** Jeux : la console. */
  platform?: Platform
  /** Lecture sans clé : autres lectures à chercher si celle-ci ne trouve rien d'identique (™ lu comme une lettre, XI/XII…). */
  retries?: string[]
  /** Films et musique : le support reconnu (Blu-ray, DVD, vinyle…). */
  support?: VideoFormat | MusicFormat
  /** Jeux de société : joueurs, durée, âge, jeu de base d'une extension (lus sur la boîte). */
  board?: BoardInfo
  /** Livres : année et éditeur imprimés, pour retrouver la bonne édition d'un livre ancien. */
  year?: number
  publisher?: string
  /** Livres : numéro de tome ; séries TV : numéro de saison. */
  volume?: number
  /** Lecture sûre, probable ou incertaine (tranche abîmée, logo seulement…). */
  confidence: 'haute' | 'moyenne' | 'basse'
}

const KNOWN = PLATFORMS.filter((p) => p.id !== 'autre')
const CONSOLES = KNOWN.map((p) => `${p.id} = ${p.label}`).join(', ')
const list = (labels: Record<string, string>) =>
  Object.entries(labels)
    .map(([k, v]) => `${k} = ${v}`)
    .join(', ')

const COMMON = `Liste les objets dans l'ordre de la photo (de gauche à droite, puis de haut en bas). N'invente rien : si un titre est illisible, ne le mets pas. Ignore ce qui n'appartient pas à la catégorie demandée. Si rien n'est visible, renvoie une liste vide.
- confidence : « haute » si le titre est lisible en entier, « moyenne » si tu le déduis d'un texte partiel ou d'un logo connu, « basse » sinon.
- Pour un champ inconnu ou illisible, mets une chaîne vide.`

/** Consignes de lecture, propres à chaque univers. */
const PROMPTS: Record<MediaKind, { system: string; question: string; what: string }> = {
  jeu: {
    what: 'jeux',
    question: 'Quels jeux vidéo vois-tu sur cette photo ?',
    system: `Tu identifies des jeux vidéo physiques sur une photo prise par un collectionneur (jaquette de face, ou rangée de boîtes vues par la tranche).
Pour chaque jeu visible, donne :
- title : le titre du jeu tel qu'il est écrit sur la boîte (langue d'origine de la boîte), sans la console, sans les mentions d'édition ou de gamme (Platinum, Essentials, Player's Choice, Greatest Hits, Nintendo Selects, Classics, Best Of…), sans le nom de l'éditeur sauf s'il fait partie du titre ;
- creator : chaîne vide ;
- format : l'identifiant de la console parmi cette liste : ${CONSOLES} ; « inconnue » si rien ne permet de la reconnaître (bandeau de couleur, logo, forme et taille de la boîte, typographie de la tranche) ;
- volume : chaîne vide.
${COMMON}`,
  },
  societe: {
    what: 'jeux',
    question: 'Quels jeux de société vois-tu sur cette photo ?',
    system: `Tu identifies des jeux de société sur une photo prise par un collectionneur (boîte vue de dessus, ou pile de boîtes vues par la tranche).
Pour chaque jeu visible, donne :
- title : le titre du jeu tel qu'il est écrit sur la boîte (pour une extension : le titre de l'extension seul, sans le nom du jeu de base) ;
- creator : l'éditeur (Asmodee, Iello, Repos Production, Days of Wonder…) s'il est visible, sinon chaîne vide ;
- format : les informations imprimées sur la boîte, séparées par « ; », au format « joueurs=2-4 ; duree=45 ; age=10 ; extension=Nom du jeu de base » (n'écris que celles que tu lis ; durée en minutes ; « extension » seulement si la boîte dit que c'est une extension) ;
- volume : chaîne vide.
${COMMON}`,
  },
  livre: {
    what: 'livres',
    question: 'Quels livres, BD ou mangas vois-tu sur cette photo ?',
    system: `Tu identifies des livres, bandes dessinées, mangas et comics sur une photo prise par un collectionneur (couverture de face, page de titre d'un livre ancien, ou rangée de livres vus par le dos / la tranche).
Pour chaque livre visible, donne :
- title : le titre tel qu'il est écrit (pour une BD ou un manga d'une série : le nom de la série, suivi du titre de l'album s'il y en a un) ;
- creator : l'auteur (ou le scénariste) tel qu'il est écrit, s'il est visible ;
- format : l'année d'édition et l'éditeur (ou le libraire) imprimés, séparés par « ; », au format « annee=1769 ; editeur=Durand » (n'écris que ce que tu lis ; année en chiffres : « M. DCC. LXIX. » donne 1769 ; pas une année qui fait partie du titre), sinon chaîne vide ;
- volume : le numéro du tome s'il est visible (chiffres seulement, « Tome second » donne 2), sinon chaîne vide.
Livre ancien : une page de titre décrit un seul livre. Écris le titre principal seul, avec les lettres d'aujourd'hui : « ſ » (s long, qui ressemble à un f) devient « s », « V » mis pour « U » devient « U » (« BIBLIORVM » donne « Bibliorum »).
Ignore les éditeurs et les collections (Folio, Livre de Poche, Pocket…) : ce ne sont pas des titres.
${COMMON}`,
  },
  cd: {
    what: 'disques',
    question: 'Quels disques (CD, vinyles, cassettes…) vois-tu sur cette photo ?',
    system: `Tu identifies des disques de musique sur une photo prise par un collectionneur (pochette de face, ou rangée de boîtiers / pochettes vus par la tranche) : CD, vinyles, cassettes, MiniDisc…
Pour chaque disque visible, donne :
- title : le titre de l'album tel qu'il est écrit (sans « Remastered », « Deluxe Edition »…) ;
- creator : l'artiste ou le groupe tel qu'il est écrit ; « Compilation » pour une compilation de plusieurs artistes ;
- format : le support parmi cette liste : ${list(MUSIC_FORMAT_LABELS)} ; « inconnue » si tu ne peux pas le dire (taille et forme du boîtier, logo « Compact Disc », pochette carrée de 31 cm…) ;
- volume : chaîne vide.
${COMMON}`,
  },
  video: {
    what: 'films',
    question: 'Quels films ou séries vois-tu sur cette photo ?',
    system: `Tu identifies des films et des séries sur une photo prise par un collectionneur (jaquette de face, ou rangée de boîtiers vus par la tranche) : DVD, Blu-ray, VHS, LaserDisc…
Pour chaque boîtier visible, donne :
- title : le titre tel qu'il est écrit (titre français s'il est en français), sans « Édition collector », « Steelbook »… ;
- creator : le réalisateur s'il est écrit, sinon chaîne vide ;
- format : le support parmi cette liste : ${list(VIDEO_FORMAT_LABELS)} ; « inconnue » si tu ne peux pas le dire (bandeau bleu « Blu-ray », noir « 4K Ultra HD », boîtier DVD plus haut, cassette…) ;
- volume : pour une saison de série, son numéro (chiffres seulement), sinon chaîne vide.
${COMMON}`,
  },
}

// --- Page d'une liste (PDF scanné) : Claude recopie les lignes, l'écran d'import les reprend comme un tableur. ---

/** Colonnes demandées à Claude pour une page de liste, dans l'ordre. */
export const PAGE_FIELDS = ['title', 'creator', 'support', 'year', 'barcode', 'condition', 'paid', 'value', 'date', 'notes'] as const
export type PageRow = Record<(typeof PAGE_FIELDS)[number], string>

const PAGE_WORDS: Record<MediaKind, { creator: string; support: string }> = {
  jeu: { creator: 'l’éditeur', support: 'la console' },
  societe: { creator: 'l’éditeur', support: 'chaîne vide' },
  livre: { creator: 'l’auteur', support: 'chaîne vide' },
  cd: { creator: 'l’artiste ou le groupe', support: 'le format (CD, vinyle, 2xLP…)' },
  video: { creator: 'le réalisateur', support: 'le support (DVD, Blu-ray…)' },
}

function pagePrompt(media: MediaKind): { system: string; question: string } {
  const what = PROMPTS[media].what
  const { creator, support } = PAGE_WORDS[media]
  return {
    question: `Recopie la liste de ${what} de cette page.`,
    system: `Tu recopies une liste de ${what} tenue par un collectionneur, à partir de l'image d'une page (tableau, liste à puces, inventaire scanné ou photographié).
Une ligne par objet, dans l'ordre de la page (colonne de gauche, puis colonne de droite). Pour chaque ligne, donne :
- title : le titre ;
- creator : ${creator} ;
- support : ${support} ;
- year : l'année de sortie ou d'édition ;
- barcode : le code-barres, l'EAN ou l'ISBN ;
- condition : l'état ;
- paid : le prix payé ou d'achat ;
- value : tout autre prix (valeur, cote, prix sans précision) ;
- date : la date d'achat, telle qu'elle est écrite ;
- notes : les autres remarques de la ligne.
Recopie ce qui est écrit, sans corriger ni compléter : une chaîne vide pour ce qui manque ou ne se lit pas. Un titre sur deux lignes est un seul objet.
Un intertitre (console, artiste, genre…) vaut pour les lignes en dessous : mets-le dans le champ qui lui correspond.
Ignore le titre de la page, les noms de colonnes, les totaux et les numéros de page. Sans liste sur la page, renvoie une liste vide.`,
  }
}

/** Forme de la réponse imposée à Claude pour une page de liste. */
const PAGE_SCHEMA = {
  type: 'object',
  properties: {
    rows: {
      type: 'array',
      items: {
        type: 'object',
        properties: Object.fromEntries(PAGE_FIELDS.map((f) => [f, { type: 'string' }])),
        required: [...PAGE_FIELDS],
        additionalProperties: false,
      },
    },
  },
  required: ['rows'],
  additionalProperties: false,
}

/** Ne garde que des lignes bien formées, avec un titre. */
function toPageRows(rows: unknown): PageRow[] {
  if (!Array.isArray(rows)) return []
  return rows
    .filter((r): r is PageRow => !!r && typeof r === 'object' && PAGE_FIELDS.every((f) => typeof (r as PageRow)[f] === 'string'))
    .filter((r) => r.title.trim())
}

/** Une page serrée : une centaine de lignes, environ 100 jetons chacune. */
const PAGE_MAX_TOKENS = 16_000
const PAGE_TOO_LONG = 'Page trop longue pour être lue en une fois.'

/** Lit une page de liste (image) avec la clé, ou avec une lecture offerte. */
export async function readListPage(dataUrl: string, media: MediaKind): Promise<PageRow[]> {
  if (!hasAnthropicKey()) {
    if (!demoReady()) throw new Error(t('Clé Anthropic à saisir pour lire avec Claude.'))
    return toPageRows(await readPageWithDemo(dataUrl, media, t(PAGE_TOO_LONG)))
  }
  if (!(await ensureKeyConsent())) throw new Error(t('Lecture annulée.'))
  const { default: Anthropic } = await import('@anthropic-ai/sdk').catch(() => {
    recoverIfUpdated()
    throw new Error(t(PHOTO_NEEDS_INTERNET))
  })
  // Une page pleine fait une longue réponse : deux minutes au lieu d'une.
  const client = new Anthropic({ apiKey: settings.anthropicKey.trim(), dangerouslyAllowBrowser: true, timeout: 2 * READ_TIMEOUT_MS })
  const { system, question } = pagePrompt(media)
  const started = performance.now()
  const data = dataUrl.split(',', 2)[1]
  const response = await client.messages
    .create({
      model: VISION_MODEL,
      max_tokens: PAGE_MAX_TOKENS,
      output_config: { effort: 'low', format: { type: 'json_schema', schema: PAGE_SCHEMA } },
      system,
      messages: [
        {
          role: 'user',
          content: [
            { type: 'image', source: { type: 'base64', media_type: 'image/jpeg', data } },
            { type: 'text', text: question },
          ],
        },
      ],
    })
    .catch((e: unknown) => {
      throw new Error(t(visionErrorMessage(e)))
    })
  if (response.usage) saveSetting('visionSpend', addVisionCost(settings.visionSpend, response.usage)).catch(() => {})
  let rows: PageRow[] | undefined
  try {
    rows = toPageRows((JSON.parse(response.content.map((b) => (b.type === 'text' ? b.text : '')).join('')) as { rows?: unknown }).rows)
  } catch {
    // réponse coupée, refusée ou illisible : message plus bas
  }
  recordKeyRead(`page ${media}`, data, started, rows?.length ?? 0, response.usage)
  if (response.stop_reason === 'refusal') throw new Error(t('Claude a refusé de lire cette photo.'))
  if (response.stop_reason === 'max_tokens') throw new Error(t(PAGE_TOO_LONG))
  if (!rows) throw new Error(t("La réponse n'a pas pu être lue : réessaie."))
  return rows
}

/** Note une lecture faite avec la clé dans le Diagnostic : durée, objets lus, jetons facturés et coût. */
function recordKeyRead(what: string, data: string, started: number, found: number, usage?: VisionUsage): void {
  recordPhotoRead({
    how: 'clé',
    what,
    found,
    kb: Math.round((data.length * 3) / 4 / 1024),
    totalMs: Math.round(performance.now() - started),
    ...(usage
      ? {
          input: usage.input_tokens + (usage.cache_creation_input_tokens ?? 0) + (usage.cache_read_input_tokens ?? 0),
          output: usage.output_tokens,
          thinking: usage.output_tokens_details?.thinking_tokens,
          usd: visionCostUsd(usage),
        }
      : {}),
  })
}

/** Indice ajouté à la question pour les jeux vidéo : la console choisie à l'écran. */
function hintText(media: MediaKind, hint?: Platform): string {
  return media === 'jeu' && hint
    ? ` Les jeux photographiés sont probablement sur ${PLATFORMS.find((p) => p.id === hint)?.label} (sauf indice contraire).`
    : ''
}

/**
 * Consignes envoyées au relais du mode démo (dossier worker/) : le relais construit lui-même la demande à Claude,
 * à partir de ce fichier figé (worker/src/prompts.json, tenu à jour par vision.test.ts).
 */
export function promptsForRelay(): {
  prompts: Record<MediaKind, { system: string; question: string }>
  platforms: Record<string, string>
  pages: { prompts: Record<MediaKind, { system: string; question: string }>; schema: typeof PAGE_SCHEMA; maxTokens: number }
} {
  const prompts = Object.fromEntries(Object.entries(PROMPTS).map(([m, p]) => [m, { system: p.system, question: p.question }])) as Record<
    MediaKind,
    { system: string; question: string }
  >
  const pages = Object.fromEntries((Object.keys(PROMPTS) as MediaKind[]).map((m) => [m, pagePrompt(m)])) as typeof prompts
  return {
    prompts,
    platforms: Object.fromEntries(KNOWN.map((p) => [p.id, p.label])),
    pages: { prompts: pages, schema: PAGE_SCHEMA, maxTokens: PAGE_MAX_TOKENS },
  }
}

/** Une ligne brute renvoyée par Claude (sortie structurée), directement ou via le relais. */
export interface RawSeen {
  title: string
  creator: string
  format: string
  volume: string
  confidence: 'haute' | 'moyenne' | 'basse'
}

/** Lignes brutes → objets lus (titre nettoyé, console, support, infos de boîte, tome). */
function toSeenItems(raw: RawSeen[], media: MediaKind, hint?: Platform): SeenItem[] {
  return raw
    .filter((g) => g.title.trim())
    .map((g) => {
      const volume = Number.parseInt(g.volume, 10)
      const creator = g.creator.trim()
      return {
        title: g.title.trim(),
        ...(creator ? { creator } : {}),
        ...(media === 'jeu' ? { platform: platformOf(g.format) ?? hint } : {}),
        ...(media === 'video' || media === 'cd' ? { support: supportOf(g.format, media) } : {}),
        ...(media === 'societe' ? { board: parseBoardInfo(g.format) } : {}),
        ...(media === 'livre' ? parseEdition(g.format) : {}),
        ...(Number.isFinite(volume) && volume > 0 ? { volume } : {}),
        confidence: g.confidence,
      }
    })
}

/** La console renvoyée par Claude : un identifiant connu, sinon lu dans le texte (« PS2 », « Game Boy »…). */
export function platformOf(value: string): Platform | undefined {
  const v = value.trim().toLowerCase()
  if (!v || v === 'inconnue') return undefined
  return KNOWN.find((p) => p.id === v)?.id ?? platformFromText(value)
}

/** Le support renvoyé par Claude (identifiant ou libellé), s'il est connu dans cet univers. */
function supportOf(value: string, media: MediaKind): VideoFormat | MusicFormat | undefined {
  const labels: Record<string, string> = media === 'video' ? VIDEO_FORMAT_LABELS : media === 'cd' ? MUSIC_FORMAT_LABELS : {}
  const v = value.trim().toLowerCase()
  if (!v || v === 'inconnue') return undefined
  // Libellé français (celui de la consigne envoyée à Claude) ou de la langue choisie.
  const raw = rawLabels(labels)
  const hit = Object.entries(labels).find(([k, label]) => k === v || label.toLowerCase() === v || raw[k]?.toLowerCase() === v)
  return hit?.[0] as VideoFormat | MusicFormat | undefined
}

const loadReader = () => Promise.all([import('@anthropic-ai/sdk'), import('zod'), import('@anthropic-ai/sdk/helpers/zod')])

/** Pendant le cadrage de la photo : le module de lecture se télécharge déjà (1re lecture plus rapide). */
export function preloadVision(): void {
  loadReader().catch(() => {})
}

/** Sans réponse au bout d'une minute, nouvel essai (par défaut, le module attendrait 10 minutes). */
const READ_TIMEOUT_MS = 60_000

/**
 * Lit les objets d'une photo (data URL JPEG). `hint` (jeux) : la console des jeux photographiés, si elle est choisie
 * (utile pour une rangée de tranches d'une seule console).
 */
const PHOTO_NEEDS_INTERNET = 'La lecture de photos a besoin d’internet : vérifie ta connexion, puis réessaie.'

export async function readItemsFromPhoto(dataUrl: string, media: MediaKind, hint?: Platform): Promise<SeenItem[]> {
  // Sans clé : lecture offerte (mode démo), par le relais de MediaMwa. Le compteur de dépense n'est pas touché.
  if (!hasAnthropicKey()) {
    if (!demoReady()) throw new Error(t('Clé Anthropic à saisir pour lire avec Claude.'))
    return toSeenItems(await readWithDemo(dataUrl, media, hint), media, hint)
  }
  if (!(await ensureKeyConsent())) throw new Error(t('Lecture annulée.'))
  // Module téléchargé à la première lecture seulement (pas à l'installation) : hors connexion, message clair.
  const [{ default: Anthropic }, { z }, { zodOutputFormat }] = await loadReader().catch(() => {
    // Nouvelle version arrivée entre-temps : ses fichiers ont remplacé ceux-ci, on recharge l'écran.
    recoverIfUpdated()
    throw new Error(PHOTO_NEEDS_INTERNET)
  })
  const client = new Anthropic({ apiKey: settings.anthropicKey.trim(), dangerouslyAllowBrowser: true, timeout: READ_TIMEOUT_MS })
  const started = performance.now()
  const Items = z.object({
    items: z.array(
      z.object({
        title: z.string(),
        creator: z.string(),
        format: z.string(),
        volume: z.string(),
        confidence: z.enum(['haute', 'moyenne', 'basse']),
      }),
    ),
  })
  // Réponse coupée (trop d'objets) : le module lèverait une erreur avant qu'on voie pourquoi, sans compter la dépense.
  const strict = zodOutputFormat(Items)
  const format = {
    ...strict,
    parse: (text: string) => {
      try {
        return strict.parse(text)
      } catch {
        return null
      }
    },
  }
  const prompt = PROMPTS[media]
  const [header, data] = dataUrl.split(',', 2)
  const mediaType = /image\/png/.test(header) ? 'image/png' : 'image/jpeg'
  const response = await client.messages
    .parse({
      model: VISION_MODEL,
      max_tokens: 8000,
      // Lecture simple : peu de réflexion suffit (moins cher, plus rapide).
      output_config: { effort: 'low', format },
      system: prompt.system,
      messages: [
        {
          role: 'user',
          content: [
            { type: 'image', source: { type: 'base64', media_type: mediaType, data } },
            { type: 'text', text: `${prompt.question}${hintText(media, hint)}` },
          ],
        },
      ],
    })
    .catch((e: unknown) => {
      throw new Error(visionErrorMessage(e))
    })
  recordKeyRead(media, data, started, response.parsed_output?.items.length ?? 0, response.usage)
  // Compteur de dépense (Réglages) : même une réponse refusée ou coupée est facturée.
  // Un échec d'écriture du compteur ne doit jamais bloquer la lecture.
  if (response.usage) saveSetting('visionSpend', addVisionCost(settings.visionSpend, response.usage)).catch(() => {})
  if (response.stop_reason === 'refusal') throw new Error('Claude a refusé de lire cette photo.')
  if (response.stop_reason === 'max_tokens')
    throw new Error(t('Trop de {what} sur une seule photo : photographie la rangée en deux fois.', { what: t(prompt.what) }))
  const parsed = response.parsed_output
  if (!parsed) throw new Error("La réponse n'a pas pu être lue : réessaie.")
  return toSeenItems(parsed.items, media, hint)
}

/** Message clair pour une erreur d'Anthropic (clé refusée, crédit épuisé, trop de demandes, service surchargé). */
export function visionErrorMessage(e: unknown): string {
  const status = e && typeof e === 'object' && 'status' in e ? Number((e as { status: unknown }).status) : 0
  const text = e instanceof Error ? e.message : String(e)
  if (status === 401 || status === 403) return 'Anthropic refuse ta clé API : vérifie-la dans Réglages → Clés des services.'
  if (/credit balance|billing/i.test(text))
    return 'Crédit Anthropic épuisé : recharge ton compte (console.anthropic.com → Billing), puis réessaie.'
  if (status === 429) return 'Trop de photos en peu de temps : attends une minute, puis réessaie.'
  if (status === 529 || status >= 500) return 'Anthropic est surchargé pour le moment : réessaie dans quelques minutes.'
  if (!status) return "Pas de réponse d'Anthropic (connexion internet ?)."
  return t('Lecture impossible (erreur {status}) : réessaie.', { status })
}

/** Jeux : lecture d'une photo (ancien nom, gardé pour les écrans des jeux). */
export function readGamesFromPhoto(dataUrl: string, hint?: Platform): Promise<SeenItem[]> {
  return readItemsFromPhoto(dataUrl, 'jeu', hint)
}

/** Vérifie la clé (bouton « Tester » des Réglages) : une toute petite demande, sans image. */
export async function testAnthropicKey(): Promise<boolean> {
  try {
    const { default: Anthropic } = await import('@anthropic-ai/sdk')
    const client = new Anthropic({ apiKey: settings.anthropicKey.trim(), dangerouslyAllowBrowser: true })
    await client.models.retrieve(VISION_MODEL)
    return true
  } catch {
    return false
  }
}
