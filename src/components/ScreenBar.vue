<script setup lang="ts">
import { computed, nextTick, onBeforeUnmount, onMounted, ref, watch } from 'vue'
import { useRoute, useRouter } from 'vue-router'
import { mediaOf, type MediaInfo, type MediaKind } from '../lib/media'
import { useAllItems } from '../services/allItems'
import type { BackTarget } from '../services/backTo'
import { renewScreen } from '../services/screenState'
import { screenTitle, universeMode } from '../services/screenTitle'
import { saveSetting, settings } from '../services/settings'
import { universeFilter } from '../services/universeFilter'
import { useUniverseOrder } from '../services/universeOrder'
import { t } from '../i18n'
import BackLink from './BackLink.vue'
import Icon from './Icon.vue'
import MwaPlay from './MwaPlay.vue'
import UniversePill from './UniversePill.vue'

// Le bandeau de tous les écrans, sauf l'accueil (choix de l'utilisateur, 29/12/2026) : Mwa, titre écrit comme
// « MediaMwa » sur l'accueil, retour (à droite du titre, demande du 30/12/2026), bouton de l'écran, univers, aide. Toujours dans cet ordre.

defineProps<{ media: MediaInfo; back?: BackTarget; helpLabel: string }>()
const emit = defineEmits<{ help: [] }>()
const route = useRoute()
const router = useRouter()

const onItem = computed(() => ['cd', 'titre', 'manque'].includes(String(route.name)))
const title = computed(() => screenTitle(route.name))
const mode = computed(() => universeMode(route.name))
const order = useUniverseOrder()
const items = useAllItems()
const counts = computed(() => {
  const n: Record<MediaKind, number> = { cd: 0, livre: 0, video: 0, jeu: 0, societe: 0 }
  for (const item of items.value) n[mediaOf(item)]++
  return n
})

/** Autre univers : le même écran, à neuf, comme si on l'ouvrait depuis l'accueil. */
async function pick(media: MediaKind) {
  await saveSetting('lastMedia', media)
  // Premier passage dans les jeux vidéo : le choix des consoles d'abord (même règle que router.ts).
  if (media === 'jeu' && !settings.platformsSetupDone) {
    await router.push({ name: 'consoles', query: { suite: route.path } })
    return
  }
  if (Object.keys(route.query).length) await router.replace({ path: route.path })
  renewScreen()
}

// Un titre trop long pour la place qui reste (petit téléphone, texte agrandi) rapetisse un peu, puis se coupe.
const SMALLEST = 0.7
const label = ref<HTMLElement>()
function fit() {
  const el = label.value
  if (!el) return
  el.style.fontSize = ''
  const ratio = el.clientWidth / el.scrollWidth
  if (ratio < 1) el.style.fontSize = `${Math.max(SMALLEST, ratio * 0.99)}em`
}
let observer: ResizeObserver | undefined
onMounted(() => {
  observer = new ResizeObserver(fit)
  if (label.value) observer.observe(label.value)
  void document.fonts?.ready.then(fit)
})
onBeforeUnmount(() => observer?.disconnect())
watch(title, () => nextTick(fit))
</script>

<template>
  <header class="universe-bar" :class="{ 'over-cover': onItem }">
    <!-- Sur une fiche, le vrai titre est celui de l'objet, sous sa pochette. -->
    <component :is="onItem ? 'p' : 'h1'" class="screen-title">
      <MwaPlay /><span ref="label" class="screen-name">{{ title }}</span>
    </component>
    <BackLink v-if="back" :to="back.to" class="back">
      <Icon name="arrow-left" /><span class="sr-only">{{ t('Retour :') }} {{ back.label }}</span>
    </BackLink>
    <!-- Un bouton propre à l'écran (Collection), un seul : le titre doit garder sa taille. Il y vient par <Teleport>. -->
    <div id="screen-tools" class="tools"></div>
    <!-- Un choix propre à l'écran (Statistiques, Mes manques…), sinon l'univers en cours. -->
    <UniversePill
      v-if="universeFilter"
      compact
      any
      :model-value="universeFilter.value"
      :options="universeFilter.options"
      :counts="universeFilter.counts"
      @update:model-value="universeFilter.pick"
    />
    <UniversePill
      v-else-if="mode"
      compact
      :model-value="media.id"
      :options="mode === 'switch' ? order : undefined"
      :counts="counts"
      @update:model-value="pick($event as MediaKind)"
    />
    <button type="button" class="help-btn" :aria-label="helpLabel" @click="emit('help')"><Icon name="help" /></button>
  </header>
</template>

<style scoped>
.universe-bar {
  position: sticky;
  top: var(--inset-top);
  z-index: 9;
  display: flex;
  align-items: center;
  gap: 4px;
  min-height: var(--bar-height);
  /* Sur grand écran, le bandeau s'aligne sur la colonne de la page. */
  padding: 4px max(6px, env(safe-area-inset-right), calc((100% - var(--page-width)) / 2)) 4px
    max(16px, env(safe-area-inset-left), calc((100% - var(--page-width)) / 2));
  background: var(--bg);
}
/* Fiche : le bandeau se pose sur la couleur de la pochette et défile avec elle. */
.universe-bar.over-cover {
  position: relative;
  /* Sans cela, la hauteur de la barre d'état (appli Android, iPhone) le décale sur la pochette. */
  top: 0;
  background: none;
}
.back,
.help-btn {
  flex: none;
  display: inline-flex;
  align-items: center;
  justify-content: center;
  width: 40px;
  height: 44px;
  border: 0;
  border-radius: 999px;
  background: none;
  color: var(--text);
  font-size: 1.35rem;
  text-decoration: none;
  cursor: pointer;
}
.help-btn {
  color: var(--muted);
}
.over-cover .help-btn {
  color: var(--text);
}
.help-btn:hover,
.help-btn:focus-visible {
  background: var(--surface-2);
  color: var(--text);
}
/* Même écriture que « MediaMwa » sur l'accueil. */
.screen-title {
  flex: 1;
  min-width: 0;
  display: flex;
  align-items: center;
  gap: 8px;
  margin: 0;
  font-size: var(--title-size);
  font-weight: 700;
  letter-spacing: -0.025em;
  line-height: 1.15;
}
.screen-name {
  flex: 1;
  min-width: 0;
  overflow: hidden;
  text-overflow: ellipsis;
  white-space: nowrap;
}
.tools {
  flex: none;
  display: flex;
}
.tools:empty {
  display: none;
}
/* Téléphone plié : tout se resserre. */
@media (max-width: 340px) {
  .universe-bar {
    gap: 2px;
    padding-left: 10px;
  }
  .back,
  .help-btn {
    width: 34px;
  }
}
/* Téléphone tenu en largeur : le bandeau défile avec la page au lieu de rester collé en haut. */
@media (orientation: landscape) and (max-height: 500px) {
  .universe-bar {
    position: static;
  }
}
@media print {
  .universe-bar {
    display: none;
  }
}
</style>
