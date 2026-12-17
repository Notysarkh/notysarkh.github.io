<script setup lang="ts">
import Icon from '../components/Icon.vue'
import CoverImage from '../components/CoverImage.vue'
import { computed, ref } from 'vue'
import { useLiveQuery } from '../composables/useLiveQuery'
import { useMedia } from '../composables/useMedia'
import { itemsOf } from '../db/database'
import type { Cd } from '../db/types'
import { PRICECHARTING_COLUMN, conditionOf, gameCopyText } from '../lib/gameInfo'
import { itemLabel } from '../lib/media'
import { platformLabel } from '../lib/platforms'
import { currencySymbol } from '../lib/region'
import { toNumber } from '../lib/formInput'
import { saleLinks } from '../services/brocante'
import { updateCd } from '../services/collection'
import { estimatedValue, money } from '../services/prices'
import { settings } from '../services/settings'
import { plural, t } from '../i18n'

// « À coter » : les objets de l'univers qui n'ont pas encore de valeur, un par un. Pour chacun, les liens vers
// les ventes réelles (PriceCharting pour les jeux, eBay vendus…) ; tu tapes la valeur et l'appli passe au suivant.

const { media, w } = useMedia()
const all = useLiveQuery(() => itemsOf(media.value), [] as Cd[])
/** Passés pour cette fois (ils reviendront à la prochaine ouverture). */
const skipped = ref(new Set<string>())
const done = ref(0)
const todo = computed(() =>
  all.value
    .filter((c) => !estimatedValue(c) && !skipped.value.has(c.id))
    .sort((a, b) => (a.platform ?? '').localeCompare(b.platform ?? '') || a.title.localeCompare(b.title, 'fr', { sensitivity: 'base' })),
)
const current = computed(() => todo.value[0])
const links = computed(() => (current.value ? saleLinks({ draft: current.value, media: media.value, code: current.value.barcode }) : []))
const column = computed(() => {
  const c = current.value && conditionOf(current.value)
  return c ? PRICECHARTING_COLUMN[c] : undefined
})
const details = computed(() => {
  const c = current.value
  if (!c) return ''
  return [
    c.platform && platformLabel(c.platform),
    gameCopyText(c),
    c.year,
    c.purchase?.price != null && t('payé {price}', { price: money(c.purchase.price) }),
  ]
    .filter(Boolean)
    .join(' · ')
})

const value = ref('')
const error = ref('')
async function save() {
  const c = current.value
  if (!c) return
  const n = toNumber(value.value)
  if (n == null || n < 0) {
    error.value = t('Prix incompréhensible : tape un nombre (ex. 2 ou 2,50).')
    return
  }
  error.value = ''
  await updateCd(c.id, { myValue: n })
  value.value = ''
  done.value++
}
function skip() {
  const c = current.value
  if (!c) return
  skipped.value = new Set([...skipped.value, c.id])
  value.value = ''
  error.value = ''
}
</script>

<template>
  <main class="page stack">
    <RouterLink :to="{ path: '/statistiques', query: { univers: media } }" class="small"
      ><Icon name="arrow-left" /> {{ t('Retour aux statistiques') }}</RouterLink
    >
    <h1><Icon name="euro" /> {{ t('À coter') }}</h1>
    <p class="small muted">
      {{
        t('Un par un : ouvre un lien pour voir les prix réels, tape la valeur, puis suivant.', {
          many: w.many,
        })
      }}
    </p>

    <p v-if="done" class="notice notice-ok small" role="status">{{ plural(done, '{n} coté', '{n} cotés') }}</p>

    <section v-if="current" class="card stack">
      <p class="small muted">{{ plural(todo.length, 'Encore {n} sans valeur', 'Encore {n} sans valeur') }}</p>
      <div class="row head">
        <CoverImage :urls="current.coverUrls" :photo="current.coverPhoto" :label="current.title" :size="72" />
        <div class="grow stack-tight">
          <RouterLink :to="{ name: 'cd', params: { id: current.id } }"
            ><strong>{{ itemLabel(current) }}</strong></RouterLink
          >
          <span v-if="details" class="small muted">{{ details }}</span>
        </div>
      </div>
      <div class="row links">
        <a v-for="l in links" :key="l.url" :href="l.url" target="_blank" rel="noopener" class="btn btn-small">{{ t(l.label) }} ↗</a>
      </div>
      <p v-if="media === 'jeu' && column" class="small muted">
        {{ t('Sur PriceCharting, regarde la colonne « {column} ».', { column }) }}
      </p>
      <form class="stack" @submit.prevent="save">
        <label class="field">
          {{ t('Ma valeur ({symbol})', { symbol: currencySymbol(settings.currency) }) }}
          <input v-model="value" inputmode="decimal" :placeholder="t('ex. 15')" autocomplete="off" />
        </label>
        <p v-if="error" class="small notice notice-danger">{{ error }}</p>
        <div class="row">
          <button class="btn" type="button" @click="skip">{{ t('Passer') }}</button>
          <button class="btn btn-primary grow" type="submit" :disabled="!value.trim()">{{ t('Enregistrer et suivant') }}</button>
        </div>
      </form>
    </section>

    <section v-else class="card stack">
      <p>
        <Icon name="check" />
        {{ skipped.size ? t('Plus rien à coter pour cette fois.') : t('Tout a une valeur !') }}
      </p>
      <RouterLink :to="{ path: '/statistiques', query: { univers: media } }" class="btn">{{ t('Voir les statistiques') }}</RouterLink>
    </section>
  </main>
</template>

<style scoped>
.head {
  flex-wrap: nowrap;
  align-items: flex-start;
}
.links {
  gap: 6px;
}
</style>
