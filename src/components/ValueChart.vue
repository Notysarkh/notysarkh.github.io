<script setup lang="ts">
import { computed, ref, watch } from 'vue'
import type { ValuePoint } from '../db/types'
import { money } from '../services/prices'
import { fmtMonth, plural, t } from '../i18n'

// Courbe de la valeur d'un univers, mois par mois. Une seule courbe (pas de légende : le titre la nomme).
// Toucher ou survoler un mois affiche sa valeur au-dessus ; le dernier mois est affiché par défaut.

const props = defineProps<{ points: ValuePoint[] }>()

const W = 320
const H = 150
const PAD = { left: 10, right: 10, top: 14, bottom: 24 }

const monthDate = (m: string) => new Date(Number(m.slice(0, 4)), Number(m.slice(5, 7)) - 1, 1).getTime()
const monthLabel = (m: string) => fmtMonth(monthDate(m), { month: 'short', year: 'numeric' })

const scale = computed(() => {
  const vs = props.points.map((p) => p.value)
  let lo = Math.min(...vs)
  let hi = Math.max(...vs)
  if (hi === lo) {
    lo -= Math.max(1, lo * 0.1)
    hi += Math.max(1, hi * 0.1)
  }
  const span = hi - lo
  lo -= span * 0.1
  hi += span * 0.1
  const n = props.points.length
  return {
    x: (i: number) => PAD.left + (n === 1 ? 0.5 : i / (n - 1)) * (W - PAD.left - PAD.right),
    y: (v: number) => PAD.top + (1 - (v - lo) / (hi - lo)) * (H - PAD.top - PAD.bottom),
  }
})
const path = computed(() =>
  props.points.map((p, i) => `${i ? 'L' : 'M'}${scale.value.x(i).toFixed(1)},${scale.value.y(p.value).toFixed(1)}`).join(' '),
)
/** Zone de toucher de chaque mois (toute la hauteur, à mi-chemin des mois voisins). */
const hits = computed(() =>
  props.points.map((_, i) => {
    const x = scale.value.x(i)
    const prev = i ? scale.value.x(i - 1) : PAD.left - 10
    const next = i < props.points.length - 1 ? scale.value.x(i + 1) : W - PAD.right + 10
    return { x: (x + prev) / 2, w: (next - prev) / 2 }
  }),
)

const active = ref(props.points.length - 1)
watch(
  () => props.points.length,
  (n) => (active.value = n - 1),
)
/** La souris quitte la courbe : retour au dernier mois. Au doigt, le mois touché reste affiché. */
function onLeave(e: PointerEvent) {
  if (e.pointerType === 'mouse') active.value = props.points.length - 1
}
const current = computed(() => props.points[active.value] ?? props.points[props.points.length - 1])
const first = computed(() => props.points[0])
const change = computed(() => (current.value && first.value ? current.value.value - first.value.value : 0))
</script>

<template>
  <div class="value-chart">
    <p v-if="current" class="readout" aria-live="polite">
      <span class="small muted">{{ monthLabel(current.month) }}</span>
      <strong>{{ money(current.value, current.currency) }}</strong>
      <span class="small muted">{{ plural(current.counted, '{n} objet avec une valeur', '{n} objets avec une valeur') }}</span>
    </p>
    <svg :viewBox="`0 0 ${W} ${H}`" role="img" :aria-label="t('Valeur de la collection mois par mois')" @pointerleave="onLeave">
      <line class="base" :x1="PAD.left" :x2="W - PAD.right" :y1="H - PAD.bottom" :y2="H - PAD.bottom" />
      <line v-if="current" class="cross" :x1="scale.x(active)" :x2="scale.x(active)" :y1="PAD.top - 6" :y2="H - PAD.bottom" />
      <path class="line" :d="path" />
      <circle
        v-for="(p, i) in points"
        :key="p.month"
        class="dot"
        :class="{ on: i === active }"
        :cx="scale.x(i)"
        :cy="scale.y(p.value)"
        :r="i === active ? 5 : 3.5"
      />
      <rect
        v-for="(h, i) in hits"
        :key="'h' + i"
        class="hit"
        :x="h.x"
        :y="0"
        :width="h.w"
        :height="H"
        @pointerenter="active = i"
        @pointerdown="active = i"
      />
      <text class="axis" :x="PAD.left" :y="H - 6">{{ monthLabel(points[0].month) }}</text>
      <text v-if="points.length > 1" class="axis" :x="W - PAD.right" :y="H - 6" text-anchor="end">
        {{ monthLabel(points[points.length - 1].month) }}
      </text>
    </svg>
    <p v-if="points.length > 1" class="small muted">
      {{
        t('Depuis {month} : {change}', {
          month: monthLabel(first.month),
          change: (change >= 0 ? '+' : '−') + money(Math.abs(change), first.currency),
        })
      }}
    </p>
    <table class="sr-only">
      <caption>
        {{
          t('Valeur de la collection mois par mois')
        }}
      </caption>
      <tr v-for="p in points" :key="p.month">
        <th scope="row">{{ monthLabel(p.month) }}</th>
        <td>{{ money(p.value, p.currency) }}</td>
      </tr>
    </table>
  </div>
</template>

<style scoped>
.value-chart {
  display: flex;
  flex-direction: column;
  gap: 4px;
}
.readout {
  margin: 0;
  display: flex;
  gap: 8px;
  align-items: baseline;
  flex-wrap: wrap;
}
.readout strong {
  font-size: 1.15rem;
}
svg {
  width: 100%;
  height: auto;
  touch-action: pan-y;
}
.base {
  stroke: var(--border);
  stroke-width: 1;
}
.cross {
  stroke: var(--muted);
  stroke-width: 1;
  stroke-dasharray: 3 3;
}
.line {
  fill: none;
  stroke: var(--primary);
  stroke-width: 2;
  stroke-linejoin: round;
  stroke-linecap: round;
}
.dot {
  fill: var(--primary);
  stroke: var(--surface);
  stroke-width: 2;
}
.hit {
  fill: transparent;
  cursor: pointer;
}
.axis {
  fill: var(--muted);
  font-size: 10px;
}
</style>
