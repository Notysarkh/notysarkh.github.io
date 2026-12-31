<script lang="ts">
/** Étapes faites à la dernière visite de l'accueil : Mwa sourit quand une étape de plus est cochée. */
let seen = -1
</script>

<script setup lang="ts">
import { computed, onBeforeUnmount, watch } from 'vue'
import Icon from './Icon.vue'
import { FIRST_STEPS, firstSteps } from '../services/firstSteps'
import { react } from '../services/mood'
import { saveSetting } from '../services/settings'
import { t } from '../i18n'

// Carte « Premiers pas » de l'accueil : l'étape suivante est mise en avant, les étapes faites sont cochées.
const props = defineProps<{ itemCount: number }>()

const steps = computed(() => firstSteps(props.itemCount))
const done = computed(() => steps.value.filter((s) => s.done).length)
const next = computed(() => steps.value.find((s) => !s.done))
watch(
  done,
  (n) => {
    if (seen >= 0 && n > seen) react('happy')
    seen = n
  },
  { immediate: true },
)
function close() {
  void saveSetting('firstSteps', FIRST_STEPS.closed)
}
// Finie : on la voit à 4 / 4 une fois, elle n'est plus là à la visite suivante.
onBeforeUnmount(() => {
  if (!next.value) close()
})
</script>

<template>
  <section class="first-steps" :aria-label="t('Premiers pas')">
    <div class="head">
      <h2>{{ t('Premiers pas') }}</h2>
      <span class="muted small">{{ done }} / {{ steps.length }}</span>
      <button type="button" class="close" :aria-label="t('Fermer')" @click="close"><Icon name="close" /></button>
    </div>
    <ol>
      <li v-for="s in steps" :key="s.to">
        <RouterLink :to="s.to" class="step" :class="{ done: s.done, next: s === next }">
          <span class="dot"><Icon v-if="s.done" name="tick" /></span>
          <span class="label">{{ t(s.label) }}</span>
          <span v-if="s.done" class="sr-only">{{ t('fait') }}</span>
          <Icon v-else name="chevron-right" class="go" />
        </RouterLink>
      </li>
    </ol>
    <template v-if="!itemCount">
      <p class="small">{{ t('Sans compte : ta collection reste sur cet appareil.') }}</p>
      <div class="actions">
        <RouterLink to="/importer" class="btn btn-small">{{ t('Importer une liste') }}</RouterLink>
        <RouterLink to="/bienvenue-appli" class="btn btn-small">{{ t('J’ai une sauvegarde') }}</RouterLink>
      </div>
    </template>
  </section>
</template>

<style scoped>
.first-steps {
  padding: 10px 18px 14px;
  border-radius: 22px;
  background: var(--surface);
}
.head {
  display: flex;
  align-items: center;
  gap: 4px;
}
h2 {
  flex: 1;
  margin: 0;
  font-size: 1.1rem;
}
.close {
  display: grid;
  place-items: center;
  width: 44px;
  height: 44px;
  margin-right: -12px;
  border: 0;
  background: none;
  color: inherit;
  cursor: pointer;
}
ol {
  margin: 0;
  padding: 0;
  list-style: none;
}
.step {
  display: flex;
  align-items: center;
  gap: 12px;
  min-height: 44px;
  padding: 4px 0;
  line-height: 1.2;
  color: var(--text);
  text-decoration: none;
}
.label {
  flex: 1;
  min-width: 0;
}
.next .label {
  font-weight: 700;
}
.done .label {
  color: var(--muted);
  text-decoration: line-through;
}
.dot {
  display: grid;
  flex: none;
  place-items: center;
  width: 24px;
  height: 24px;
  border: 2px solid var(--muted);
  border-radius: 50%;
  font-size: 0.85rem;
}
.next .dot {
  border-color: var(--accent);
}
.done .dot {
  border-color: var(--ok);
  background: var(--ok);
  color: var(--bg);
}
.go {
  color: var(--muted);
}
p {
  margin: 6px 0 8px;
  color: var(--muted);
}
.actions {
  display: flex;
  flex-wrap: wrap;
  gap: 8px;
}
.actions .btn {
  flex: 1 1 auto;
}
</style>
