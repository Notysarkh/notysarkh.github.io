<script setup lang="ts">
import { plural, t } from '../i18n'
import { MODELS, type FurnitureModel } from '../layout/furniture'

// Les modèles proposés pour un premier meuble (les autres sont dans « Mes meubles »).
const STARTERS = ['billy-80', 'kallax-4x4', 'meuble-cd', 'generique']
const starters = STARTERS.map((k) => MODELS.find((m) => m.key === k)!).filter(Boolean)
const emit = defineEmits<{ pick: [model: FurnitureModel] }>()
</script>

<template>
  <div class="models">
    <button v-for="m in starters" :key="m.key" type="button" class="model" @click="emit('pick', m)">
      <span
        class="shelf"
        :style="{ gridTemplateColumns: `repeat(${m.columns}, 1fr)`, gridTemplateRows: `repeat(${Math.min(m.levels, 8)}, 1fr)` }"
      >
        <i v-for="k in m.columns * Math.min(m.levels, 8)" :key="k" />
      </span>
      <strong>{{ t(m.name) }}</strong>
      <small
        >{{ plural(m.levels, '{n} niveau', '{n} niveaux') }}<template v-if="m.columns > 1"> × {{ m.columns }}</template></small
      >
    </button>
  </div>
</template>

<style scoped>
.models {
  display: grid;
  grid-template-columns: repeat(2, minmax(0, 1fr));
  gap: 10px;
}
.model {
  display: flex;
  flex-direction: column;
  align-items: flex-start;
  gap: 2px;
  padding: 12px;
  border: 1px solid var(--border);
  border-radius: 16px;
  background: var(--surface);
  color: var(--text);
  font: inherit;
  text-align: left;
  cursor: pointer;
}
.model small {
  color: var(--muted);
}
.shelf {
  display: grid;
  gap: 3px;
  width: 100%;
  height: 64px;
  margin-bottom: 6px;
  padding: 3px;
  border: 3px solid var(--text);
  border-radius: 4px;
}
.shelf i {
  background: var(--surface-2);
}
</style>
