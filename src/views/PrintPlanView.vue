<script setup lang="ts">
import { printPage } from '../lib/print'
import Icon from '../components/Icon.vue'
import { useMedia } from '../composables/useMedia'
import { furnitureFor } from '../layout/furniture'
import { itemLabel } from '../lib/media'
import { platformLabel } from '../lib/platforms'
import { rulesFor } from '../services/settings'
import { computed, ref } from 'vue'
import { UNCLASSIFIED_THEME } from '../classification/engine'
import { useLiveQuery } from '../composables/useLiveQuery'
import { useAllItems } from '../services/allItems'
import { itemsOf } from '../db/database'
import type { Cd } from '../db/types'
import { buildSlots } from '../layout/furniture'
import { settings } from '../services/settings'
import { withoutBarcode } from '../services/collection'
import { useRoute } from 'vue-router'
import { fmtDate, t, plural } from '../i18n'
import { kept } from '../services/screenState'
import BackLink from '../components/BackLink.vue'

// Plan de rangement imprimable : meuble par meuble, rangée par rangée, la liste ordonnée des CD.
// Il s'appuie sur les emplacements ENREGISTRÉS (dernier rangement appliqué + CD insérés depuis).
// « Imprimer » ouvre la fenêtre d'impression du navigateur : choisis « Enregistrer en PDF » pour un PDF.
// Option « sans code-barres » (?sansCode=1, depuis l'écran du même nom) : seulement ces objets, avec une case
// à cocher et un numéro continu, celui de la pile triée.

const route = useRoute()
const { media, w } = useMedia()
const all = useLiveQuery(() => itemsOf(media.value), [] as Cd[])
const showYears = kept('showYears', ref(true))
const pagePerFurniture = kept('pagePerFurniture', ref(true))
const noBarcodeOnly = kept('noBarcodeOnly', ref(route.query.sansCode === '1'))
const includeShelved = kept('includeShelved', ref(false))
const cds = computed(() =>
  noBarcodeOnly.value ? all.value.filter((cd) => withoutBarcode(cd) && (includeShelved.value || !cd.shelvedAt)) : all.value,
)

const themes = computed(() => new Map(rulesFor(media.value).themes.map((t) => [t.id, t])))
const themeOf = (cd: Cd) => (cd.themeId && themes.value.get(cd.themeId)) || UNCLASSIFIED_THEME

/** Les meubles (ou parties de meubles) de cet univers. */
const myFurniture = computed(() => furnitureFor(settings.furniture, media.value))
const slots = computed(() => buildSlots(myFurniture.value))
const bySlot = computed(() => {
  const m = new Map<string, Cd[]>()
  for (const cd of cds.value) if (cd.location) m.set(cd.location.slotId, [...(m.get(cd.location.slotId) ?? []), cd])
  for (const list of m.values()) list.sort((a, b) => a.location!.position - b.location!.position)
  return m
})
const furnitureBlocks = computed(() =>
  myFurniture.value.map((f) => ({
    furniture: f,
    rows: slots.value.filter((s) => s.furnitureId === f.id).map((s) => ({ slot: s, cds: bySlot.value.get(s.id) ?? [] })),
  })),
)
// Meubles rangés sur place : tous univers mélangés, dans l'ordre noté au scan (pas avec « sans code-barres »).
const everything = useAllItems()
const freeFurniture = computed(() => settings.furniture.filter((f) => f.freeShelving))
const freeSlots = computed(() => buildSlots(freeFurniture.value))
const freeBlocks = computed(() => {
  if (noBarcodeOnly.value) return []
  const m = new Map<string, Cd[]>()
  for (const cd of everything.value) if (cd.location) m.set(cd.location.slotId, [...(m.get(cd.location.slotId) ?? []), cd])
  for (const list of m.values()) list.sort((a, b) => a.location!.position - b.location!.position)
  return freeFurniture.value
    .map((f) => ({
      furniture: f,
      rows: freeSlots.value.filter((s) => s.furnitureId === f.id).map((s) => ({ slot: s, cds: m.get(s.id) ?? [] })),
    }))
    .filter((b) => b.rows.some((r) => r.cds.length))
})
const known = computed(() => new Set([...slots.value, ...freeSlots.value].map((s) => s.id)))
const isPlaced = (cd: Cd) => !!cd.location && known.value.has(cd.location.slotId)
/** À ranger : sans place dans les meubles (les objets sans boîte, rangés à part, n'en ont jamais). */
const unplaced = computed(() => cds.value.filter((cd) => !isPlaced(cd) && !cd.noBox))
const placedCount = computed(() => cds.value.filter(isPlaced).length)
/** Numéro de chaque objet dans la pile triée (option « sans code-barres »). */
const pileNumber = computed(() => {
  const m = new Map<string, number>()
  for (const b of furnitureBlocks.value) for (const r of b.rows) for (const cd of r.cds) m.set(cd.id, m.size + 1)
  return m
})

