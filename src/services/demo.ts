import { isIosApp } from '../lib/device'
import { isAppHidden, onAppVisibility } from '../lib/appVisible'
import { reactive } from 'vue'
import type { Platform } from '../db/types'
import type { MediaKind } from '../lib/media'
import { plural, t } from '../i18n'
import type { RawSeen } from './vision'
import { recordPhotoRead, recordTokenEvent } from './perf'

// Mode démo : quelques lectures de photos par Claude offertes, sans clé, pour essayer avant de créer sa clé Anthropic.
// La photo passe par le relais de MediaMwa (dossier worker/, Cloudflare), qui garde la clé et compte les lectures.
// - 7 lectures par appareil (compteur côté relais ; ici, une copie pour l'affichage) ;
// - consentement demandé avant la 1re lecture (la photo part chez Anthropic via le relais) ;
// - Turnstile (Cloudflare) vérifie que la demande vient d'une personne, pas d'un robot ;
// - le résultat suit le chemin habituel : rien n'est ajouté à la collection sans « Valider ».

export const DEMO_SCANS = 7

/**
 * Adresse du relais et clé publique Turnstile (publiques par nature, comme une adresse ; la clé secrète reste chez Cloudflare).
 * Seulement dans l'appli publiée : en local et dans les tests, le mode démo est coupé, sauf avec
 * VITE_DEMO_RELAY_URL et VITE_TURNSTILE_SITE_KEY (fichier .env.local, voir worker/README.md).
 */
export const RELAY_URL: string =
  import.meta.env.VITE_DEMO_RELAY_URL ?? (import.meta.env.PROD ? 'https://mediamwa-demo.florian-bonnet.workers.dev' : '')
const TURNSTILE_SITE_KEY: string = import.meta.env.VITE_TURNSTILE_SITE_KEY ?? (import.meta.env.PROD ? '0x4AAAAAAGxe2cKtBNiqc1gP' : '')

const STORAGE_KEY = 'mediamwa-demo'
/** Pause de la démo quand le relais dit qu'elle est épuisée pour le moment (plafond du jour ou du mois). */
const PAUSE_MS = 6 * 3600_000

interface Saved {
  /** Identifiant de l'appareil pour le relais (aléatoire, ne dit rien de la personne). */
  device: string
  /** Lectures offertes restantes (copie de la réponse du relais). */
  left: number
  /** Objets lus pendant la démo (pour le bilan « tu as lu N objets »). */
  items: number
  /** Accord donné pour l'envoi des photos. */
  consent: boolean
  /** Appli iPhone : accord donné pour l'envoi des photos à Anthropic avec sa propre clé (règle 5.1.2 d'Apple). */
  keyConsent: boolean
  /** Démo en pause jusqu'à… (horodatage). */
  pausedUntil: number
}

function load(): Saved {
  const fresh: Saved = { device: newId(), left: DEMO_SCANS, items: 0, consent: false, keyConsent: false, pausedUntil: 0 }
  try {
    const raw = typeof localStorage !== 'undefined' ? localStorage.getItem(STORAGE_KEY) : null
    return raw ? { ...fresh, ...(JSON.parse(raw) as Partial<Saved>) } : fresh
  } catch {
    return fresh
  }
}

function newId(): string {
  return typeof crypto !== 'undefined' && 'randomUUID' in crypto
    ? crypto.randomUUID()
    : `${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 12)}`
}

/** État du mode démo, affiché par les écrans (compteur, consentement, message après une lecture). */
export const demo = reactive({
  ...load(),
  /** Le consentement est demandé à l'écran. */
  asking: false,
  /** Accord demandé pour une lecture avec sa propre clé (appli iPhone), et non pour une lecture offerte. */
  askingKey: false,
  /** Message bref après une lecture offerte (« il t'en reste 4 »). */
  notice: '',
  /** Étape de la lecture offerte en cours, affichée pendant l'attente (vide sinon). */
  step: '' as DemoStep,
})

