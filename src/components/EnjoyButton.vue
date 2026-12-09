<script setup lang="ts">
import { computed } from 'vue'
import type { Cd } from '../db/types'
import { mediaOf } from '../lib/media'
import { lastEnjoyed, markEnjoyed, undoEnjoyed } from '../services/tonight'
import Icon from './Icon.vue'
import { fmtDate, plural, t } from '../i18n'

// « Vu / Lu / Écouté / Joué ce soir » : note la date (pour « Ce soir ? »), avec annulation en cas d'erreur.

const props = defineProps<{ cd: Cd }>()

const media = computed(() => mediaOf(props.cd))
const label = computed(
  () => ({ cd: t('Écouté ce soir'), livre: t('Lu ce soir'), video: t('Vu ce soir'), jeu: t('Joué ce soir') })[media.value],
)
const count = computed(() => props.cd.enjoyedAt?.length ?? 0)
const summary = computed(() => {
  const last = lastEnjoyed(props.cd)
  if (last == null) return ''
  const date = fmtDate(last)
  const n = count.value
  return {
    cd: plural(n, 'Écouté une fois, le {date}', 'Écouté {n} fois, la dernière le {date}', { date }),
    livre: plural(n, 'Lu une fois, le {date}', 'Lu {n} fois, la dernière le {date}', { date }),
    video: plural(n, 'Vu une fois, le {date}', 'Vu {n} fois, la dernière le {date}', { date }),
    jeu: plural(n, 'Joué une fois, le {date}', 'Joué {n} fois, la dernière le {date}', { date }),
  }[media.value]
})
/** Déjà noté aujourd'hui : on propose plutôt d'annuler. */
const today = computed(() => {
  const last = lastEnjoyed(props.cd)
  return last != null && new Date(last).toDateString() === new Date().toDateString()
})

function mark() {
  void markEnjoyed(props.cd.id)
}
function undo() {
  void undoEnjoyed(props.cd.id)
}
</script>

<template>
  <div class="enjoy">
    <button v-if="!today" class="btn btn-small" @click="mark"><Icon name="check" /> {{ label }}</button>
    <span v-else class="badge badge-ok"><Icon name="check" /> {{ label }}</span>
    <span v-if="summary" class="small muted">{{ summary }}</span>
    <button v-if="count" class="linkish small" @click="undo"><Icon name="undo" /> {{ t('Annuler la dernière fois') }}</button>
  </div>
</template>

<style scoped>
.enjoy {
  display: flex;
  flex-wrap: wrap;
  align-items: center;
  gap: 6px 10px;
}
.linkish {
  display: inline-flex;
  align-items: center;
  gap: 4px;
  background: none;
  border: 0;
  padding: 0;
  color: var(--primary);
  text-decoration: underline;
  cursor: pointer;
}
</style>
