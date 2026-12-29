<script setup lang="ts">
import Icon from './Icon.vue'
import { computed, nextTick, onBeforeUnmount, onMounted, ref } from 'vue'
import { photoToThumbnail, videoToThumbnail } from '../lib/image'
import { cameraErrorMessage, canFilm2160, closeCamera, hasTorch, isCameraDead, openCamera, setTorch } from '../lib/camera'
import { onFold } from '../services/foldable'
import { can2160, photoSize, prepareRead, wants2160 } from '../services/photoReader'
import { saveSetting } from '../services/settings'
import { t } from '../i18n'

// Photo de pochette : ouvre directement la caméra DANS l'appli (au lieu du sélecteur de fichiers,
// que certains téléphones Android affichent même quand on demande la caméra).
// En secours, on peut toujours choisir une image existante.

const props = defineProps<{
  hasPhoto: boolean
  /** Grande image (lecture des titres par l'IA) au lieu d'une petite vignette. */
  hd?: boolean
  /** Texte du bouton (par défaut « Prendre une photo »). */
  label?: string
  /** Taille maximale de l'image (pixels) ; par défaut 320 (vignette), 1568 avec hd, celle du lecteur choisi avec reads. */
  maxSize?: number
  /** La photo sera lue (Claude ou téléphone) : en lecture offerte, l'accord est demandé avant d'ouvrir la caméra. */
  reads?: boolean
  /** Petits boutons (dans une carte). */
  small?: boolean
  disabled?: boolean
}>()
const maxSize = () => props.maxSize ?? (props.reads ? photoSize() : props.hd ? 1568 : 320)
const emit = defineEmits<{ photo: [dataUrl: string] }>()

const video = ref<HTMLVideoElement>()
const fileInput = ref<HTMLInputElement>()
/** « Choisir une image » : l'accord d'abord (lecture offerte), puis le sélecteur de fichiers. */
async function chooseFile() {
  if (props.reads && !(await prepareRead())) return
  fileInput.value?.click()
}
const actions = ref<HTMLElement>()
const open = ref(false)
const error = ref('')
let stream: MediaStream | null = null
let generation = 0

async function start() {
  if (props.reads && !(await prepareRead())) return
  error.value = ''
  open.value = true
  const mine = ++generation
  const side = props.reads && wants2160() ? 3840 : props.hd ? 1920 : 1280
  try {
    const s = await openCamera({ width: side, height: side }, cancel)
    await nextTick()
    // Annulé (ou écran quitté) pendant l'ouverture : on referme tout de suite.
    if (mine !== generation || !video.value) {
      closeCamera(s)
      return
    }
    stream = s
    video.value.srcObject = stream
    await video.value!.play()
    torchAvailable.value = hasTorch(s)
    fine.value = canFilm2160(s)
    // L'aperçu et le bouton « Prendre la photo » tiennent dans l'écran : on y descend, sans avoir à faire défiler.
    actions.value?.scrollIntoView({ block: 'end', behavior: 'smooth' })
  } catch (e) {
    stop()
    open.value = false
    error.value = `${cameraErrorMessage(e)} ${t('Tu peux aussi choisir une image existante.')}`
  }
}

function stop() {
  generation++
  closeCamera(stream)
  stream = null
  torchAvailable.value = false
  torchOn.value = false
}

const torchAvailable = ref(false)
const torchOn = ref(false)
async function toggleTorch() {
  torchOn.value = await setTorch(stream, !torchOn.value)
}

/** La caméra ouverte sait filmer en 2160p. */
const fine = ref(true)
const allows2160 = computed(() => can2160() && fine.value)
/** 1080p ou 2160p : la caméra se rouvre avec l'autre taille, la lampe reste comme elle était. */
async function setQuality(on: boolean) {
  if (on === wants2160() || (on && !allows2160.value)) return
  await saveSetting('photo2160', on)
  const lit = torchOn.value
  stop()
  await start()
  if (lit && torchAvailable.value) torchOn.value = await setTorch(stream, true)
}

function shoot() {
  const v = video.value
  if (!v?.videoWidth) return
  emit('photo', videoToThumbnail(v, maxSize()))
  stop()
  open.value = false
}

function cancel() {
  stop()
  open.value = false
}

async function onFile(event: Event) {
  const input = event.target as HTMLInputElement
  const file = input.files?.[0]
  // Vidé tout de suite : la même image peut être choisie une 2e fois.
  input.value = ''
  if (!file) return
  error.value = ''
  try {
    emit('photo', await photoToThumbnail(file, maxSize()))
  } catch {
    error.value = t('Lecture de la photo impossible.')
  }
}

