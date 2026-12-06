<script setup lang="ts">
import Icon from '../components/Icon.vue'
import { computed, ref } from 'vue'
import { useLiveQuery } from '../composables/useLiveQuery'
import { db } from '../db/database'
import type { Cd } from '../db/types'
import { mediaInfo } from '../lib/media'
import { seasonsText } from '../lib/seasons'
import { collectSeries, GAP_MEDIA, setSeriesTotal, unitsOf, type SeriesGaps } from '../services/gaps'
import { settings } from '../services/settings'
import { plural, t } from '../i18n'

// « À compléter » : les numéros qui manquent dans tes séries (tomes de BD, épisodes d'une saga, saisons).
// À consulter avant d'aller en brocante ; le mode Brocante te signale aussi un objet qui complète une série.

const all = useLiveQuery(() => db.cds.toArray(), [] as Cd[])
const series = computed(() => collectSeries(all.value, settings.seriesTotals))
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
    <p class="small muted">
      {{
        t(
          'Les numéros qui manquent dans tes séries : tomes de livres et BD, films d’une saga, saisons d’une série TV (coffrets compris). L’appli voit les trous jusqu’au plus grand numéro que tu as ; indique le nombre total d’une série pour voir aussi ceux d’après. En brocante, un objet qui complète une série est signalé.',
        )
      }}
    </p>
    <p v-if="!series.length" class="notice">
      {{
        t(
          'Aucune série numérotée dans ta collection pour l’instant. Renseigne « Série » et « Tome » (livres, BD) ou « Saga ou série TV » et « N° » (films) sur les fiches.',
        )
      }}
    </p>
    <p v-else class="small">
      {{ plural(totalMissing, '{n} manque', '{n} manques') }} {{ plural(withGaps.length, 'dans {n} série.', 'dans {n} séries.') }}
    </p>

    <section v-for="g in groups(withGaps)" :key="g.media.id" class="stack">
      <h2><Icon :name="g.media.icon" /> {{ g.media.label }}</h2>
      <article v-for="s in g.series" :key="s.key" class="card stack-tight serie">
        <strong>{{ s.name }}</strong>
        <span v-if="s.creator" class="small muted">{{ s.creator }}</span>
        <span class="missing"
          >{{ s.missing.length > 1 ? t('Manquent :') : t('Manque :') }} {{ unitsOf(s)[s.missing.length > 1 ? 'many' : 'one'] }}
          {{ seasonsText(s.missing) }}</span
        >
        <span class="small muted">{{ t('Tu as : {list}', { list: seasonsText(s.owned) }) }}</span>
        <label class="row small total">
          {{ t('Nombre total de {units}', { units: unitsOf(s).many }) }}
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
        <p class="small muted">
          {{ t('Sans trou jusqu’au dernier numéro que tu as : indique le nombre total pour vérifier la fin de la série.') }}
        </p>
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
