<script setup lang="ts">
import { computed, onBeforeUnmount, onMounted, ref } from 'vue'
import type { Cd } from '../db/types'
import { t } from '../i18n'
import { isAppHidden, onAppVisibility } from '../lib/appVisible'
import { canTune } from '../lib/jellyfin'
import { commandPlaying, lookPlaying, nowPlaying, skip } from '../services/nowPlaying'
import { settings } from '../services/settings'
import CoverImage from './CoverImage.vue'
import Icon from './Icon.vue'
import PlayerTuning from './PlayerTuning.vue'

// Mini lecteur de l'accueil (02/01/2027) : la lecture lancée chez soi, ses commandes, et le retour à sa fiche.
// Monté seulement tant qu'une lecture lancée depuis MediaMwa dure : sinon, le serveur n'est pas interrogé.

const REFRESH = 3000

const props = defineProps<{ all: readonly Cd[] }>()
const error = ref('')
const busy = ref(false)
/** Volume, langue et sous-titres dépliés. */
const tuning = ref(false)
let timer: ReturnType<typeof setTimeout> | undefined
let closed = false

const launched = computed(() => settings.launched)
/** La fiche de départ, si c'est bien elle qui passe (la télé a pu lancer autre chose). */
const cd = computed(() => {
  const l = launched.value
  return l && nowPlaying.value?.ids.some((id) => l.ids.includes(id)) ? props.all.find((x) => x.id === l.cd) : undefined
})

async function refresh() {
  clearTimeout(timer)
  // Serveur muet (Wi-Fi coupé, sorti de la maison) : on montre la dernière lecture connue, et on redemande.
  if (!isAppHidden() && !busy.value) await lookPlaying().catch(() => {})
  clearTimeout(timer)
  if (!closed && launched.value) timer = setTimeout(refresh, REFRESH)
}
async function send(what: Parameters<typeof commandPlaying>[0]) {
  busy.value = true
  error.value = ''
  try {
    await commandPlaying(what)
  } catch (e) {
    error.value = e instanceof Error ? e.message : String(e)
  } finally {
    busy.value = false
  }
}
/** Un film ou un épisode, si le lecteur le permet : reculer et avancer, autour de la pause. */
const jumps = computed(() => launched.value?.media === 'video' && !!nowPlaying.value?.time)
/** Sans attendre la réponse du précédent : plusieurs appuis s'ajoutent. */
async function move(seconds: number) {
  error.value = ''
  await skip(seconds).catch((e: unknown) => (error.value = e instanceof Error ? e.message : String(e)))
}

const unwatch = onAppVisibility(() => void refresh())
onMounted(refresh)
onBeforeUnmount(() => {
  closed = true
  clearTimeout(timer)
  unwatch()
})
</script>

