import { reactive } from 'vue'

// Mesures de performance, affichées dans Réglages → Diagnostic.
// Elles servent à comprendre une lenteur sur un téléphone qu'on ne peut pas tester soi-même.

interface SlowInteraction {
  what: string
  ms: number
  at: string
}

/** Lecture offerte : un jeton anti-robot demandé à Cloudflare (pourquoi, durée, résultat). */
export interface TokenEvent {
  why: string
  ms: number
  result: string
  at: string
}

export interface PhotoRead {
  /** Avec la clé de l'utilisateur, ou lecture offerte (relais). */
  how: 'clé' | 'offerte'
  /** Photo envoyée, en Ko. */
  kb: number
  totalMs: number
  /** Lecture offerte : attente du jeton anti-robot (0 s'il était déjà prêt). */
  tokenMs?: number
  /** Lecture offerte : le jeton préparé avait été lancé il y a N s (absent : pas préparé, demandé après la photo). */
  tokenAgeS?: number
  /** Lecture offerte : envoi de la photo vu par l'appli (connexion comprise), jusqu'au dernier octet parti. */
  sendMs?: number
  /** Lecture offerte : réception de la photo vue par le relais. */
  uploadMs?: number
  /** Lecture offerte : vérifications du relais (anti-robot, compteurs). */
  checkMs?: number
  /** Temps de Claude (mesuré par le relais pour une lecture offerte). */
  claudeMs?: number
  /** Avec la clé : ce qui a été lu (univers, ou page de liste) et nombre d'objets trouvés. */
  what?: string
  found?: number
  /** Avec la clé : jetons facturés par Anthropic (consignes et photo ; réponse, dont réflexion) et coût en dollars US. */
  input?: number
  output?: number
  thinking?: number
  usd?: number
  at: string
}

/** Recherche, dans les bases, des objets lus sur une photo. */
export interface PhotoSearch {
  what: string
  items: number
  found: number
  /** Premier objet affiché, puis le dernier. */
  firstMs: number
  totalMs: number
  at: string
}

function fresh() {
  return {
    /** avgMs : temps total par image ; grabAvgMs : dont la préparation de l'image (copie de la bande centrale). */
    scanner: { engine: '' as '' | 'natif' | 'ZXing', frames: 0, avgMs: 0, grabAvgMs: 0, maxMs: 0, lastIntervalMs: 0 },
    /** Moments où l'appli a été bloquée plus de 50 ms d'affilée. */
    longTasks: { count: 0, totalMs: 0, maxMs: 0 },
    /** Touches / clics dont l'affichage a mis plus de 200 ms à réagir. */
    slowInteractions: [] as SlowInteraction[],
    /** Dernières lectures de photos par Claude (10 au plus), étape par étape. */
    photoReads: [] as PhotoRead[],
    /** Dernières recherches des objets d'une photo (10 au plus). */
    photoSearches: [] as PhotoSearch[],
    /** Derniers jetons anti-robot demandés (10 au plus). */
    tokens: [] as TokenEvent[],
    startedAt: Date.now(),
  }
}

// Les mesures survivent à un rechargement de l'écran (nouvelle version chargée pendant le diagnostic).
const SAVED_KEY = 'mediamwa-diagnostic'
function restore(): ReturnType<typeof fresh> {
  try {
    const saved = JSON.parse(sessionStorage.getItem(SAVED_KEY) ?? 'null') as ReturnType<typeof fresh> | null
    if (saved?.scanner && saved.longTasks && Array.isArray(saved.slowInteractions)) {
      const base = fresh()
      return {
        ...base,
        ...saved,
        scanner: { ...base.scanner, ...saved.scanner },
        photoReads: saved.photoReads ?? [],
        photoSearches: saved.photoSearches ?? [],
        tokens: saved.tokens ?? [],
      }
    }
  } catch {
    // stockage indisponible ou illisible : on repart de zéro
  }
  return fresh()
}

export const perf = reactive(restore())

/** « Lancer le diagnostic » : remet toutes les mesures à zéro. */
export function resetPerf(): void {
  // Le journal des jetons anti-robot est gardé : il raconte ce qui s'est passé depuis l'ouverture de l'appli.
  Object.assign(perf, { ...fresh(), tokens: perf.tokens })
}

