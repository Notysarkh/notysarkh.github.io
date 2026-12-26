<script setup lang="ts">
import { computed, onMounted, ref } from 'vue'
import { useRoute } from 'vue-router'
import AddCode from '../components/AddCode.vue'
import BackLink from '../components/BackLink.vue'
import CoverImage from '../components/CoverImage.vue'
import Icon from '../components/Icon.vue'
import type { Cd } from '../db/types'
import { mediaOf } from '../lib/media'
import { platformLabel } from '../lib/platforms'
import { markNoCode, walkOrder, type CodeSaved } from '../services/addBarcode'
import { allItemsNow, useAllItems } from '../services/allItems'
import { knownCreator } from '../services/covers'
import { missingOf } from '../services/missingInfo'
import { kept } from '../services/screenState'
import { offerUndo } from '../services/undo'
import { plural, shown, t } from '../i18n'

// « À remplir » > Code-barres (26/12/2026) : les fiches sans code, l'une après l'autre. La caméra reste allumée ;
// le code scanné remplit les cases vides de la fiche, et la suivante s'affiche.
// `?univers=livre` : un seul univers ; `?cd=…` : commencer par cette fiche.

const route = useRoute()
const all = useAllItems()
const byId = computed(() => new Map(all.value.map((c) => [c.id, c])))
const lacksCode = (c: Cd) => missingOf(c).includes('barcode')

/** Liste fixée à l'ouverture : une fiche remplie n'en décale pas l'ordre. */
const order = kept('order', ref<string[]>([]))
const index = kept('index', ref(0))
const added = kept('added', ref(0))
const loaded = ref(false)

async function start() {
  const media = route.query.univers
  order.value = walkOrder((await allItemsNow()).filter((c) => lacksCode(c) && (!media || mediaOf(c) === media))).map((c) => c.id)
  index.value = Math.max(0, order.value.indexOf(String(route.query.cd ?? '')))
}
onMounted(async () => {
  if (order.value.length) await allItemsNow()
  else await start()
  loaded.value = true
})

const current = computed(() => {
  const id = order.value[index.value]
  return id ? byId.value.get(id) : undefined
})
const left = computed(() => order.value.filter((id) => byId.value.has(id) && lacksCode(byId.value.get(id)!)).length)
const done = computed(() => loaded.value && index.value >= order.value.length)
const subtitle = computed(() => {
  const c = current.value
  if (!c) return ''
  return [
    c.platform && platformLabel(c.platform),
    knownCreator(c.artist) && shown(c.artist),
    c.series && normal(c.series) !== normal(c.title) && c.series,
    c.volume && t('Tome {n}', { n: c.volume }),
    c.year,
  ]
    .filter(Boolean)
    .join(' · ')
})
const normal = (s: string) => s.trim().toLowerCase()

/** Fiche suivante ou précédente encore sans code (supprimée ou remplie ailleurs entre-temps : on l'enjambe). */
function go(step: 1 | -1, from = index.value) {
  let i = from + step
  while (i >= 0 && i < order.value.length) {
    const c = byId.value.get(order.value[i])
    if (c && lacksCode(c)) break
    i += step
  }
  if (i >= 0) index.value = i
}
const hasPrevious = computed(() => order.value.slice(0, index.value).some((id) => byId.value.has(id) && lacksCode(byId.value.get(id)!)))

function next(text: string, undo: () => Promise<void>, onUndo?: () => void) {
  const at = index.value
  go(1)
  offerUndo(text, async () => {
    await undo()
    onUndo?.()
    index.value = at
  })
}
function onSaved({ undo, found }: CodeSaved) {
  const title = current.value?.title ?? ''
  added.value++
  next(
    found ? t('« {title} » : code ajouté', { title }) : t('« {title} » : code ajouté, rien trouvé en ligne', { title }),
    undo,
    () => added.value--,
  )
}
async function none() {
  const c = current.value
  if (c) next(t('« {title} » : sans code-barres', { title: c.title }), await markNoCode(c.id))
}
</script>

<template>
  <main class="page stack">
    <BackLink to="/completer-fiches" class="small">{{ t('← Retour') }}</BackLink>
    <h1><Icon name="barcode" /> {{ t('Codes-barres') }}</h1>

    <template v-if="current">
      <section class="card stack">
        <div class="row item">
          <CoverImage :key="current.id" :urls="current.coverUrls" :photo="current.coverPhoto" :label="current.title" :size="72" />
          <span class="grow">
            <RouterLink :to="`/cd/${current.id}`" class="title">{{ current.title }}</RouterLink>
            <span class="muted small sub">{{ subtitle }}</span>
          </span>
          <span class="muted small count">{{ index + 1 }} / {{ order.length }}</span>
        </div>
        <AddCode :cd="current" autostart fill @saved="onSaved" />
      </section>
      <div class="row nav">
        <button class="btn" :disabled="!hasPrevious" :aria-label="t('Précédent')" @click="go(-1)"><Icon name="chevron-left" /></button>
        <button class="btn grow" @click="none">{{ t('Pas de code') }}</button>
        <button class="btn grow" @click="go(1)">{{ t('Passer') }}</button>
      </div>
    </template>

    <template v-else-if="done">
      <p class="notice notice-ok" role="status">
        {{ plural(added, '{n} code-barres ajouté.', '{n} codes-barres ajoutés.') }}
      </p>
      <button v-if="left" class="btn btn-primary" @click="start">
        {{ plural(left, 'Reprendre la fiche passée', 'Reprendre les {n} fiches passées') }}
      </button>
    </template>
  </main>
</template>

<style scoped>
h1 {
  display: flex;
  align-items: center;
  gap: 10px;
}
.item,
.nav {
  flex-wrap: nowrap;
}
.nav .btn {
  min-width: 0;
  padding-inline: 12px;
}
.item {
  align-items: flex-start;
}
.item .grow {
  min-width: 0;
}
.title {
  display: block;
  color: inherit;
  font-weight: 700;
  text-decoration: none;
  overflow-wrap: anywhere;
}
.sub {
  display: block;
}
.count {
  flex: none;
}
</style>
