// Photo prise téléphone couché (02/01/2027). Sur un téléphone, l'appli reste debout (MainActivity.java et manifeste
// « telephone ») : l'image de la caméra arrive alors de côté. Comme un appareil photo, on regarde où est le bas grâce au
// capteur de mouvement, et on redresse la photo. Écran qui tourne encore (tablette, iPhone) : déjà droite, rien à faire.

export type Angle = 0 | 90 | 180 | 270

/**
 * De combien le téléphone est tourné (même sens que screen.orientation.angle), d'après la pesanteur sur ses deux axes.
 * Posé à plat ou en biais, on ne peut pas savoir : undefined, et le dernier angle sûr reste bon.
 */
export function heldAngle(x: number, y: number): Angle | undefined {
  const [ax, ay] = [Math.abs(x), Math.abs(y)]
  if (Math.max(ax, ay) < 4 || Math.min(ax, ay) * 1.5 > Math.max(ax, ay)) return undefined
  if (ax > ay) return x > 0 ? 90 : 270
  return y > 0 ? 0 : 180
}

/** Le quart de tour à rendre à l'image (sens des aiguilles d'une montre). `held` : téléphone ; `screen` : écran. */
export const uprightTurn = (held: number, screen: number): Angle => ((screen - held + 720) % 360) as Angle

let held: Angle | undefined
let watchers = 0
function onMotion(e: DeviceMotionEvent) {
  const g = e.accelerationIncludingGravity
  if (g?.x == null || g.y == null) return
  held = heldAngle(g.x, g.y) ?? held
}

/** À appeler quand la caméra s'ouvre ; renvoie la fonction qui arrête (le capteur ne sert pas le reste du temps). */
export function watchHeld(): () => void {
  if (watchers++ === 0) {
    held = undefined
    globalThis.addEventListener?.('devicemotion', onMotion)
  }
  let on = true
  return () => {
    if (!on) return
    on = false
    if (--watchers === 0) globalThis.removeEventListener?.('devicemotion', onMotion)
  }
}

/** Le quart de tour à rendre à l'image en ce moment ; 0 si le téléphone ne dit rien. */
export function currentTurn(): Angle {
  const screenAngle = globalThis.screen?.orientation?.angle ?? 0
  return held === undefined ? 0 : uprightTurn(held, screenAngle)
}