/** Étapes d'une lecture offerte : vérification anti-robot, envoi de la photo, lecture par Claude. */
export type DemoStep = '' | 'check' | 'send' | 'read'

/** Libellé très court de l'étape en cours d'une lecture offerte, ou '' hors lecture offerte. */
export function demoStepLabel(): string {
  switch (demo.step) {
    case 'check':
      return t('Vérification…')
    case 'send':
      return t('Envoi…')
    case 'read':
      return t('Lecture…')
    default:
      return ''
  }
}

function save(): void {
  const { device, left, items, consent, keyConsent, pausedUntil } = demo
  try {
    localStorage.setItem(STORAGE_KEY, JSON.stringify({ device, left, items, consent, keyConsent, pausedUntil }))
  } catch {
    // Stockage plein ou interdit : le relais garde de toute façon le vrai compteur.
  }
}

/** Le mode démo existe ici (relais en ligne). */
export function demoConfigured(): boolean {
  return !!RELAY_URL && !!TURNSTILE_SITE_KEY
}

/** Démo en pause (plafond du jour ou du mois atteint côté relais). */
export function demoPaused(): boolean {
  return demo.pausedUntil > Date.now()
}

/** Une lecture offerte est possible maintenant. */
export function demoReady(): boolean {
  return demoConfigured() && demo.left > 0 && !demoPaused()
}

// --- Consentement (fenêtre affichée par DemoLayer.vue) ---
let answer: ((ok: boolean) => void) | undefined

function askConsent(forKey = false): Promise<boolean> {
  // Une demande déjà en attente (jamais répondue) vaut un refus : elle ne doit pas rester bloquée.
  answer?.(false)
  demo.askingKey = forKey
  demo.asking = true
  return new Promise((resolve) => (answer = resolve))
}

/** Accord pour les lectures offertes : déjà donné, sinon demandé maintenant. */
export async function ensureDemoConsent(): Promise<boolean> {
  return demo.consent || askConsent()
}

/**
 * Appli iPhone : Apple exige un accord explicite, qui nomme Anthropic, avant d'envoyer une photo à une IA, même avec la
 * clé de l'utilisateur. Demandé une seule fois. Ailleurs, saisir sa clé vaut accord (l'écran de la clé le dit déjà).
 */
export async function ensureKeyConsent(): Promise<boolean> {
  return !isIosApp() || demo.keyConsent || askConsent(true)
}

/** Retire l'accord (Confidentialité et sources) : il sera redemandé avant la prochaine photo envoyée. */
export function withdrawConsent(): void {
  demo.consent = false
  demo.keyConsent = false
  save()
}

export function answerConsent(ok: boolean): void {
  demo.asking = false
  if (ok) {
    if (demo.askingKey) demo.keyConsent = true
    else demo.consent = true
    save()
  }
  answer?.(ok)
  answer = undefined
}

// --- Turnstile : vérification anti-robot de Cloudflare, chargée seulement à la 1re lecture offerte ---
interface TurnstileApi {
  render(el: HTMLElement, options: Record<string, unknown>): string
  remove(id: string): void
}
declare global {
  interface Window {
    turnstile?: TurnstileApi
  }
}

let loading: Promise<TurnstileApi> | undefined
function loadTurnstile(): Promise<TurnstileApi> {
  if (window.turnstile) return Promise.resolve(window.turnstile)
  loading ??= new Promise((resolve, reject) => {
    const s = document.createElement('script')
    s.src = 'https://challenges.cloudflare.com/turnstile/v0/api.js?render=explicit'
    s.async = true
    s.onload = () => (window.turnstile ? resolve(window.turnstile) : reject(new Error('turnstile')))
    s.onerror = () => {
      loading = undefined
      s.remove()
      reject(new Error('turnstile'))
    }
    document.head.appendChild(s)
  })
  return loading
}

