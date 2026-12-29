<script setup lang="ts">
import Mwa from '../components/Mwa.vue'
import Icon from '../components/Icon.vue'
import CoverImage from '../components/CoverImage.vue'
import { computed } from 'vue'
import { useRoute } from 'vue-router'
import { fmtDate, plural, t } from '../i18n'
import { itemLabel, mediaInfo, mediaOf } from '../lib/media'
import { platformLabel } from '../lib/platforms'
import { gameCopyText } from '../lib/gameInfo'
import { money } from '../services/prices'
import { cancelSale, saleProfit, salesSummary } from '../services/sales'
import { settings } from '../services/settings'
import { offerUndo } from '../services/undo'

// Mes ventes : les objets vendus (sortis de la collection), le total encaissé et le bénéfice (vendu − payé).

const route = useRoute()
const sales = computed(() => settings.soldItems)
const summary = computed(() => salesSummary(sales.value))
/** Objet qu'on vient de vendre depuis sa fiche (message en haut). */
const justSold = computed(() => sales.value.find((s) => s.item.id === route.query.vendu))

const signed = (n: number) => (n > 0 ? '+' : n < 0 ? '−' : '') + money(Math.abs(n))

async function undo(id: string) {
  const s = sales.value.find((x) => x.item.id === id)
  if (!s) return
  const title = s.item.title
  const redo = await cancelSale(id)
  if (redo) offerUndo(t('« {title} » est revenu dans ta collection', { title }), redo)
}
</script>

<template>
  <main class="page stack">
    <h1><Icon name="euro" /> {{ t('Mes ventes') }}</h1>

    <p v-if="justSold" class="notice notice-ok row" role="status">
      <span class="grow">{{ t('« {title} » est vendu : il a quitté ta collection.', { title: justSold.item.title }) }}</span>
      <button class="btn btn-small" @click="undo(justSold.item.id)">{{ t('Annuler') }}</button>
    </p>

    <section v-if="sales.length" class="card stack">
      <p class="big">
        {{ plural(summary.count, '{n} vente', '{n} ventes') }} · {{ t('encaissé {amount}', { amount: money(summary.revenue) }) }}
      </p>
      <p v-if="summary.withBoth" class="small">
        {{
          plural(
            summary.withBoth,
            'Bénéfice sur {n} vente dont tu connais le prix payé :',
            'Bénéfice sur {n} ventes dont tu connais le prix payé :',
          )
        }}
        <strong>{{ signed(summary.profit) }}</strong>
      </p>
      <p v-if="summary.thisYear.count && summary.thisYear.count < summary.count" class="small muted">
        {{ t('Cette année : {n} · encaissé {amount}', { n: summary.thisYear.count, amount: money(summary.thisYear.revenue) }) }}
      </p>
    </section>
    <p v-else class="notice mwa-line">
      <Mwa face="asleep" :size="48" /><span>{{ t('Aucune vente. Sur une fiche : « Prêter ou vendre », puis « Je l’ai vendu ».') }}</span>
    </p>

    <ul v-if="sales.length" class="plain sales">
      <li v-for="s in sales" :key="s.item.id" class="card row sale">
        <CoverImage :urls="s.item.coverUrls" :photo="s.item.coverPhoto" :label="s.item.title" :size="48" />
        <div class="grow stack-tight">
          <strong>{{ itemLabel(s.item) }}</strong>
          <span class="small muted">
            <Icon :name="mediaInfo(mediaOf(s.item)).icon" />
            <template v-if="s.item.platform"> {{ platformLabel(s.item.platform) }}</template>
            <template v-if="gameCopyText(s.item)"> ({{ gameCopyText(s.item) }})</template>
            · {{ t('vendu le {date}', { date: fmtDate(s.soldAt) }) }}<template v-if="s.to"> · {{ s.to }}</template>
          </span>
          <span class="small">
            {{ s.price != null ? t('Vendu {price}', { price: money(s.price) }) : t('Prix de vente non noté') }}
            <template v-if="s.item.purchase?.price != null"> · {{ t('payé {price}', { price: money(s.item.purchase.price) }) }}</template>
            <template v-if="saleProfit(s) != null">
              · <strong>{{ t('bénéfice {amount}', { amount: signed(saleProfit(s)!) }) }}</strong></template
            >
          </span>
        </div>
        <button class="btn btn-small" :aria-label="t('Annuler la vente de {title}', { title: s.item.title })" @click="undo(s.item.id)">
          {{ t('Annuler') }}
        </button>
      </li>
    </ul>
  </main>
</template>

<style scoped>
.big {
  margin: 0;
  font-size: 1.15rem;
  font-weight: 700;
}
.sales {
  list-style: none;
  margin: 0;
  padding: 0;
  display: flex;
  flex-direction: column;
  gap: 8px;
}
.sale {
  flex-wrap: nowrap;
  align-items: flex-start;
}
p {
  margin: 0;
}
</style>
