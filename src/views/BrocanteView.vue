<script setup lang="ts">
import { react, useMood } from '../services/mood'
import { computed, onMounted, ref, watch } from 'vue'
import BarcodeScanner from '../components/BarcodeScanner.vue'
import BrocanteCard from '../components/brocante/BrocanteCard.vue'
import BrocanteLot from '../components/brocante/BrocanteLot.vue'
import BrocanteSearch from '../components/brocante/BrocanteSearch.vue'
import { itemTitle, stillSearching, verdictLook } from '../components/brocante/verdict'
import ScanAnswer from '../components/ScanAnswer.vue'
import Icon from '../components/Icon.vue'
import ShopSheet from '../components/ShopSheet.vue'
import { plural, t } from '../i18n'
import { canonicalBarcode, isValidGtin } from '../lib/barcode'
import { signal, unlockAudio } from '../lib/feedback'
import { checkBarcode, purchaseSummary, saleLinks, searchText, type BrocanteItem } from '../services/brocante'
import { brocante, putItem } from '../services/brocanteStore'
import { money } from '../services/prices'
import { offerUndo } from '../services/undo'

// Mode Brocante : scanne (ou photographie, ou cherche par titre) des objets des 4 univers, pour savoir tout de suite
// si tu les as déjà, et à combien ils se vendent. Rien n'est ajouté à ta collection.

const items = computed(() => brocante.items)

// --- Scan ---
const scanner = ref<InstanceType<typeof BarcodeScanner>>()
/** Dernier code vérifié : sa réponse reste sur l'image de la caméra jusqu'au suivant. */
const answerId = ref<number>()
const answered = computed(() => items.value.find((i) => i.id === answerId.value))
const answer = computed(() => {
  const item = answered.value
  if (!item) return
  const { icon, text, cls } = verdictLook(item)
  const searching = stillSearching(item)
  return {
    icon: searching ? ('search' as const) : icon,
    ok: cls === 'exact',
    text: t(text),
    detail: searching ? t('Recherche…') : itemTitle(item),
  }
})
/** Pour les lecteurs d'écran : la réponse, une fois sûre. */
const spoken = computed(() =>
  answered.value && answer.value && !stillSearching(answered.value) ? `${answer.value.text}. ${answer.value.detail}` : '',
)
const onCamera = computed(() => !!scanner.value?.running && !!answer.value)
// Caméra éteinte : rallumée plus tard, elle ne remontre pas une vieille réponse.
watch(
  () => scanner.value?.running,
  (now, before) => {
    if (before && !now) answerId.value = undefined
  },
)
// Mwa réagit à la réponse du dernier objet vérifié (code, titre ou photo), une fois sûre.
const latest = computed(() => items.value[0])
useMood(() => !!latest.value && stillSearching(latest.value) && 'search')
watch(
  () => {
    const item = latest.value
    return item && !item.bought && !stillSearching(item) ? { id: item.id, face: verdictLook(item).face } : undefined
  },
  (now, before) => {
    if (now && (now.id !== before?.id || now.face !== before.face)) react(now.face)
  },
)
const typed = ref('')
/** Code tapé à la main dont la clé de contrôle est fausse (comme au Scanner, on le dit au lieu de l'ignorer). */
const codeError = ref('')
async function onCode(raw: string) {
  unlockAudio()
  const id = brocante.nextId++
  answerId.value = id
  const done = await checkBarcode(raw, id, putItem)
  // Bip d'alerte si tu l'as déjà (exactement), bip normal sinon.
  signal(done.exact.length ? 'warn' : 'ok')
}
function submitTyped() {
  if (!typed.value.trim()) {
    codeError.value = t('Tape d’abord le code-barres (sous les barres).')
    return
  }
  const code = canonicalBarcode(typed.value)
  if (!isValidGtin(code)) {
    react('puzzled')
    codeError.value = t('Le code {code} semble faux (clé de contrôle incorrecte). Vérifie-le.', { code: typed.value.trim() })
    return
  }
  codeError.value = ''
  typed.value = ''
  void onCode(code)
}

// Lieu d'achat proposé par défaut : « Brocante », dans la langue choisie.
onMounted(() => {
  if (brocante.place === 'Brocante') brocante.place = t('Brocante')
})

/** Objet dont le formulaire d'achat est ouvert. */
const buying = ref<number | null>(null)
const summary = computed(() => purchaseSummary(brocante.items))

// --- Lot : plusieurs objets pour un seul prix ---
const lotOpen = ref(false)
const lotIn = ref(new Set<number>())
function toggleLot(id: number) {
  const next = new Set(lotIn.value)
  if (next.has(id)) next.delete(id)
  else next.add(id)
  lotIn.value = next
}

function clearAll() {
  const before = brocante.items.splice(0)
  offerUndo(t('Liste effacée'), () => {
    brocante.items.push(...before)
  })
}

/** « Chercher chez… » : même recherche que les liens de prix (titre, artiste, console…), sinon le code-barres. */
const shopSheet = ref<InstanceType<typeof ShopSheet>>()
function searchShops(item: BrocanteItem) {
  shopSheet.value?.open({ query: searchText(item) || item.code || '', media: item.media, prices: saleLinks(item) })
}
</script>

<template>
  <main class="page stack scan-page">
    <BarcodeScanner ref="scanner" :paused="false" boards @detected="onCode">
      <template #answer><ScanAnswer v-if="onCamera" v-bind="answer!" /></template>
    </BarcodeScanner>
    <p class="sr-only" role="status">{{ spoken }}</p>
    <form class="row" @submit.prevent="submitTyped">
      <input
        v-model="typed"
        class="grow code-field"
        inputmode="numeric"
        autocomplete="off"
        :placeholder="t('…ou tape le code-barres')"
        :aria-label="t('Code-barres')"
      />
      <button class="btn" type="submit">{{ t('Je l’ai déjà ?') }}</button>
    </form>
    <p v-if="codeError" class="notice notice-danger small" role="alert">{{ codeError }}</p>

    <BrocanteSearch />

    <section v-if="items.length" class="stack">
      <p v-if="summary.count" class="card small summary">
        <Icon name="cart" /> {{ plural(summary.count, '{n} achat', '{n} achats') }} ·
        {{ t('dépensé {amount}', { amount: money(summary.spent) }) }}
        <template v-if="summary.valued">
          ·
          {{
            plural(
              summary.valued,
              'valeur Discogs de {n} disque : {value} pour {paid} payés',
              'valeur Discogs de {n} disques : {value} pour {paid} payés',
              { value: money(summary.value), paid: money(summary.paidForValued) },
            )
          }}
          <strong>({{ summary.value >= summary.paidForValued ? '+' : '' }}{{ money(summary.value - summary.paidForValued) }})</strong>
        </template>
      </p>
      <!-- Lot -->
      <BrocanteLot v-model:open="lotOpen" v-model:chosen="lotIn" />

      <div class="row">
        <h2 class="grow">{{ t('Vérifiés ({n})', { n: items.length }) }}</h2>
        <button class="btn btn-small" @click="clearAll">{{ t('Vider la liste vérifiée') }}</button>
      </div>
      <BrocanteCard
        v-for="item in items"
        :key="item.id"
        :buying="buying === item.id"
        :item="item"
        :lot-open="lotOpen"
        :in-lot="lotIn.has(item.id)"
        @update:buying="buying = $event ? item.id : null"
        @toggle-lot="toggleLot(item.id)"
        @shops="searchShops(item)"
      />
    </section>
    <ShopSheet ref="shopSheet" />
  </main>
</template>

<style scoped>
.summary {
  margin: 0;
}
</style>
