<script setup lang="ts">
import { computed, ref } from 'vue'
import type { Cd } from '../db/types'
import { db } from '../db/database'
import { offerUndo } from '../services/undo'
import { mediaOf } from '../lib/media'
import { markEnjoyed, undoEnjoyed } from '../services/tonight'
import { addPastEnjoyment, enjoymentsOf, removeEnjoyment, whenLabel, type Enjoyment } from '../services/history'
import Icon from './Icon.vue'
import { fmtMonth, plural, t } from '../i18n'

// « Vu / Lu / Écouté / Joué ce soir » : note la date (pour « Ce soir ? » et « Mon historique »).
// Sur la fiche : « Une fois passée » (année, et mois si on s'en souvient) et la liste de toutes les fois, chacune
// effaçable. En version courte (« Ce soir ? ») : le bouton et la dernière fois.

// Sur la fiche, le bouton du soir est avec les autres gestes (part="mark"), le reste plus bas (part="log").
const props = defineProps<{ cd: Cd; compact?: boolean; part?: 'mark' | 'log' }>()

const media = computed(() => mediaOf(props.cd))
const label = computed(
  () =>
    ({ cd: t('Écouté ce soir'), livre: t('Lu ce soir'), video: t('Vu ce soir'), jeu: t('Joué ce soir'), societe: t('Joué ce soir') })[
      media.value
    ],
)
const times = computed(() => enjoymentsOf(props.cd))
const count = computed(() => times.value.length)
const last = computed(() => times.value[times.value.length - 1])

/** « Lu 3 fois, la dernière en 2015 ». */
const summary = computed(() => {
  if (!last.value) return ''
  const when = whenLabel(last.value)
  const n = count.value
  return {
    cd: plural(n, 'Écouté une fois, {when}', 'Écouté {n} fois, la dernière {when}', { when }),
    livre: plural(n, 'Lu une fois, {when}', 'Lu {n} fois, la dernière {when}', { when }),
    video: plural(n, 'Vu une fois, {when}', 'Vu {n} fois, la dernière {when}', { when }),
    jeu: plural(n, 'Joué une fois, {when}', 'Joué {n} fois, la dernière {when}', { when }),
    societe: plural(n, 'Joué une fois, {when}', 'Joué {n} fois, la dernière {when}', { when }),
  }[media.value]
})
/** « Lu 3 fois : » (avant la liste complète). */
const countLabel = computed(() => {
  const n = count.value
  return {
    cd: plural(n, 'Écouté une fois :', 'Écouté {n} fois :'),
    livre: plural(n, 'Lu une fois :', 'Lu {n} fois :'),
    video: plural(n, 'Vu une fois :', 'Vu {n} fois :'),
    jeu: plural(n, 'Joué une fois :', 'Joué {n} fois :'),
    societe: plural(n, 'Joué une fois :', 'Joué {n} fois :'),
  }[media.value]
})

/** Déjà noté aujourd'hui : le bouton est allumé. */
const today = computed(() => {
  const at = props.cd.enjoyedAt?.length ? Math.max(...props.cd.enjoyedAt) : undefined
  return at != null && new Date(at).toDateString() === new Date().toDateString()
})

/** Un appui note la date du jour, un 2e l'enlève. */
function toggle() {
  void (today.value ? undoEnjoyed : markEnjoyed)(props.cd.id)
}

// --- Une fois passée ---
const adding = ref(false)
const thisYear = new Date().getFullYear()
const years = Array.from({ length: thisYear - 1939 }, (_, i) => thisYear - i)
const months = Array.from({ length: 12 }, (_, i) => ({ n: i + 1, name: fmtMonth(new Date(2020, i, 15), { month: 'long' }) }))
const year = ref<number | ''>('')
const month = ref<number | ''>('')
async function addPast() {
  if (!year.value) return
  await addPastEnjoyment(props.cd.id, year.value, month.value || undefined)
  adding.value = false
  year.value = ''
  month.value = ''
}

