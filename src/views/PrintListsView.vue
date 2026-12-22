<script setup lang="ts">
import Icon from '../components/Icon.vue'
import { computed } from 'vue'
import { useLiveQuery } from '../composables/useLiveQuery'
import { db } from '../db/database'
import type { Cd } from '../db/types'
import { shareLists } from '../services/shareLists'
import { settings } from '../services/settings'
import { fmtDate, t } from '../i18n'
import BackLink from '../components/BackLink.vue'

// Page à imprimer (ou à enregistrer en PDF) : ce que je cherche, et ce que j'échange ou vends.

const all = useLiveQuery(() => db.cds.toArray(), [] as Cd[])
const lists = computed(() => shareLists(all.value, settings.wishlist))
const today = fmtDate(Date.now())
const print = () => window.print()
</script>

<template>
  <main class="page">
    <div class="no-print stack controls">
      <BackLink to="/envies" class="small">{{ t('← Retour à mes envies') }}</BackLink>
      <button class="btn btn-primary" @click="print"><Icon name="printer" /> {{ t('Imprimer / enregistrer en PDF') }}</button>
    </div>

    <h1>{{ t('Mes listes') }}</h1>
    <p class="small">{{ today }}</p>

    <section
      v-for="block in [
        { title: t('Je cherche'), groups: lists.wanted, empty: t('Aucune envie pour l’instant.') },
        { title: t('J’échange ou je vends'), groups: lists.trade, empty: t('Aucun objet coché « À échanger / à vendre ».') },
      ]"
      :key="block.title"
      class="block"
    >
      <h2>{{ block.title }}</h2>
      <p v-if="!block.groups.length" class="small">{{ block.empty }}</p>
      <div v-for="g in block.groups" :key="g.media">
        <h3>{{ g.label }} ({{ g.lines.length }})</h3>
        <ul>
          <li v-for="(l, i) in g.lines" :key="i">{{ l }}</li>
        </ul>
      </div>
    </section>
  </main>
</template>

<style scoped>
.controls {
  margin-bottom: 16px;
}
h1 {
  margin-bottom: 0;
}
.block {
  margin-top: 16px;
}
h2 {
  margin: 0 0 4px;
}
h3 {
  margin: 8px 0 2px;
  font-size: 1rem;
}
ul {
  margin: 0;
  padding-left: 20px;
}
@media print {
  li {
    break-inside: avoid;
    font-size: 10pt;
  }
}
</style>