/** Un jeton Turnstile (valable une fois). Une case à cocher n'apparaît que si Cloudflare a un doute. */
async function turnstileToken(): Promise<string> {
  const api = await loadTurnstile().catch(() => {
    throw new Error(t('Vérification anti-robot impossible (connexion internet ?) : réessaie.'))
  })
  return new Promise((resolve, reject) => {
    const host = document.getElementById('demo-turnstile') ?? document.body
    const el = document.createElement('div')
    host.appendChild(el)
    let id = ''
    const finish = (fn: () => void) => {
      setTimeout(() => {
        api.remove(id)
        el.remove()
      })
      fn()
    }
    // Le code d'erreur de Cloudflare est gardé pour le Diagnostic (journal des jetons).
    const failed = (code?: unknown) =>
      finish(() =>
        reject(
          Object.assign(new Error(t('Vérification anti-robot impossible (connexion internet ?) : réessaie.')), {
            code: code === undefined ? 'délai dépassé' : String(code),
          }),
        ),
      )
    id = api.render(el, {
      sitekey: TURNSTILE_SITE_KEY,
      appearance: 'interaction-only',
      language: document.documentElement.lang || 'auto',
      callback: (token: string) => finish(() => resolve(token)),
      'error-callback': (code: unknown) => failed(code ?? 'erreur'),
      'timeout-callback': () => failed(),
    })
  })
}

// Jeton préparé à l'avance (dès l'ouverture de l'appli et de l'écran photo, puis après chaque lecture) : la vérification
// anti-robot, la partie la plus lente d'une lecture offerte (9 à 13 s mesurées sur un Android 10), se fait avant la photo.
// Un jeton vaut 5 minutes : il est renouvelé tant que l'appli est à l'écran (6 fois au plus sans lecture, soit ~27 min).
// Seulement après l'accord : avant, rien n'est envoyé à Cloudflare.
const TOKEN_TTL = 270_000
const MAX_RENEWALS = 6
let pending: Promise<{ token: string; at: number }> | undefined
let pendingAt = 0
let renewals = 0
let renewTimer: ReturnType<typeof setTimeout> | undefined

/** La lecture offerte peut servir ici (Claude choisi, sans clé) : réglé par photoReader.ts. */
let wanted: () => boolean = () => true
export function setDemoWanted(fn: () => boolean): void {
  wanted = fn
}

/** Pourquoi un jeton est demandé (journal du Diagnostic). */
type TokenWhy = 'démarrage' | 'retour dans l’appli' | 'écran photo' | 'renouvellement' | 'après lecture' | 'à la photo'

function startToken(why: TokenWhy): Promise<{ token: string; at: number }> {
  const at = Date.now()
  const p = turnstileToken().then((token) => ({ token, at }))
  pending = p
  pendingAt = at
  // Ligne notée dès le départ (« en cours… ») : une vérification qui ne répond jamais se voit aussi.
  const entry = recordTokenEvent({ why, ms: 0, result: 'en cours…' })
  p.then(
    () => {
      Object.assign(entry, { ms: Date.now() - at, result: 'prêt' })
      clearTimeout(renewTimer)
      renewTimer = setTimeout(() => renew(p), Math.max(0, TOKEN_TTL - (Date.now() - at)))
    },
    (e: unknown) => {
      Object.assign(entry, { ms: Date.now() - at, result: `échec (${(e as { code?: string }).code ?? 'chargement'})` })
      if (pending === p) pending = undefined
    },
  )
  return p
}

/** Jeton préparé mais pas utilisé à temps : un nouveau, si l'appli est à l'écran. */
function renew(p: Promise<unknown>): void {
  if (pending !== p) return
  pending = undefined
  if (renewals >= MAX_RENEWALS || isAppHidden()) return
  renewals++
  prefetchDemoToken('renouvellement')
}

