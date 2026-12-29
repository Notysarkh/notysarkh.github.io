<script setup lang="ts">
import Mwa from './Mwa.vue'
import Icon from './Icon.vue'
import { computed, ref } from 'vue'
import { useRouter } from 'vue-router'
import { hasDigital } from '../lib/digital'
import { mediaInfo, type MediaKind } from '../lib/media'
import { streamMedia } from '../lib/streaming'
import { currentMedia, settings } from '../services/settings'
import { t } from '../i18n'

// Le tuto d'un univers, ouvert par le bouton « ? » du bandeau : ce que fait l'appli, en 4 étapes,
// puis ce qui marche sans clé et ce que chaque clé (gratuite sauf Anthropic) ajoute dans cet univers.
// Textes en français, traduits à l'affichage.

type KeyName = 'discogsToken' | 'tmdbKey' | 'rawgKey' | 'omdbKey' | 'googleBooksKey' | 'anthropicKey'
interface KeyInfo {
  key: KeyName
  name: string
  gives: string
}
const GUIDE: Record<MediaKind, { free: string; keys: KeyInfo[] }> = {
  cd: {
    free: 'Sans clé : MusicBrainz reconnaît la plupart des CD et vinyles, avec leur pochette.',
    keys: [
      {
        key: 'discogsToken',
        name: 'Discogs (gratuit)',
        gives:
          'Genres plus précis pour le classement, plus de disques reconnus, prix des disques, synchronisation de ta collection Discogs.',
      },
    ],
  },
  livre: {
    free: 'Sans clé : la BnF, Open Library et Google Books reconnaissent la plupart des livres et BD par leur ISBN.',
    keys: [{ key: 'googleBooksKey', name: 'Google Books (gratuit)', gives: 'Moins de refus quand Google Books est saturé.' }],
  },
  video: {
    free: 'Sans clé : la BnF et Wikidata reconnaissent une partie des DVD et Blu-ray.',
    keys: [
      { key: 'tmdbKey', name: 'TMDB (gratuit)', gives: 'Affiches, sagas, recherche par titre bien plus précise.' },
      { key: 'omdbKey', name: 'OMDb (gratuit)', gives: 'Notes IMDb, Metacritic et Rotten Tomatoes.' },
    ],
  },
  jeu: {
    free: 'Sans clé : Wikidata et Open Products Facts reconnaissent une partie des jeux par leur code-barres.',
    keys: [{ key: 'rawgKey', name: 'RAWG (gratuit)', gives: 'Jaquettes, recherche par titre plus précise, notes Metacritic.' }],
  },
  societe: {
    free: 'Sans clé : GameUPC reconnaît la plupart des boîtes par leur code-barres, Wikidata les jeux connus par leur titre. Les autres se saisissent à la main.',
    keys: [],
  },
}
const PHOTO: KeyInfo = {
  key: 'anthropicKey',
  name: 'Anthropic (payant, environ 1 centime pour 50 photos)',
  gives: 'Reconnaissance par photo : une pile, des tranches, un objet sans code-barres.',
}

const dialog = ref<HTMLDialogElement>()
const props = defineProps<{
  /** Univers expliqué (celui de la fiche ouverte) ; sinon, l'univers en cours. */
  universe?: MediaKind
}>()
const media = computed(() => mediaInfo(props.universe ?? currentMedia()))
const guide = computed(() => GUIDE[media.value.id])
const keys = computed(() => [...guide.value.keys, PHOTO])
const has = (k: KeyName) => settings[k].trim().length > 0

const router = useRouter()
function open() {
  dialog.value?.showModal()
}
function close() {
  dialog.value?.close()
}
function goKeys() {
  close()
  router.push({ path: '/reglages', query: { ouvrir: 'cles' } })
}
/** Synchroniser avec Discogs (récupérer / envoyer) : sans jeton, l'écran explique comment en ajouter un. */
function goSync() {
  close()
  router.push('/importer')
}
/** Un appui en dehors de la fenêtre (sur le fond grisé) la ferme. */
function onBackdrop(e: MouseEvent) {
  if (e.target === dialog.value) close()
}
defineExpose({ open })
</script>

