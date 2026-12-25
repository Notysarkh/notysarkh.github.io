<script setup lang="ts">
import Icon from '../components/Icon.vue'
import { computed, onBeforeUnmount, onMounted, ref, watch } from 'vue'
import { onBeforeRouteLeave, onBeforeRouteUpdate, useRouter } from 'vue-router'
import CompleteOnline from '../components/CompleteOnline.vue'
import { canCompleteOnline, type Applied } from '../services/completeItem'
import CdForm from '../components/CdForm.vue'
import CoverImage from '../components/CoverImage.vue'
import ItemFacts from '../components/item/ItemFacts.vue'
import ItemLinks from '../components/item/ItemLinks.vue'
import ItemLoan from '../components/item/ItemLoan.vue'
import ItemPlace from '../components/item/ItemPlace.vue'
import ItemTags from '../components/item/ItemTags.vue'
import PhotoCapture from '../components/PhotoCapture.vue'
import StatusBadge from '../components/StatusBadge.vue'
import PileSwitch from '../components/PileSwitch.vue'
import { fmtMinutes } from '../services/tonight'
import { db } from '../db/database'
import type { Cd, CdStatus } from '../db/types'
import { deleteCd, restoreCd } from '../services/collection'
import { saveItem } from '../services/itemEdit'
import { offerUndo } from '../services/undo'
import { useLiveQuery } from '../composables/useLiveQuery'
import { mediaOf } from '../lib/media'
import { shown, plural, t } from '../i18n'
import { leaveItemTo } from '../services/screenState'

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

// --- Emplacement dans les meubles (lu en direct : se met à jour après « C'est rangé ») ---
const live = useLiveQuery(
  () => db.cds.get(props.id),
  undefined as Cd | undefined,
  () => props.id,
)

// --- Image de la fiche : ta propre photo remplace l'image trouvée automatiquement ---
const photoOpen = ref(false)
/** Enregistre tout de suite ta photo (ou la retire pour revenir à l'image trouvée). */
async function setPhoto(photo: string | undefined) {
  await db.cds.update(props.id, { coverPhoto: photo, updatedAt: Date.now() })
  for (const r of [original, edited]) if (r.value) r.value.coverPhoto = photo
  photoOpen.value = false
}

const dirty = computed(() => JSON.stringify(original.value) !== JSON.stringify(edited.value))

const moved = ref(0)
const sortSpread = ref(0)

async function save(status?: CdStatus) {
  if (!edited.value || !original.value) return
  if (status) edited.value.status = status
  const r = await saveItem(original.value, edited.value)
  sortSpread.value = r.sortSpread
  moved.value = r.moved
  original.value = clone(edited.value)
  saved.value = true
  setTimeout(() => (saved.value = false), 2500)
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
  },
)

