<script setup lang="ts">
import { useMood } from '../services/mood'
import { computed, ref, shallowRef } from 'vue'
import { useRouter } from 'vue-router'
import HomePlay from './HomePlay.vue'
import HomeRead from './HomeRead.vue'
import Icon from './Icon.vue'
import type { Cd } from '../db/types'
import { mediaInfo, mediaOf } from '../lib/media'
import {
  deviceOf,
  linkFor,
  servicesFor,
  streamGroups,
  streamMedia,
  type ServiceId,
  type ServiceLink,
  type StreamMedia,
} from '../lib/streaming'
import { saveSetting, settings } from '../services/settings'
import { jellyfinAvailable } from '../services/jellyfin'
import { opensHere } from '../services/openMedia'
import { findOnline, openInApp, searchTextOf, type Found } from '../services/streaming'
import { hasTmdbKey } from '../services/tmdb'
import { shown, t } from '../i18n'

// Volet « Écouter / Regarder / Lire » (27/12/2026), ouvert depuis la pochette d'une fiche : l'objet dans mes services en ligne.
// Au premier usage dans un univers, il demande lesquels.

/** Au-delà, on montre les recherches : les boutons ne changent plus de place ensuite, sous le doigt. */
const PATIENCE = 6000

const device = deviceOf(navigator.userAgent, navigator.maxTouchPoints)
const router = useRouter()
const dialog = ref<HTMLDialogElement>()
const cd = shallowRef<Cd>()
/** Épisode touché dans la liste d'une saison. */
const episode = ref<number>()
const picking = ref(false)
const opened = ref(false)
const searching = ref(false)
const found = ref<Found>()

const media = computed<StreamMedia>(() => (cd.value && streamMedia(mediaOf(cd.value))) ?? 'cd')
const VERBS = { cd: 'Écouter', video: 'Regarder', livre: 'Lire' } as const
const verb = computed(() => t(VERBS[media.value]))
const icon = computed(() => (media.value === 'livre' ? 'book' : 'play'))
const services = computed(() => servicesFor(media.value, settings.country))
const chosen = computed(() => services.value.filter((s) => settings.streamServices.includes(s.id)))

/** Un film ou un album peut se lire chez soi ; dans les applis seulement (services/jellyfin.ts). Un livre, dans la liseuse (Android). */
const homeAble = computed(() => (media.value === 'livre' ? opensHere() : jellyfinAvailable()))
const atHome = computed(() => homeAble.value && !!settings.jellyfin)

const sections = computed(() => {
  if (!cd.value) return []
  const g = streamGroups(settings.streamServices, media.value, settings.country, searchTextOf(cd.value), found.value)
  return [
    { title: t('Ouvrir l’album'), links: g.exact },
    { title: t('Dans un abonnement, selon JustWatch'), links: g.offered },
    { title: t('Chercher le titre'), links: g.search },
    { title: t('Ouvrir le service, titre copié'), links: g.home },
  ].filter((s) => s.links.length)
})

function open(item: Cd, n?: number) {
  cd.value = item
  episode.value = n
  found.value = undefined
  picking.value = !chosen.value.length && !atHome.value
  opened.value = true
  dialog.value?.showModal()
  if (!picking.value) void search(item)
}
async function search(item: Cd) {
  searching.value = true
  found.value = undefined
  // Hors connexion, base muette ou trop lente : il reste la recherche dans chaque service.
  const result = await Promise.race([
    findOnline(item).catch(() => undefined),
    new Promise<undefined>((done) => setTimeout(() => done(undefined), PATIENCE)),
  ])
  // Une autre fiche a été ouverte entre-temps.
  if (cd.value !== item) return
  found.value = result
  searching.value = false
}
function toggle(id: ServiceId) {
  const list = settings.streamServices
  void saveSetting('streamServices', list.includes(id) ? list.filter((x) => x !== id) : [...list, id])
}
function togglePicking() {
  picking.value = !picking.value
  if (!picking.value && cd.value && !found.value) void search(cd.value)
}
/** L'appli du service d'abord. Sans adresse de recherche, le titre attend dans le presse-papiers. */
function onLink(e: MouseEvent, l: ServiceLink) {
  if (!cd.value) return
  if (openInApp(l, searchTextOf(cd.value))) e.preventDefault()
  else if (l.copy) navigator.clipboard?.writeText(searchTextOf(cd.value)).catch(() => {})
}
function close() {
  dialog.value?.close()
}
function goSettings(section: 'cles' | 'jellyfin') {
  close()
  void router.push({ path: '/reglages', query: { ouvrir: section } })
}
/** Un appui sur le fond grisé ferme le volet. */
function onBackdrop(e: MouseEvent) {
  if (e.target === dialog.value) close()
}
defineExpose({ open })
useMood(() => searching.value && 'search')
</script>

