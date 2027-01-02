<script setup lang="ts">
import Icon from '../components/Icon.vue'
import { computed, nextTick, onBeforeUnmount, onMounted, ref, watch } from 'vue'
import { onBeforeRouteLeave, onBeforeRouteUpdate, useRouter } from 'vue-router'
import AddCode from '../components/AddCode.vue'
import CompleteOnline from '../components/CompleteOnline.vue'
import type { CodeSaved } from '../services/addBarcode'
import { canCompleteOnline, compareWith, type Applied } from '../services/completeItem'
import CdForm from '../components/CdForm.vue'
import EnjoyButton from '../components/EnjoyButton.vue'
import CoverImage from '../components/CoverImage.vue'
import HomeCover from '../components/item/HomeCover.vue'
import ItemAlike from '../components/item/ItemAlike.vue'
import ItemDigital from '../components/item/ItemDigital.vue'
import ItemFacts from '../components/item/ItemFacts.vue'
import ItemLinks from '../components/item/ItemLinks.vue'
import ItemLoan from '../components/item/ItemLoan.vue'
import ItemPlace from '../components/item/ItemPlace.vue'
import ItemSummary from '../components/item/ItemSummary.vue'
import ItemSynopsis from '../components/item/ItemSynopsis.vue'
import ItemEpisodes from '../components/item/ItemEpisodes.vue'
import ItemTitles from '../components/item/ItemTitles.vue'
import ItemTags from '../components/item/ItemTags.vue'
import SendSeen from '../components/item/SendSeen.vue'
import PhotoCapture from '../components/PhotoCapture.vue'
import StreamSheet from '../components/StreamSheet.vue'
import StatusBadge from '../components/StatusBadge.vue'
import PileSwitch from '../components/PileSwitch.vue'
import { enjoymentsOf } from '../services/history'
import { pileOf } from '../services/pile'
import { fmtMinutes } from '../services/tonight'
import { db } from '../db/database'
import type { Cd } from '../db/types'
import { confirmItem, deleteCd, restoreCd } from '../services/collection'
import { saveItem } from '../services/itemEdit'
import { offerUndo } from '../services/undo'
import { useHomeDetails } from '../composables/useHomeDetails'
import { useLiveQuery } from '../composables/useLiveQuery'
import { useThemes } from '../composables/useThemes'
import { hasDigital, digitalBadge, isDigitalOnly } from '../lib/digital'
import { boxTitles } from '../lib/boxTitles'
import { mediaOf } from '../lib/media'
import { platformLabel } from '../lib/platforms'
import { seriesText } from '../lib/seriesKind'
import { streamMedia } from '../lib/streaming'
import { shown, plural, t } from '../i18n'
import { seriesLink } from '../services/seriesPage'
import { leaveItemTo } from '../services/screenState'
import { saveSetting } from '../services/settings'
import { tooOldForCode } from '../services/missingInfo'

// Fiche d'un objet : lecture d'abord (« Où il est » en haut), formulaire derrière « Modifier ».

const props = defineProps<{ id: string }>()
const router = useRouter()

/** Copie indépendante d'une fiche (pour comparer avant/après modification). */
const clone = (cd: Cd): Cd => JSON.parse(JSON.stringify(cd))

const original = ref<Cd | null>(null)
const edited = ref<Cd | null>(null)
const loaded = ref(false)
const saved = ref(false)

async function load(id: string) {
  const cd = await db.cds.get(id)
  // Une autre fiche a été ouverte pendant la lecture : on ignore ce résultat périmé.
  if (id !== props.id) return
  original.value = cd ?? null
  edited.value = original.value ? clone(original.value) : null
  loaded.value = true
}
watch(() => props.id, load, { immediate: true })

// --- « Compléter en ligne » : relancer la recherche d'une fiche saisie à la main ou sans image ---
const completing = ref(false)
async function onCompleted({ more, undo }: Applied) {
  const id = props.id
  completing.value = false
  await load(id)
  offerUndo(t('Fiche complétée'), async () => {
    await undo()
    if (id === props.id) await load(id)
  })
  // Avis et durée arrivés en arrière-plan : on les montre, sauf pendant une modification.
  await more
  if (id === props.id && !editing.value) await load(id)
}

