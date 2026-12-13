<script setup lang="ts">
import Icon from '../components/Icon.vue'
import PhotoCapture from '../components/PhotoCapture.vue'
import { onBeforeUnmount, ref } from 'vue'
import type { OcrLine } from '../lib/ocrLines'
import { ocrEngineName, readTextFromPhoto, type OcrMode, type OcrProgress } from '../services/localOcr'
import { locale, plural, t } from '../i18n'

// Essai de la lecture SANS CLÉ (OCR sur l'appareil) : affiche le texte lu et le temps mis, pour juger
// sur de vraies photos avant de brancher cette lecture dans « Par photo », « Lire la couverture » et la Brocante.

const mode = ref<OcrMode>('tranches')
const photo = ref('')
const busy = ref(false)
const error = ref('')
const lines = ref<OcrLine[]>([])
const readMs = ref(0)
const loadMs = ref<number | undefined>()

// Avancement affiché pendant la lecture, avec un compteur de secondes (pour voir que ça ne bloque pas).
const status = ref('')
const elapsed = ref(0)
let timer: ReturnType<typeof setInterval> | undefined
onBeforeUnmount(() => clearInterval(timer))

function onProgress(p: OcrProgress) {
  if (p.step === 'download')
    status.value = t('Téléchargement du moteur : {got} / {total} Mo', {
      got: Math.round(p.loaded / 1e6),
      total: Math.round(p.total / 1e6),
    })
  else if (p.step === 'start') status.value = t('Démarrage du moteur…')
  else status.value = p.passes > 1 ? t('Lecture (sens {n} sur {total})…', { n: p.pass, total: p.passes }) : t('Lecture…')
}

async function onPhoto(dataUrl: string) {
  photo.value = dataUrl
  busy.value = true
  error.value = ''
  lines.value = []
  status.value = t('Lecture…')
  elapsed.value = 0
  const start = Date.now()
  clearInterval(timer)
  timer = setInterval(() => (elapsed.value = Math.round((Date.now() - start) / 1000)), 1000)
  try {
    const r = await readTextFromPhoto(dataUrl, mode.value, onProgress)
    lines.value = r.lines
    readMs.value = r.readMs
    if (r.loadMs !== undefined) loadMs.value = r.loadMs
  } catch (e) {
    error.value = t(e instanceof Error ? e.message : String(e))
  } finally {
    clearInterval(timer)
    busy.value = false
  }
}

const seconds = (ms: number) => (ms / 1000).toLocaleString(locale(), { maximumFractionDigits: 1 })

/** Le résultat à copier et envoyer (reste en français : destiné au développeur). */
function report(): string {
  return [
    `Lecture sans clé (essai) — ${ocrEngineName()} — mode ${mode.value}`,
    `Lecture : ${seconds(readMs.value)} s${loadMs.value !== undefined ? ` ; chargement du moteur : ${seconds(loadMs.value)} s` : ''}`,
    `Appareil : ${navigator.userAgent}`,
    ...lines.value.map((l) => `${Math.round(l.score * 100)} % — ${l.text}`),
  ].join('\n')
}
const copied = ref(false)
async function copy() {
  await navigator.clipboard?.writeText(report())
  copied.value = true
}
</script>

<template>
  <main class="page stack">
    <RouterLink to="/reglages" class="small"><Icon name="arrow-left" /> {{ t('Réglages') }}</RouterLink>
    <h1><Icon name="camera" /> {{ t('Lecture sans clé (essai)') }}</h1>
    <p class="small muted">
      {{
        t('Le texte de la photo est lu sur ton téléphone, sans clé et sans rien envoyer. Le moteur se télécharge une seule fois (≈ 25 Mo).')
      }}
      {{ t('Moteur : {name}.', { name: ocrEngineName() }) }}
    </p>
    <div class="segmented" role="radiogroup" :aria-label="t('Type de photo')">
      <button
        type="button"
        role="radio"
        :aria-checked="mode === 'tranches'"
        :class="{ on: mode === 'tranches' }"
        @click="mode = 'tranches'"
      >
        {{ t('Rangée vue par la tranche') }}
      </button>
      <button type="button" role="radio" :aria-checked="mode === 'face'" :class="{ on: mode === 'face' }" @click="mode = 'face'">
        {{ t('Couverture ou jaquette') }}
      </button>
    </div>
    <PhotoCapture :has-photo="!!photo" hd :label="photo ? t('Photo suivante') : t('Prendre la photo')" @photo="onPhoto" />
    <img v-if="photo" :src="photo" class="preview" alt="" />
    <p v-if="busy" class="notice small" role="status">
      {{ status }} <span class="muted">({{ elapsed }} s)</span>
    </p>
    <p v-if="error" class="notice notice-danger small">{{ error }}</p>
    <template v-if="!busy && photo && !error">
      <p class="small">
        <strong>{{ plural(lines.length, '{n} ligne de texte', '{n} lignes de texte') }}</strong>
        · {{ t('lecture : {s} s', { s: seconds(readMs) }) }}
        <template v-if="loadMs !== undefined"> · {{ t('chargement du moteur : {s} s', { s: seconds(loadMs) }) }}</template>
      </p>
      <ul class="stack lines">
        <li v-for="(l, i) in lines" :key="i" class="row card line">
          <span class="grow">{{ l.text }}</span>
          <span class="small muted">{{ Math.round(l.score * 100) }} %</span>
        </li>
      </ul>
      <button class="btn" type="button" @click="copy"><Icon name="copy" /> {{ copied ? t('✓ Copié') : t('Copier le résultat') }}</button>
    </template>
  </main>
</template>

<style scoped>
.preview {
  max-width: 100%;
  max-height: 240px;
  object-fit: contain;
  border-radius: 8px;
}
.lines {
  gap: 4px;
  margin: 0;
  padding: 0;
  list-style: none;
}
.line {
  padding: 8px 10px;
}
</style>
