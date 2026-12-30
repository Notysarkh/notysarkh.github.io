<script setup lang="ts">
import { useMood } from '../services/mood'
import Icon from './Icon.vue'
import { computed, ref } from 'vue'
import type { MediaKind } from '../lib/media'
import { shopLinks, type ShopLink } from '../lib/shops'
import { editionsOfWish, type Edition, type WishEditions } from '../services/editions'
import { settings } from '../services/settings'
import type { Wish } from '../services/wishlist'
import { plural, t } from '../i18n'

// Volet des boutiques (19/12/2026), sans affiliation, groupé En magasin / Neuf / Occasion.
// - « Acheter », depuis une envie (26/12/2026) : on peut choisir l'édition, les boutiques s'ouvrent alors sur son code-barres.
// - « Chercher chez… », depuis la Brocante : les liens de prix (objets vendus, cote) passent ici aussi, sous « Prix constatés ».

const emit = defineEmits<{ edition: [wishId: string, code: string | undefined] }>()

const dialog = ref<HTMLDialogElement>()
const query = ref('')
const media = ref<MediaKind | undefined>()
const prices = ref<ShopLink[]>([])

const wish = ref<Wish>()
const searching = ref(false)
const failed = ref(false)
const found = ref<WishEditions>({ editions: [] })
const code = ref<string>()
const listOpen = ref(false)

/** Les éditions trouvées, avec celle qu'on a scannée si les bases ne la connaissent pas. */
const editions = computed<Edition[]>(() => {
  const list = found.value.editions
  const mine = wish.value?.barcode
  return !mine || list.some((e) => e.code === mine) ? list : [{ code: mine, label: t('Édition scannée'), detail: mine }, ...list]
})
const chosen = computed(() => editions.value.find((e) => e.code === code.value))

const groups = computed(() =>
  shopLinks(query.value, media.value, settings.country, {
    code: code.value,
    discogsPage: found.value.discogsPage,
    inStore: !!wish.value,
    notVinyl: chosen.value?.notVinyl,
  }),
)
/** Les liens de prix, sans ceux qui sont déjà dans les boutiques (Leboncoin, Vinted : même recherche). */
const priceLinks = computed(() => {
  const shops = new Set([...groups.value.neuf, ...groups.value.occasion].map((l) => l.label))
  return prices.value.filter((l) => !shops.has(l.label))
})
const sections = computed(() =>
  [
    { title: t('Prix constatés'), links: priceLinks.value },
    { title: t('En magasin'), links: groups.value.magasin },
    { title: t('Neuf'), links: groups.value.neuf },
    { title: t('Occasion'), links: groups.value.occasion },
  ].filter((s) => s.links.length),
)

function open(opts: { query: string; media?: MediaKind; prices?: ShopLink[]; wish?: Wish }) {
  query.value = opts.query
  media.value = opts.media
  prices.value = opts.prices ?? []
  wish.value = opts.wish
  code.value = opts.wish?.barcode
  found.value = { editions: [] }
  listOpen.value = false
  searching.value = false
  failed.value = false
  if (opts.wish) void findEditions(opts.wish)
  dialog.value?.showModal()
}
async function findEditions(w: Wish) {
  searching.value = true
  failed.value = false
  // Hors connexion ou base muette : les liens par titre restent là.
  const result = await editionsOfWish(w).catch(() => undefined)
  // Une autre envie a été ouverte entre-temps.
  if (wish.value !== w) return
  if (result) found.value = result
  else failed.value = true
  searching.value = false
}
function choose(picked: string | undefined) {
  code.value = picked
  listOpen.value = false
  if (wish.value) emit('edition', wish.value.id, picked)
}
function close() {
  dialog.value?.close()
}
/** Un appui sur le fond grisé ferme le volet. */
function onBackdrop(e: MouseEvent) {
  if (e.target === dialog.value) close()
}
defineExpose({ open })
useMood(() => searching.value && 'search')
</script>

<template>
  <dialog ref="dialog" class="shop-sheet" :aria-label="wish ? t('Acheter') : t('Chercher chez…')" @click="onBackdrop">
    <div class="stack inner">
      <div class="row head">
        <div class="grow title">
          <strong><Icon :name="wish ? 'cart' : 'search'" /> {{ wish ? t('Acheter') : t('Chercher chez…') }}</strong>
          <span class="small muted q">{{ query }}</span>
        </div>
        <button type="button" class="btn btn-small" :aria-label="t('Fermer')" @click="close"><Icon name="close" /></button>
      </div>
      <p v-if="searching && !chosen" class="small muted searching" role="status">{{ t('Recherche des éditions…') }}</p>
      <p v-else-if="failed && wish && !chosen" class="small muted searching" role="status">
        {{ t('Éditions indisponibles pour le moment.') }}
        <button type="button" class="btn btn-small" @click="findEditions(wish)">{{ t('Réessayer') }}</button>
      </p>
      <template v-else-if="editions.length">
        <button type="button" class="edition current" :aria-expanded="listOpen" @click="listOpen = !listOpen">
          <span class="text">
            <strong>{{ chosen?.label ?? t('Toutes les éditions') }}</strong>
            <span class="small muted">{{ chosen?.detail ?? plural(editions.length, '{n} édition', '{n} éditions') }}</span>
          </span>
          <Icon name="chevron-down" />
        </button>
        <div v-if="listOpen" class="list" role="radiogroup" :aria-label="t('Édition')">
          <button type="button" class="edition" role="radio" :aria-checked="!code" @click="choose(undefined)">
            <span class="text"
              ><strong>{{ t('Toutes les éditions') }}</strong></span
            >
            <Icon v-if="!code" name="check" />
          </button>
          <button
            v-for="e in editions"
            :key="e.code"
            type="button"
            class="edition"
            role="radio"
            :aria-checked="e.code === code"
            @click="choose(e.code)"
          >
            <span class="text">
              <strong>{{ e.label }}</strong>
              <span class="small muted">{{ e.detail }}</span>
            </span>
            <Icon v-if="e.code === code" name="check" />
          </button>
        </div>
      </template>
      <template v-for="s in sections" :key="s.title">
        <h3>{{ s.title }}</h3>
        <div class="links">
          <a v-for="l in s.links" :key="l.url" :href="l.url" target="_blank" rel="noopener" class="btn btn-small">{{ t(l.label) }} ↗</a>
        </div>
      </template>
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
.searching {
  margin: 0;
}
.edition {
  display: flex;
  align-items: center;
  gap: 10px;
  width: 100%;
  padding: 8px 12px;
  border: 0;
  background: transparent;
  color: inherit;
  font: inherit;
  text-align: left;
  cursor: pointer;
}
.current {
  border-radius: 12px;
  background: var(--surface-2);
}
.edition .text {
  flex: 1;
  min-width: 0;
  display: flex;
  flex-direction: column;
}
.edition .text > * {
  overflow: hidden;
  white-space: nowrap;
  text-overflow: ellipsis;
}
/* Beaucoup d'éditions (un album connu en a des dizaines) : la liste défile seule, les boutiques restent visibles. */
.list {
  max-height: 34vh;
  overflow-y: auto;
  overscroll-behavior: contain;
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