// --- « Ajouter le code-barres » : scanné ou tapé, il est écrit, puis on montre ce qu'il permet de compléter ---
const coding = ref(false)
const codeBox = ref<HTMLElement>()
async function openCode() {
  coding.value = true
  await nextTick()
  codeBox.value?.scrollIntoView({ behavior: 'smooth', block: 'start' })
}
const startWith = ref<CodeSaved>()
function openComplete(start?: CodeSaved) {
  coding.value = false
  startWith.value = start
  completing.value = true
}
/** Le code est écrit : la fiche affichée le reprend, et « Annuler » le retire. */
async function onCoded({ undo }: CodeSaved) {
  const id = props.id
  offerUndo(
    t('Code-barres ajouté'),
    async () => {
      await undo()
      if (id === props.id) await load(id)
    },
    5000,
  ) // court : le bandeau couvre « Compléter la fiche »
  await load(id)
}
async function onCodeSaved(saved: CodeSaved) {
  coding.value = false
  await onCoded(saved)
  const cd = original.value
  if (!cd) return
  if (saved.found && compareWith(cd, saved.found.draft, true).rows.length) openComplete(saved)
  else if (canCompleteOnline(cd)) openComplete()
}

// --- Emplacement dans les meubles (lu en direct : se met à jour après « C'est rangé ») ---
const live = useLiveQuery(
  () => db.cds.get(props.id),
  undefined as Cd | undefined,
  () => props.id,
)

// --- Ce que Jellyfin sait d'elle : texte, acteurs et affiche s'il en manque, et « Vu » à lui envoyer ---
const { home, reread: rereadHome } = useHomeDetails(
  () => live.value,
  () => live.value && JSON.stringify([live.value.id, live.value.title, live.value.series, live.value.volume, live.value.tmdbId]),
)
/** La dernière fois dont le jour est connu. */
const lastSeen = computed(() =>
  live.value
    ? enjoymentsOf(live.value)
        .filter((e) => e.kind === 'exact')
        .at(-1)?.at
    : undefined,
)

// --- Image de la fiche : ta propre photo remplace l'image trouvée automatiquement ---
const photoOpen = ref(false)
/** Enregistre tout de suite ta photo (ou la retire pour revenir à l'image trouvée). « Annuler » remet l'ancienne photo. */
async function setPhoto(photo: string | undefined) {
  const id = props.id
  const before = original.value?.coverPhoto
  await writePhoto(id, photo)
  photoOpen.value = false
  if (before) offerUndo(photo ? t('Photo remplacée') : t('Photo retirée'), () => writePhoto(id, before))
}
async function writePhoto(id: string, photo: string | undefined) {
  await db.cds.update(id, { coverPhoto: photo, updatedAt: Date.now() })
  if (id !== props.id) return
  for (const r of [original, edited]) if (r.value) r.value.coverPhoto = photo
}

/** « En numérique » s'enregistre tout de suite : une modification en cours en tient compte, sans être perdue. */
async function readDigital() {
  const id = props.id
  const cd = await db.cds.get(id)
  if (!cd || id !== props.id) return
  const { digital, noBox, condition, region } = clone(cd)
  for (const r of [original, edited]) if (r.value) Object.assign(r.value, { digital, noBox, condition, region })
}

const dirty = computed(() => JSON.stringify(original.value) !== JSON.stringify(edited.value))

const moved = ref(0)
const sortSpread = ref(0)

async function save() {
  if (!edited.value || !original.value) return
  const id = props.id
  const r = await saveItem(original.value, edited.value)
  sortSpread.value = r.sortSpread
  moved.value = r.moved
  // Relue dans la base : une recherche a pu la compléter pendant la modification.
  await load(id)
  saved.value = true
  setTimeout(() => (saved.value = false), 2500)
}
/** « C'est bon » : même effet et même « Annuler » que dans la liste « À vérifier ». */
async function markRight() {
  if (dirty.value) await save()
  const cd = original.value
  if (!cd) return
  const undo = await confirmItem(cd)
  await showStatus(cd.id)
  offerUndo(t('« {title} » vérifié', { title: cd.title }), async () => {
    await undo()
    await showStatus(cd.id)
  })
}
/** Reprend l'état « à vérifier » de la base, sans toucher à une modification en cours. */
async function showStatus(id: string) {
  const cd = await db.cds.get(id)
  if (!cd || id !== props.id) return
  for (const r of [original, edited])
    if (r.value) Object.assign(r.value, { status: cd.status, confidenceReasons: [...cd.confidenceReasons] })
}
/** Avant une vente : les modifications pas encore enregistrées partent avec l'objet. */
async function saveIfDirty() {
  if (dirty.value) await save()
}

