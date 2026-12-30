<script setup lang="ts">
import { computed, ref } from 'vue'
import { useRouter } from 'vue-router'
import { useAllItems } from '../../services/allItems'
import type { Cd } from '../../db/types'
import { fmtDate, plural, t } from '../../i18n'
import { isDigitalOnly } from '../../lib/digital'
import { toNumber } from '../../lib/formInput'
import { currencySymbol } from '../../lib/region'
import { ownersOf, setOwner } from '../../services/collection'
import { lendMany, toggleTrade } from '../../services/bulk'
import { lendItem, sellItem } from '../../services/sales'
import { settings } from '../../services/settings'
import Icon from '../Icon.vue'

// Fiche : à qui est l'objet (foyer), le prêter, le proposer à l'échange, le vendre.

const props = defineProps<{
  cd: Cd
  /** Appelé avant la vente : enregistre une modification en cours. */
  beforeSell: () => Promise<void>
}>()
const router = useRouter()
/** Numérique seul : ni prêt ni vente. */
const digitalOnly = computed(() => isDigitalOnly(props.cd))

const box = ref<HTMLDetailsElement>()
const opened = ref(false)
/** Bouton « Prêter » en haut de la fiche : ouvre le pavé et y descend. */
function open() {
  opened.value = true
  requestAnimationFrame(() => box.value?.scrollIntoView({ behavior: 'smooth', block: 'start' }))
}
defineExpose({ open })

const lendTo = ref('')
// Foyer : à qui appartient l'objet (facultatif). Les prénoms déjà utilisés sont proposés.
const items = useAllItems()
const owners = computed(() => ownersOf(items.value))
const ownerDraft = ref<string | null>(null)
const ownerValue = computed({
  get: () => ownerDraft.value ?? props.cd.owner ?? '',
  set: (v: string) => (ownerDraft.value = v),
})
async function saveOwner() {
  if (ownerDraft.value === null) return
  await setOwner(props.cd.id, ownerDraft.value)
  ownerDraft.value = null
}
async function lend() {
  if (!lendTo.value.trim()) return
  await lendItem(props.cd.id, lendTo.value)
  lendTo.value = ''
}
/** Rendu : comme sur l'écran Prêtés, « Annuler » remet le nom et la date du prêt. */
function giveBack() {
  void lendMany([props.cd], '', (n) => plural(n, '{n} objet rendu', '{n} objets rendus'))
}
const selling = ref(false)
const sellPrice = ref('')
const sellTo = ref('')
const sellError = ref('')
async function sell() {
  const price = sellPrice.value.trim() ? toNumber(sellPrice.value) : undefined
  if (sellPrice.value.trim() && (price == null || price < 0)) {
    sellError.value = t('Prix incompréhensible : tape un nombre (ex. 2 ou 2,50).')
    return
  }
  // Modifications pas encore enregistrées : on les garde avant que l'objet quitte la collection.
  await props.beforeSell()
  const sold = await sellItem(props.cd.id, { price, to: sellTo.value })
  await router.push({ name: 'ventes', query: { vendu: sold?.item.id } })
}
</script>

<template>
  <details ref="box" class="card" :open="!!cd.loan || opened">
    <summary>
      <strong>{{ digitalOnly ? t('À qui (foyer)') : t('À qui, prêt, échange, vente') }}</strong>
      <span v-if="cd.owner" class="small muted"> · {{ t('à {name}', { name: cd.owner }) }}</span>
      <span v-if="cd.loan" class="small muted"> · {{ t('prêté à {name}', { name: cd.loan.to }) }}</span>
    </summary>
    <div class="stack loan-body">
      <label class="field">
        {{ t('À qui (foyer, facultatif)') }}
        <input
          v-model="ownerValue"
          list="owners-list"
          :placeholder="t('Commun')"
          autocomplete="off"
          maxlength="40"
          @change="saveOwner"
          @blur="saveOwner"
        />
        <datalist id="owners-list">
          <option v-for="o in owners" :key="o" :value="o" />
        </datalist>
      </label>
      <div v-if="cd.loan" class="row">
        <span class="grow small">{{ t('Prêté à {name} depuis le {date}', { name: cd.loan.to, date: fmtDate(cd.loan.at) }) }}</span>
        <button class="btn btn-small btn-primary" @click="giveBack">{{ t('✓ Rendu') }}</button>
      </div>
      <form v-else-if="!digitalOnly" class="row" @submit.prevent="lend">
        <input v-model="lendTo" class="grow" :placeholder="t('À qui ?')" :aria-label="t('Prêté à')" autocomplete="off" />
        <button class="btn btn-small" type="submit" :disabled="!lendTo.trim()">{{ t('Prêter') }}</button>
      </form>

      <!-- La même marque que dans « Plus de détails » et la sélection de Collection : l'objet entre dans « Mes listes » (Partager). -->
      <label v-if="!digitalOnly" class="row small">
        <input type="checkbox" :checked="!!cd.forTrade" @change="toggleTrade([cd], null)" />
        {{ t('À échanger / à vendre') }}
      </label>

      <button v-if="!digitalOnly && !selling" class="btn btn-small" @click="selling = true">
        <Icon name="euro" /> {{ t('Je l’ai vendu') }}
      </button>
      <form v-else-if="!digitalOnly" class="stack sell" @submit.prevent="sell">
        <div class="row">
          <label class="field grow">
            {{ t('Vendu ({symbol})', { symbol: currencySymbol(settings.currency) }) }}
            <input v-model="sellPrice" inputmode="decimal" :placeholder="t('ex. 15')" autocomplete="off" />
          </label>
          <label class="field grow">
            {{ t('À qui, où (facultatif)') }}
            <input v-model="sellTo" autocomplete="off" />
          </label>
        </div>
        <p class="small muted">{{ t('Il quitte ta collection et rejoint tes ventes (tu pourras annuler).') }}</p>
        <p v-if="sellError" class="small notice notice-danger">{{ sellError }}</p>
        <div class="row">
          <button class="btn" type="button" @click="selling = false">{{ t('Annuler') }}</button>
          <button class="btn btn-primary grow" type="submit">{{ t('✓ Vendu') }}</button>
        </div>
      </form>
    </div>
  </details>
</template>

<style scoped>
.loan-body {
  margin-top: 8px;
}
.sell {
  gap: 6px;
  padding: 8px;
  border-radius: 12px;
  background: var(--surface-2);
}
</style>
