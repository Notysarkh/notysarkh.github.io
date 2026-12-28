<script setup lang="ts">
import { computed, ref } from 'vue'
import { plural, t } from '../../i18n'
import { currencySymbol } from '../../lib/region'
import { buyItem, lotSummary, ownsObject, splitLotPrice } from '../../services/brocante'
import { brocante, putItem } from '../../services/brocanteStore'
import { money } from '../../services/prices'
import { currentMedia, settings } from '../../services/settings'
import Icon from '../Icon.vue'

// Brocante, lot : plusieurs objets pour un seul prix, réparti entre eux.

const open = defineModel<boolean>('open', { required: true })
/** Objets du lot : cochés d'office à l'ouverture, ceux vérifiés depuis ton dernier achat. */
const chosen = defineModel<Set<number>>('chosen', { required: true })

const lotPrice = ref('')
const keepOwned = ref(true)
const lotError = ref('')
const lotBusy = ref(false)
const lotItems = computed(() => brocante.items.filter((i) => !i.bought && chosen.value.has(i.id)))
const lotPriceValue = computed(() => {
  const n = Number(lotPrice.value.replace(',', '.'))
  return lotPrice.value.trim() && n >= 0 ? n : undefined
})
const lot = computed(() => lotSummary(lotItems.value, lotPriceValue.value))
function openLot() {
  const lastBought = Math.max(0, ...brocante.items.filter((i) => i.bought).map((i) => i.at))
  chosen.value = new Set(brocante.items.filter((i) => !i.bought && i.at > lastBought).map((i) => i.id))
  pending = null
  open.value = true
}
function closeLot() {
  open.value = false
  pending = null
}
/**
 * Répartition du lot en cours d'achat. Gardée si l'achat s'interrompt (erreur) : en recommençant, les objets restants
 * reçoivent leur part prévue, pas de nouveau tout le prix du lot.
 */
let pending: { price: number; parts: Map<number, number>; spent: number } | null = null
async function buyLot() {
  if (lotPrice.value.trim() && lotPriceValue.value == null) {
    lotError.value = t('Prix incompréhensible : tape un nombre (ex. 2 ou 2,50).')
    return
  }
  lotError.value = ''
  lotBusy.value = true
  try {
    const bought = lotItems.value.filter((i) => keepOwned.value || !ownsObject(i))
    const total = lotPriceValue.value
    let split = new Map<number, number>()
    if (total != null) {
      const same = pending?.price === total
      if (!pending || !same || bought.some((i) => !pending!.parts.has(i.id))) {
        const spent = same ? pending!.spent : 0
        pending = { price: total, parts: splitLotPrice(bought, Math.max(0, Math.round((total - spent) * 100) / 100)), spent }
      }
      split = pending.parts
    }
    for (const item of bought) {
      const price = split.get(item.id)
      const m = item.media ?? currentMedia()
      const id = await buyItem(item, {
        price,
        place: brocante.place,
        media: m,
        forTrade: ownsObject(item),
        condition: item.condition,
      })
      putItem({ ...item, media: m, bought: { id, price } })
      if (pending && price != null) pending.spent = Math.round((pending.spent + price) * 100) / 100
    }
    pending = null
    open.value = false
    lotPrice.value = ''
    chosen.value = new Set()
  } catch (e) {
    lotError.value = e instanceof Error ? t(e.message) : t('Ajout impossible.')
  } finally {
    lotBusy.value = false
  }
}
</script>

<template>
  <section class="card stack lot">
    <button v-if="!open" class="btn" @click="openLot"><Icon name="layers" /> {{ t('Acheter un lot') }}</button>
    <template v-else>
      <h2><Icon name="layers" /> {{ t('Un lot pour un seul prix') }}</h2>
      <div class="row">
        <label class="field grow">
          {{ t('Prix du lot ({symbol})', { symbol: currencySymbol(settings.currency) }) }}
          <input v-model="lotPrice" inputmode="decimal" :placeholder="t('ex. 20')" autocomplete="off" />
        </label>
        <label class="field grow">
          {{ t('Où') }}
          <input v-model="brocante.place" autocomplete="off" />
        </label>
      </div>
      <p class="small">
        <strong>{{ plural(lot.count, '{n} objet', '{n} objets') }}</strong>
        <template v-if="lot.owned"> · {{ plural(lot.owned, '{n} déjà dans ta collection', '{n} déjà dans ta collection') }}</template>
        <template v-if="lot.perItem != null"> · {{ t('{price} par objet', { price: money(lot.perItem) }) }}</template>
      </p>
      <p v-if="lot.valued" class="small">
        {{
          lot.valued < lot.count
            ? t('Valeur connue pour {n} objets sur {total} : {value}', { n: lot.valued, total: lot.count, value: money(lot.value) })
            : t('Valeur connue du lot : {value}', { value: money(lot.value) })
        }}
        <strong v-if="lot.valued === lot.count && lotPriceValue != null">
          · {{ lot.value >= lotPriceValue ? t('bonne affaire') : t('plus cher que sa valeur') }}</strong
        >
      </p>
      <p v-else class="small muted">{{ t('Valeur inconnue : regarde la cote de chaque objet (liens plus bas).') }}</p>
      <label v-if="lot.owned" class="row small">
        <input v-model="keepOwned" type="checkbox" />
        {{ t('Ajouter aussi ceux que j’ai déjà (marqués « à échanger / à vendre »)') }}
      </label>
      <p v-if="lotError" class="small notice notice-danger">{{ lotError }}</p>
      <div class="row">
        <button class="btn" type="button" @click="closeLot">{{ t('Fermer') }}</button>
        <button
          class="btn btn-primary grow"
          :disabled="lotBusy || !lot.count || lotItems.some((i) => i.state === 'recherche')"
          @click="buyLot"
        >
          <Icon name="cart" /> {{ lotBusy ? t('Ajout…') : t('J’achète le lot') }}
        </button>
      </div>
    </template>
  </section>
</template>

<style scoped>
.lot p {
  margin: 0;
}
</style>
