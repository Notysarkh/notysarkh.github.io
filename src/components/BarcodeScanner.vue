<script setup lang="ts">
import { isAppHidden, onAppVisibility } from '../lib/appVisible'
import Icon from './Icon.vue'
import { computed, onBeforeUnmount, onMounted, ref } from 'vue'
import { createScanFilter, type Detection } from '../lib/scanFilter'
import { unlockAudio } from '../lib/feedback'
import { perf, recordScanFrame } from '../services/perf'
import { cameraErrorMessage, closeCamera, isCameraDead, openCamera, hasTorch, setTorch } from '../lib/camera'
import { onFold } from '../services/foldable'
import { wakeGameUpc } from '../services/gameUpc'
import { recoverIfUpdated } from '../services/updates'
import { t } from '../i18n'

// Lecteur de code-barres par la caméra.
//
// - Sur Android (Chrome), on utilise le lecteur intégré au navigateur (rapide).
// - Ailleurs (iPhone, Firefox…), on charge le moteur ZXing, embarqué dans l'appli (marche hors ligne).
// - Un code n'est accepté que s'il est lu 2 fois de suite et que sa clé de contrôle est bonne :
//   cela évite presque toutes les erreurs de lecture.

const props = defineProps<{
  paused?: boolean
  compact?: boolean
  /** On peut y scanner des jeux de société : GameUPC est réveillé dès l'ouverture de la caméra. */
  boards?: boolean
}>()
const emit = defineEmits<{ detected: [code: string]; resume: [] }>()

type Detector = { detect(source: HTMLCanvasElement | ImageBitmap): Promise<Detection[]> }
/** Le lecteur de codes-barres intégré au navigateur (Chrome Android), quand il existe. */
type NativeDetector = { new (options: { formats: string[] }): Detector; getSupportedFormats(): Promise<string[]> }

const FORMATS = ['ean_13', 'ean_8', 'upc_a', 'upc_e']

let detectorPromise: Promise<Detector> | null = null

/** Prépare le lecteur (une seule fois). */
function getDetector(): Promise<Detector> {
  detectorPromise ??= (async () => {
    const Native = (globalThis as { BarcodeDetector?: NativeDetector }).BarcodeDetector
    if (Native) {
      try {
        const supported: string[] = await Native.getSupportedFormats()
        if (supported.includes('ean_13')) {
          perf.scanner.engine = 'natif'
          return new Native({ formats: FORMATS }) as Detector
        }
      } catch {
        // on bascule sur ZXing
      }
    }
    let engine: [typeof import('barcode-detector/ponyfill'), string]
    try {
      engine = [await import('barcode-detector/ponyfill'), (await import('zxing-wasm/reader/zxing_reader.wasm?url')).default]
    } catch (e) {
      // Échec : on pourra réessayer (sans garder l'échec en mémoire). Nouvelle version arrivée entre-temps : on recharge l'écran.
      detectorPromise = null
      recoverIfUpdated()
      throw e
    }
    const [{ BarcodeDetector, prepareZXingModule }, wasmUrl] = engine
    prepareZXingModule({
      overrides: { locateFile: (path: string, prefix: string) => (path.endsWith('.wasm') ? wasmUrl : prefix + path) },
    })
    perf.scanner.engine = 'ZXing'
    return new BarcodeDetector({ formats: FORMATS as never }) as Detector
  })()
  return detectorPromise
}

const video = ref<HTMLVideoElement>()
const status = ref<'idle' | 'starting' | 'running' | 'error'>('idle')
const errorMessage = ref('')
const torchAvailable = ref(false)
const torchOn = ref(false)
const flash = ref('')

let stream: MediaStream | null = null
/** Augmente à chaque arrêt : une ouverture qui aboutit après un arrêt est aussitôt refermée. */
let generation = 0
let timer: ReturnType<typeof setTimeout> | undefined
const accept = createScanFilter()

async function start() {
  if (status.value === 'starting' || status.value === 'running') return
  unlockAudio()
  if (props.boards) wakeGameUpc()
  status.value = 'starting'
  errorMessage.value = ''
  const mine = ++generation
  try {
    const s = await openCamera({ width: 1280, height: 720 }, stop)
    // Arrêté (ou écran quitté) pendant l'ouverture : on referme tout de suite, sinon la caméra resterait prise.
    if (mine !== generation || !video.value) {
      closeCamera(s)
      return
    }
    stream = s
    const v = video.value
    v.srcObject = stream
    await v.play()
    const track = stream.getVideoTracks()[0]
    // Caméra reprise par une autre appli (appareil photo…) : on s'arrête proprement et on la rallumera au retour.
    track.addEventListener('ended', () => {
      if (stream !== s) return
      stop()
      resumeOnVisible = true
    })
    torchAvailable.value = hasTorch(stream)
    await getDetector()
    status.value = 'running'
    lastUse = Date.now()
    tick()
  } catch (e) {
    stop()
    status.value = 'error'
    errorMessage.value = cameraErrorMessage(e)
  }
}