<template>
  <section v-if="nowPlaying && launched" class="now" :aria-label="t('En cours de lecture')">
    <div class="line">
      <component :is="cd ? 'RouterLink' : 'div'" :to="cd ? launched.path : undefined" class="what">
        <CoverImage v-if="cd" :urls="cd.coverUrls" :photo="cd.coverPhoto" :label="cd.title" class="pic" />
        <span class="names">
          <strong>{{ nowPlaying.playing }}</strong>
          <span class="small muted">{{ nowPlaying.paused ? `${nowPlaying.name} · ${t('En pause')}` : nowPlaying.name }}</span>
        </span>
      </component>
      <button
        v-if="canTune(nowPlaying.tuning)"
        type="button"
        class="key"
        :aria-label="t('Volume et langue')"
        :aria-expanded="tuning"
        @click="tuning = !tuning"
      >
        <Icon name="sliders" />
      </button>
      <button
        v-if="!jumps"
        type="button"
        class="key"
        :disabled="busy"
        :aria-label="nowPlaying.paused ? t('Reprendre') : t('Pause')"
        @click="send('PlayPause')"
      >
        <Icon :name="nowPlaying.paused ? 'play' : 'pause'" />
      </button>
      <button
        v-if="launched.media === 'cd'"
        type="button"
        class="key"
        :disabled="busy"
        :aria-label="t('Titre suivant')"
        @click="send('NextTrack')"
      >
        <Icon name="next" />
      </button>
      <button type="button" class="key" :disabled="busy" :aria-label="t('Arrêter')" @click="send('Stop')"><Icon name="stop" /></button>
    </div>
    <div v-if="jumps" class="line jumps">
      <button type="button" class="key" :aria-label="t('Reculer de 10 secondes')" @click="move(-10)"><Icon name="back" /> 10</button>
      <button
        type="button"
        class="key main"
        :disabled="busy"
        :aria-label="nowPlaying.paused ? t('Reprendre') : t('Pause')"
        @click="send('PlayPause')"
      >
        <Icon :name="nowPlaying.paused ? 'play' : 'pause'" />
      </button>
      <button type="button" class="key" :aria-label="t('Avancer de 30 secondes')" @click="move(30)">30 <Icon name="ahead" /></button>
    </div>
    <PlayerTuning v-if="tuning" :player="nowPlaying" class="tuning" />
    <p v-if="error" class="small error" role="alert">{{ error }}</p>
    <span v-if="nowPlaying.done !== undefined" class="bar" aria-hidden="true"
      ><span :style="{ width: `${nowPlaying.done * 100}%` }"
    /></span>
  </section>
</template>

<style scoped>
/* Sous les raccourcis ; sur un petit écran, il reste visible au-dessus des onglets. */
.now {
  position: sticky;
  bottom: calc(var(--nav-height) + env(safe-area-inset-bottom) + 8px);
  z-index: 3;
  overflow: hidden;
  border-radius: 16px;
  background: var(--surface-2);
  /* Posé sur les tuiles d'un petit écran, il s'en détache. */
  box-shadow: 0 4px 16px rgba(0, 0, 0, 0.28);
}
.line {
  display: flex;
  align-items: center;
  padding: 8px 6px 8px 8px;
}
.what {
  display: flex;
  flex: 1;
  align-items: center;
  gap: 10px;
  min-width: 0;
  min-height: 44px;
  color: inherit;
  text-decoration: none;
}
.pic.cover {
  flex: none;
  width: 44px;
  height: 44px;
  border-radius: 8px;
}
.names {
  display: flex;
  flex-direction: column;
  min-width: 0;
}
.names > * {
  overflow: hidden;
  white-space: nowrap;
  text-overflow: ellipsis;
}
.what > .names:first-child {
  padding-left: 8px;
}
.key {
  display: grid;
  flex: none;
  place-items: center;
  width: 42px;
  height: 44px;
  border: 0;
  border-radius: 999px;
  background: none;
  color: inherit;
  font-size: 1.35rem;
  cursor: pointer;
}
.key:disabled {
  opacity: 0.45;
}
.jumps {
  justify-content: center;
  gap: 18px;
  padding: 0 8px 8px;
}
.jumps .key {
  display: flex;
  align-items: center;
  justify-content: center;
  gap: 4px;
  width: 72px;
  font: inherit;
  font-weight: 600;
}
.jumps .key :deep(svg) {
  font-size: 1.35rem;
}
.jumps .main {
  background: var(--surface);
}
/* Mêmes menus que dans le volet, sur un fond plus clair : ils gardent leur contour. */
.tuning {
  padding: 0 14px 14px;
}
.tuning :deep(select),
.pic.cover {
  background-color: var(--surface);
}
.error {
  margin: 0;
  padding: 0 14px 10px;
  color: var(--danger);
}
.bar {
  position: absolute;
  right: 0;
  bottom: 0;
  left: 0;
  height: 3px;
}
.bar > span {
  display: block;
  height: 100%;
  background: var(--primary);
}
</style>