// --- Lecture / modification ---
const editing = ref(false)
const loanBox = ref<InstanceType<typeof ItemLoan>>()
function startEdit() {
  completing.value = false
  coding.value = false
  editing.value = true
}
function cancelEdit() {
  if (original.value) edited.value = clone(original.value)
  editing.value = false
}
async function saveAndClose() {
  await save()
  editing.value = false
}
// Modification en cours : on ne perd pas la saisie sans le dire (autre écran, bouton Retour, fenêtre fermée).
const unsaved = () => editing.value && dirty.value
const mayLeave = () => !unsaved() || window.confirm(t('Quitter sans enregistrer tes modifications ?'))
onBeforeRouteLeave(mayLeave)
onBeforeRouteUpdate(mayLeave)
function beforeUnload(e: BeforeUnloadEvent) {
  if (unsaved()) e.preventDefault()
}
onMounted(() => window.addEventListener('beforeunload', beforeUnload))
onBeforeUnmount(() => window.removeEventListener('beforeunload', beforeUnload))
function openLoan() {
  loanBox.value?.open()
}
// Autre fiche ouverte : on revient en lecture.
watch(
  () => props.id,
  () => {
    editing.value = false
    completing.value = false
    coding.value = false
  },
)

/** Fiche sans code (même notée « Sans code-barres ») : le bouton pour l'ajouter. */
const canAddCode = computed(
  () => !!live.value && !live.value.barcode && !live.value.personalCompilation && !isDigitalOnly(live.value) && !tooOldForCode(live.value),
)

// --- « Écouter / Regarder / Lire » : l'objet dans mes services en ligne (un CD gravé n'y est pas) ---
const streamSheet = ref<InstanceType<typeof StreamSheet>>()
const streamKind = computed(() => (live.value && !live.value.personalCompilation ? streamMedia(mediaOf(live.value)) : undefined))
const STREAM_LABELS = { cd: 'Écouter en ligne', video: 'Regarder en ligne', livre: 'Lire en ligne' } as const
function openStream() {
  if (live.value) streamSheet.value?.open(live.value)
}

const { themeOf } = useThemes(() => (live.value ? mediaOf(live.value) : 'cd'))
/** La Collection s'ouvre sur l'univers de la fiche, même atteinte depuis un autre (Mes manques, recherche de l'accueil). */
function showUniverse() {
  if (live.value) void saveSetting('lastMedia', mediaOf(live.value))
}
/** La série de la fiche affichée (le formulaire la montre pendant une modification). */
const series = computed(() => (edited.value && !editing.value ? seriesText(edited.value) : undefined))
/** Coffret : le lien nomme la série entière, pas les saisons du coffret (listées dessous, « Dans le coffret »). */
const inBox = computed(() => !!edited.value && boxTitles(edited.value).length > 0)
/** Infos utiles en lecture (le formulaire complet reste derrière « Modifier »). */
const readInfo = computed(() => {
  const cd = live.value
  if (!cd) return []
  const rows: { label: string; value: string | undefined }[] = [
    { label: mediaOf(cd) === 'cd' ? t('Label') : t('Éditeur'), value: cd.label },
    // Jeux vidéo : la console remplace le thème.
    mediaOf(cd) === 'jeu' ? { label: t('Console'), value: platformLabel(cd.platform) } : { label: t('Thème'), value: themeOf(cd).name },
    { label: t('Genres'), value: [...cd.genres, ...cd.styles].join(', ') },
    { label: t('Code-barres'), value: cd.barcode },
    { label: t('Notes'), value: cd.notes },
  ]
  return rows.filter((r): r is { label: string; value: string } => !!r.value?.trim())
})

