import { onScopeDispose, ref, type Ref } from 'vue'
import type { Router } from 'vue-router'
import type { MediaKind } from '../lib/media'
import { currentMedia, saveSetting } from './settings'

// Règle de navigation (22/12/2026) : le bouton Retour rend l'écran précédent tel qu'on l'avait laissé (filtres, tri,
// recherche, volets ouverts, défilement) ; aller sur un écran par un onglet, une tuile ou un lien le montre à neuf.
//
// Chaque étape de l'historique du navigateur a sa propre mémoire, rangée par position (history.state.position,
// tenu par vue-router). Elle ne vit que le temps de l'ouverture de l'appli.

interface ScreenEntry {
  path: string
  fullPath: string
  values: Record<string, unknown>
  /** Volets <details> de l'écran : ouverts ou fermés, d'après leur titre. */
  panels?: Map<string, boolean>
  /** Univers en cours quand on a quitté l'écran. */
  media?: MediaKind
  /** Défilement à rendre au retour, s'il n'est pas celui du départ (voir `keepScroll`). */
  top?: number
}

const entries = new Map<number, ScreenEntry>()
let position = 0
let current: ScreenEntry | undefined
/** La navigation en cours vient du bouton Retour (ou Suivant), pas d'un lien. */
let popping = false

/** Une clé par étape de l'historique : l'écran est recréé à chaque étape, jamais réutilisé d'une étape à l'autre. */
export const screenKey = ref('')

const historyPosition = (): number =>
  typeof window === 'undefined' ? 0 : ((window.history.state as { position?: number } | null)?.position ?? 0)

/** À brancher une fois sur le routeur, avant ses autres « afterEach ». */
export function trackScreens(router: Router): void {
  router.options.history.listen(() => (popping = true))
  router.afterEach((to, _from, failure) => {
    const back = popping
    popping = false
    if (failure) return
    enterScreen(historyPosition(), to.path, to.fullPath, back)
  })
}

/** Change d'étape. `back` : on revient sur une étape déjà vue, sa mémoire est reprise. (Exporté pour les tests.) */
export function enterScreen(pos: number, path: string, fullPath: string, back: boolean): void {
  // Même étape, même écran : seule la fin de l'adresse a changé (router.replace), l'écran reste en place.
  if (current && pos === position && path === current.path) {
    current.fullPath = fullPath
    return
  }
  if (current) {
    current.media = currentMedia()
    current.panels = readPanels()
  }
  const known = back ? entries.get(pos) : undefined
  // Nouvelle étape : tout ce qui suivait dans l'historique n'existe plus.
  if (!back) for (const p of [...entries.keys()]) if (p >= pos) entries.delete(p)
  current = known?.path === path ? known : { path, fullPath, values: {} }
  entries.set(pos, current)
  position = pos
  screenKey.value = `${pos}:${path}`
  // L'écran avait été laissé dans un autre univers (ex. Collection des CD, puis des livres) : on le retrouve aussi.
  if (known?.media && known.media !== currentMedia()) void saveSetting('lastMedia', known.media)
}

let renewals = 0
/** Le même écran, à neuf : après un changement d'univers dans le bandeau (ni les filtres ni le défilement ne suivent). */
export function renewScreen(): void {
  if (!current) return
  current = { path: current.path, fullPath: current.fullPath, values: {} }
  entries.set(position, current)
  screenKey.value = `${position}:${current.path}:${++renewals}`
  if (typeof window !== 'undefined') window.scrollTo(0, 0)
}

/** L'écran d'où l'on vient, s'il y en a un. */
export const previousPath = (): string | undefined => entries.get(position - 1)?.fullPath

/**
 * Garde la valeur d'un filtre, d'un tri, d'une recherche… pour le bouton Retour.
 * À appeler dans le `setup` d'un écran, autour du `ref` : `const sort = kept('sort', ref('artiste'))`.
 */
export function kept<R extends Ref>(name: string, source: R): R {
  const entry = current
  if (!entry) return source
  if (name in entry.values) source.value = entry.values[name]
  onScopeDispose(() => (entry.values[name] = source.value))
  return source
}

