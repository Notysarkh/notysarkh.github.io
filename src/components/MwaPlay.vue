<script setup lang="ts">
import { computed, onBeforeUnmount, ref, watch } from 'vue'
import { ANTICS } from '../lib/antics'
import { playVoice } from '../lib/feedback'
import { mood } from '../services/mood'
import Mwa, { type MwaFace } from './Mwa.vue'

// La seule Mwa de l'écran (bandeau ou accueil). Son regard dit ce qui se passe (services/mood.ts).
// Elle fait une pitrerie quand on la touche. Un clin d'œil caché : aucune fonction, donc rien à annoncer
// aux lecteurs d'écran. Toucher encore pendant l'animation passe à la suivante.

const box = ref<HTMLElement>()
/** Regard de la pitrerie en cours. */
const playing = ref<MwaFace>()
const face = computed(() => playing.value ?? mood.value)
let next = 0
let moving: Animation | undefined
let timers: ReturnType<typeof setTimeout>[] = []

function stop() {
  moving?.cancel()
  timers.forEach(clearTimeout)
  timers = []
  playing.value = undefined
}
// Il se passe quelque chose pendant une pitrerie : c'est ça qu'elle montre.
watch(mood, stop)

function play(index = next) {
  stop()
  // « Moins d'animations » sur le téléphone : elle sourit des yeux, sans bouger.
  if (matchMedia('(prefers-reduced-motion: reduce)').matches) {
    playing.value = 'happy'
    playVoice('ok')
    timers = [setTimeout(stop, 1000)]
    return
  }
  const antic = ANTICS[index]
  next = (index + 1) % ANTICS.length
  playVoice(antic.sound)
  moving = box.value?.animate(antic.frames, antic.duration)
  timers = antic.faces.map((f) => setTimeout(() => (playing.value = f.face), f.at))
  timers.push(setTimeout(stop, antic.end))
}

onBeforeUnmount(stop)
defineExpose({ play })
</script>

<template>
  <span class="mwa-play" @click="play()">
    <span ref="box" class="body"><Mwa :face="face" /></span>
  </span>
</template>

<style scoped>
/* Zone à toucher plus large que le dessin, sans changer la mise en page. */
.mwa-play {
  flex: none;
  padding: 8px;
  margin: -8px;
  cursor: pointer;
  user-select: none;
  touch-action: manipulation;
  -webkit-tap-highlight-color: transparent;
}
.body {
  display: block;
}
/* La même taille sur l'accueil et dans le bandeau (demande du 30/12/2026). */
.body :deep(.mwa) {
  width: var(--mwa-size);
}
</style>
