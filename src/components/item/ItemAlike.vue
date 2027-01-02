<script setup lang="ts">
import { computed } from 'vue'
import type { Cd } from '../../db/types'
import { t } from '../../i18n'
import { mediaInfo, mediaOf } from '../../lib/media'
import { alike } from '../../services/alike'
import { useAllItems } from '../../services/allItems'
import CoverImage from '../CoverImage.vue'
import Icon from '../Icon.vue'

// « Dans la même veine » : une rangée de pochettes, tout en bas de la fiche. Rien ne ressemble : rien ne s'affiche.

const props = defineProps<{ cd: Cd }>()
const all = useAllItems()
const list = computed(() => alike(all.value, props.cd))
</script>

<template>
  <section v-if="list.length" class="alike">
    <h2>{{ t('Dans la même veine') }}</h2>
    <ul>
      <li v-for="x in list" :key="x.cd.id">
        <RouterLink :to="{ name: 'cd', params: { id: x.cd.id } }">
          <CoverImage
            :urls="x.cd.coverUrls"
            :photo="x.cd.coverPhoto"
            :label="x.cd.title"
            :class="['pic', { square: ['cd', 'societe'].includes(mediaOf(x.cd)) }]"
            later
          />
          <strong class="small">{{ x.cd.title }}</strong>
          <span class="small muted">
            <Icon v-if="mediaOf(x.cd) !== mediaOf(cd)" :name="mediaInfo(mediaOf(x.cd)).icon" :aria-label="mediaInfo(mediaOf(x.cd)).label" />
            {{ x.why }}
          </span>
        </RouterLink>
      </li>
    </ul>
  </section>
</template>

<style scoped>
h2 {
  margin: 0 0 8px;
  font-size: 1rem;
}
/* La rangée glisse jusqu'au bord de l'écran. */
ul {
  display: flex;
  gap: 12px;
  margin: 0 -16px;
  padding: 0 16px 6px;
  overflow-x: auto;
  list-style: none;
}
li {
  flex: none;
  width: 92px;
}
a {
  display: flex;
  flex-direction: column;
  gap: 2px;
  color: inherit;
  text-decoration: none;
}
.pic.cover {
  width: 92px !important;
  height: 130px !important;
  margin-bottom: 4px;
  border-radius: 9px;
}
.pic.square {
  height: 92px !important;
}
strong,
a > .muted {
  display: -webkit-box;
  overflow: hidden;
  -webkit-box-orient: vertical;
  -webkit-line-clamp: 2;
  line-height: 1.25;
}
</style>
