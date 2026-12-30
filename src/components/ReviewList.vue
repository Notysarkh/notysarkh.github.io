<script setup lang="ts">
import { useMood } from '../services/mood'
import { computed } from 'vue'
import CoverImage from './CoverImage.vue'
import { useLiveQuery } from '../composables/useLiveQuery'
import { db } from '../db/database'
import type { Cd } from '../db/types'
import { mediaOf } from '../lib/media'
import { platformLabel } from '../lib/platforms'
import { confirmItem } from '../services/collection'
import { currentMedia } from '../services/settings'
import { offerUndo } from '../services/undo'
import { shown, t } from '../i18n'

// Écran « À vérifier » (depuis la Collection) : les objets reconnus avec un doute, ou pas reconnus du tout.
// On ouvre la fiche pour corriger, ou on confirme d'un clic.

const list = useLiveQuery(() => db.cds.where('status').equals('a_verifier').toArray(), [] as Cd[])
const items = computed(() => list.value.filter((c) => mediaOf(c) === currentMedia()).sort((a, b) => b.createdAt - a.createdAt))

async function confirm(cd: Cd) {
  offerUndo(t('« {title} » vérifié', { title: cd.title }), await confirmItem(cd))
}
useMood(() => !items.value.length && 'happy')
</script>

<template>
  <p v-if="!items.length" class="notice notice-ok">
    <span>{{ t('Rien à vérifier, tout est en ordre !') }}</span>
  </p>
  <template v-else>
    <ul class="cd-list">
      <li v-for="cd in items" :key="cd.id">
        <RouterLink :to="{ name: 'cd', params: { id: cd.id } }" class="cd-row">
          <CoverImage :urls="cd.coverUrls" :photo="cd.coverPhoto" :label="cd.title" />
          <div class="grow">
            <div class="title">{{ cd.title }}</div>
            <div class="artist">
              <template v-if="cd.media === 'jeu'">{{ platformLabel(cd.platform) }} · </template>{{ shown(cd.artist)
              }}<template v-if="cd.year"> · {{ cd.year }}</template>
            </div>
            <div v-if="cd.confidenceReasons.length" class="muted small reasons">
              {{ cd.confidenceReasons.map((r) => t(r)).join(' · ') }}
            </div>
          </div>
        </RouterLink>
        <div v-if="cd.artist !== 'Inconnu'" class="row confirm">
          <button class="btn btn-small" @click="confirm(cd)">{{ t('✓ C’est bon') }}</button>
        </div>
      </li>
    </ul>
  </template>
</template>

<style scoped>
.reasons {
  white-space: normal;
}
.confirm {
  justify-content: flex-end;
  margin-top: 4px;
}
</style>