<template>
  <dialog ref="dialog" class="stream-sheet" :aria-label="picking ? t('Mes services') : verb" @click="onBackdrop" @close="opened = false">
    <div v-if="cd" class="stack inner">
      <div class="row head">
        <div class="grow title">
          <strong><Icon :name="picking ? 'sliders' : icon" /> {{ picking ? t('Mes services') : verb }}</strong>
          <span class="small muted q">{{
            picking ? t(mediaInfo(media).label) : [cd.title, shown(cd.artist)].filter(Boolean).join(' · ')
          }}</span>
        </div>
        <button
          v-if="chosen.length || atHome"
          type="button"
          class="btn btn-small"
          :aria-label="picking ? t('Voir les liens') : t('Mes services')"
          @click="togglePicking"
        >
          <Icon :name="picking ? 'tick' : 'sliders'" />
        </button>
        <button type="button" class="btn btn-small" :aria-label="t('Fermer')" @click="close"><Icon name="close" /></button>
      </div>

      <HomeRead v-if="opened && atHome && !picking && media === 'livre'" :key="cd.id" :cd="cd" />
      <HomePlay v-else-if="opened && atHome && !picking" :key="`${cd.id} ${episode}`" :cd="cd" :episode="episode" />

      <div v-if="picking" class="links">
        <button
          v-for="s in services"
          :key="s.id"
          type="button"
          class="btn btn-small"
          :class="{ 'btn-primary': settings.streamServices.includes(s.id) }"
          :aria-pressed="settings.streamServices.includes(s.id)"
          @click="toggle(s.id)"
        >
          {{ s.name }}
        </button>
      </div>
      <p v-else-if="searching" class="small muted searching" role="status">{{ t('Recherche des liens…') }}</p>
      <template v-else>
        <template v-for="s in sections" :key="s.title">
          <h3>{{ s.title }}</h3>
          <div class="links">
            <a
              v-for="l in s.links"
              :key="l.id"
              :href="linkFor(l, device)"
              target="_blank"
              rel="noopener"
              class="btn btn-small"
              @click="onLink($event, l)"
            >
              <Icon v-if="l.copy" name="copy" /> {{ l.name }} ↗
            </a>
          </div>
        </template>
        <button v-if="media === 'video' && !hasTmdbKey()" type="button" class="btn btn-small key" @click="goSettings('cles')">
          <Icon name="key" /> {{ t('Clé TMDB (gratuite) : voir où il est proposé') }}
        </button>
      </template>
      <button v-if="homeAble && !atHome && !searching" type="button" class="btn btn-small key" @click="goSettings('jellyfin')">
        <Icon name="home" /> {{ t('Lire chez moi avec Jellyfin') }}
      </button>
    </div>
  </dialog>
</template>

<style scoped>
/* Volet collé en bas de l'écran, à portée de pouce (même forme que celui des boutiques). */
.stream-sheet {
  width: min(100vw, 32rem);
  max-width: 100vw;
  max-height: 85vh;
  margin: auto auto 0;
  padding: 0;
  border: 0;
  border-radius: var(--radius) var(--radius) 0 0;
  background: var(--surface);
  color: var(--text);
  box-shadow: 0 -10px 40px rgba(0, 0, 0, 0.3);
  overflow-y: auto;
  overscroll-behavior: contain;
}
.stream-sheet::backdrop {
  background: rgba(10, 14, 24, 0.55);
}
.inner {
  /* Hauteur minimale : le volet ne saute pas quand les liens arrivent. */
  min-height: 190px;
  padding: 16px 18px calc(20px + env(safe-area-inset-bottom, 0px));
  gap: 8px;
}
.head {
  flex-wrap: nowrap;
  align-items: flex-start;
}
.title {
  display: flex;
  flex-direction: column;
  min-width: 0;
}
.title strong {
  display: flex;
  align-items: center;
  gap: 8px;
  font-size: 1.05rem;
}
.q {
  overflow: hidden;
  white-space: nowrap;
  text-overflow: ellipsis;
}
.searching {
  margin: 0;
}
h3 {
  margin: 6px 0 0;
  font-size: 0.85rem;
  font-weight: 600;
  color: var(--muted);
}
.links {
  display: flex;
  flex-wrap: wrap;
  gap: 8px;
}
.key {
  align-self: flex-start;
  margin-top: 6px;
}
</style>
