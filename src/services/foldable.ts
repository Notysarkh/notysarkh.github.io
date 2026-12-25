// Téléphones pliants (iPhone Duo, pliants Android) : plier ou déplier change la taille de l'écran sous l'appli, sans la
// relancer. Ici, tout ce que le CSS ne sait pas faire seul :
// 1. on garde sous les yeux la même ligne de la liste (le nombre de colonnes change, donc la hauteur de la page aussi) ;
// 2. on prévient la caméra, que le téléphone peut couper en changeant d'écran ;
// 3. sur l'iPhone Duo, l'heure et la caméra occupent une bande sur un seul côté : la barre d'onglets s'y range
//    (attribut data-rail sur <html>, voir App.vue et styles.css), comme dans les applis d'Apple.
// Un téléphone ordinaire n'est concerné par rien de tout ça, même quand on le tourne.

export interface Size {
  width: number
  height: number
}
export interface SideInsets {
  left: number
  right: number
}

/** Le petit côté d'un téléphone ordinaire ne dépasse pas 440 points ; celui de l'iPhone Duo fermé en fait 466. */
const WIDE_SHORT_SIDE = 460
/** Une encoche tenue en largeur laisse la même marge des deux côtés ; la bande de l'iPhone Duo n'en laisse que d'un. */
const RAIL_MIN = 64
const RAIL_ASYMMETRY = 40

const shortSide = (s: Size) => Math.min(s.width, s.height)

/** Le téléphone vient d'être plié ou déplié (et pas seulement tourné, ni son clavier ouvert). */
export function isFold(before: Size, after: Size): boolean {
  if (before.width === after.width) return false
  const [a, b] = [shortSide(before), shortSide(after)]
  return Math.abs(a - b) / Math.max(a, b) > 0.15
}

/** Le côté de la bande système de l'iPhone Duo, s'il y en a une. */
export function railSide({ left, right }: SideInsets): 'left' | 'right' | undefined {
  if (Math.max(left, right) < RAIL_MIN || Math.abs(left - right) < RAIL_ASYMMETRY) return undefined
  return right > left ? 'right' : 'left'
}

const foldListeners = new Set<() => void>()
/** Prévient quand le téléphone vient d'être plié ou déplié ; renvoie la fonction qui arrête. */
export function onFold(listener: () => void): () => void {
  foldListeners.add(listener)
  return () => foldListeners.delete(listener)
}

// --- La même ligne sous les yeux ---

/** `top` : distance sous le bandeau du haut. Gardée jusqu'au prochain défilement de l'utilisateur, même après plusieurs pliages. */
let anchor: { el: Element; top: number } | undefined
/** Où ce fichier a lui-même mis la page : ce défilement-là ne compte pas comme un geste. */
let placedAt = -1
/** L'utilisateur a touché l'écran depuis. Sans geste, un défilement vient du téléphone, qui recale la page après un pliage
 *  (parfois une bonne seconde plus tard) : il ne change pas la ligne retenue. */
let touched = false
/** Le bas du bandeau collé en haut : la première ligne visible commence là. */
const headerBottom = () => Math.max(0, document.querySelector('.universe-bar')?.getBoundingClientRect().bottom ?? 0)

/** Retient la première ligne visible. Une ligne : l'élément d'une liste, sinon le bloc de la page. */
function rememberAnchor() {
  anchor = undefined
  if (window.scrollY < 8) return
  const main = document.querySelector('main')
  if (!main) return
  const box = main.getBoundingClientRect()
  const y = headerBottom() + 24
  // Plusieurs essais : le premier point peut tomber dans l'espace entre deux lignes.
  for (const dy of [0, 20, 40]) {
    const at = document.elementFromPoint(box.left + Math.min(box.width / 2, 130), y + dy)
    const el = at?.closest('main li, main > *, main .stack > *')
    if (el && main.contains(el)) {
      anchor = { el, top: el.getBoundingClientRect().top - headerBottom() }
      return
    }
  }
}
function restoreAnchor() {
  if (!anchor?.el.isConnected) return
  const delta = anchor.el.getBoundingClientRect().top - headerBottom() - anchor.top
  if (Math.abs(delta) > 1) window.scrollBy(0, delta)
  placedAt = window.scrollY
  touched = false
}

// --- La bande de l'iPhone Duo ---

/** Deux témoins invisibles, larges comme les marges de gauche et de droite. */
let probes: [HTMLElement, HTMLElement] | undefined
function updateRail() {
  if (!probes) return
  const [left, right] = probes.map((p) => p.getBoundingClientRect().width)
  const side = railSide({ left, right })
  if (side) document.documentElement.dataset.rail = side
  else delete document.documentElement.dataset.rail
}
function makeProbe(side: 'left' | 'right'): HTMLElement {
  const p = document.createElement('div')
  p.style.cssText = `position:fixed;top:0;left:0;height:1px;visibility:hidden;pointer-events:none;width:env(safe-area-inset-${side},0px)`
  document.body.append(p)
  return p
}
function watchRail() {
  probes = [makeProbe('left'), makeProbe('right')]
  updateRail()
  // Un demi-tour change la bande de côté sans changer la taille de l'écran : « resize » n'en dit rien.
  if (typeof ResizeObserver === 'undefined') return
  const observer = new ResizeObserver(updateRail)
  probes.forEach((p) => observer.observe(p))
}

/** À lancer une fois au démarrage de l'appli. */
export function startFoldable(): void {
  let size: Size = { width: window.innerWidth, height: window.innerHeight }
  let idle: ReturnType<typeof setTimeout> | undefined
  let settling: ReturnType<typeof setTimeout> | undefined
  let folded = false
  watchRail()

  for (const gesture of ['touchmove', 'wheel', 'keydown', 'pointerdown'])
    window.addEventListener(gesture, () => (touched = true), { passive: true, capture: true })
  window.addEventListener(
    'scroll',
    () => {
      if (settling || Math.abs(window.scrollY - placedAt) <= 1) return
      if (placedAt >= 0 && !touched && anchor?.el.isConnected) return
      placedAt = -1
      clearTimeout(idle)
      idle = setTimeout(rememberAnchor, 120)
    },
    { passive: true },
  )
  window.addEventListener('resize', () => {
    const next: Size = { width: window.innerWidth, height: window.innerHeight }
    const fold = isFold(size, next)
    const wide = next.width !== size.width && shortSide(next) >= WIDE_SHORT_SIDE
    size = next
    updateRail()
    if (!fold && !wide && !settling) return
    folded ||= fold
    clearTimeout(idle)
    restoreAnchor()
    clearTimeout(settling)
    // Les pochettes et les marges se posent juste après : on remet la ligne une dernière fois.
    settling = setTimeout(() => {
      settling = undefined
      updateRail()
      restoreAnchor()
      if (folded) foldListeners.forEach((l) => l())
      folded = false
    }, 350)
  })
}
