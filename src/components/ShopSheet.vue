<script setup lang="ts">
import Icon from './Icon.vue'
import { computed, ref } from 'vue'
import type { MediaKind } from '../lib/media'
import { shopLinks, type ShopLink } from '../lib/shops'
import { settings } from '../services/settings'
import { t } from '../i18n'

// Volet « Chercher chez… » (2.1, lot I, option A) : ouvert par la loupe d'une envie, ou par le bouton d'un objet
// vérifié en Brocante. Liens de recherche sans affiliation, groupés Neuf / Occasion ; en Brocante, les liens de prix
// (objets vendus, cote) passent ici aussi, sous « Prix constatés ».

const dialog = ref<HTMLDialogElement>()
const query = ref('')
const media = ref<MediaKind | undefined>()
const prices = ref<ShopLink[]>([])

const groups = computed(() => shopLinks(query.value, media.value, settings.country))
/** Les liens de prix, sans ceux qui sont déjà dans les boutiques (Leboncoin, Vinted : même recherche). */
const priceLinks = computed(() => {
  const shops = new Set([...groups.value.neuf, ...groups.value.occasion].map((l) => l.label))
  return prices.value.filter((l) => !shops.has(l.label))
})

function open(opts: { query: string; media?: MediaKind; prices?: ShopLink[] }) {
  query.value = opts.query
  media.value = opts.media
  prices.value = opts.prices ?? []
  dialog.value?.showModal()
}
function close() {
  dialog.value?.close()
}
/** Un appui sur le fond grisé ferme le volet. */
function onBackdrop(e: MouseEvent) {
  if (e.target === dialog.value) close()
}
defineExpose({ open })
</script>

<template>
  <dialog ref="dialog" class="shop-sheet" :aria-label="t('Chercher chez…')" @click="onBackdrop">
    <div class="stack inner">
      <div class="row head">
        <div class="grow title">
          <strong><Icon name="search" /> {{ t('Chercher chez…') }}</strong>
          <span class="small muted q">{{ query }}</span>
        </div>
        <button type="button" class="btn btn-small" :aria-label="t('Fermer')" @click="close"><Icon name="close" /></button>
      </div>
      <template v-if="priceLinks.length">
        <h3>{{ t('Prix constatés') }}</h3>
        <div class="links">
          <a v-for="l in priceLinks" :key="l.url" :href="l.url" target="_blank" rel="noopener" class="btn btn-small">{{ t(l.label) }} ↗</a>
        </div>
      </template>
      <h3>{{ t('Neuf') }}</h3>
      <div class="links">
        <a v-for="l in groups.neuf" :key="l.url" :href="l.url" target="_blank" rel="noopener" class="btn btn-small">{{ l.label }} ↗</a>
      </div>
      <h3>{{ t('Occasion') }}</h3>
      <div class="links">
        <a v-for="l in groups.occasion" :key="l.url" :href="l.url" target="_blank" rel="noopener" class="btn btn-small">{{ l.label }} ↗</a>
      </div>
    </div>
  </dialog>
</template>

<style scoped>
/* Volet collé en bas de l'écran, à portée de pouce. */
.shop-sheet {
  width: min(100vw, 32rem);
  max-width: 100vw;
  max-height: 85vh;
  margin: auto auto 0;
  padding: 0;
  border: 0;
  border-radius: var(--radius) var(--radius) 0 0;
  background: var(--surface);
  color: var(--text);
  box-shadow: 0 -10px 40px rgba(0, 0, 0, 0.3);
  overflow-y: auto;
  overscroll-behavior: contain;
}
.shop-sheet::backdrop {
  background: rgba(10, 14, 24, 0.55);
}
.inner {
  padding: 16px 18px calc(20px + env(safe-area-inset-bottom, 0px));
  gap: 8px;
}
.head {
  flex-wrap: nowrap;
  align-items: flex-start;
}
.title {
  display: flex;
  flex-direction: column;
  min-width: 0;
}
.title strong {
  display: flex;
  align-items: center;
  gap: 8px;
  font-size: 1.05rem;
}
.q {
  overflow: hidden;
  white-space: nowrap;
  text-overflow: ellipsis;
}
h3 {
  margin: 6px 0 0;
  font-size: 0.85rem;
  font-weight: 600;
  color: var(--muted);
}
.links {
  display: flex;
  flex-wrap: wrap;
  gap: 8px;
}
</style>
