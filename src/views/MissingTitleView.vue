<script setup lang="ts">
import { computed, watch } from 'vue'
import BackLink from '../components/BackLink.vue'
import Icon from '../components/Icon.vue'
import TitleSheet from '../components/item/TitleSheet.vue'
import { useSeries } from '../composables/useSeries'
import { useWishStars } from '../composables/useWishStars'
import { t } from '../i18n'
import { loadMissing } from '../services/seriesInfo'
import { previousPath } from '../services/screenState'
import { useScreenTitle } from '../services/screenTitle'
import type { TitleInfo } from '../services/titleDb'

// Un titre que tu n'as pas : de quoi savoir si tu le veux, et l'étoile pour l'ajouter à tes envies.

const props = defineProps<{ cle: string; titre: string }>()
const { all, group, found, page } = useSeries(
  () => props.cle,
  () => undefined,
)
const row = computed(() => page.value?.rows.find((r) => r.missing?.title === props.titre))
/** La page de la série : celle qu'on vient de quitter, sinon à neuf. */
const before = previousPath()
const series = before?.startsWith('/serie/') ? before : `/serie/${encodeURIComponent(props.cle)}`
const isSeason = computed(() => props.titre.startsWith('saison-'))
const isBook = computed(() => props.cle.startsWith('livre:'))
/** « · tome 4 » ; une saison porte déjà son numéro. */
const place = computed(() => (isSeason.value ? '' : ` · ${isBook.value ? t('tome') : t('n°')} ${row.value?.number}`))
useScreenTitle(() => (isBook.value ? t('Livre') : isSeason.value ? t('Saison') : t('Film')))

/** Film pas encore détaillé : son année et son affiche sont déjà dans la liste de la saga. */
const info = computed<TitleInfo | undefined>(() => {
  const r = row.value
  const known = found.value.titles.get(props.titre)
  return known ?? (r && { id: r.id, query: '', at: 0, withKey: false, year: r.year, posterUrl: r.coverUrls[0] })
})
watch(
  [() => group.value?.key, () => row.value?.id, () => found.value.titles.get(props.titre)?.showId],
  () => {
    const w = row.value?.missing?.wish
    if (group.value && w) void loadMissing(group.value, props.titre, { title: w.title, year: w.year, coverUrl: w.coverUrl })
  },
  { immediate: true },
)
const { starred, toggle } = useWishStars(() => (row.value?.missing ? [row.value.missing.wish] : []))
</script>

<template>
  <main class="page stack">
    <p v-if="all.length && !row" class="notice">{{ t('Ce titre ne manque plus à ta série.') }}</p>
    <TitleSheet v-if="row && page" :name="row.title" :info="info" :is-season="isSeason" :is-book="isBook">
      <template #under>
        <BackLink :to="series" class="series-link">{{ page.name }}{{ place }}</BackLink>
        <span class="lacks">{{ t('Manque') }}</span>
      </template>
      <button type="button" class="btn wish" :aria-pressed="starred(row.missing!.wish)" @click="toggle(row.missing!.wish)">
        <Icon name="star" :filled="starred(row.missing!.wish)" />
        {{ starred(row.missing!.wish) ? t('Retirer de mes envies') : t('Ajouter à mes envies') }}
      </button>
    </TitleSheet>
  </main>
</template>

<style scoped>
.series-link {
  padding: 6px;
  color: inherit;
  font-weight: 600;
  text-underline-offset: 3px;
}
.lacks {
  color: var(--warn);
  font-weight: 700;
}
.wish {
  align-self: center;
}
.wish[aria-pressed='true'] :deep(svg) {
  color: var(--accent);
}
</style>
