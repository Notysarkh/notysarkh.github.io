<script setup lang="ts">
import { computed } from 'vue'
import { useRouter } from 'vue-router'
import { useLiveQuery } from '../composables/useLiveQuery'
import { db } from '../db/database'
import type { Cd } from '../db/types'
import { MEDIA, mediaOf, type MediaKind } from '../lib/media'
import { saveSetting, settings } from '../services/settings'
import { activeWishes } from '../services/wishlist'
import { isOne, plural, t } from '../i18n'

// Accueil de Mediamwa : on choisit l'univers (CD, livres, films, jeux).
// Chaque univers a sa collection, son scanner, son classement et son rangement.

const router = useRouter()
const all = useLiveQuery(() => db.cds.toArray(), [] as Cd[])

/** Nombre d'envies en cours (bouton « Mes envies »). */
const wishCount = computed(() => activeWishes(settings.wishlist).length)

const stats = computed(() => {
  const s = new Map<MediaKind, { total: number; placed: number; shelved: number }>()
  for (const m of MEDIA) s.set(m.id, { total: 0, placed: 0, shelved: 0 })
  for (const item of all.value) {
    const st = s.get(mediaOf(item))!
    st.total++
    if (item.location) st.placed++
    // Rangés parmi ceux qui ont une place (les objets sans boîte, rangés à part, ne comptent pas).
    if (item.location && item.shelvedAt) st.shelved++
  }
  return s
})

async function open(media: MediaKind) {
  await saveSetting('lastMedia', media)
  await router.push('/collection')
}
</script>

<template>
  <main class="page stack home">
    <h1 class="brand">Mediamwa</h1>

    <div class="tiles">
      <button
        v-for="m in MEDIA"
        :key="m.id"
        class="tile"
        :class="{ current: settings.lastMedia === m.id, soon: m.comingInStep }"
        @click="open(m.id)"
      >
        <span class="tile-icon" aria-hidden="true">{{ m.icon }}</span>
        <span class="tile-label">{{ m.label }}</span>
        <span v-if="stats.get(m.id)!.total" class="tile-count">
          {{ stats.get(m.id)!.total }} {{ isOne(stats.get(m.id)!.total) ? m.one : m.many }}
        </span>
        <span v-if="stats.get(m.id)!.placed" class="tile-progress">
          <span class="bar"><span :style="{ width: `${(100 * stats.get(m.id)!.shelved) / stats.get(m.id)!.placed}%` }"></span></span>
          {{ plural(stats.get(m.id)!.placed, '{shelved} / {n} rangé', '{shelved} / {n} rangés', { shelved: stats.get(m.id)!.shelved }) }}
        </span>
        <span v-else-if="m.comingInStep" class="tile-soon">{{ t('Bientôt (étape {step})', { step: m.comingInStep }) }}</span>
      </button>
    </div>

    <RouterLink to="/brocante" class="btn btn-primary btn-big brocante"><span aria-hidden="true">🛍️</span> {{ t('Brocante') }}</RouterLink>
    <nav class="shortcuts" :aria-label="t('Raccourcis')">
      <RouterLink to="/envies" class="btn shortcut"
        ><span aria-hidden="true">⭐</span>{{ t('Envies') }}<template v-if="wishCount"> ({{ wishCount }})</template></RouterLink
      >
      <RouterLink to="/a-completer" class="btn shortcut"><span aria-hidden="true">🧩</span>{{ t('À compléter') }}</RouterLink>
      <RouterLink to="/reglages" class="btn shortcut"><span aria-hidden="true">⚙️</span>{{ t('Réglages') }}</RouterLink>
    </nav>
  </main>
</template>

<style scoped>
.home {
  max-width: 640px;
  margin: 0 auto;
  gap: 14px;
}
.brand {
  margin: 0;
  font-size: 1.8rem;
  letter-spacing: 0.02em;
}
.tiles {
  display: grid;
  grid-template-columns: repeat(2, minmax(0, 1fr));
  gap: 10px;
}
.tile {
  display: flex;
  flex-direction: column;
  align-items: flex-start;
  gap: 4px;
  min-height: 124px;
  padding: 14px;
  text-align: left;
  background: var(--surface);
  border: 1px solid var(--border);
  border-radius: 14px;
  color: inherit;
  font: inherit;
  cursor: pointer;
}
.tile.current {
  border-color: var(--primary);
  box-shadow: 0 0 0 2px var(--primary) inset;
}
.tile-icon {
  font-size: 2.1rem;
  line-height: 1;
}
.tile-label {
  font-weight: 700;
  font-size: 1.1rem;
}
.tile-count,
.tile-progress,
.tile-soon {
  font-size: 0.85rem;
  color: var(--muted);
}
.tile.soon .tile-icon {
  opacity: 0.6;
}
.tile-progress {
  width: 100%;
}
.bar {
  display: block;
  height: 6px;
  border-radius: 3px;
  background: var(--border);
  overflow: hidden;
  margin-bottom: 4px;
}
.bar > span {
  display: block;
  height: 100%;
  background: var(--ok, #2e7d32);
}
/* Brocante sur toute la largeur, puis 3 raccourcis sur une ligne (icône au-dessus du mot). */
.brocante {
  width: 100%;
  font-size: 1.1rem;
}
.shortcuts {
  display: grid;
  grid-template-columns: repeat(3, minmax(0, 1fr));
  gap: 8px;
}
.shortcut {
  flex-direction: column;
  gap: 2px;
  padding: 10px 4px;
  font-size: 0.85rem;
  text-align: center;
  white-space: nowrap;
}
.shortcut span {
  font-size: 1.4rem;
  line-height: 1.2;
}
</style>
