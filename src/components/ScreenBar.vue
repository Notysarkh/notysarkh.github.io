<script setup lang="ts">
import { computed, nextTick, onBeforeUnmount, onMounted, ref, watch } from 'vue'
import { useRoute, useRouter } from 'vue-router'
import type { MediaInfo, MediaKind } from '../lib/media'
import type { BackTarget } from '../services/backTo'
import { renewScreen } from '../services/screenState'
import { screenTitle, universeMode } from '../services/screenTitle'
import { saveSetting, settings } from '../services/settings'
import { t } from '../i18n'
import BackLink from './BackLink.vue'
import Icon from './Icon.vue'
import MwaPlay from './MwaPlay.vue'
import UniverseMenu from './UniverseMenu.vue'

// Le bandeau de tous les écrans, sauf l'accueil (choix de l'utilisateur, 29/12/2026) : retour, Mwa, titre écrit comme
// « MediaMwa » sur l'accueil, boutons de l'écran (#screen-tools), univers, aide. Toujours dans cet ordre.

const props = defineProps<{ media: MediaInfo; back?: BackTarget; helpLabel: string }>()
const emit = defineEmits<{ help: [] }>()
const route = useRoute()
const router = useRouter()

const onItem = computed(() => route.name === 'cd')
const title = computed(() => screenTitle(route.name))
const mode = computed(() => universeMode(route.name))
const menuOpen = ref(false)
watch(
  () => route.fullPath,
  () => (menuOpen.value = false),
)

/** Autre univers : le même écran, à neuf, comme si on l'ouvrait depuis l'accueil. */
async function pick(media: MediaKind) {
  menuOpen.value = false
  if (media === props.media.id) return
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
    <BackLink v-if="back" :to="back.to" class="back">
      <Icon name="arrow-left" /><span class="sr-only">{{ t('Retour :') }} {{ back.label }}</span>
    </BackLink>
    <!-- Sur une fiche, le vrai titre est celui de l'objet, sous sa pochette. -->
    <component :is="onItem ? 'p' : 'h1'" class="screen-title">
      <MwaPlay :size="36" /><span ref="label" class="screen-name">{{ title }}</span>
    </component>
    <!-- Boutons propres à l'écran (Collection) : il les y place avec <Teleport>. -->
    <div id="screen-tools" class="tools"></div>
    <button
      v-if="mode === 'switch'"
      type="button"
      class="universe"
      :style="{ '--uni': `var(--uni-${media.id})`, '--tint-uni': `var(--tint-${media.id})` }"
      aria-haspopup="dialog"
      @click="menuOpen = true"
    >
      <Icon :name="media.icon" /><span class="universe-text">{{ media.label }}</span
      ><Icon name="chevron-down" class="chevron" />
      <span class="sr-only">{{ t('changer d’univers') }}</span>
    </button>
    <span
      v-else-if="mode === 'show'"
      class="universe"
      :style="{ '--uni': `var(--uni-${media.id})`, '--tint-uni': `var(--tint-${media.id})` }"
      ><Icon :name="media.icon" /><span class="universe-text">{{ media.label }}</span></span
    >
    <button type="button" class="help-btn" :aria-label="helpLabel" @click="emit('help')"><Icon name="help" /></button>
    <UniverseMenu v-if="menuOpen" :current="media.id" @pick="pick" @close="menuOpen = false" />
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
  min-height: 56px;
  /* Sur grand écran, le bandeau s'aligne sur la colonne de la page. */
  padding: 4px max(6px, env(safe-area-inset-right), calc((100% - var(--page-width)) / 2)) 4px
    max(16px, env(safe-area-inset-left), calc((100% - var(--page-width)) / 2));
  background: var(--bg);
}
.universe-bar:has(> .back) {
  padding-left: max(6px, env(safe-area-inset-left), calc((100% - var(--page-width)) / 2));
}
/* Fiche : le bandeau se pose sur la couleur de la pochette et défile avec elle. */
.universe-bar.over-cover {
  position: relative;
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
/* L'univers : son icône et sa couleur ; son nom en plus dès qu'il y a la place. */
.universe {
  flex: none;
  position: relative;
  display: inline-flex;
  align-items: center;
  gap: 6px;
  min-height: 36px;
  padding: 0 10px;
  border: 0;
  border-radius: 999px;
  background: color-mix(in srgb, var(--tint-uni) var(--tint), var(--bg));
  color: var(--uni);
  font: inherit;
  font-size: 0.9rem;
  font-weight: 700;
  white-space: nowrap;
}
button.universe {
  cursor: pointer;
}
/* Zone à toucher de 44 px, sans grossir la pastille. */
button.universe::after {
  content: '';
  position: absolute;
  inset: -4px 0;
}
.universe > .ico {
  font-size: 1.2rem;
}
.universe > .chevron {
  font-size: 0.75rem;
}
@media (max-width: 599px) {
  .universe-text {
    position: absolute;
    width: 1px;
    height: 1px;
    overflow: hidden;
    clip-path: inset(50%);
  }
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
  .universe {
    gap: 4px;
    padding: 0 7px;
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
