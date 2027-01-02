<script setup lang="ts">
import { ref, watch } from 'vue'
import type { Cd } from '../../db/types'
import { t } from '../../i18n'
import { refreshFilmDetailsOf } from '../../services/filmDetails'
import { hasTmdbKey } from '../../services/tmdb'
import KeyPrompt from '../KeyPrompt.vue'
import FoldedText from './FoldedText.vue'

// Fiche d'un film : le synopsis, replié sur 3 lignes. Sans clé TMDB, le bloc reste et propose de l'ajouter.

const props = defineProps<{
  cd: Cd
  /** Texte du serveur Jellyfin, quand la fiche n'en a pas : montré, jamais gardé. */
  fromHome?: string
}>()

const keyAsked = ref(false)

// À l'ouverture de la fiche, et dès que la clé est saisie ici.
watch([() => props.cd.id, hasTmdbKey], () => void refreshFilmDetailsOf(props.cd.id), { immediate: true })
</script>

<template>
  <FoldedText v-if="cd.synopsis" :title="t('Synopsis')" :text="cd.synopsis" />
  <FoldedText v-else-if="fromHome" :title="t('Synopsis')" :text="fromHome" source="Jellyfin" />
  <template v-else-if="!cd.boxSet && !hasTmdbKey()">
    <KeyPrompt v-if="keyAsked" service="tmdb" :why="t('Le synopsis et l’affiche du film.')" />
    <section v-else class="card synopsis">
      <h2>{{ t('Synopsis') }}</h2>
      <button type="button" class="btn btn-small" @click="keyAsked = true">{{ t('Ajouter ma clé TMDB gratuite') }}</button>
    </section>
  </template>
</template>

<style scoped>
.synopsis h2 {
  margin: 0 0 6px;
  font-size: 1rem;
}
</style>
