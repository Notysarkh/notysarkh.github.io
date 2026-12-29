import { onBeforeUnmount, onMounted, ref, watch, type Ref } from 'vue'

// Le regard de Mwa : ses yeux clignent de temps en temps et suivent le doigt (ou la souris).
// Une minuterie de quelques secondes plutôt qu'une animation sans fin : rien ne tourne entre deux clignements (batterie).
// Rien ne bouge si le téléphone demande moins d'animations, ni quand l'appli n'est pas à l'écran.

export interface Point {
  x: number
  y: number
}

/** Direction du regard, de 0 (droit devant) à 1 (au bord de l'œil). À `far` pixels et au-delà, l'œil est au bord. */
export function gazeTo(from: Point, target: Point, far = 160): Point {
  const x = target.x - from.x
  const y = target.y - from.y
  const distance = Math.hypot(x, y)
  if (distance < 1) return { x: 0, y: 0 }
  const strength = Math.min(1, distance / far)
  return { x: (x / distance) * strength, y: (y / distance) * strength }
}

/** Attente avant le prochain clignement : irrégulière, sinon ça fait robot. */
export const nextBlink = (random = Math.random()) => 2500 + random * 4000

const BLINK_MS = 130
/** Doigt levé : le regard revient après ce délai. */
const REST_MS = 1500
/** Recherche : les yeux vont d'un côté à l'autre. */
const SWEEP_MS = 900

export function useGaze(el: Ref<Element | null | undefined>, mode: () => 'follow' | 'search' | 'still') {
  /** Où regarder ; null = le regard de repos du dessin. */
  const look = ref<Point | null>(null)
  const blinking = ref(false)
  let blinkTimer: ReturnType<typeof setTimeout> | undefined
  let restTimer: ReturnType<typeof setTimeout> | undefined
  let sweepTimer: ReturnType<typeof setInterval> | undefined
  let frame = 0
  let finger: Point | null = null
  let side = 1

  const calm = matchMedia('(prefers-reduced-motion: reduce)')
  const asleep = () => calm.matches || document.hidden || mode() === 'still'

  function planBlink() {
    blinkTimer = setTimeout(() => {
      if (!asleep()) {
        // Les deux yeux ensemble, jamais un clin d'œil.
        blinking.value = true
        setTimeout(() => (blinking.value = false), BLINK_MS)
      }
      planBlink()
    }, nextBlink())
  }

  function onMove(e: PointerEvent | TouchEvent) {
    if (asleep() || mode() !== 'follow') return
    const at = 'touches' in e ? e.touches[0] : e
    if (!at) return
    finger = { x: at.clientX, y: at.clientY }
    frame ||= requestAnimationFrame(() => {
      frame = 0
      const box = el.value?.getBoundingClientRect()
      if (!box || !finger) return
      look.value = gazeTo({ x: box.left + box.width / 2, y: box.top + box.height / 2 }, finger)
      clearTimeout(restTimer)
      restTimer = setTimeout(() => (look.value = null), REST_MS)
    })
  }
  function sweep() {
    if (asleep()) {
      look.value = null
      return
    }
    side = -side
    look.value = { x: side, y: -0.35 }
  }

  watch(
    mode,
    (m) => {
      clearInterval(sweepTimer)
      if (m === 'search') sweepTimer = setInterval(sweep, SWEEP_MS)
    },
    { immediate: true },
  )

  // touchmove en plus : pendant un défilement au doigt, le navigateur n'envoie plus de pointermove.
  const EVENTS = ['pointerdown', 'pointermove', 'touchmove'] as const
  const passive = { passive: true, capture: true }
  onMounted(() => {
    planBlink()
    for (const name of EVENTS) window.addEventListener(name, onMove, passive)
  })
  onBeforeUnmount(() => {
    clearTimeout(blinkTimer)
    clearTimeout(restTimer)
    clearInterval(sweepTimer)
    cancelAnimationFrame(frame)
    for (const name of EVENTS) window.removeEventListener(name, onMove, passive)
  })
  return { look, blinking }
}