/** Infos utiles en lecture (le formulaire complet reste derrière « Modifier »). */
const readInfo = computed(() => {
  const cd = live.value
  if (!cd) return []
  const rows: { label: string; value: string | undefined }[] = [
    { label: mediaOf(cd) === 'cd' ? t('Label') : t('Éditeur'), value: cd.label },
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
</script>

<template>
  <main class="page stack">
    <p v-if="loaded && !edited" class="notice notice-danger">{{ t('Cet élément n’existe plus dans ta collection.') }}</p>

    <template v-if="edited">
      <!-- En-tête : titre à côté de la photo ; le reste (statut de lecture, prix…) passe dessous, sur toute la largeur. -->
      <div class="head">
        <div class="stack cover-col">
          <CoverImage :urls="edited.coverUrls" :photo="edited.coverPhoto" :label="edited.title" :size="120">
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
            </template>
          </CoverImage>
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
          <StatusBadge :status="edited.status" />
        </div>
        <!-- Où j'en suis (À lire / À voir…) : juste sous la photo, sur toute la largeur pour ne pas serrer le titre. -->
        <PileSwitch v-if="live" :cd="live" class="head-pile" />
        <ItemFacts v-if="live" :live="live" :shown-cd="edited" class="head-more" />
      </div>

      <section v-if="photoOpen" class="card stack">
        <h2>{{ t('Ma photo pour cette fiche') }}</h2>
        <PhotoCapture :has-photo="!!edited.coverPhoto" :max-size="480" @photo="setPhoto" />
        <button class="btn btn-small" @click="photoOpen = false">{{ t('Annuler') }}</button>
      </section>

      <ItemPlace v-if="live" :key="live.id" :cd="live" />

      <!-- Lecture d'abord : le formulaire ne s'ouvre qu'avec « Modifier ». -->
      <div v-if="!editing" class="row read-actions">
        <button class="btn grow" @click="startEdit"><Icon name="pencil" /> {{ t('Modifier') }}</button>
        <button class="btn grow" @click="openLoan"><Icon name="lend" /> {{ live?.loan ? t('Prêt') : t('Prêter') }}</button>
        <button class="btn btn-danger" :aria-label="t('Supprimer')" :title="t('Supprimer')" @click="remove"><Icon name="trash" /></button>
      </div>

      <CompleteOnline v-if="live && completing" :key="live.id" :cd="live" @close="completing = false" @done="onCompleted" />
      <button v-else-if="live && !editing && canCompleteOnline(live)" class="btn" @click="completing = true">
        <Icon name="search" /> {{ t('Compléter en ligne') }}
      </button>

      <dl v-if="!editing && readInfo.length" class="card read-info">
        <template v-for="r in readInfo" :key="r.label">
          <dt>{{ r.label }}</dt>
          <dd>{{ r.value }}</dd>
        </template>
      </dl>

      <div v-if="edited.status === 'a_verifier'" class="notice notice-warn stack">
        <span>{{ t('À vérifier : {reasons}', { reasons: edited.confidenceReasons.map((r) => t(r)).join(' · ') }) }}</span>
        <div class="row">
          <button class="btn btn-small" @click="save('identifie')">{{ t('✓ C’est bon') }}</button>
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

      <ItemTags v-if="live" :key="`tags-${live.id}`" :cd="live" />
      <ItemLoan v-if="live" ref="loanBox" :key="`loan-${live.id}`" :cd="live" :before-sell="saveIfDirty" />

      <div v-if="editing" class="row edit-bar">
        <button class="btn" @click="cancelEdit">{{ t('Annuler') }}</button>
        <span class="grow"></span>
        <button class="btn btn-primary" :disabled="!dirty" @click="saveAndClose">{{ t('Enregistrer') }}</button>
      </div>
    </template>
  </main>
</template>

<style scoped>
.read-actions {
  flex-wrap: nowrap;
}
.read-info {
  display: grid;
  grid-template-columns: auto 1fr;
  gap: 6px 14px;
  margin: 0;
}
.read-info dt {
  color: var(--muted);
}
.read-info dd {
  margin: 0;
  text-align: right;
  overflow-wrap: anywhere;
}
.edit-bar {
  position: sticky;
  bottom: calc(var(--nav-height) + env(safe-area-inset-bottom) + 8px);
  z-index: 5;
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
  background: var(--surface);
  color: var(--text);
  box-shadow: var(--shadow);
}
.head-pile {
  grid-column: 1 / -1;
  justify-self: start;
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
.head {
  display: grid;
  grid-template-columns: auto minmax(0, 1fr);
  gap: 8px 16px;
  align-items: start;
}
.head-title {
  min-width: 0;
}
.head-more {
  grid-column: 1 / -1;
}
h1 {
  margin: 0;
}
.head p {
  margin: 4px 0 8px;
}
/* Tablette et PC : la pochette en grand, entière (un livre est plus haut que large), et les infos à côté.
   Un téléphone, même déplié, n'a pas à la fois cette largeur et cette hauteur. */
@media (min-width: 740px) and (min-height: 700px) {
  .head {
    grid-template-rows: auto auto 1fr;
    gap: 8px 24px;
  }
  .cover-col {
    grid-row: 1 / -1;
  }
  .cover-col :deep(.cover) {
    width: 220px !important;
    height: auto !important;
    min-height: 160px;
    max-height: 340px;
  }
  .cover-col :deep(.cover img) {
    height: auto;
    max-height: 340px;
  }
  .head-pile,
  .head-more {
    grid-column: 2;
  }
}
</style>