function save() {
  try {
    sessionStorage.setItem(SAVED_KEY, JSON.stringify(perf))
  } catch {
    // stockage indisponible : tant pis
  }
}
if (typeof window !== 'undefined') window.addEventListener('pagehide', save)

/** Enregistre le temps d'analyse d'une image par le lecteur de codes-barres. */
export function recordScanFrame(ms: number, intervalMs: number, grabMs = 0): void {
  const s = perf.scanner
  s.frames++
  const k = Math.min(s.frames, 50)
  s.avgMs = s.avgMs + (ms - s.avgMs) / k
  s.grabAvgMs = s.grabAvgMs + (grabMs - s.grabAvgMs) / k
  s.maxMs = Math.max(s.maxMs, ms)
  s.lastIntervalMs = intervalMs
}

/** Décrit un élément cliqué en quelques mots (pour le diagnostic). */
function describe(el: unknown): string {
  if (!(el instanceof Element)) return '?'
  const text = (el.closest('button, a, label, input, select') ?? el).textContent?.trim().replace(/\s+/g, ' ') ?? ''
  return `${el.tagName.toLowerCase()}${text ? ` « ${text.slice(0, 40)} »` : ''}`
}

/** Démarre la surveillance (si le navigateur le permet). */
export function startPerfMonitoring(): void {
  if (typeof PerformanceObserver === 'undefined') return
  try {
    new PerformanceObserver((list) => {
      for (const e of list.getEntries()) {
        perf.longTasks.count++
        perf.longTasks.totalMs += e.duration
        perf.longTasks.maxMs = Math.max(perf.longTasks.maxMs, e.duration)
      }
    }).observe({ type: 'longtask', buffered: true })
  } catch {
    // non disponible sur ce navigateur
  }
  try {
    new PerformanceObserver((list) => {
      for (const e of list.getEntries() as PerformanceEventTiming[]) {
        if (e.duration < 200 || !['click', 'pointerup', 'keydown', 'input', 'change'].includes(e.name)) continue
        perf.slowInteractions.unshift({
          what: `${e.name} sur ${describe(e.target)}`,
          ms: Math.round(e.duration),
          at: new Date().toLocaleTimeString('fr-FR'),
        })
        if (perf.slowInteractions.length > 15) perf.slowInteractions.pop()
      }
    }).observe({ type: 'event', buffered: true, durationThreshold: 200 } as PerformanceObserverInit)
  } catch {
    // non disponible sur ce navigateur
  }
}

/**
 * Lecture offerte : temps non expliqué par les étapes mesurées (retour de la réponse, réseau). undefined si une étape manque.
 * L'envoi vu par l'appli est préféré ; à défaut, la réception vue par le relais.
 */
export function photoReadRest(r: PhotoRead): number | undefined {
  const send = r.sendMs ?? r.uploadMs
  if (r.how !== 'offerte' || r.tokenMs === undefined || send === undefined || r.checkMs === undefined || r.claudeMs === undefined)
    return undefined
  return Math.max(0, r.totalMs - r.tokenMs - send - r.checkMs - r.claudeMs)
}

/** Enregistre une lecture de photo par Claude (Diagnostic). */
export function recordPhotoRead(r: Omit<PhotoRead, 'at'>): void {
  perf.photoReads = [...perf.photoReads.slice(-9), { ...r, at: new Date().toLocaleTimeString('fr-FR') }]
}

/** Enregistre la recherche des objets d'une photo (Diagnostic). */
export function recordPhotoSearch(s: Omit<PhotoSearch, 'at'>): void {
  perf.photoSearches = [...perf.photoSearches.slice(-9), { ...s, at: new Date().toLocaleTimeString('fr-FR') }]
}

/** Enregistre un jeton anti-robot demandé (Diagnostic). */
export function recordTokenEvent(e: Omit<TokenEvent, 'at'>): TokenEvent {
  perf.tokens = [...perf.tokens.slice(-9), { ...e, at: new Date().toLocaleTimeString('fr-FR') }]
  // L'objet réactif du tableau : le modifier (résultat, durée) met le Diagnostic à jour.
  return perf.tokens[perf.tokens.length - 1]
}
