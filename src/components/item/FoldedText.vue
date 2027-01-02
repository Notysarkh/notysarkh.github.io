<script setup lang="ts">
import { computed, ref, watch } from 'vue'
import { t } from '../../i18n'

// Synopsis ou résumé, replié sur 3 lignes.

const props = defineProps<{ title: string; text: string; source?: string }>()

/** Plus court, il tient en 3 lignes : pas de « Lire la suite ». */
const FOLDED = 130
const open = ref(false)
const long = computed(() => props.text.length > FOLDED)
watch(
  () => props.text,
  () => (open.value = false),
)
</script>

<template>
  <section class="card synopsis">
    <h2>{{ title }}</h2>
    <p :class="{ folded: long && !open }">{{ text }}</p>
    <div v-if="long || source" class="foot">
      <button v-if="long" type="button" class="linkish small" :aria-expanded="open" @click="open = !open">
        {{ open ? t('Réduire') : t('Lire la suite') }}
      </button>
      <span v-if="source" class="small muted">{{ t('Infos : {source}', { source }) }}</span>
    </div>
  </section>
</template>

<style scoped>
.synopsis h2 {
  margin: 0 0 6px;
  font-size: 1rem;
}
.synopsis p {
  margin: 0;
  line-height: 1.45;
  white-space: pre-line;
  overflow-wrap: anywhere;
}
.folded {
  display: -webkit-box;
  -webkit-box-orient: vertical;
  -webkit-line-clamp: 3;
  line-clamp: 3;
  overflow: hidden;
}
.foot {
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 10px;
  margin-top: 6px;
}
.linkish {
  min-height: 0;
  padding: 4px 0;
  border: 0;
  background: none;
  color: var(--primary);
  font-family: inherit;
  text-decoration: underline;
  cursor: pointer;
}
</style>
