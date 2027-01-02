<script setup lang="ts">
import { computed, watch } from 'vue'
import { useLiveQuery } from '../../composables/useLiveQuery'
import type { Cd } from '../../db/types'
import { t } from '../../i18n'
import { boxTitles, type BoxTitle } from '../../lib/boxTitles'
import { setTitleStatus, titleStatusOf } from '../../services/pile'
import type { TitleInfo } from '../../services/titleDb'
import { refreshTitles, titleInfos } from '../../services/titleInfo'
import { jellyfinAvailable } from '../../services/jellyfin'
import { titleItem } from '../../services/titleItem'
import { episodeCount, titleName } from '../../services/titleName'
import { hasTmdbKey } from '../../services/tmdb'
import { fmtMinutes } from '../../services/tonight'
import CoverImage from '../CoverImage.vue'
import Icon from '../Icon.vue'
import PlayRow from '../PlayRow.vue'

// Fiche d'un coffret : ses films ou ses saisons. Un appui ouvre la page du titre ; la coche note « Vu ».

const props = defineProps<{ cd: Cd }>()
defineEmits<{ play: [item: Cd] }>()
const titles = computed(() => boxTitles(props.cd))
const infos = useLiveQuery(
  () => titleInfos(props.cd),
  new Map<string, TitleInfo>(),
  () =>
    JSON.stringify([
      props.cd.id,
      props.cd.title,
      props.cd.series,
      props.cd.contents,
      props.cd.seasons,
      props.cd.year,
      props.cd.releaseYear,
    ]),
)
watch([() => JSON.stringify([props.cd.id, titles.value]), hasTmdbKey], () => void refreshTitles(props.cd), { immediate: true })

function details(x: BoxTitle): string {
  const i = infos.value.get(x.key)
  if (!i) return ''
  const parts =
    x.season === undefined
      ? [i.year, i.director, i.durationMin && fmtMinutes(i.durationMin)]
      : [i.year, i.episodeCount && episodeCount(i.episodeCount, props.cd.episodesSeen?.[x.key]?.length)]
  return parts.filter(Boolean).join(' · ')
}
const seen = (x: BoxTitle) => titleStatusOf(props.cd, x.key) === 'fini'
const toggle = (x: BoxTitle) => void setTitleStatus(props.cd.id, x.key, seen(x) ? undefined : 'fini')
</script>

<template>
  <section v-if="titles.length" class="card titles">
    <h2>{{ t('Dans le coffret') }}</h2>
    <ol>
      <li v-for="(x, n) in titles" :key="x.key">
        <RouterLink :to="{ name: 'titre', params: { id: cd.id, cle: x.key } }" class="open">
          <CoverImage
            :urls="infos.get(x.key)?.posterUrl ? [infos.get(x.key)!.posterUrl!] : []"
            :label="titleName(x)"
            later
            class="poster"
          />
          <span class="text">
            <strong
              ><template v-if="x.season === undefined">{{ n + 1 }}. </template>{{ titleName(x) }}</strong
            >
            <span v-if="details(x)" class="small muted">{{ details(x) }}</span>
          </span>
        </RouterLink>
        <button
          type="button"
          class="seen"
          :class="{ on: seen(x) }"
          :aria-pressed="seen(x)"
          :aria-label="t('« {title} » : vu', { title: titleName(x) })"
          :title="t('Vu')"
          @click="toggle(x)"
        >
          <Icon name="check" />
        </button>
        <PlayRow v-if="jellyfinAvailable()" :title="titleName(x)" @click="$emit('play', titleItem(cd, x, infos.get(x.key)))" />
        <Icon v-else name="chevron-right" class="chevron" />
      </li>
    </ol>
  </section>
</template>

<style scoped>
.titles {
  padding: 12px 14px 4px;
}
h2 {
  margin: 0 0 2px;
  font-size: 1rem;
}
ol {
  margin: 0;
  padding: 0;
  list-style: none;
}
li {
  position: relative;
  display: flex;
  align-items: center;
  gap: 4px;
  padding: 8px 0;
}
li + li {
  border-top: 1px solid var(--line);
}
.open {
  flex: 1;
  min-width: 0;
  display: flex;
  align-items: center;
  gap: 10px;
  color: inherit;
  text-decoration: none;
}
/* Toute la ligne ouvre le titre, chevron compris ; la coche passe devant. */
.open::after {
  content: '';
  position: absolute;
  inset: 0;
}
.poster {
  width: 46px !important;
  height: 65px !important;
  border-radius: 7px;
  font-size: 0.85rem;
}
.text {
  min-width: 0;
  display: flex;
  flex-direction: column;
  gap: 2px;
}
.text strong {
  line-height: 1.25;
  overflow-wrap: anywhere;
}
.seen {
  position: relative;
  z-index: 1;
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
.chevron {
  flex: none;
  color: var(--muted);
}
</style>
