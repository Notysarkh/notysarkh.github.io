<script setup lang="ts">
import { computed, ref } from 'vue'
import CoverImage from '../components/CoverImage.vue'
import Icon from '../components/Icon.vue'
import { useLiveQuery } from '../composables/useLiveQuery'
import { db } from '../db/database'
import type { Cd } from '../db/types'
import { MEDIA, mediaInfo, mediaOf, type MediaKind } from '../lib/media'
import { enjoyCount, historyByYear, inYearLabel } from '../services/history'
import { isOne, plural, shown, t } from '../i18n'

// « Mon historique » : tout ce que j'ai lu, vu, écouté ou joué, année par année (souvenirs).

const all = useLiveQuery(() => db.cds.toArray(), [] as Cd[])
const media = ref<MediaKind | 'any'>('any')
/** Univers où il y a au moins une fois (les autres ne sont pas proposés). */
const universes = computed(() => MEDIA.filter((m) => all.value.some((c) => mediaOf(c) === m.id && enjoyCount(c) > 0)))
const years = computed(() => historyByYear(all.value, media.value))
const total = computed(() => years.value.reduce((n, y) => n + y.entries.length, 0))

/** « 12 livres, 3 films ». */
function yearSummary(byMedia: Map<MediaKind, number>): string {
  return MEDIA.filter((m) => byMedia.has(m.id))
    .map((m) => {
      const n = byMedia.get(m.id)!
      return `${n} ${isOne(n) ? m.one : m.many}`
    })
    .join(', ')
}
</script>

<template>
  <main class="page stack history">
    <h1><Icon name="history" /> {{ t('Mon historique') }}</h1>
    <p class="small muted">
      {{
        t(
          'Tout ce que tu as lu, vu, écouté ou joué, année par année. Pour un souvenir plus ancien : « Une fois passée » sur la fiche de l’objet.',
        )
      }}
    </p>

    <div v-if="universes.length > 1" class="chips" role="radiogroup" :aria-label="t('Univers')">
      <button class="chip" :class="{ active: media === 'any' }" role="radio" :aria-checked="media === 'any'" @click="media = 'any'">
        {{ t('Tous') }}
      </button>
      <button
        v-for="m in universes"
        :key="m.id"
        class="chip"
        :class="{ active: media === m.id }"
        role="radio"
        :aria-checked="media === m.id"
        @click="media = m.id"
      >
        <Icon :name="m.icon" /> {{ m.label }}
      </button>
    </div>

    <p v-if="!total" class="notice">
      {{
        t(
          'Rien pour l’instant. Sur la fiche d’un objet, touche « Lu / Vu / Écouté / Joué ce soir », ou « Une fois passée » pour une fois plus ancienne.',
        )
      }}
    </p>
    <p v-else class="small muted">{{ plural(total, 'Une fois en tout', '{n} fois en tout') }}</p>

    <section v-for="y in years" :key="y.year" class="year stack">
      <h2>
        {{ y.year }} <span class="small muted">{{ yearSummary(y.byMedia) }}</span>
      </h2>
      <ul class="entries">
        <li v-for="(x, i) in y.entries" :key="`${x.cd.id}-${i}`">
          <RouterLink :to="{ name: 'cd', params: { id: x.cd.id } }" class="entry">
            <CoverImage :urls="x.cd.coverUrls" :photo="x.cd.coverPhoto" :label="x.cd.title" :size="48" />
            <span class="info">
              <strong>{{ x.cd.title }}</strong>
              <span class="small muted"> <Icon :name="mediaInfo(mediaOf(x.cd)).icon" /> {{ shown(x.cd.artist) }} </span>
            </span>
            <span class="when small">
              <span v-if="inYearLabel(x.e)">{{ inYearLabel(x.e) }}</span>
              <span v-if="x.cd.rating != null" class="muted">{{ t('{n}/100', { n: x.cd.rating }) }}</span>
            </span>
          </RouterLink>
        </li>
      </ul>
    </section>
  </main>
</template>

<style scoped>
.history h1 {
  display: flex;
  align-items: center;
  gap: 10px;
}
.chips {
  display: flex;
  flex-wrap: wrap;
  gap: 8px;
}
.year h2 {
  display: flex;
  align-items: baseline;
  flex-wrap: wrap;
  gap: 4px 10px;
  margin: 8px 0 0;
}
.year h2 .small {
  font-weight: 400;
}
.entries {
  list-style: none;
  margin: 0;
  padding: 0;
  display: flex;
  flex-direction: column;
  gap: 8px;
}
.entry {
  display: flex;
  align-items: center;
  gap: 12px;
  padding: 8px 12px 8px 8px;
  border-radius: 16px;
  background: var(--surface);
  box-shadow: var(--shadow);
  color: var(--text);
  text-decoration: none;
}
.info {
  display: flex;
  flex-direction: column;
  gap: 2px;
  min-width: 0;
  flex: 1;
}
.info strong {
  overflow-wrap: anywhere;
}
.info .small {
  display: flex;
  align-items: center;
  gap: 6px;
}
.when {
  display: flex;
  flex-direction: column;
  align-items: flex-end;
  text-align: right;
  flex: none;
}
</style>
