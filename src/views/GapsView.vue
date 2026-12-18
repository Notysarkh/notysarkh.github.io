<script setup lang="ts">
import Icon from '../components/Icon.vue'
import UniverseChips from '../components/UniverseChips.vue'
import { computed, ref } from 'vue'
import { useLiveQuery } from '../composables/useLiveQuery'
import { db } from '../db/database'
import type { Cd } from '../db/types'
import { mediaInfo, type MediaKind } from '../lib/media'
import { seasonsText } from '../lib/seasons'
import { collectSeries, GAP_MEDIA, setSeriesTotal, unitsOf, type SeriesGaps } from '../services/gaps'
import { settings } from '../services/settings'
import { plural, t } from '../i18n'

// « À compléter » : les numéros qui manquent dans tes séries (tomes de BD, épisodes d'une saga, saisons).
// À consulter avant d'aller en brocante ; le mode Brocante te signale aussi un objet qui complète une série.

const all = useLiveQuery(() => db.cds.toArray(), [] as Cd[])
const allSeries = computed(() => collectSeries(all.value, settings.seriesTotals))
// Filtre par univers (revue du 17/12/2026) : seuls les univers à séries (livres, films) sont proposés.
const media = ref<MediaKind | 'any'>('any')
const gapUniverses = GAP_MEDIA.map(mediaInfo)
/** Manques par univers, affichés dans les pastilles. */
const counts = computed(() =>
  Object.fromEntries(GAP_MEDIA.map((m) => [m, allSeries.value.filter((s) => s.media === m).reduce((n, s) => n + s.missing.length, 0)])),
)
const series = computed(() => (media.value === 'any' ? allSeries.value : allSeries.value.filter((s) => s.media === media.value)))
const withGaps = computed(() => series.value.filter((s) => s.missing.length))
const complete = computed(() => series.value.filter((s) => !s.missing.length))
const showComplete = ref(false)
const totalMissing = computed(() => withGaps.value.reduce((n, s) => n + s.missing.length, 0))

const groups = (list: SeriesGaps[]) =>
  GAP_MEDIA.map((m) => ({ media: mediaInfo(m), series: list.filter((s) => s.media === m) })).filter((g) => g.series.length)

function setTotal(s: SeriesGaps, v: string) {
  const n = Number(v)
  void setSeriesTotal(s.key, v.trim() && n > 0 ? n : undefined)
}
</script>

<template>
  <main class="page stack">
    <h1><Icon name="puzzle" /> {{ t('À compléter') }}</h1>
    <UniverseChips v-if="allSeries.length" v-model="media" :options="gapUniverses" :counts="counts" />
    <p v-if="!allSeries.length" class="notice">
      {{ t('Aucune série numérotée : renseigne « Série » et « Tome » (livres) ou « Saga ou série TV » et « N° » (films) sur les fiches.') }}
    </p>
    <p v-else-if="!series.length" class="notice">
      {{ t('Aucune série numérotée dans cet univers.') }}
    </p>
    <p v-else class="small">
      {{ plural(totalMissing, '{n} manque', '{n} manques') }} {{ plural(withGaps.length, 'dans {n} série.', 'dans {n} séries.') }}
    </p>

    <section v-for="g in groups(withGaps)" :key="g.media.id" class="stack">
      <h2><Icon :name="g.media.icon" /> {{ g.media.label }}</h2>
      <!-- Carte compacte (18/12/2026) : nom et auteur sur une ligne, les manques, puis ce que tu as et le total. -->
      <article v-for="s in g.series" :key="s.key" class="card serie">
        <span class="line"
          ><strong>{{ s.name }}</strong
          ><span v-if="s.creator" class="small muted"> · {{ s.creator }}</span></span
        >
        <span class="missing"
          >{{ s.missing.length > 1 ? t('Manquent :') : t('Manque :') }} {{ unitsOf(s)[s.missing.length > 1 ? 'many' : 'one'] }}
          {{ seasonsText(s.missing) }}</span
        >
        <label class="row small muted total">
          <span class="grow">{{ t('Tu as : {list}', { list: seasonsText(s.owned) }) }}</span>
          {{ t('sur') }}
          <input
            :value="s.total ?? ''"
            inputmode="numeric"
            placeholder="?"
            :aria-label="t('Nombre total de {units} de {name}', { units: unitsOf(s).many, name: s.name })"
            @change="setTotal(s, ($event.target as HTMLInputElement).value)"
          />
        </label>
      </article>
    </section>

    <section v-if="complete.length" class="stack">
      <button class="btn btn-small" @click="showComplete = !showComplete">
        {{
          showComplete
            ? t('Masquer les séries sans trou ({n})', { n: complete.length })
            : t('Afficher les séries sans trou ({n})', { n: complete.length })
        }}
      </button>
      <template v-if="showComplete">
        <article v-for="s in complete" :key="s.key" class="card row serie-ok">
          <span class="grow">
            <Icon :name="mediaInfo(s.media).icon" /> <strong>{{ s.name }}</strong>
            <span class="small muted"> · {{ unitsOf(s).many }} {{ seasonsText(s.owned) }}</span>
          </span>
          <label class="row small total">
            {{ t('sur') }}
            <input
              :value="s.total ?? ''"
              inputmode="numeric"
              placeholder="?"
              :aria-label="t('Nombre total de {units} de {name}', { units: unitsOf(s).many, name: s.name })"
              @change="setTotal(s, ($event.target as HTMLInputElement).value)"
            />
          </label>
        </article>
      </template>
    </section>
  </main>
</template>

<style scoped>
.serie {
  display: flex;
  flex-direction: column;
  gap: 2px;
  padding: 10px 14px;
}
.line {
  overflow: hidden;
  white-space: nowrap;
  text-overflow: ellipsis;
}
.serie-ok {
  padding: 10px 14px;
}
.missing {
  font-weight: 700;
  color: var(--warn);
}
.serie-ok {
  flex-wrap: nowrap;
}
.total input {
  width: 4em;
  min-height: 32px;
  padding: 2px 6px;
}
</style>