/**
 * À appeler juste avant de quitter un écran dont un formulaire cachait la liste : au Retour, c'est la liste qu'on
 * retrouve, à cette hauteur.
 */
export function keepScroll(top: number): void {
  if (current) current.top = top
}

/**
 * De combien d'étapes reculer pour retrouver l'écran `path` (nombre négatif), ou `undefined` s'il n'est pas juste avant.
 * `skip` : écrans qu'on peut enjamber en remontant.
 */
export function stepsBackTo(path: string, skip: (path: string) => boolean = () => false): number | undefined {
  for (let p = position - 1; ; p--) {
    const e = entries.get(p)
    if (!e) return undefined
    if (e.path === path || e.fullPath === path) return p - position
    if (!skip(e.path)) return undefined
  }
}

/** Une fiche, sa série, ou sa correction : on y entre depuis une liste, on en ressort vers cette liste. */
export const isItemScreen = (path: string): boolean => path.startsWith('/cd/') || path.startsWith('/serie/') || path === '/ajouter'

/** Revient sur la liste `path` telle qu'on l'avait laissée si la fiche a été ouverte depuis elle ; sinon l'ouvre à neuf. */
export async function leaveItemTo(router: Router, path: string): Promise<void> {
  const steps = stepsBackTo(path, isItemScreen)
  if (steps) router.go(steps)
  else await router.push(path)
}

// --- Volets et défilement ---

/** Titre d'un volet sans ses nombres (« Genre 12 » devient « Genre 11 » quand on complète une fiche). */
function panelList(): { name: string; el: HTMLDetailsElement }[] {
  const seen = new Map<string, number>()
  return [...document.querySelectorAll<HTMLDetailsElement>('main details')].map((el) => {
    const title = (el.querySelector('summary')?.textContent ?? '').replace(/\d+/g, '').replace(/\s+/g, ' ').trim()
    const n = seen.get(title) ?? 0
    seen.set(title, n + 1)
    return { name: `${title}#${n}`, el }
  })
}

function readPanels(): Map<string, boolean> | undefined {
  if (typeof document === 'undefined') return undefined
  return new Map(panelList().map((p) => [p.name, p.el.open]))
}

/** Gestes qui rendent la main à l'utilisateur : on ne bouge plus l'écran sous son doigt. */
const GESTURES = ['pointerdown', 'touchstart', 'wheel', 'keydown'] as const
/** Au plus tard, on arrête d'attendre la liste (très grosse collection sur un vieux téléphone). */
const MAX_WAIT = 4000
/** Une fois la position atteinte, on la tient encore un peu : un bandeau peut arriver après la liste. */
const SETTLE = 400

/**
 * Remet les volets et le défilement d'un écran retrouvé par Retour. Les listes sont lues dans la base après
 * l'affichage : on suit donc la page pendant qu'elle grandit, jusqu'à la bonne hauteur.
 */
export function restoreScreen(top: number): void {
  const entry = current
  top = entry?.top ?? top
  if (entry) entry.top = undefined
  const panels = new Map(entry?.panels)
  if (!top && ![...panels.values()].includes(true)) {
    window.scrollTo(0, 0)
    return
  }
  let stopped = false
  const stop = () => {
    stopped = true
    for (const g of GESTURES) window.removeEventListener(g, stop)
  }
  for (const g of GESTURES) window.addEventListener(g, stop, { passive: true })
  const start = performance.now()
  let reachedAt = 0
  const step = () => {
    if (stopped) return
    // Un autre écran a été ouvert entre-temps.
    if (current !== entry) return stop()
    if (panels.size)
      for (const { name, el } of panelList()) {
        const open = panels.get(name)
        if (open === undefined) continue
        if (el.open !== open) el.open = open
        panels.delete(name)
      }
    if (Math.abs(window.scrollY - top) > 1) window.scrollTo(0, top)
    const now = performance.now()
    if (!reachedAt && Math.abs(window.scrollY - top) <= 1) reachedAt = now
    if (now - start > MAX_WAIT || (reachedAt && now - reachedAt > SETTLE)) return stop()
    requestAnimationFrame(step)
  }
  step()
}
