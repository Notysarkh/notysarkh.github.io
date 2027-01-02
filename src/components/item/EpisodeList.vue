<script setup lang="ts">
import { computed, ref } from 'vue'
import { plural, t } from '../../i18n'
import { fmtMinutes } from '../../services/tonight'
import type { Episode } from '../../services/titleDb'
import { jellyfinAvailable } from '../../services/jellyfin'
import Icon from '../Icon.vue'
import PlayRow from '../PlayRow.vue'

// Les épisodes d'une saison ; un appui déplie le résumé, quand il y en a un.

// Un épisode se lance chez soi seulement (les services en ligne n'ont pas de lien par épisode) : applis, et saison possédée.
const props = defineProps<{
  episodes: Episode[]
  playable?: boolean
  /** Saison possédée : les épisodes vus. Absent : rien à cocher. */
  seen?: ReadonlySet<number>
}>()
const emit = defineEmits<{ play: [episode: number]; tick: [episodes: number[], on: boolean] }>()
const open = ref<number>()

/** Épisode coché à l'instant : ceux d'avant qui ne le sont pas sont proposés, sous sa ligne. */
const ticked = ref<number>()
const before = computed(() => {
  const last = ticked.value
  return last === undefined || !props.seen?.has(last)
    ? []
    : props.episodes.map((e) => e.number).filter((n) => n < last && !props.seen!.has(n))
})
function tick(n: number) {
  const on = !props.seen!.has(n)
  ticked.value = on ? n : undefined
  emit('tick', [n], on)
}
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
          <span class="muted number">{{ e.number }}</span>
          <span class="name">
            <strong>{{ e.title }}</strong>
            <span v-if="e.minutes" class="small muted">{{ fmtMinutes(e.minutes) }}</span>
          </span>
          <Icon v-if="e.synopsis" name="chevron-down" :class="{ up: open === e.number }" />
        </component>
        <button
          v-if="seen"
          type="button"
          class="seen"
          :class="{ on: seen.has(e.number) }"
          :aria-pressed="seen.has(e.number)"
          :aria-label="t('Épisode {n} : vu', { n: e.number })"
          :title="t('Vu')"
          @click="tick(e.number)"
        >
          <Icon name="check" />
        </button>
        <PlayRow v-if="playable && jellyfinAvailable()" :title="`${e.number}. ${e.title}`" @click="$emit('play', e.number)" />
      </div>
      <button v-if="ticked === e.number && before.length" type="button" class="btn btn-small" @click="emit('tick', before, true)">
        {{ plural(before.length, 'Cocher aussi le précédent', 'Cocher aussi les {n} précédents') }}
      </button>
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
/* Les titres restent alignés, du 1 au 24. */
.number {
  flex: none;
  min-width: 1.2em;
}
.name {
  flex: 1;
  display: flex;
  flex-direction: column;
  min-width: 0;
  overflow-wrap: anywhere;
}
li > .btn {
  margin: 0 0 10px 20px;
}
.seen {
  flex: none;
  display: grid;
  place-items: center;
  width: 44px;
  height: 44px;
  border: 0;
  border-radius: 999px;
  background: none;
  color: var(--muted);
  font-size: 1.45rem;
  cursor: pointer;
}
.seen.on {
  color: var(--ok);
}
.up {
  transform: rotate(180deg);
}
p {
  margin: 0 0 12px 20px;
  line-height: 1.45;
}
</style>