/** « Scanner un code-barres » : la pause d'un code d'avant (tapé, ou lu avant l'arrêt) ne vaut plus. */
function open() {
  emit('resume')
  void start()
}

function stop() {
  generation++
  clearTimeout(timer)
  closeCamera(stream)
  stream = null
  torchOn.value = false
  if (status.value !== 'error') status.value = 'idle'
}

// Vitesse et ménagement du téléphone :
// - on n'analyse que la bande centrale de l'image (là où est le cadre), réduite :
//   720 pixels de large pour le lecteur intégré au navigateur (préparée par le navigateur lui-même),
//   960 pour le moteur ZXing ;
// - lecteur intégré (travaille à côté de l'appli, sans la bloquer) : l'analyse suivante démarre peu après
//   (la moitié du temps de la précédente, au moins 50 ms) ;
// - moteur ZXing (travaille dans l'appli elle-même) : on attend au moins 2 fois le temps de la précédente
//   (minimum 200 ms) : un téléphone lent analyse moins souvent au lieu d'être saturé ;
// - on fait une courte pause (0,6 s) dès que tu touches l'écran ailleurs que sur la vidéo,
//   pour que tes boutons répondent tout de suite.
const crop = document.createElement('canvas')
let pausedUntil = 0
function onPointerDown(e: PointerEvent) {
  lastUse = Date.now()
  if (!(e.target instanceof Element) || !e.target.closest('.viewport') || e.target.closest('.cam-tools')) pausedUntil = Date.now() + 600
}

/** La bande centrale de l'image vidéo, réduite. */
async function grabBand(v: HTMLVideoElement, native: boolean): Promise<HTMLCanvasElement | ImageBitmap> {
  const vw = v.videoWidth
  const vh = v.videoHeight
  const cw = vw * 0.9
  const ch = vh * 0.5
  const scale = Math.min(1, (native ? 720 : 960) / cw)
  const w = Math.round(cw * scale)
  const h = Math.round(ch * scale)
  if (native && typeof createImageBitmap === 'function') {
    try {
      return await createImageBitmap(v, vw * 0.05, vh * 0.25, cw, ch, { resizeWidth: w, resizeHeight: h, resizeQuality: 'medium' })
    } catch {
      // navigateur qui ne sait pas découper ainsi : on passe par le canevas
    }
  }
  crop.width = w
  crop.height = h
  crop.getContext('2d', { willReadFrequently: true })!.drawImage(v, vw * 0.05, vh * 0.25, cw, ch, 0, 0, w, h)
  return crop
}

// Caméra oubliée (24/12/2026) : elle s'éteint après 2 minutes sans code lu ni geste. Le bouton « Scanner » la rallume.
const IDLE_MS = 120_000
let lastUse = 0

async function tick() {
  if (status.value !== 'running') return
  if (Date.now() - lastUse > IDLE_MS) return stop()
  const v = video.value
  const native = perf.scanner.engine === 'natif'
  let delay = native ? 50 : 200
  if (!props.paused && v && v.readyState >= 2 && v.videoWidth && Date.now() >= pausedUntil && !isAppHidden()) {
    const start = performance.now()
    let grabMs = 0
    try {
      const detector = await getDetector()
      const image = await grabBand(v, native)
      grabMs = performance.now() - start
      try {
        handle(accept(await detector.detect(image), { x: image.width / 2, y: image.height / 2 }))
      } finally {
        if (typeof ImageBitmap !== 'undefined' && image instanceof ImageBitmap) image.close()
      }
    } catch {
      // image illisible : on passe à la suivante
    }
    const took = performance.now() - start
    delay = native ? Math.max(50, took * 0.5) : Math.max(200, took * 2)
    recordScanFrame(took, delay, grabMs)
  }
  timer = setTimeout(tick, delay)
}

function handle(code: string | undefined) {
  if (!code) return
  lastUse = Date.now()
  flash.value = code
  setTimeout(() => (flash.value = ''), 900)
  emit('detected', code)
}

async function toggleTorch() {
  torchOn.value = await setTorch(stream, !torchOn.value)
}

// On coupe la caméra quand l'appli passe en arrière-plan (économie de batterie), et on la rallume au retour.
let resumeOnVisible = false
let stopVisibility = () => {}
function onVisibility() {
  if (isAppHidden() && status.value === 'running') {
    resumeOnVisible = true
    stop()
  } else if (!isAppHidden() && resumeOnVisible) {
    resumeOnVisible = false
    // Petite pause : l'appareil photo du téléphone met parfois un instant à relâcher la caméra.
    setTimeout(() => void start(), 400)
  }
}

