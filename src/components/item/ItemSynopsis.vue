<script setup lang="ts">
import { computed, ref, watch } from 'vue'
import type { Cd } from '../../db/types'
import { t } from '../../i18n'
import { refreshFilmDetailsOf } from '../../services/filmDetails'
import { hasTmdbKey } from '../../services/tmdb'
import KeyPrompt from '../KeyPrompt.vue'

// Fiche d'un film : le synopsis, replié sur 3 lignes. Sans clé TMDB, le bloc reste et propose de l'ajouter.

const props = defineProps<{ cd: Cd }>()

/** Plus court, il tient en 3 lignes : pas de « Lire la suite ». */
const FOLDED = 130
const open = ref(false)
const long = computed(() => (props.cd.synopsis?.length ?? 0) > FOLDED)
const keyAsked = ref(false)

// À l'ouverture de la fiche, et dès que la clé est saisie ici.
watch([() => props.cd.id, hasTmdbKey], () => void refreshFilmDetailsOf(props.cd.id), { immediate: true })
</script>

<template>
  <section v-if="cd.synopsis" class="card synopsis">
    <h2>{{ t('Synopsis') }}</h2>
    <p :class="{ folded: long && !open }">{{ cd.synopsis }}</p>
    <button v-if="long" type="button" class="linkish small" :aria-expanded="open" @click="open = !open">
      {{ open ? t('Réduire') : t('Lire la suite') }}
    </button>
  </section>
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
.synopsis p {
  margin: 0;
  line-height: 1.45;
  white-space: pre-line;
  overflow-wrap: anywhere;
}
.folded {
  display: -webkit-box;
  -webkit-box-orient: vertical;
  -webkit-line-clamp: 3;
  line-clamp: 3;
  overflow: hidden;
}
.synopsis .linkish {
  min-height: 0;
  margin-top: 6px;
  padding: 4px 0;
  border: 0;
  background: none;
  color: var(--primary);
  font-family: inherit;
  text-decoration: underline;
  cursor: pointer;
}
</style>
