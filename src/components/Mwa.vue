<script setup lang="ts">
import { computed, useId } from 'vue'

// Mwa, la mascotte : « Le gardien » du logo (scripts/build-app-icons.mjs), avec six regards.
// Règles : seuls les yeux changent. Toujours deux yeux visibles, jamais de clin d'œil (trop proche d'autres marques),
// ni bouche ni pattes. Une seule par écran. Pas sur une perte de données, une sauvegarde ratée ou une suppression.
// Le dessin est décoratif : le texte à côté dit tout.

export type MwaFace = 'calm' | 'happy' | 'wide' | 'puzzled' | 'search' | 'asleep'

const props = withDefaults(defineProps<{ face?: MwaFace; size?: number }>(), { face: 'calm', size: 44 })

const id = useId()
const BODY =
  'M76 148Q76 112 112 112H150Q168 112 181 124L238 196Q256 212 274 196L331 124Q344 112 362 112H400Q436 112 436 148V384Q436 416 404 416H108Q76 416 76 384Z'
const EYES = [178, 334]
const Y = 300

/** Yeux ouverts : blanc de l'œil, pupille (décalée selon le regard) et reflet. */
const OPEN: Partial<Record<MwaFace, { white: number; pupil: number; dx: number; dy: number }[]>> = {
  calm: [
    { white: 63, pupil: 50, dx: 0, dy: 0 },
    { white: 63, pupil: 50, dx: 0, dy: 0 },
  ],
  wide: [
    { white: 74, pupil: 36, dx: 0, dy: 0 },
    { white: 74, pupil: 36, dx: 0, dy: 0 },
  ],
  search: [
    { white: 63, pupil: 42, dx: 17, dy: -12 },
    { white: 63, pupil: 42, dx: 17, dy: -12 },
  ],
  puzzled: [
    { white: 54, pupil: 36, dx: 10, dy: -14 },
    { white: 73, pupil: 44, dx: 10, dy: -16 },
  ],
}
const eyes = computed(() => OPEN[props.face]?.map((e, i) => ({ ...e, x: EYES[i] })) ?? [])
/** Yeux fermés : arc vers le haut (content) ou vers le bas (endormi). */
const closed = computed(() => {
  const way = props.face === 'happy' ? 1 : -1
  return eyes.value.length ? [] : EYES.map((x) => `M${x - 50} ${Y + way * 18}Q${x} ${Y - way * 52} ${x + 50} ${Y + way * 18}`)
})
</script>

<template>
  <svg class="mwa" :data-face="face" :width="size" viewBox="50 92 412 366" aria-hidden="true">
    <defs>
      <linearGradient :id="`${id}-body`" x2="0" y2="1">
        <stop stop-color="#ff6a35" />
        <stop offset="1" stop-color="#f23c0c" />
      </linearGradient>
      <radialGradient :id="`${id}-eye`" cx=".36" cy=".28" r=".85">
        <stop stop-color="#4a4550" />
        <stop offset=".45" stop-color="#1b181c" />
        <stop offset="1" />
      </radialGradient>
    </defs>
    <g :transform="face === 'puzzled' ? 'rotate(-9 256 274)' : undefined">
      <path :d="BODY" transform="translate(0 20)" fill="#a82803" />
      <path :d="BODY" :fill="`url(#${id}-body)`" />
      <template v-for="e in eyes" :key="e.x">
        <circle :cx="e.x" :cy="Y" :r="e.white" fill="#fff" />
        <circle :cx="e.x + e.dx" :cy="Y + e.dy" :r="e.pupil" :fill="`url(#${id}-eye)`" />
        <circle :cx="e.x + e.dx + e.pupil * 0.36" :cy="Y + e.dy - e.pupil * 0.38" :r="e.pupil * 0.34" fill="#ffc21a" />
      </template>
      <path v-for="d in closed" :key="d" :d="d" fill="none" stroke="#1b181c" stroke-width="27" stroke-linecap="round" />
    </g>
  </svg>
</template>

<style scoped>
.mwa {
  display: block;
  flex: none;
  height: auto;
}
</style>
