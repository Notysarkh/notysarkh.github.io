<script setup lang="ts">
import { watch } from 'vue'
import { useLiveQuery } from '../../composables/useLiveQuery'
import type { Cd } from '../../db/types'
import { t } from '../../i18n'
import { bookSummary, refreshBookSummary } from '../../services/seriesInfo'
import FoldedText from './FoldedText.vue'

// Fiche d'un livre ou d'une BD : le résumé de l'éditeur, quand la BnF l'a. Rien trouvé : rien d'affiché.

const props = defineProps<{ cd: Cd }>()
const about = () => JSON.stringify([props.cd.id, props.cd.barcode, props.cd.bnfArk, props.cd.title, props.cd.series, props.cd.volume])
const summary = useLiveQuery(() => bookSummary(props.cd), undefined as string | undefined, about)
watch(about, () => void refreshBookSummary(props.cd), { immediate: true })
</script>

<template>
  <FoldedText v-if="summary" :title="t('Résumé')" :text="summary" source="BnF" />
</template>