// Téléphone pliant : plié ou déplié pendant la visée, il peut couper la caméra. On la rallume.
let foldTimer: ReturnType<typeof setTimeout> | undefined
let stopFold = () => {}
onMounted(() => {
  stopFold = onFold(() => {
    clearTimeout(foldTimer)
    foldTimer = setTimeout(() => {
      if (!open.value || !stream || !isCameraDead(stream)) return
      stop()
      void start()
    }, 800)
  })
})
defineExpose({ start })
onBeforeUnmount(() => {
  stopFold()
  clearTimeout(foldTimer)
  stop()
})
</script>

<template>
  <div class="stack">
    <div v-if="open" class="camera">
      <div class="view">
        <video ref="video" muted playsinline></video>
        <div class="tools">
          <button
            v-if="torchAvailable"
            class="tool"
            :class="{ on: torchOn }"
            type="button"
            :aria-pressed="torchOn"
            :aria-label="t('Lampe')"
            @click="toggleTorch"
          >
            <Icon name="torch" />
          </button>
          <div v-if="reads" class="quality" role="radiogroup" :aria-label="t('Taille de la photo')">
            <button
              class="tool"
              :class="{ on: !wants2160() }"
              type="button"
              role="radio"
              :aria-checked="!wants2160()"
              @click="setQuality(false)"
            >
              1080p
            </button>
            <button
              class="tool"
              :class="{ on: wants2160() }"
              type="button"
              role="radio"
              :aria-checked="wants2160()"
              :disabled="!allows2160"
              :title="can2160() ? undefined : t('2160p : avec ta clé Claude, ou lue par le téléphone')"
              @click="setQuality(true)"
            >
              2160p
            </button>
          </div>
        </div>
      </div>
      <div ref="actions" class="row actions">
        <button class="btn btn-primary grow" type="button" @click="shoot"><Icon name="camera" /> {{ t('Prendre la photo') }}</button>
        <button class="btn" type="button" @click="cancel">{{ t('Annuler') }}</button>
      </div>
    </div>
    <div v-else class="photo-row" :class="{ small }">
      <button class="btn photo-btn" :class="{ 'btn-small': small }" type="button" :disabled="disabled" @click="start">
        <Icon name="camera" /> {{ props.label ?? (props.hasPhoto ? t('Reprendre la photo') : t('Prendre une photo')) }}
      </button>
      <button class="btn photo-btn" :class="{ 'btn-small': small }" type="button" :disabled="disabled" @click="chooseFile">
        <Icon name="image" /> {{ t('Choisir une image') }}
      </button>
      <input ref="fileInput" type="file" accept="image/*" hidden @change="onFile" />
    </div>
    <p v-if="error" class="notice notice-warn small">{{ error }}</p>
  </div>
</template>

<style scoped>
/* Les deux boutons ont la même taille ; sur un écran étroit, ils passent l'un sous l'autre plutôt que de couper leur texte. */
.photo-row {
  display: grid;
  grid-template-columns: repeat(auto-fit, minmax(min(100%, 14rem), 1fr));
  gap: 8px;
}
.photo-row.small {
  display: flex;
  flex-wrap: wrap;
}
.photo-row.small .btn {
  flex: 1 1 auto;
}
.actions {
  scroll-margin-bottom: calc(var(--nav-height) + env(safe-area-inset-bottom) + 12px);
}
.camera {
  display: flex;
  flex-direction: column;
  gap: 8px;
}
/* Lampe et taille : posées sur l'aperçu, pour ne pas prendre de hauteur. */
.view {
  position: relative;
}
.tools {
  position: absolute;
  inset: 8px 8px auto;
  display: flex;
  gap: 8px;
}
.quality {
  display: flex;
  margin-left: auto;
  border-radius: 22px;
  background: rgb(0 0 0 / 65%);
}
.tool {
  min-width: 44px;
  height: 44px;
  padding: 0 14px;
  border: 0;
  border-radius: 22px;
  background: rgb(0 0 0 / 65%);
  color: #fff;
  font: inherit;
  font-size: 0.875rem;
  font-weight: 600;
}
.quality .tool {
  background: none;
}
.tools .tool.on {
  background: #fff;
  color: #000;
}
.tool:disabled {
  color: rgb(255 255 255 / 55%);
}
/* L'aperçu laisse toujours la place au bouton « Prendre la photo » au-dessus de la barre du bas. */
video {
  display: block;
  width: 100%;
  height: clamp(180px, calc(100dvh - var(--nav-height) - env(safe-area-inset-bottom) - 110px), 60vh);
  background: #000;
  border-radius: var(--radius);
  object-fit: cover;
}
</style>