// La liste : les plus récentes d'abord ; au-delà de 6, les plus anciennes sont repliées.
const showAll = ref(false)
const listed = computed(() => {
  const recent = [...times.value].reverse()
  return showAll.value ? recent : recent.slice(0, 6)
})
async function remove(e: Enjoyment) {
  const id = props.cd.id
  const { enjoyedAt, enjoyedPast } = JSON.parse(JSON.stringify(props.cd)) as Pick<Cd, 'enjoyedAt' | 'enjoyedPast'>
  await removeEnjoyment(id, e)
  offerUndo(t('« {when} » effacé de l’historique', { when: whenLabel(e) }), async () => {
    await db.cds.update(id, { enjoyedAt, enjoyedPast, updatedAt: Date.now() })
  })
}
</script>

<template>
  <button
    v-if="part === 'mark'"
    type="button"
    class="btn main-mark"
    :class="today ? 'done' : 'btn-primary'"
    :aria-pressed="today"
    @click="toggle"
  >
    <Icon name="check" /> {{ label }}
  </button>
  <div v-else class="enjoy">
    <div class="enjoy-actions">
      <button v-if="!part" type="button" class="btn btn-small" :class="{ done: today }" :aria-pressed="today" @click="toggle">
        <Icon name="check" /> {{ label }}
      </button>
      <button v-if="!compact" class="btn btn-small" :aria-expanded="adding" @click="adding = !adding">
        <Icon name="plus" /> {{ t('Une fois passée') }}
      </button>
      <span v-if="compact && summary" class="small muted">{{ summary }}</span>
    </div>

    <form v-if="!compact && adding" class="past" @submit.prevent="addPast">
      <select v-model.number="year" required :aria-label="t('En quelle année ?')">
        <option value="" disabled>{{ t('En quelle année ?') }}</option>
        <option v-for="y in years" :key="y" :value="y">{{ y }}</option>
      </select>
      <select v-model.number="month" :aria-label="t('Quel mois ? (si tu t’en souviens)')">
        <option value="">{{ t('Mois ?') }}</option>
        <option v-for="m in months" :key="m.n" :value="m.n">{{ m.name }}</option>
      </select>
      <button class="btn btn-small btn-primary" type="submit" :disabled="!year">{{ t('Ajouter') }}</button>
    </form>

    <div v-if="!compact && count" class="times">
      <span class="small muted">{{ countLabel }}</span>
      <span v-for="(e, i) in listed" :key="i" class="time small">
        {{ whenLabel(e) }}
        <button class="remove" :aria-label="t('Effacer « {when} » de l’historique', { when: whenLabel(e) })" @click="remove(e)">
          <Icon name="close" />
        </button>
      </span>
      <button v-if="times.length > 6" class="linkish small" @click="showAll = !showAll">
        {{ showAll ? t('Moins') : t('Tout voir ({n})', { n: times.length }) }}
      </button>
    </div>
  </div>
</template>

<style scoped>
/* Noté aujourd'hui : bouton allumé, un 2e appui l'éteint. */
.done {
  background: var(--ok-bg);
  border-color: var(--ok);
  color: var(--ok);
}
.main-mark {
  min-height: 48px;
  padding: 0 10px;
  white-space: nowrap;
}
@media (max-width: 340px) {
  .main-mark {
    gap: 5px;
    font-size: 0.875rem;
  }
}
.enjoy {
  display: flex;
  flex-direction: column;
  gap: 8px;
}
.enjoy-actions,
.past,
.times {
  display: flex;
  flex-wrap: wrap;
  align-items: center;
  gap: 6px 10px;
}
.past select {
  width: auto;
  min-width: 7rem;
}
.time {
  display: inline-flex;
  align-items: center;
  gap: 2px;
  padding: 2px 2px 2px 10px;
  border-radius: 999px;
  background: var(--surface-2);
}
.remove {
  display: inline-flex;
  align-items: center;
  justify-content: center;
  width: 28px;
  height: 28px;
  border: 0;
  border-radius: 50%;
  background: none;
  color: var(--muted);
  cursor: pointer;
}
.remove:hover {
  color: var(--text);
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
