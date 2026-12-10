<script setup lang="ts">
import { computed } from 'vue'
import { useRouter } from 'vue-router'
import { useLiveQuery } from '../composables/useLiveQuery'
import { db } from '../db/database'
import type { Cd } from '../db/types'
import { MEDIA, mediaOf, type MediaKind } from '../lib/media'
import { saveSetting, settings } from '../services/settings'
import { activeWishes } from '../services/wishlist'
import Icon from '../components/Icon.vue'
import InstallHint from '../components/InstallHint.vue'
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
    <header>
      <h1 class="brand"><Icon name="disc" class="logo" />Mediamwa</h1>
      <p class="tagline">{{ t('Ta collection, rangée comme il faut.') }}</p>
    </header>

    <div class="tiles">
      <button
        v-for="m in MEDIA"
        :key="m.id"
        class="tile"
        :class="{ current: settings.lastMedia === m.id, soon: m.comingInStep }"
        @click="open(m.id)"
      >
        <span class="tile-icon"><Icon :name="m.icon" /></span>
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

    <RouterLink to="/brocante" class="brocante">
      <Icon name="bag" class="brocante-icon" />
      <span>
        <strong>{{ t('Brocante') }}</strong>
        <small>{{ t('Vérifie en un scan si tu l’as déjà') }}</small>
      </span>
    </RouterLink>
    <RouterLink to="/ce-soir" class="tonight">
      <Icon name="moon" class="tonight-icon" />
      <span>
        <strong>{{ t('Ce soir ?') }}</strong>
        <small>{{ t('Que lire, voir, écouter ou jouer') }}</small>
      </span>
      <Icon name="chevron-right" class="tonight-go" />
    </RouterLink>
    <nav class="shortcuts" :aria-label="t('Raccourcis')">
      <RouterLink to="/envies" class="btn shortcut"
        ><Icon name="star" />{{ t('Envies') }}<template v-if="wishCount"> ({{ wishCount }})</template></RouterLink
      >
      <RouterLink to="/historique" class="btn shortcut"><Icon name="history" />{{ t('Historique') }}</RouterLink>
      <RouterLink to="/a-completer" class="btn shortcut"><Icon name="puzzle" />{{ t('À compléter') }}</RouterLink>
      <RouterLink to="/reglages" class="btn shortcut"><Icon name="settings" />{{ t('Réglages') }}</RouterLink>
    </nav>
    <InstallHint />
  </main>
</template>

<style scoped>
.home {
  max-width: 640px;
  margin: 0 auto;
  gap: 14px;
}
.brand {
  display: flex;
  align-items: center;
  gap: 10px;
  margin: 0;
  font-size: 1.8rem;
}
.logo {
  width: 1.1em;
  height: 1.1em;
  color: var(--accent);
}
.tagline {
  margin: 2px 0 0;
  color: var(--muted);
  font-size: 0.95rem;
}
.tiles {
  display: grid;
  grid-template-columns: repeat(2, minmax(0, 1fr));
  gap: 12px;
}
.tile {
  display: flex;
  flex-direction: column;
  align-items: flex-start;
  gap: 4px;
  min-height: 132px;
  padding: 16px;
  text-align: left;
  background: var(--surface);
  border: 0;
  border-radius: 22px;
  box-shadow: var(--shadow);
  color: inherit;
  font: inherit;
  cursor: pointer;
}
.tile:active {
  transform: scale(0.98);
}
.tile.current {
  background: var(--accent-soft);
}
.tile-icon {
  display: inline-flex;
  align-items: center;
  justify-content: center;
  width: 44px;
  height: 44px;
  margin-bottom: 6px;
  border-radius: 14px;
  background: var(--surface-2);
  color: var(--primary);
  font-size: 1.3rem;
}
.tile.current .tile-icon {
  background: var(--accent);
  color: var(--on-accent);
}
.tile-label {
  font-weight: 700;
  font-size: 1.05rem;
}
.tile-count,
.tile-progress,
.tile-soon {
  font-size: 0.82rem;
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
  background: var(--surface-2);
  overflow: hidden;
  margin-bottom: 4px;
}
.tile.current .bar {
  background: var(--surface);
}
.bar > span {
  display: block;
  height: 100%;
  background: var(--ok);
}
/* Brocante : grande carte dorée sur toute la largeur, puis 4 raccourcis (2 × 2 sur téléphone, sur une ligne au-delà). */
.brocante {
  display: flex;
  align-items: center;
  gap: 14px;
  padding: 16px 18px;
  border-radius: 22px;
  background: var(--accent);
  color: var(--on-accent);
  text-decoration: none;
  box-shadow: 0 4px 14px rgba(232, 176, 75, 0.35);
}
.brocante:active {
  transform: scale(0.98);
}
.brocante-icon {
  font-size: 1.4rem;
}
.brocante span {
  display: flex;
  flex-direction: column;
}
.brocante strong {
  font-size: 1.1rem;
}
.brocante small {
  font-size: 0.85rem;
  opacity: 0.85;
}
.tonight {
  display: flex;
  align-items: center;
  gap: 14px;
  padding: 14px 18px;
  border-radius: 22px;
  background: var(--surface);
  color: var(--text);
  text-decoration: none;
  box-shadow: var(--shadow);
}
.tonight:active {
  transform: scale(0.98);
}
.tonight-icon {
  font-size: 1.4rem;
  color: var(--accent);
}
.tonight span {
  display: flex;
  flex-direction: column;
  flex: 1;
}
.tonight strong {
  font-size: 1.05rem;
}
.tonight small {
  font-size: 0.85rem;
  color: var(--muted);
}
.tonight-go {
  color: var(--muted);
}
.shortcuts {
  display: grid;
  grid-template-columns: repeat(2, minmax(0, 1fr));
  gap: 10px;
}
@media (min-width: 480px) {
  .shortcuts {
    grid-template-columns: repeat(4, minmax(0, 1fr));
  }
}
.shortcut {
  flex-direction: column;
  gap: 4px;
  min-height: 72px;
  padding: 10px 4px;
  border-radius: 18px;
  background: var(--surface);
  box-shadow: var(--shadow);
  font-size: 0.85rem;
  text-align: center;
  white-space: nowrap;
}
.shortcut .lucide {
  font-size: 1.2rem;
}
</style>