/** Supprime sans boîte de confirmation : « Annuler » reste proposé quelques secondes. */
async function remove() {
  const before = await db.cds.get(props.id)
  if (!before) return
  editing.value = false
  await deleteCd(props.id)
  offerUndo(t('« {title} » supprimé', { title: before.title }), async () => {
    await restoreCd(before)
  })
  await leaveItemTo(router, '/collection')
}

/** Largeur de la pochette : grande et carrée pour un disque, plus étroite pour ce qui est tout en hauteur. */
const coverWidth = computed(() => (edited.value && ['cd', 'societe'].includes(mediaOf(edited.value)) ? 208 : 156))
</script>

<template>
  <main class="page stack sheet">
    <!-- La couleur de la pochette, floutée, derrière l'en-tête. -->
    <div v-if="edited && (edited.coverPhoto || edited.coverUrls.length)" class="ambience" aria-hidden="true">
      <CoverImage :urls="edited.coverUrls" :photo="edited.coverPhoto" :size="200"><span></span></CoverImage>
    </div>
    <p v-if="loaded && !edited" class="notice notice-danger">{{ t('Cet élément n’existe plus dans ta collection.') }}</p>

    <template v-if="edited">
      <!-- En-tête : titre à côté de la photo ; le reste (statut de lecture, prix…) passe dessous, sur toute la largeur. -->
      <div class="head">
        <div class="stack cover-col">
          <HomeCover v-slot="{ photo, missing }" :key="edited.id" :item="home?.id">
            <CoverImage
              :urls="edited.coverUrls"
              :photo="edited.coverPhoto ?? photo"
              :label="edited.title"
              :size="coverWidth"
              :class="`shape-${mediaOf(edited)}`"
              @missing="missing"
            >
              <template #default="{ empty }">
                <!-- Pas d'image : l'appareil photo au milieu du cadre ; sinon, un petit bouton dans le coin. -->
                <button
                  v-if="!photoOpen"
                  type="button"
                  class="photo-btn"
                  :class="empty ? 'photo-empty' : 'photo-corner'"
                  :aria-label="edited.coverPhoto ? t('Changer ma photo') : t('Ajouter ma photo')"
                  :title="edited.coverPhoto ? t('Changer ma photo') : t('Ajouter ma photo')"
                  @click="photoOpen = true"
                >
                  <Icon name="camera" />
                </button>
                <button
                  v-if="streamKind && !photoOpen && !editing"
                  type="button"
                  class="photo-btn photo-corner stream-btn"
                  :aria-label="t(STREAM_LABELS[streamKind])"
                  :title="t(STREAM_LABELS[streamKind])"
                  @click="openStream"
                >
                  <Icon :name="streamKind === 'livre' ? 'book' : 'play'" />
                </button>
              </template>
            </CoverImage>
          </HomeCover>
          <button v-if="edited.coverPhoto && !photoOpen && edited.coverUrls.length" class="linkish small" @click="setPhoto(undefined)">
            {{ t('Remettre l’image trouvée') }}
          </button>
        </div>
        <div class="head-title">
          <h1>{{ edited.title }}</h1>
          <p class="muted">
            {{ shown(edited.artist) }}<template v-if="edited.year"> · {{ edited.year }}</template
            ><template v-if="live?.durationMin"> · {{ fmtMinutes(live.durationMin) }}</template>
          </p>
          <!-- Sa série ou sa saga : un appui ouvre sa page, avec ce qui manque. -->
          <RouterLink v-if="series" :to="seriesLink(edited)" class="series-link">
            {{ series.name }}<template v-if="series.number && !inBox"> · {{ series.number }}</template>
          </RouterLink>
          <StatusBadge :status="edited.status" />
          <span v-if="live?.digital" class="badge badge-info digital-badge"><Icon name="cloud" /> {{ digitalBadge(live) }}</span>
        </div>
        <!-- En modification, le formulaire suit le titre : ce qui se règle en lecture (pile, note, place) attend. -->
        <!-- Où j'en suis (À lire / À voir…) : juste sous la photo, sur toute la largeur pour ne pas serrer le titre. -->
        <div v-if="live && !editing" class="head-pile">
          <PileSwitch :cd="live" />
          <SendSeen :id="live.id" :home="home" :seen="pileOf(live) === 'fini'" :at="lastSeen" @changed="rereadHome" />
        </div>
        <!-- Lecture d'abord : le formulaire ne s'ouvre qu'avec « Modifier ». -->
        <div v-if="!editing" class="row read-actions head-more">
          <EnjoyButton v-if="live" :cd="live" part="mark" class="grow" />
          <button class="btn act" :aria-label="t('Modifier')" :title="t('Modifier')" @click="startEdit"><Icon name="pencil" /></button>
          <button
            v-if="!live || !isDigitalOnly(live)"
            class="btn act"
            :aria-label="live?.loan ? t('Prêt') : t('Prêter')"
            :title="live?.loan ? t('Prêt') : t('Prêter')"
            @click="openLoan"
          >
            <Icon name="lend" />
          </button>
          <button class="btn act del" :aria-label="t('Supprimer')" :title="t('Supprimer')" @click="remove"><Icon name="trash" /></button>
        </div>
        <ItemFacts v-if="live && !editing" :live="live" :shown-cd="edited" class="head-more" />
      </div>

      <section v-if="photoOpen" class="card stack">
        <h2>{{ t('Ma photo pour cette fiche') }}</h2>
        <PhotoCapture :has-photo="!!edited.coverPhoto" :max-size="480" @photo="setPhoto" />
        <button class="btn btn-small" @click="photoOpen = false">{{ t('Annuler') }}</button>
      </section>

      <StreamSheet ref="streamSheet" />

      <!-- Coffret : chaque film ou saison s'ouvre. Saison seule : ses épisodes. -->
      <ItemTitles v-if="live && !editing" :cd="live" @play="(item) => streamSheet?.open(item)" />
      <ItemEpisodes v-if="live && !editing" :cd="live" @play="(n) => streamSheet?.open(live!, n)" />

      <ItemPlace v-if="live && !editing" :key="live.id" :cd="live" />

      <CompleteOnline
        v-if="live && completing"
        :key="live.id"
        :cd="live"
        :start="startWith"
        @close="completing = false"
        @done="onCompleted"
        @coded="onCoded"
      />
      <section v-else-if="live && coding" ref="codeBox" class="card stack code-box">
        <div class="row code-top">
          <h2 class="grow">{{ t('Ajouter le code-barres') }}</h2>
          <button type="button" class="btn btn-small" :aria-label="t('Fermer')" @click="coding = false"><Icon name="close" /></button>
        </div>
        <AddCode :key="live.id" :cd="live" autostart @saved="onCodeSaved" />
      </section>
      <div v-else-if="live && !editing && (canAddCode || canCompleteOnline(live))" class="row complete">
        <button v-if="canAddCode" class="btn grow" @click="openCode"><Icon name="barcode" /> {{ t('Ajouter le code-barres') }}</button>
        <button v-if="canCompleteOnline(live)" class="btn grow" @click="openComplete()">
          <Icon name="search" /> {{ t('Compléter en ligne') }}
        </button>
      </div>

      <ItemSynopsis v-if="live && !editing && mediaOf(live) === 'video'" :cd="live" :from-home="home?.synopsis" />
      <ItemSummary v-if="live && !editing && mediaOf(live) === 'livre'" :cd="live" :from-home="home?.synopsis" />

      <dl v-if="!editing && (readInfo.length || live?.actors?.length || home?.actors.length)" class="card read-info">
        <template v-if="live?.actors?.length">
          <dt>{{ t('Acteurs') }}</dt>
          <dd>
            <template v-for="(a, i) in live.actors" :key="a"
              ><template v-if="i">, </template
              ><RouterLink :to="{ path: '/collection', query: { q: a } }" @click="showUniverse">{{ a }}</RouterLink></template
            >
          </dd>
        </template>
        <template v-else-if="home?.actors.length">
          <dt>{{ t('Acteurs') }}</dt>
          <dd>
            {{ home.actors.join(', ') }} <span class="small muted from-home">{{ t('Infos : {source}', { source: 'Jellyfin' }) }}</span>
          </dd>
        </template>
        <template v-for="r in readInfo" :key="r.label">
          <dt>{{ r.label }}</dt>
          <dd>{{ r.value }}</dd>
        </template>
      </dl>

      <div v-if="edited.status === 'a_verifier'" class="notice notice-warn stack">
        <span>{{ t('À vérifier : {reasons}', { reasons: edited.confidenceReasons.map((r) => t(r)).join(' · ') }) }}</span>
        <div class="row">
          <button class="btn btn-small" @click="markRight">{{ t('✓ C’est bon') }}</button>
          <RouterLink class="btn btn-small" :to="{ name: 'ajouter', query: { cd: id, code: edited.barcode } }">
            <Icon name="search" />
            {{
              mediaOf(edited) === 'livre'
                ? t('Rechercher le bon livre')
                : mediaOf(edited) === 'video'
                  ? t('Rechercher le bon film')
                  : t('Rechercher le bon album')
            }}
          </RouterLink>
        </div>
      </div>

      <CdForm v-if="editing" v-model="edited" />

      <ItemLinks :cd="edited" />

      <p v-if="saved" class="notice notice-ok" role="status">{{ t('Modifications enregistrées.') }}</p>
      <p v-if="sortSpread" class="notice notice-ok" role="status">
        {{
          mediaOf(edited) === 'livre'
            ? t('Nom de tri appliqué aussi aux {n} autre(s) livre(s) de cet auteur ou de cette série.', { n: sortSpread })
            : t('Nom de tri appliqué aussi aux {n} autre(s) CD de cet artiste.', { n: sortSpread })
        }}
      </p>
      <p v-if="moved" class="notice notice-warn" role="status">
        {{
          plural(
            moved,
            'Changement de thème : {n} objet à déplacer, maintenant « à ranger ». Sa fiche « Où le ranger » donne la nouvelle place.',
            'Changement de thème : {n} objets à déplacer, maintenant « à ranger ». Leur fiche « Où le ranger » donne la nouvelle place.',
          )
        }}
      </p>

      <ItemDigital v-if="live && hasDigital(mediaOf(live))" :key="`digital-${live.id}`" :cd="live" @changed="readDigital" />
      <ItemTags v-if="live" :key="`tags-${live.id}`" :cd="live" />
      <ItemLoan v-if="live" ref="loanBox" :key="`loan-${live.id}`" :cd="live" :before-sell="saveIfDirty" />

      <ItemAlike v-if="live && !editing" :cd="live" />

      <div v-if="editing" class="row edit-bar">
        <button class="btn" @click="cancelEdit">{{ t('Annuler') }}</button>
        <span class="grow"></span>
        <button class="btn btn-primary" :disabled="!dirty" @click="saveAndClose">{{ t('Enregistrer') }}</button>
      </div>
    </template>
  </main>
