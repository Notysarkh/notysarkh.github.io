<script setup lang="ts">
import { computed, ref, useId, watch } from 'vue'
import { useGaze } from '../lib/gaze'

// Mwa, la mascotte : « Le gardien » du logo (scripts/build-app-icons.mjs), avec sept regards.
// Règles : seuls les yeux changent. Toujours deux yeux visibles, jamais de clin d'œil (trop proche d'autres marques),
// ni bouche ni pattes. Une seule par écran, celle de MwaPlay.vue. Pas sur une perte de données, une sauvegarde ratée ou une suppression.
// Les yeux ouverts clignent et suivent le doigt (lib/gaze.ts).
// Le dessin est décoratif : le texte de l'écran dit tout.

export type MwaFace = 'calm' | 'happy' | 'wide' | 'puzzled' | 'search' | 'asleep' | 'dizzy'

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
  dizzy: [
    { white: 74, pupil: 34, dx: 34, dy: 0 },
    { white: 74, pupil: 34, dx: -34, dy: 0 },
  ],
}
const eyes = computed(() => OPEN[props.face]?.map((e, i) => ({ ...e, x: EYES[i] })) ?? [])

const svg = ref<SVGSVGElement>()
const { look, blinking } = useGaze(svg, () =>
  props.face === 'search' ? 'search' : eyes.value.length && props.face !== 'dizzy' ? 'follow' : 'still',
)
watch(
  () => props.face,
  () => (look.value = null),
)
/** Pour regarder ailleurs, la pupille rapetisse un peu : elle a plus de place pour bouger, et ça se voit même en petit. */
const LOOKING = 0.8
function pupilMove(e: { white: number; pupil: number; dx: number; dy: number }) {
  if (!look.value) return `translate(${e.dx}px, ${e.dy}px)`
  const room = e.white - e.pupil * LOOKING - 2
  return `translate(${(look.value.x * room).toFixed(1)}px, ${(look.value.y * room).toFixed(1)}px) scale(${LOOKING})`
}
/** Yeux fermés : arc vers le haut (content) ou vers le bas (endormi). */
const closed = computed(() => {
  const way = props.face === 'happy' ? 1 : -1
  return eyes.value.length ? [] : EYES.map((x) => `M${x - 50} ${Y + way * 18}Q${x} ${Y - way * 52} ${x + 50} ${Y + way * 18}`)
})
</script>

<template>
  <svg ref="svg" class="mwa" :data-face="face" :width="size" viewBox="50 92 412 366" aria-hidden="true">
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
      <g class="eyes" :class="{ blinking }">
        <template v-for="e in eyes" :key="e.x">
          <circle :cx="e.x" :cy="Y" :r="e.white" fill="#fff" />
          <g class="roll" :style="{ transformOrigin: `${e.x}px ${Y}px` }">
            <g class="pupil" :style="{ transform: pupilMove(e), transformOrigin: `${e.x}px ${Y}px` }">
              <circle :cx="e.x" :cy="Y" :r="e.pupil" :fill="`url(#${id}-eye)`" />
              <circle :cx="e.x + e.pupil * 0.36" :cy="Y - e.pupil * 0.38" :r="e.pupil * 0.34" fill="#ffc21a" />
            </g>
          </g>
        </template>
      </g>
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
.eyes {
  transform-origin: 256px 300px;
  transition: transform 0.06s linear;
}
.eyes.blinking {
  transform: scaleY(0.08);
}
.pupil {
  transition: transform 0.16s ease-out;
}
/* Tournis : chaque pupille fait le tour de son œil, en sens contraire de l'autre. */
.mwa[data-face='dizzy'] .roll {
  animation: roll 0.5s linear infinite;
}
.mwa[data-face='dizzy'] .roll:last-child {
  animation-direction: reverse;
}
@keyframes roll {
  to {
    transform: rotate(1turn);
  }
}
@media (prefers-reduced-motion: reduce) {
  .mwa[data-face='dizzy'] .roll {
    animation: none;
  }
  .eyes,
  .pupil {
    transition: none;
  }
}
</style>
