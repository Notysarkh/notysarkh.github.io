<script setup lang="ts">
import { computed, onBeforeUnmount, ref } from 'vue'
import { t } from '../i18n'
import { NO_SUBTITLE, type Player } from '../lib/jellyfin'
import { trackNames } from '../lib/trackNames'
import { tune } from '../services/jellyfin'
import Icon from './Icon.vue'

// Volume, langue et sous-titres de ce qui passe chez soi (02/01/2027) : dans le volet de la fiche et le mini lecteur.
// Seulement ce que le lecteur accepte (lib/jellyfin.ts, tuningOf).

const props = defineProps<{ player: Player }>()

/** Jellyfin ne dit le nouveau réglage qu'au bout d'une dizaine de secondes : d'ici là, on montre ce qui a été demandé. */
const PATIENCE = 15_000
type What = Parameters<typeof tune>[1]
const wanted = ref<Partial<Record<What, number>>>({})
const error = ref('')
const timers: Partial<Record<What, ReturnType<typeof setTimeout>>> = {}

const tuning = computed(() => props.player.tuning)
const volume = computed(() => wanted.value.SetVolume ?? tuning.value.volume)
const audio = computed(() => wanted.value.SetAudioStreamIndex ?? tuning.value.audioNow)
const subtitle = computed(() => wanted.value.SetSubtitleStreamIndex ?? tuning.value.subtitleNow)
const audioNames = computed(() => trackNames(tuning.value.audio))
const subtitleNames = computed(() => trackNames(tuning.value.subtitles))

/** Le curseur glisse plus vite que le réseau : une demande à la fois, et la dernière valeur gagne. */
const sending = new Set<What>()
async function set(what: What, value: number) {
  wanted.value = { ...wanted.value, [what]: value }
  clearTimeout(timers[what])
  if (sending.has(what)) return
  sending.add(what)
  error.value = ''
  try {
    for (let sent: number | undefined; sent !== wanted.value[what];) {
      sent = wanted.value[what]!
      await tune(props.player.id, what, sent)
    }
    timers[what] = setTimeout(() => forget(what), PATIENCE)
  } catch (e) {
    error.value = e instanceof Error ? e.message : String(e)
    forget(what)
  } finally {
    sending.delete(what)
  }
}
function forget(what: What) {
  const rest = { ...wanted.value }
  delete rest[what]
  wanted.value = rest
}
const valueOf = (e: Event) => Number((e.target as HTMLInputElement | HTMLSelectElement).value)
onBeforeUnmount(() => Object.values(timers).forEach(clearTimeout))
</script>

<template>
  <div class="tune">
    <label v-if="volume !== undefined" class="volume">
      <Icon name="sound" />
      <input type="range" min="0" max="100" step="1" :value="volume" :aria-label="t('Volume')" @input="set('SetVolume', valueOf($event))" />
      <span class="small muted level">{{ volume }}</span>
    </label>
    <div v-if="tuning.audio.length || tuning.subtitles.length" class="tracks">
      <select
        v-if="tuning.audio.length"
        :value="audio"
        :aria-label="t('Langue audio')"
        @change="set('SetAudioStreamIndex', valueOf($event))"
      >
        <option v-for="(x, i) in tuning.audio" :key="x.index" :value="x.index">{{ audioNames[i] }}</option>
      </select>
      <select
        v-if="tuning.subtitles.length"
        :value="subtitle"
        :aria-label="t('Sous-titres')"
        @change="set('SetSubtitleStreamIndex', valueOf($event))"
      >
        <option :value="NO_SUBTITLE">{{ t('Sans sous-titres') }}</option>
        <option v-for="(x, i) in tuning.subtitles" :key="x.index" :value="x.index">
          {{ t('ST : {name}', { name: subtitleNames[i] }) }}
        </option>
      </select>
    </div>
    <p v-if="error" class="small error" role="alert">{{ error }}</p>
  </div>
</template>

<style scoped>
.tune {
  display: flex;
  flex-direction: column;
  gap: 8px;
}
.volume {
  display: flex;
  align-items: center;
  gap: 10px;
  min-height: 40px;
}
.volume input {
  flex: 1;
  min-width: 0;
}
/* Trois chiffres : le curseur ne bouge pas quand on passe de 9 à 100. */
.level {
  width: 2.2em;
  text-align: right;
}
.tracks {
  display: flex;
  gap: 8px;
}
.tracks select {
  flex: 1 1 0;
  min-width: 0;
}
.error {
  margin: 0;
  color: var(--danger);
}
</style>
