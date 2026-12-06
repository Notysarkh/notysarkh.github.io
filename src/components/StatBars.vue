<script setup lang="ts">
import { computed } from 'vue'
import type { StatBar } from '../services/stats'

// Barres horizontales (une par ligne) : le libellé et le nombre en texte normal, la barre porte la couleur.
const props = defineProps<{ bars: StatBar[]; total: number }>()
const max = computed(() => Math.max(1, ...props.bars.map((b) => b.n)))
const pct = (n: number) => Math.round((n / Math.max(1, props.total)) * 100)
</script>

<template>
  <ul class="bars">
    <li v-for="b in bars" :key="b.key">
      <div class="line">
        <span class="label">{{ b.label }}</span>
        <span class="value"
          >{{ b.n }} <span class="muted">· {{ pct(b.n) }} %</span></span
        >
      </div>
      <div class="track" aria-hidden="true">
        <span class="fill" :style="{ width: `${(b.n / max) * 100}%`, background: b.color ?? 'var(--primary)' }"></span>
      </div>
    </li>
  </ul>
</template>

<style scoped>
.bars {
  list-style: none;
  margin: 0;
  padding: 0;
  display: flex;
  flex-direction: column;
  gap: 10px;
}
.line {
  display: flex;
  justify-content: space-between;
  gap: 8px;
  font-size: 0.9rem;
}
.label {
  overflow-wrap: anywhere;
}
.value {
  white-space: nowrap;
  font-weight: 600;
}
.value .muted {
  font-weight: 400;
}
.track {
  margin-top: 4px;
  height: 10px;
  border-radius: 0 4px 4px 0;
  background: var(--surface-2);
}
.fill {
  display: block;
  height: 100%;
  min-width: 2px;
  border-radius: 0 4px 4px 0;
}
</style>