<template>
  <dialog ref="dialog" class="help" :aria-label="t('Comment marche MediaMwa')" @click="onBackdrop">
    <!-- La mascotte regarde par-dessus le bord : elle ne prend pas de place au texte. -->
    <div class="peek"><Mwa :size="76" /></div>
    <div class="stack inner">
      <div class="row head">
        <h2 class="grow"><Icon :name="media.icon" /> {{ t('MediaMwa : {label}', { label: media.label }) }}</h2>
        <button type="button" class="btn btn-small close" :aria-label="t('Fermer')" @click="close"><Icon name="close" /></button>
      </div>

      <ol class="steps">
        <li>
          <Icon name="scan" />
          <span
            ><strong>{{ t('Scanner') }}</strong> {{ t('Vise le code-barres. Pas de code ? Cherche par titre, ou en photo.') }}</span
          >
        </li>
        <li>
          <Icon name="collection" />
          <span
            ><strong>{{ t('Collection') }}</strong>
            {{ t('Tes {many} en liste ou en pochettes, et les fiches incertaines à vérifier.', { many: media.many }) }}</span
          >
        </li>
        <li v-if="streamMedia(media.id)">
          <Icon name="play" />
          <span
            ><strong>{{ t('En ligne') }}</strong>
            {{ t('Sur une fiche, le bouton de gauche de la pochette l’ouvre dans tes services (Qobuz, Netflix, Kindle…).') }}</span
          >
        </li>
        <li v-if="hasDigital(media.id)">
          <Icon name="cloud" />
          <span
            ><strong>{{ t('En numérique') }}</strong>
            {{
              t('Kindle, Steam, tes fichiers : note-le sur la fiche, ou importe la liste (données Amazon, Calibre, Playnite, GOG Galaxy).')
            }}</span
          >
        </li>
        <li>
          <Icon name="box" />
          <span
            ><strong>{{ t('Rangement') }}</strong>
            {{ t('Décris tes meubles, calcule les places : l’appli dit où va chaque {one}, case par case.', { one: media.one }) }}</span
          >
        </li>
        <li>
          <Icon name="bag" />
          <span
            ><strong>{{ t('Brocante') }}</strong> {{ t('Un scan suffit pour savoir si tu l’as déjà, et combien il vaut.') }}</span
          >
        </li>
        <li>
          <Icon name="home" />
          <span
            ><strong>{{ t('Accueil') }}</strong>
            {{ t('Changer d’univers, et aussi Ce soir ?, envies, historique, statistiques, partage avec tes proches, réglages.') }}</span
          >
        </li>
      </ol>

      <h3><Icon name="key" /> {{ t('Les clés : facultatives, mais utiles') }}</h3>
      <p class="small">{{ t(guide.free) }}</p>
      <ul class="keys">
        <li v-for="k in keys" :key="k.key" class="small">
          <strong>{{ t(k.name) }}</strong>
          <span v-if="has(k.key)" class="badge badge-ok"><Icon name="check" /> {{ t('ajoutée') }}</span>
          <br />{{ t(k.gives) }}
          <button v-if="k.key === 'discogsToken'" type="button" class="btn btn-small btn-primary sync" @click="goSync">
            <Icon name="disc" /> {{ t('Synchroniser avec Discogs') }}
          </button>
        </li>
      </ul>
      <p class="small muted">
        {{ t('Une clé se crée en quelques minutes sur le site du service ; elle reste sur ton appareil.') }}
      </p>
      <div class="row">
        <button type="button" class="btn btn-primary grow" @click="goKeys"><Icon name="key" /> {{ t('Ajouter mes clés') }}</button>
        <button type="button" class="btn" @click="close">{{ t('Fermer') }}</button>
      </div>
    </div>
  </dialog>
</template>

<style scoped>
.help {
  width: min(92vw, 30rem);
  overflow: visible;
  padding: 0;
  border: 0;
  border-radius: var(--radius);
  background: var(--surface);
  color: var(--text);
  box-shadow: 0 20px 60px rgba(0, 0, 0, 0.35);
}
.inner {
  max-height: 78vh;
  overflow-y: auto;
  overscroll-behavior: contain;
  padding: 18px 18px 16px;
}
.peek {
  position: absolute;
  bottom: 100%;
  right: 24px;
  height: 46px;
  overflow: hidden;
  pointer-events: none;
}
/* Téléphone en largeur : l'aide prend presque toute la hauteur et défile. */
@media (orientation: landscape) and (max-height: 500px) {
  .help {
    width: min(92vw, 36rem);
  }
  .inner {
    max-height: 94vh;
  }
  .peek {
    display: none;
  }
}
.help::backdrop {
  background: rgba(10, 14, 24, 0.55);
}
.head {
  flex-wrap: nowrap;
  align-items: flex-start;
}
h2 {
  margin: 0;
  font-size: 1.2rem;
  display: flex;
  align-items: center;
  gap: 8px;
}
h3 {
  margin: 4px 0 0;
  font-size: 1rem;
  display: flex;
  align-items: center;
  gap: 6px;
}
.sync {
  margin-top: 6px;
}
/* « .row > .btn » le rétrécirait à la largeur de sa croix. */
.head > .close {
  min-width: 40px;
  padding: 0;
}
.steps,
.keys {
  margin: 0;
  padding: 0;
  list-style: none;
  display: flex;
  flex-direction: column;
  gap: 10px;
}
.steps li {
  font-size: 0.92rem;
  display: flex;
  gap: 10px;
  align-items: flex-start;
  line-height: 1.4;
}
.steps strong {
  display: block;
}
.steps li > :first-child {
  flex-shrink: 0;
  margin-top: 2px;
  color: var(--accent-text);
}
.keys li {
  background: var(--surface-2);
  border-radius: var(--radius-sm);
  padding: 8px 10px;
  line-height: 1.4;
}
.badge {
  margin-left: 6px;
}
</style>