/** Thèmes présents dans une rangée (pour l'en-tête). */
const rowThemes = (list: Cd[]) => [...new Map(list.map((cd) => [themeOf(cd).id, themeOf(cd)])).values()]
const today = fmtDate(Date.now())
const print = () => printPage()
</script>

<template>
  <main class="page print-plan">
    <div class="no-print stack controls">
      <BackLink v-if="route.query.sansCode === '1'" to="/sans-code" class="small">{{
        t('← Retour aux {many} sans code-barres', { many: w.many })
      }}</BackLink>
      <BackLink v-else to="/rangement" class="small">{{ t('← Retour au rangement') }}</BackLink>
      <div class="row">
        <button class="btn btn-primary" @click="print"><Icon name="printer" /> {{ t('Imprimer / enregistrer en PDF') }}</button>
        <label class="row small"><input v-model="showYears" type="checkbox" /> {{ t('Années') }}</label>
        <label class="row small"><input v-model="pagePerFurniture" type="checkbox" /> {{ t('Une page par meuble') }}</label>
      </div>
      <div class="row">
        <label class="row small"
          ><input v-model="noBarcodeOnly" type="checkbox" /> {{ t('Seulement les {many} sans code-barres', { many: w.many }) }}</label
        >
        <label v-if="noBarcodeOnly" class="row small"
          ><input v-model="includeShelved" type="checkbox" /> {{ t('Inclure les {many} déjà rangés', { many: w.many }) }}</label
        >
      </div>
      <p v-if="!placedCount" class="notice notice-warn">
        {{ t('Aucun {one} n’a d’emplacement : applique d’abord le rangement.', { one: w.one }) }}
      </p>
    </div>

    <header class="doc-head">
      <h1>
        {{
          noBarcodeOnly
            ? t('{Many} sans code-barres à ranger', { Many: w.many.charAt(0).toUpperCase() + w.many.slice(1) })
            : t('Plan de rangement')
        }}
      </h1>
      <p class="small">{{ t('{n} {many} rangés · {date}', { n: placedCount, many: w.many, date: today }) }}</p>
    </header>

    <section
      v-for="(b, i) in furnitureBlocks.filter((x) => !noBarcodeOnly || x.rows.some((r) => r.cds.length))"
      :key="b.furniture.id"
      class="furniture"
      :class="{ 'new-page': pagePerFurniture && i > 0 }"
    >
      <h2>{{ b.furniture.name }}</h2>
      <div class="rows">
        <article v-for="r in b.rows.filter((x) => !noBarcodeOnly || x.cds.length)" :key="r.slot.id" class="row-block">
          <h3>
            {{ r.slot.label.replace(`${b.furniture.name} · `, '') }}
            <span class="small muted">· {{ r.cds.length }} {{ r.cds.length > 1 ? w.many : w.one }}</span>
          </h3>
          <p v-if="r.cds.length" class="themes small">
            <span v-for="th in rowThemes(r.cds)" :key="th.id" class="theme-chip">
              <span class="dot" :style="{ background: th.color }"></span>{{ th.name }}
            </span>
          </p>
          <ol v-if="r.cds.length" class="list">
            <li v-for="cd in r.cds" :key="cd.id" :value="noBarcodeOnly ? pileNumber.get(cd.id) : undefined">
              <span v-if="noBarcodeOnly" class="box">{{ cd.shelvedAt ? '☑' : '☐' }}</span>
              <template v-if="media === 'cd'">
                <strong>{{ cd.isCompilation ? cd.title : cd.artist }}</strong>
                <template v-if="!cd.isCompilation"> — {{ cd.title }}</template>
              </template>
              <template v-else>
                <strong>{{ cd.title }}</strong> — {{ cd.platform ? platformLabel(cd.platform) : cd.artist }}
              </template>
              <span v-if="showYears && cd.year" class="muted"> ({{ cd.year }})</span>
            </li>
          </ol>
          <p v-else class="small muted">({{ t('vide') }})</p>
        </article>
      </div>
    </section>

    <section v-for="b in freeBlocks" :key="b.furniture.id" class="furniture" :class="{ 'new-page': pagePerFurniture }">
      <h2>
        {{ b.furniture.name }} <span class="small muted">· {{ t('sur place, tous univers') }}</span>
      </h2>
      <div class="rows">
        <article v-for="r in b.rows" :key="r.slot.id" class="row-block">
          <h3>
            {{ r.slot.label.replace(`${b.furniture.name} · `, '') }}
            <span class="small muted">· {{ plural(r.cds.length, '{n} objet', '{n} objets') }}</span>
          </h3>
          <ol v-if="r.cds.length" class="list">
            <li v-for="cd in r.cds" :key="cd.id">
              {{ itemLabel(cd) }}<span v-if="showYears && cd.year" class="muted"> ({{ cd.year }})</span>
            </li>
          </ol>
          <p v-else class="small muted">({{ t('vide') }})</p>
        </article>
      </div>
    </section>

    <section v-if="unplaced.length && placedCount" class="furniture new-page">
      <h2>{{ t('À ranger ({n})', { n: unplaced.length }) }}</h2>
      <p class="small muted">
        {{
          t('{Many} ajoutés depuis le rangement : l’onglet Rangement indique leur place.', {
            Many: w.many.charAt(0).toUpperCase() + w.many.slice(1),
          })
        }}
      </p>
      <ul class="list">
        <li v-for="cd in unplaced" :key="cd.id">{{ itemLabel(cd) }}</li>
      </ul>
    </section>
  </main>
</template>

<style scoped>
.controls {
  margin-bottom: 16px;
}
.doc-head h1 {
  margin-bottom: 0;
}
.doc-head p {
  margin: 2px 0 12px;
}
.furniture h2 {
  border-bottom: 2px solid var(--text);
  padding-bottom: 4px;
}
.rows {
  columns: 2 260px;
  column-gap: 24px;
}
.row-block {
  break-inside: avoid;
  margin-bottom: 14px;
}
.row-block h3 {
  font-size: 0.95rem;
  margin: 0 0 4px;
}
.themes {
  margin: 0 0 4px;
  display: flex;
  flex-wrap: wrap;
  gap: 8px;
}
.theme-chip {
  display: inline-flex;
  align-items: center;
  gap: 4px;
}
.dot {
  width: 10px;
  height: 10px;
  border-radius: 2px;
  display: inline-block;
}
.box {
  margin-right: 4px;
}
.list {
  margin: 0;
  padding-left: 26px;
  font-size: 0.8rem;
  line-height: 1.35;
}
@media print {
  .new-page {
    break-before: page;
  }
  .doc-head h1 {
    font-size: 18pt;
  }
  .list {
    font-size: 8.5pt;
  }
}
</style>
