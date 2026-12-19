<script setup lang="ts">
import Icon from './Icon.vue'
import { computed } from 'vue'
import type { Cd } from '../db/types'
import { lateCount, SNOOZE_DAYS } from '../services/loans'
import { saveSetting, settings } from '../services/settings'
import { plural, t } from '../i18n'

// Accueil : bandeau discret quand des prêts dépassent le délai choisi (6 semaines par défaut, réglable sur l'écran
// Prêtés). ✕ : plus de rappel pendant 2 semaines.

const props = defineProps<{ all: Cd[] }>()
const n = computed(() => lateCount(props.all, settings.loanRemindWeeks, settings.loanSnoozedUntil))

function snooze() {
  void saveSetting('loanSnoozedUntil', Date.now() + SNOOZE_DAYS * 24 * 3600 * 1000)
}
</script>

<template>
  <div v-if="n" class="loan-reminder" role="status">
    <Icon name="lend" />
    <span class="grow">{{
      plural(n, '{n} prêt depuis plus de {w} semaines', '{n} prêts depuis plus de {w} semaines', { w: settings.loanRemindWeeks })
    }}</span>
    <RouterLink to="/prets" class="btn btn-small btn-primary">{{ t('Voir') }}</RouterLink>
    <button type="button" class="close" :aria-label="t('Plus tard')" @click="snooze"><Icon name="close" /></button>
  </div>
</template>

<style scoped>
.loan-reminder {
  display: flex;
  align-items: center;
  gap: 10px;
  padding: 10px 12px;
  border-radius: var(--radius-sm);
  background: var(--warn-bg);
  color: var(--text);
}
.grow {
  flex: 1;
  min-width: 0;
}
.close {
  border: 0;
  background: none;
  color: var(--warn);
  padding: 6px;
  cursor: pointer;
  font: inherit;
}
</style>