/** Prépare le jeton de la prochaine lecture offerte (sans effet avec une clé, sans accord, ou s'il est déjà prêt). */
export function prefetchDemoToken(why: TokenWhy = 'écran photo'): void {
  if (pending && Date.now() - pendingAt < TOKEN_TTL) return
  const skip = !demo.consent
    ? 'sans accord'
    : !demoConfigured()
      ? 'relais absent'
      : demo.left <= 0
        ? 'plus de lecture offerte'
        : demoPaused()
          ? 'en pause'
          : !wanted()
            ? 'clé ou téléphone choisi'
            : typeof window === 'undefined'
              ? 'hors navigateur'
              : ''
  if (skip) {
    // Au démarrage, la raison est notée (Diagnostic) ; ailleurs, c'est le cas normal (clé, refus…).
    if (why === 'démarrage') recordTokenEvent({ why, ms: 0, result: `pas lancé (${skip})` })
    return
  }
  startToken(why).catch(() => {})
}

/** Au démarrage : jeton préparé tout de suite, puis à chaque retour dans l'appli (après l'accord seulement). */
export function startDemoWarmUp(): void {
  prefetchDemoToken('démarrage')
  onAppVisibility(() => {
    if (isAppHidden()) return
    renewals = 0
    prefetchDemoToken('retour dans l’appli')
  })
}

/** Le jeton préparé s'il est encore valable, sinon un nouveau. `readyAgo` : âge du jeton préparé (Diagnostic). */
async function takeToken(): Promise<{ token: string; readyAgo?: number }> {
  const ready = pending
  pending = undefined
  renewals = 0
  clearTimeout(renewTimer)
  if (ready) {
    const got = await ready.catch(() => undefined)
    if (got && Date.now() - got.at < TOKEN_TTL) return { token: got.token, readyAgo: Date.now() - got.at }
  }
  const fresh = startToken('à la photo')
  pending = undefined
  return { token: (await fresh).token }
}

// --- Lecture offerte ---
type DemoError = 'bad_request' | 'origin' | 'robot' | 'used' | 'network' | 'paused' | 'busy' | 'refusal' | 'too_many' | 'upstream'

/** Message clair pour chaque refus du relais. */
export function demoErrorMessage(error: string | undefined): string {
  switch (error as DemoError | undefined) {
    case 'used':
      return t('Tes {n} lectures offertes sont utilisées : ajoute ta clé Anthropic pour continuer.', { n: DEMO_SCANS })
    case 'network':
      return t('Trop de lectures offertes depuis ce réseau aujourd’hui : réessaie demain, ou ajoute ta clé Anthropic.')
    case 'paused':
      return t('Les lectures offertes sont épuisées pour le moment : réessaie plus tard, ou ajoute ta clé Anthropic.')
    case 'busy':
      return t('Trop de photos en peu de temps : attends une minute, puis réessaie.')
    case 'robot':
      return t('Vérification anti-robot échouée : réessaie.')
    case 'refusal':
      return t('Claude a refusé de lire cette photo.')
    case 'too_many':
      return t('Trop d’objets sur une seule photo : photographie la rangée en deux fois.')
    default:
      return t('Le service de lecture offerte ne répond pas : réessaie dans quelques minutes.')
  }
}

const isRaw = (i: unknown): i is RawSeen => {
  const x = i as Record<string, unknown>
  return !!x && typeof x.title === 'string' && typeof x.creator === 'string' && typeof x.format === 'string' && typeof x.volume === 'string'
}

interface RelayAnswer {
  items?: unknown[]
  /** Page de liste : ses lignes. */
  rows?: unknown[]
  remaining?: number
  error?: string
  /** Durées mesurées par le relais (ms) : réception de la photo, vérifications, lecture par Claude. */
  timing?: { upload?: number; check?: number; claude?: number }
}

/** Au-delà, la connexion est perdue : mieux vaut le dire que laisser attendre sans fin. */
const RELAY_TIMEOUT_MS = 150_000

/**
 * Envoie la demande au relais. XMLHttpRequest plutôt que fetch : il dit quand la photo est entièrement partie,
 * pour passer de « Envoi… » à « Lecture… » et mesurer le temps d'envoi (Diagnostic).
 */