</template>

<style scoped>
.sheet {
  position: relative;
  /* La couleur floutée reste derrière la fiche, mais devant le fond de l'appli. */
  isolation: isolate;
}
.ambience {
  position: absolute;
  z-index: -1;
  top: -60px;
  left: 50%;
  width: 100vw;
  height: 400px;
  transform: translateX(-50%);
  overflow: hidden;
  /* Assez pâle pour que le texte posé dessus reste lisible, même avec une pochette très sombre ou très claire. */
  opacity: 0.42;
  mask-image: linear-gradient(transparent, #000 18%, #000 45%, transparent);
  pointer-events: none;
}
.ambience .cover {
  width: 130% !important;
  height: 130% !important;
  margin: -15%;
  background: none;
  filter: blur(38px) saturate(1.3);
}
.read-actions {
  flex-wrap: nowrap;
  margin: 6px 0;
}
.act {
  flex: none;
  width: 48px;
  min-height: 48px;
  padding: 0;
  background: var(--surface);
  font-size: 1.15rem;
}
.act.del {
  color: var(--danger);
}
.read-info {
  display: grid;
  grid-template-columns: auto 1fr;
  gap: 0;
  margin: 0;
  padding: 2px 14px;
}
.read-info dt {
  color: var(--muted);
}
.read-info dt,
.read-info dd {
  padding: 11px 0;
  border-top: 1px solid var(--line);
}
.read-info dt:first-of-type,
.read-info dd:first-of-type {
  border-top: 0;
}
.read-info dd {
  margin: 0;
  padding-left: 14px;
  font-weight: 600;
  text-align: right;
  overflow-wrap: anywhere;
}
.from-home {
  display: block;
  font-weight: 400;
}
.read-info dd a {
  color: inherit;
  text-underline-offset: 3px;
}
.code-box {
  scroll-margin-top: 64px;
}
.code-top {
  flex-wrap: nowrap;
  align-items: center;
}
.code-top h2 {
  margin: 0;
}
.edit-bar {
  position: sticky;
  bottom: calc(var(--nav-height) + env(safe-area-inset-bottom) + 8px);
  z-index: 5;
  margin: 0 -8px;
  padding: 8px;
  border-radius: 18px;
  background: var(--bg);
  box-shadow: var(--shadow-strong);
}
.cover-col {
  gap: 6px;
  align-items: center;
  flex: none;
}
.photo-btn {
  position: absolute;
  display: inline-flex;
  align-items: center;
  justify-content: center;
  border: 0;
  cursor: pointer;
  font: inherit;
}
/* En face de l'appareil photo. */
.photo-corner.stream-btn {
  right: auto;
  left: 6px;
}
/* Cadre vide : tout le cadre est cliquable, l'appareil photo au milieu. */
.photo-empty {
  inset: 0;
  background: none;
  color: var(--muted);
  font-size: 2rem;
}
.photo-corner {
  right: 6px;
  bottom: 6px;
  width: 36px;
  height: 36px;
  border-radius: 999px;
  background: var(--raised);
  color: var(--text);
  box-shadow: 0 2px 8px rgba(0, 0, 0, 0.25);
}
.head-pile {
  display: grid;
  gap: 8px;
  justify-items: center;
  justify-self: center;
}
.head-pile :deep(.pile-switch) {
  margin: 0;
}
.linkish {
  background: none;
  border: 0;
  padding: 0;
  color: var(--primary);
  text-decoration: underline;
  cursor: pointer;
}
/* Téléphone : la pochette au centre, en grand, puis le titre et les gestes. */
.head {
  display: grid;
  grid-template-columns: minmax(0, 1fr);
  gap: 8px;
}
.cover-col {
  justify-self: center;
  margin-bottom: 8px;
}
.cover-col :deep(.cover) {
  height: auto !important;
  aspect-ratio: 1;
  border-radius: 13px;
  box-shadow: 0 14px 34px rgba(0, 0, 0, 0.28);
}
.cover-col :deep(.cover.shape-livre),
.cover-col :deep(.cover.shape-video) {
  aspect-ratio: 1 / 1.42;
}
.cover-col :deep(.cover.shape-jeu) {
  aspect-ratio: 1 / 1.35;
}
/* Une image s'affiche entière, à sa vraie forme : les formes ci-dessus ne servent qu'au cadre vide. */
.cover-col :deep(.cover.cover:has(img)) {
  aspect-ratio: auto;
  min-height: 120px;
  max-height: 380px;
}
.cover-col :deep(.cover img) {
  height: auto;
  max-height: 380px;
}
.head-title {
  min-width: 0;
  text-align: center;
}
h1 {
  margin: 0;
}
/* Assez haut pour le pouce, sans écarter les lignes. */
.series-link {
  display: inline-block;
  padding: 8px 6px;
  margin: -8px 0 0;
  color: inherit;
  font-weight: 600;
  text-underline-offset: 3px;
  overflow-wrap: anywhere;
}
.head p {
  margin: 4px 0 8px;
}
.head-title .muted {
  color: color-mix(in srgb, var(--text) 82%, transparent);
}
/* Téléphone pliable fermé : les quatre gestes tiennent sur la ligne. */
@media (max-width: 380px) {
  .read-actions {
    gap: 5px;
  }
  .act {
    width: 42px;
  }
}
/* Tablette et PC : la pochette en grand, entière (un livre est plus haut que large), et les infos à côté.
   Un téléphone, même déplié, n'a pas à la fois cette largeur et cette hauteur. */
@media (min-width: 740px) and (min-height: 700px) {
  .head {
    grid-template-columns: auto minmax(0, 1fr);
    grid-template-rows: auto auto auto 1fr;
    gap: 8px 28px;
    align-items: start;
  }
  .head-title {
    text-align: left;
  }
  .head-pile {
    justify-items: start;
    justify-self: start;
  }
  .cover-col {
    grid-row: 1 / -1;
  }
  .cover-col :deep(.cover) {
    width: 240px !important;
  }
  .head-pile,
  .head-more {
    grid-column: 2;
  }
}
</style>