// Téléphone pliant : plié ou déplié pendant le scan, il peut couper la caméra. On la rallume, le scan continue.
let foldTimer: ReturnType<typeof setTimeout> | undefined
function afterFold() {
  clearTimeout(foldTimer)
  foldTimer = setTimeout(() => {
    if (isAppHidden()) return
    if (status.value === 'running' && isCameraDead(stream)) stop()
    else if (!(status.value === 'idle' && resumeOnVisible)) return
    resumeOnVisible = false
    void start()
  }, 800)
}
let stopFold = () => {}

onMounted(() => {
  stopVisibility = onAppVisibility(onVisibility)
  stopFold = onFold(afterFold)
  document.addEventListener('pointerdown', onPointerDown, { capture: true, passive: true })
})
onBeforeUnmount(() => {
  stopVisibility()
  stopFold()
  clearTimeout(foldTimer)
  document.removeEventListener('pointerdown', onPointerDown, { capture: true })
  stop()
})

/** L'image que voit la caméra en ce moment (JPEG), ou null si elle est éteinte : pour lire une boîte. */
function snapshot(): string | null {
  const v = video.value
  if (status.value !== 'running' || !v?.videoWidth) return null
  const scale = Math.min(1, 1568 / Math.max(v.videoWidth, v.videoHeight))
  const c = document.createElement('canvas')
  c.width = Math.round(v.videoWidth * scale)
  c.height = Math.round(v.videoHeight * scale)
  c.getContext('2d')?.drawImage(v, 0, 0, c.width, c.height)
  return c.toDataURL('image/jpeg', 0.85)
}

/** L'image est à l'écran : une réponse posée dessus se voit. */
const running = computed(() => status.value === 'running')

defineExpose({ start, stop, snapshot, running })
</script>

<template>
  <div class="scanner">
    <div class="viewport" :class="{ hidden: status !== 'running' && status !== 'starting', compact }">
      <video ref="video" muted playsinline></video>
      <div class="guide" :class="{ ok: !!flash }"></div>
      <!-- L'écran qui donne sa réponse sur l'image (`answer`) n'a pas besoin du code lu : un ✓ ferait croire à un oui. -->
      <div v-if="flash && !$slots.answer" class="flash">✓ {{ flash }}</div>
      <button v-if="paused && status === 'running'" class="paused" @click="emit('resume')">
        {{ t('Touchez pour scanner le suivant') }}
      </button>
      <slot name="answer"></slot>
      <!-- Après « Touchez pour scanner le suivant », qui couvre l'image : la lampe et l'arrêt restent touchables. -->
      <div v-if="status === 'running'" class="cam-tools">
        <button
          v-if="torchAvailable"
          class="cam-tool"
          :class="{ on: torchOn }"
          type="button"
          :aria-pressed="torchOn"
          :aria-label="t('Lampe')"
          @click="toggleTorch"
        >
          <Icon name="torch" />
        </button>
        <slot name="tools"></slot>
        <button class="cam-tool stop" type="button" :aria-label="t('Arrêter le scan')" @click="stop">{{ t('Arrêter') }}</button>
      </div>
      <div v-if="status === 'starting'" class="starting">{{ t('Démarrage de la caméra…') }}</div>
    </div>

    <button v-if="status === 'idle' || status === 'error'" class="btn btn-primary btn-big" @click="open">
      <Icon name="camera" /> {{ status === 'error' ? t('Relancer la caméra') : t('Scanner un code-barres') }}
    </button>
    <p v-if="status === 'error'" class="notice notice-danger">{{ errorMessage }}</p>
  </div>
</template>

<style scoped>
.scanner {
  display: flex;
  flex-direction: column;
  gap: 8px;
}
.viewport {
  position: relative;
  width: 100%;
  aspect-ratio: 4 / 3;
  max-height: 45vh;
  background: #000;
  border-radius: var(--radius);
  overflow: hidden;
}
.viewport.compact {
  max-height: 26vh;
}
.viewport.hidden {
  display: none;
}
video {
  width: 100%;
  height: 100%;
  object-fit: cover;
}
.guide {
  position: absolute;
  left: 10%;
  right: 10%;
  top: 32%;
  bottom: 32%;
  border: 3px solid rgba(255, 255, 255, 0.85);
  border-radius: var(--radius-sm);
  box-shadow: 0 0 0 2px rgba(0, 0, 0, 0.35);
  transition: border-color 0.15s;
}
.guide.ok {
  border-color: #4ade80;
}
.flash {
  position: absolute;
  left: 50%;
  bottom: 12px;
  transform: translateX(-50%);
  background: #166534;
  color: #fff;
  padding: 6px 14px;
  border-radius: 999px;
  font-weight: 700;
}
.paused,
.starting {
  position: absolute;
  inset: 0;
  display: flex;
  align-items: center;
  justify-content: center;
  background: rgba(0, 0, 0, 0.6);
  color: #fff;
  font: inherit;
  font-size: 1.1rem;
  font-weight: 700;
  border: 0;
  cursor: pointer;
  padding: 16px;
  text-align: center;
}
</style>
