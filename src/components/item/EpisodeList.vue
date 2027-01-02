<script setup lang="ts">
import { ref } from 'vue'
import { fmtMinutes } from '../../services/tonight'
import type { Episode } from '../../services/titleDb'
import { jellyfinAvailable } from '../../services/jellyfin'
import Icon from '../Icon.vue'
import PlayRow from '../PlayRow.vue'

// Les épisodes d'une saison ; un appui déplie le résumé, quand il y en a un.

// Un épisode se lance chez soi seulement (les services en ligne n'ont pas de lien par épisode) : applis, et saison possédée.
defineProps<{ episodes: Episode[]; playable?: boolean }>()
defineEmits<{ play: [episode: number] }>()
const open = ref<number>()
</script>

<template>
  <ol class="episodes">
    <li v-for="e in episodes" :key="e.number">
      <div class="row-line">
        <component
          :is="e.synopsis ? 'button' : 'div'"
          class="line"
          v-bind="e.synopsis ? { type: 'button', 'aria-expanded': open === e.number } : {}"
          @click="open = open === e.number || !e.synopsis ? undefined : e.number"
        >
          <span class="muted">{{ e.number }}</span>
          <strong>{{ e.title }}</strong>
          <span v-if="e.minutes" class="small muted min">{{ fmtMinutes(e.minutes) }}</span>
          <Icon v-if="e.synopsis" name="chevron-down" :class="{ up: open === e.number }" />
        </component>
        <PlayRow v-if="playable && jellyfinAvailable()" :title="`${e.number}. ${e.title}`" @click="$emit('play', e.number)" />
      </div>
      <p v-if="open === e.number" class="small">{{ e.synopsis }}</p>
    </li>
  </ol>
</template>

<style scoped>
.episodes {
  margin: 0;
  padding: 0;
  list-style: none;
}
li + li {
  border-top: 1px solid var(--line);
}
.row-line {
  display: flex;
  align-items: center;
  gap: 4px;
}
.line {
  flex: 1;
  min-width: 0;
  display: flex;
  align-items: center;
  gap: 10px;
  width: 100%;
  min-height: 44px;
  padding: 6px 0;
  border: 0;
  background: none;
  color: inherit;
  font: inherit;
  text-align: left;
}
button.line {
  cursor: pointer;
}
.line strong {
  flex: 1;
  min-width: 0;
  overflow-wrap: anywhere;
}
.min {
  flex: none;
}
.up {
  transform: rotate(180deg);
}
p {
  margin: 0 0 12px 20px;
  line-height: 1.45;
}
</style>
