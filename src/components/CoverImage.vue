<script lang="ts">
// Longue liste : une image n'est préparée qu'à l'approche de l'écran (deux hauteurs d'écran d'avance), pour ne pas
// ralentir le reste. Un seul observateur pour toutes les pochettes.
const waiting = new WeakMap<Element, () => void>()
let observer: IntersectionObserver | undefined
function whenNear(el: Element, run: () => void): () => void {
  observer ??= new IntersectionObserver(
    (entries) => {
      for (const e of entries) if (e.isIntersecting) waiting.get(e.target)?.()
    },
    { rootMargin: '200% 0px' },
  )
  waiting.set(el, run)
  observer.observe(el)
  return () => {
    waiting.delete(el)
    observer?.unobserve(el)
  }
}
</script>

<script setup lang="ts">
import { computed, onBeforeUnmount, onMounted, ref, watch } from 'vue'
import { t } from '../i18n'
import { bestCover, cachedCoverUrl, coverNow, coverShown, coversReady } from '../services/coverCache'

// Affiche une pochette. On essaie chaque adresse dans l'ordre jusqu'à en trouver une qui marche ;
// à défaut, on affiche les initiales de l'album.
// Pochette gardée sur le téléphone (services/coverCache.ts) : on montre la vignette locale (marche hors ligne).

// Emplacement par défaut (facultatif) : un bouton posé sur l'image ; il reçoit `empty` (aucune image à montrer),
// et remplace alors les initiales.
// later : ligne d'une longue liste, hors de l'écran à l'ouverture ; l'image attend qu'on s'en approche.
// fill : prend toute la largeur disponible (grille de pochettes), avec le rapport largeur / hauteur ratio.
const props = withDefaults(
  defineProps<{ urls?: string[]; photo?: string; label?: string; size?: number; fill?: boolean; ratio?: string; later?: boolean }>(),
  {
    urls: () => [],
    size: 56,
    label: '',
  },
)

/** loaded : une image est à l'écran (son adresse d'origine). missing : aucune adresse ne marche, il ne reste que les initiales. */
const emit = defineEmits<{ loaded: [url: string]; missing: [] }>()

const sources = computed(() => [...(props.photo ? [props.photo] : []), ...props.urls])
/** Adresses qui n'ont pas marché sur cette fiche. */
const failed = ref<string[]>([])
watch(
  () => sources.value.join('\n'),
  () => (failed.value = []),
)

const near = ref(!props.later)
const box = ref<HTMLElement>()
let stopWaiting = () => {}
onMounted(() => {
  if (near.value || !box.value) return
  stopWaiting = whenNear(box.value, () => {
    near.value = true
    stopWaiting()
  })
})
onBeforeUnmount(() => stopWaiting())

/** Adresse d'origine de l'image à montrer. Les images qu'on sait absentes ne sont essayées qu'en dernier. */
const wanted = computed(() => bestCover(sources.value.filter((u) => !failed.value.includes(u))))
/** Adresse affichée : la vignette gardée si elle existe, sinon l'adresse d'origine. undefined le temps de chercher. */
const current = ref<string>()
const looking = ref(false)
watch(
  [wanted, near],
  async ([url]) => {
    if (!near.value) return void (looking.value = !!url)
    // Le cas courant : on sait déjà quoi montrer, l'image est là dès le premier affichage.
    const now = url && (coverNow(url) ?? (coversReady() || url.startsWith('data:') ? url : undefined))
    current.value = now || undefined
    looking.value = !!url && !now
    if (!url || now) return
    const local = await cachedCoverUrl(url).catch(() => undefined)
    // Entre-temps, la fiche affichée a pu changer : on ne garde que la réponse pour l'image actuelle.
    if (wanted.value !== url) return
    current.value = local ?? url
    looking.value = false
  },
  { immediate: true },
)
const isRemote = computed(() => !!current.value && /^https?:/.test(current.value))
function onError() {
  if (wanted.value) failed.value.push(wanted.value)
}
function onLoad(e: Event) {
  // Certains sites répondent par un point vide quand ils n'ont pas l'image.
  const img = e.target as HTMLImageElement
  if (isRemote.value && img.naturalWidth <= 2 && img.naturalHeight <= 2) return onError()
  if (isRemote.value && current.value) coverShown(current.value)
  if (wanted.value) emit('loaded', wanted.value)
}
watch(
  () => !current.value && !looking.value,
  (none) => none && emit('missing'),
  { immediate: true },
)
const initials = computed(
  () =>
    props.label
      .split(/\s+/)
      .filter(Boolean)
      .slice(0, 2)
      .map((w) => w[0]?.toUpperCase())
      .join('') || '?',
)
</script>

<template>
  <div
    ref="box"
    class="cover"
    :class="{ fill }"
    :style="fill ? { aspectRatio: ratio ?? '1' } : { width: `${size}px`, height: `${size}px` }"
  >
    <img
      v-if="current"
      :key="current"
      :src="current"
      :alt="label ? t('Image de {label}', { label }) : t('Image')"
      :loading="isRemote ? 'lazy' : 'eager'"
      :decoding="isRemote || later ? 'async' : 'sync'"
      @load="onLoad"
      @error="onError"
    />
    <span v-else-if="!looking && !$slots.default" aria-hidden="true">{{ initials }}</span>
    <slot :empty="!current && !looking" />
  </div>
</template>

<style scoped>
.cover {
  position: relative;
  flex: none;
  border-radius: 9px;
  overflow: hidden;
  background: var(--surface-2);
  display: flex;
  align-items: center;
  justify-content: center;
  color: var(--muted);
  font-weight: 700;
}
.cover.fill {
  width: 100%;
  border-radius: 10px;
  font-size: 1.8rem;
}
img {
  width: 100%;
  height: 100%;
  object-fit: cover;
}
</style>
