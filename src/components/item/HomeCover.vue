<script setup lang="ts">
import { ref, watch } from 'vue'
import { t } from '../../i18n'
import { homePoster } from '../../services/homeDetails'

// L'affiche du serveur Jellyfin, à la place d'un cadre vide : demandée seulement quand aucune image ne marche.
// Montrée, jamais gardée, et annoncée comme telle.

const props = defineProps<{
  /** L'élément du serveur, quand il est connu. */
  item?: string
}>()
const empty = ref(false)
const photo = ref('')
watch([empty, () => props.item], async ([none, item]) => {
  if (!none || !item || photo.value) return
  const image = await homePoster(item)
  if (props.item === item) photo.value = image
})
// Son image se charge mal : on s'en tient au cadre vide.
const missing = () => (empty.value = true)
</script>

<template>
  <slot :photo="photo || undefined" :missing="missing" />
  <span v-if="photo" class="small muted from">{{ t('Image : {source}', { source: 'Jellyfin' }) }}</span>
</template>

<style scoped>
.from {
  text-align: center;
}
</style>
