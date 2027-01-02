<script setup lang="ts">
import { useMood } from '../services/mood'
import { computed, ref } from 'vue'
import Icon from '../components/Icon.vue'
import EnrichPanel from '../components/EnrichPanel.vue'
import { useAllItems } from '../services/allItems'
import { mediaOf, type MediaKind } from '../lib/media'
import { useUniverseFilter } from '../services/universeFilter'
import { useUniverseOrder } from '../services/universeOrder'
import type { IconName } from '../lib/icons'
import { MISSING_KEYS, summarizeMissing, type MissingKey } from '../services/missingInfo'
import { plural, shown, t } from '../i18n'
import { kept } from '../services/screenState'

/** Les univers, du plus rempli au moins rempli. */
const universeOrder = useUniverseOrder()

// « À remplir » (option A du 19/12/2026) : le score des fiches complètes, le bouton « Tout compléter »
// (recherche en ligne), puis une ligne par info avec le nombre de fiches où elle manque. Une ligne ouverte
// montre ces fiches, et le bouton qui aide à les remplir quand il existe (pochettes, valeurs, rangement).

const all = useAllItems()
const filter = kept('filter', ref<MediaKind | 'any'>('any'))
const counts = computed(() => {
  const out: Partial<Record<MediaKind, number>> = {}
  for (const c of all.value) out[mediaOf(c)] = (out[mediaOf(c)] ?? 0) + 1
  return out
})
const universes = computed(() => universeOrder.value.filter((m) => counts.value[m.id]))
const items = computed(() => (filter.value === 'any' ? all.value : all.value.filter((c) => mediaOf(c) === filter.value)))
const summary = computed(() => summarizeMissing(items.value))
const pct = computed(() => (summary.value.total ? Math.round((summary.value.complete / summary.value.total) * 100) : 0))

/** Écran qui aide à remplir une info, quand il existe. */
const HELP_TO: Partial<Record<MissingKey, string>> = { cover: '/pochettes', place: '/rangement' }
// Libellés en français, traduits à l'affichage.
const INFO: Record<MissingKey, { icon: IconName; label: string; action?: { icon: IconName; label: string } }> = {
  cover: { icon: 'image', label: 'Pochette', action: { icon: 'image', label: 'Trouver les pochettes' } },
  genre: { icon: 'tag', label: 'Genre' },
  year: { icon: 'calendar', label: 'Année' },
  barcode: { icon: 'barcode', label: 'Code-barres', action: { icon: 'barcode', label: 'Scanner un par un' } },
  scores: { icon: 'star', label: 'Avis' },
  duration: { icon: 'clock', label: 'Durée' },
  value: { icon: 'euro', label: 'Valeur', action: { icon: 'euro', label: 'Estimer les autres' } },
  place: { icon: 'pin', label: 'Place', action: { icon: 'box', label: 'Ranger' } },
}
const rows = computed(() => MISSING_KEYS.map((k) => ({ key: k, ...INFO[k], items: summary.value.byKey[k] })).filter((r) => r.items.length))
/** L'univers choisi en haut suit dans « Scanner un par un ». */
const universe = computed(() => (filter.value === 'any' ? {} : { univers: filter.value }))
/** Fiches montrées sous une ligne ouverte (au-delà, on dit combien il en reste). */
const SHOWN = 30
useUniverseFilter(() =>
  universes.value.length > 1
    ? { value: filter.value, options: universes.value, counts: counts.value, pick: (v) => (filter.value = v) }
    : undefined,
)
useMood(() => !all.value.length && 'asleep')
</script>

<template>
  <main class="page stack enrich">
    <section v-if="!all.length" class="card stack">
      <p>
        <span>{{ t('Ta collection est vide.') }}</span>
      </p>
      <RouterLink to="/scan" class="btn btn-primary"><Icon name="scan" /> {{ t('Scanner') }}</RouterLink>
    </section>
    <section v-else class="card stack">
      <div class="score">
        <span class="grow"
          ><strong>{{ plural(summary.complete, '{n} fiche complète', '{n} fiches complètes') }}</strong>
          <span class="muted"> {{ t('sur {n}', { n: summary.total }) }}</span></span
        >
        <strong class="pct">{{ pct }} %</strong>
      </div>
      <div class="bar" aria-hidden="true"><span class="fill" :style="{ width: `${pct}%` }"></span></div>
      <EnrichPanel :media="filter === 'any' ? undefined : filter" />
    </section>

    <section v-if="rows.length" class="card infos">
      <details v-for="r in rows" :key="r.key" class="info">
        <summary>
          <span class="ic"><Icon :name="r.icon" /></span>
          <span class="grow">{{ t(r.label) }}</span>
          <strong>{{ r.items.length }}</strong>
          <Icon name="chevron-down" class="chev" />
        </summary>
        <div class="stack info-body">
          <RouterLink
            v-if="r.action"
            :to="
              r.key === 'barcode'
                ? { path: '/codes-barres', query: universe }
                : r.key === 'value'
                  ? { path: '/a-coter', query: { univers: filter } }
                  : HELP_TO[r.key]!
            "
            class="btn btn-small"
            ><Icon :name="r.action.icon" /> {{ t(r.action.label) }}</RouterLink
          >
          <ul class="plain list">
            <li v-for="c in r.items.slice(0, SHOWN)" :key="c.id">
              <RouterLink :to="`/cd/${c.id}`" class="grow"
                >{{ c.title }}<span class="muted small"> · {{ shown(c.artist) }}</span></RouterLink
              >
              <RouterLink
                v-if="r.key === 'barcode'"
                :to="{ path: '/codes-barres', query: { ...universe, cd: c.id } }"
                class="btn btn-small"
                :aria-label="t('Ajouter le code-barres de {title}', { title: c.title })"
                ><Icon name="barcode"
              /></RouterLink>
            </li>
          </ul>
          <p v-if="r.items.length > SHOWN" class="small muted">
            {{ plural(r.items.length - SHOWN, '{n} de plus', '{n} de plus') }}
          </p>
        </div>
      </details>
    </section>
  </main>
</template>

<style scoped>
.score {
  display: flex;
  align-items: baseline;
  gap: 8px;
}
.pct {
  font-size: 1.2rem;
}
.bar {
  height: 8px;
  border-radius: 9px;
  background: var(--surface-2);
  overflow: hidden;
}
.fill {
  display: block;
  height: 100%;
  background: var(--uni-livre);
}
.infos {
  padding: 4px 16px;
}
.info + .info {
  border-top: 1px solid var(--surface-2);
}
.info > summary {
  display: flex;
  align-items: center;
  gap: 12px;
  padding: 10px 0;
  cursor: pointer;
  list-style: none;
}
.info > summary::-webkit-details-marker {
  display: none;
}
.ic {
  display: grid;
  place-items: center;
  width: 34px;
  height: 34px;
  border-radius: 10px;
  background: var(--accent-soft);
  color: var(--accent-text);
}
.chev {
  color: var(--muted);
  transition: transform 0.15s;
}
.info[open] .chev {
  transform: rotate(180deg);
}
.info-body {
  padding: 0 0 12px;
}
.list {
  margin: 0;
  padding: 0;
  list-style: none;
}
.list li {
  display: flex;
  align-items: center;
  gap: 8px;
  padding: 4px 0;
}
.score .grow {
  display: inline-flex;
  flex-wrap: wrap;
  column-gap: 5px;
}
.list a {
  color: inherit;
  text-decoration: none;
}
</style>
