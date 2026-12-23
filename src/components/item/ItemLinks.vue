<script setup lang="ts">
import { computed } from 'vue'
import type { Cd } from '../../db/types'
import { t } from '../../i18n'

// Fiche : liens vers les sites sources, année et référence de cette édition.

const props = defineProps<{ cd: Cd }>()

/** Liens vers les sites sources : la ligne n'existe que si elle a quelque chose (sinon, un trou dans la fiche). */
const hasLinks = computed(() => {
  const e = props.cd
  return !!(
    e.mbReleaseId ||
    e.discogsReleaseId ||
    e.tmdbId ||
    e.rawgId ||
    e.googleBooksId ||
    e.bnfArk ||
    e.catalogNumber ||
    (e.releaseYear && e.releaseYear !== e.year)
  )
})
</script>

<template>
  <p v-if="hasLinks" class="muted small links">
    <a v-if="cd.mbReleaseId" :href="`https://musicbrainz.org/release/${cd.mbReleaseId}`" target="_blank" rel="noopener">
      {{ t('Voir sur {site}', { site: 'MusicBrainz' }) }}
    </a>
    <a v-if="cd.discogsReleaseId" :href="`https://www.discogs.com/release/${cd.discogsReleaseId}`" target="_blank" rel="noopener">
      {{ t('Voir sur {site}', { site: 'Discogs' }) }}
    </a>
    <a v-if="cd.tmdbId" :href="`https://www.themoviedb.org/${cd.tmdbId.replace(':', '/')}`" target="_blank" rel="noopener">{{
      t('Voir sur {site}', { site: 'TMDB' })
    }}</a>
    <a v-if="cd.rawgId" :href="`https://rawg.io/games/${cd.rawgId}`" target="_blank" rel="noopener">{{
      t('Voir sur {site}', { site: 'RAWG' })
    }}</a>
    <a
      v-if="cd.googleBooksId"
      :href="`https://books.google.com/books?id=${encodeURIComponent(cd.googleBooksId)}`"
      target="_blank"
      rel="noopener"
      >{{ t('Voir sur {site}', { site: 'Google Books' }) }}</a
    >
    <a v-if="cd.bnfArk" :href="`https://catalogue.bnf.fr/${cd.bnfArk}`" target="_blank" rel="noopener">{{ t('Voir à la BnF') }}</a>
    <span v-if="cd.releaseYear && cd.releaseYear !== cd.year">{{ t('Cette édition : {year}', { year: cd.releaseYear }) }}</span>
    <span v-if="cd.catalogNumber">{{ t('Réf. {ref}', { ref: cd.catalogNumber }) }}</span>
  </p>
</template>

<style scoped>
.links {
  display: flex;
  gap: 16px;
  flex-wrap: wrap;
}
</style>
