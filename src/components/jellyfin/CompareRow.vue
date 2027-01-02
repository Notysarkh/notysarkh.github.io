<script setup lang="ts">
import { computed } from 'vue'
import type { Cd } from '../../db/types'
import { shown } from '../../i18n'
import { mediaOf } from '../../lib/media'
import CoverImage from '../CoverImage.vue'

// Une fiche de la collection dans la comparaison avec Jellyfin : un appui l'ouvre.

const props = defineProps<{ cd: Cd; detail?: string }>()
const line = computed(() => {
  if (props.detail) return props.detail
  const artist = /inconnu/i.test(props.cd.artist) ? '' : shown(props.cd.artist)
  const parts = [props.cd.year, artist]
  return (mediaOf(props.cd) === 'cd' ? parts.reverse() : parts).filter(Boolean).join(' · ')
})
</script>

<template>
  <li class="compare-row">
    <RouterLink :to="{ name: 'cd', params: { id: cd.id } }" class="link">
      <CoverImage :urls="cd.coverUrls" :photo="cd.coverPhoto" :label="cd.title" :size="48" later />
      <span class="text">
        <strong>{{ cd.title }}</strong>
        <span v-if="line" class="small muted">{{ line }}</span>
        <slot />
      </span>
    </RouterLink>
    <slot name="end" />
  </li>
</template>

<style scoped>
.link {
  flex: 1;
  min-width: 0;
  display: flex;
  align-items: center;
  gap: 10px;
  color: var(--text);
  text-decoration: none;
}
</style>