function postToRelay(body: string, onSent: () => void): Promise<{ ok: boolean; out: RelayAnswer }> {
  return new Promise((resolve, reject) => {
    const xhr = new XMLHttpRequest()
    xhr.open('POST', `${RELAY_URL}/lire`)
    xhr.setRequestHeader('content-type', 'application/json')
    xhr.upload.onload = onSent
    xhr.onload = () => {
      let out: RelayAnswer = {}
      try {
        out = JSON.parse(xhr.responseText) as RelayAnswer
      } catch {
        // réponse illisible : traitée comme une panne du relais
      }
      resolve({ ok: xhr.status >= 200 && xhr.status < 300, out })
    }
    xhr.timeout = RELAY_TIMEOUT_MS
    xhr.onerror = () => reject(new Error('network'))
    xhr.ontimeout = xhr.onerror
    xhr.send(body)
  })
}

/** Lit une photo (data URL) avec une lecture offerte. Renvoie les lignes brutes de Claude. */
export async function readWithDemo(dataUrl: string, media: MediaKind, hint?: Platform): Promise<RawSeen[]> {
  const items = await demoRead(dataUrl, { media, ...(hint ? { hint } : {}) }, (out) => (out.items ?? []).filter(isRaw))
  demo.items += items.length
  save()
  return items
}

/** Lit une page de liste (PDF scanné) avec une lecture offerte. Renvoie les lignes brutes de Claude. */
export function readPageWithDemo(dataUrl: string, media: MediaKind, tooLong: string): Promise<unknown[]> {
  return demoRead(dataUrl, { media, page: true }, (out) => out.rows ?? [], tooLong)
}

async function demoRead<T>(dataUrl: string, ask: object, pick: (out: RelayAnswer) => T[], tooMany?: string): Promise<T[]> {
  if (!(await ensureDemoConsent())) throw new Error(t('Lecture annulée.'))
  try {
    return pick(await askRelay(dataUrl, ask, tooMany))
  } finally {
    demo.step = ''
  }
}

async function askRelay(dataUrl: string, ask: object, tooMany?: string): Promise<RelayAnswer> {
  const started = performance.now()
  demo.step = 'check'
  const { token, readyAgo } = await takeToken()
  const tokenMs = Math.round(performance.now() - started)
  const [header, image] = dataUrl.split(',', 2)
  const mediaType = /image\/png/.test(header) ? 'image/png' : 'image/jpeg'
  demo.step = 'send'
  const sendStart = performance.now()
  let sendMs: number | undefined
  let res: { ok: boolean; out: RelayAnswer }
  try {
    res = await postToRelay(JSON.stringify({ device: demo.device, token, ...ask, mediaType, image }), () => {
      sendMs = Math.round(performance.now() - sendStart)
      demo.step = 'read'
    })
  } catch {
    throw new Error(t('La lecture de photos a besoin d’internet : vérifie ta connexion, puis réessaie.'))
  }
  const out = res.out
  recordPhotoRead({
    how: 'offerte',
    kb: Math.round((image.length * 3) / 4 / 1024),
    totalMs: Math.round(performance.now() - started),
    tokenMs,
    tokenAgeS: readyAgo === undefined ? undefined : Math.round(readyAgo / 1000),
    sendMs,
    uploadMs: out.timing?.upload,
    checkMs: out.timing?.check,
    claudeMs: out.timing?.claude,
  })
  if (typeof out.remaining === 'number') demo.left = out.remaining
  if (!res.ok || out.error) {
    if (out.error === 'used') demo.left = 0
    if (out.error === 'paused') demo.pausedUntil = Date.now() + PAUSE_MS
    save()
    throw new Error(out.error === 'too_many' && tooMany ? tooMany : demoErrorMessage(out.error))
  }
  save()
  prefetchDemoToken('après lecture')
  demo.notice = demo.left
    ? plural(demo.left, 'Lecture offerte : il t’en reste {n}.', 'Lecture offerte : il t’en reste {n}.')
    : t('C’était ta dernière lecture offerte. Pour continuer, ajoute ta clé Anthropic (moins de 1 centime pour 10 photos).')
  return out
}
