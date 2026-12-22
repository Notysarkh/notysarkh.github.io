<script setup lang="ts">
import { BOARD_CONDITION_LABELS, boardInfoText, boardSearchLink } from '../lib/boardGames'
import Icon from '../components/Icon.vue'
import { computed, onBeforeUnmount, onMounted, ref, watch } from 'vue'
import { onBeforeRouteLeave, onBeforeRouteUpdate, useRouter } from 'vue-router'
import CompleteOnline from '../components/CompleteOnline.vue'
import { canCompleteOnline, type Applied } from '../services/completeItem'
import { searchTermsChanged } from '../services/missingSearch'
import CdForm from '../components/CdForm.vue'
import CoverImage from '../components/CoverImage.vue'
import PhotoCapture from '../components/PhotoCapture.vue'
import StatusBadge from '../components/StatusBadge.vue'
import ScoreChips from '../components/ScoreChips.vue'
import EnjoyButton from '../components/EnjoyButton.vue'
import PileSwitch from '../components/PileSwitch.vue'
import { fmtMinutes } from '../services/tonight'
import { estimatedValue, money } from '../services/prices'
import { db } from '../db/database'
import type { Cd, CdStatus } from '../db/types'
import { addTags, deleteCd, ownersOf, restoreCd, setOwner, shelvedDate, updateCd } from '../services/collection'
import { offerUndo } from '../services/undo'
import { closeGaps } from '../services/shelfGaps'
import WhereToShelve from '../components/WhereToShelve.vue'
import { useLiveQuery } from '../composables/useLiveQuery'
import { computePlan } from '../services/classification'
import { inFreeShelving, locationLabel, releasePlacement } from '../services/layout'
import LocationMap from '../components/LocationMap.vue'
import { layoutAppliedAtFor } from '../services/settings'
import { artistKey, groupKeyOf } from '../classification/engine'
import { mediaOf } from '../lib/media'
import { lang, shown, fmtDate, plural, t } from '../i18n'
import { currencySymbol } from '../lib/region'
import { toNumber } from '../lib/formInput'
import { gameCopyText } from '../lib/gameInfo'
import { lendItem, returnItem, sellItem } from '../services/sales'
import { settings } from '../services/settings'
import { cleanTag, tagChoices, tagCounts, tagKey, withoutTag } from '../lib/tags'
import { starterTags } from '../services/tags'
import { leaveItemTo } from '../services/screenState'

// Fiche d'un objet : lecture d'abord (« Où il est » en haut), formulaire derrière « Modifier ».

/** Jeu de société : « 2 à 4 joueurs · dès 10 ans · Complet · Extension de Catan ». */
function boardDetails(cd: Cd): string {
  return [
    // (la durée est déjà sous le titre)
    boardInfoText({ ...cd, durationMin: undefined }),
    cd.boardCondition && BOARD_CONDITION_LABELS[cd.boardCondition],
    cd.isExpansion && (cd.series ? t('Extension de {name}', { name: cd.series }) : t('Extension')),
  ]
    .filter(Boolean)
    .join(' · ')
}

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

/** « Acheté 2,00 € · Brocante · le 05/12/2026 ». */
const purchaseText = (p: NonNullable<Cd['purchase']>) =>
  [
    p.price != null ? t('Acheté {price}', { price: money(p.price) }) : t('Acheté'),
    p.place && shown(p.place),
    p.date && t('le {date}', { date: fmtDate(p.date) }),
  ]
    .filter(Boolean)
    .join(' · ')

/** Valeur retenue (la mienne, sinon l'estimation Discogs), lue en direct. */
const estimate = computed(() => (live.value ? estimatedValue(live.value) : undefined))

const dirty = computed(() => JSON.stringify(original.value) !== JSON.stringify(edited.value))

/** Le meuble « sur place » où est posé l'objet. */
const freeFurnitureOf = (cd: Cd) => settings.furniture.find((f) => f.id === cd.location?.furnitureId)
const moved = ref(0)
const sortSpread = ref(0)

async function save(status?: CdStatus) {
  if (!edited.value || !original.value) return
  if (status) edited.value.status = status
  const before = original.value
  // L'emplacement, le statut « rangé » et le thème appliqué sont gérés par le rangement, le prêt et les dates
  // « vu / lu » par leurs boutons, les étiquettes par leur pavé, la durée par « Compléter mes fiches » : on ne les réécrit pas depuis le formulaire
  // (ils ont pu changer pendant que la fiche était ouverte).
  const {
    location: _location,
    shelvedAt: _shelvedAt,
    themeId: _themeId,
    shelfOrder: _shelfOrder,
    loan: _loan,
    owner: _owner,
    tags: _tags,
    enjoyedAt: _enjoyedAt,
    enjoyedPast: _enjoyedPast,
    pileStatus: _pileStatus,
    durationMin: _durationMin,
    durationCheckedAt: _durationCheckedAt,
    infoSearched: _infoSearched,
    ...fields
  } = edited.value
  await updateCd(props.id, fields)
  if (searchTermsChanged(before, edited.value)) await db.cds.update(props.id, { infoSearched: undefined })
  // Champs vidés ou cases décochées (« Sans code-barres », « Sans boîte »…) : on les efface vraiment
  // (une valeur vide n'est pas transmise par updateCd).
  const MANAGED = [
    'location',
    'shelvedAt',
    'themeId',
    'shelfOrder',
    'loan',
    'owner',
    'tags',
    'enjoyedAt',
    'enjoyedPast',
    'pileStatus',
    'durationMin',
    'durationCheckedAt',
    'infoSearched',
  ]
  const cleared = Object.keys(before).filter(
    (k) => !MANAGED.includes(k) && before[k as keyof Cd] !== undefined && fields[k as keyof typeof fields] === undefined,
  )
  // Passé « sans boîte » : il quitte sa place dans les meubles (rangé à part désormais).
  const place = live.value?.location
  const leaves = edited.value.noBox && !before.noBox && !!place
  if (cleared.length || leaves) {
    await db.cds.update(props.id, {
      ...Object.fromEntries(cleared.map((k) => [k, undefined])),
      ...(leaves ? { location: undefined, shelvedAt: undefined } : {}),
    })
    if (leaves) await closeGaps([JSON.parse(JSON.stringify(place))])
  }
  // Nom de tri corrigé : on l'applique à tous les CD de l'artiste (sinon il serait coupé en deux groupes).
  sortSpread.value = 0
  const newSort = (edited.value.artistSort ?? '').trim()
  if (
    newSort &&
    newSort !== before.artistSort &&
    !before.isCompilation &&
    !before.personalCompilation &&
    !edited.value.personalCompilation
  ) {
    // Livres : le nom de tri est celui de l'AUTEUR → on l'étend aux livres du même auteur,
    // pas à toute la série (une série peut changer d'auteurs : Franquin, puis Tome & Janry…).
    const book = mediaOf(before) === 'livre'
    const keyOf = (c: Cd) => (book ? artistKey(c.artistSort?.trim() || c.artist) : groupKeyOf(c))
    const key = keyOf(before)
    const others = await db.cds.filter((c) => c.id !== props.id && mediaOf(c) === mediaOf(before) && keyOf(c) === key).toArray()
    const now = Date.now()
    await db.cds.bulkUpdate(others.map((c) => ({ key: c.id, changes: { artistSort: newSort, updatedAt: now } })))
    sortSpread.value = others.length
  }
  const themeChoiceChanged =
    before.themeOverride !== edited.value.themeOverride ||
    !!before.personalCompilation !== !!edited.value.personalCompilation ||
    before.platform !== edited.value.platform
  moved.value = 0
  if (themeChoiceChanged && layoutAppliedAtFor(mediaOf(before))) {
    // L'objet change-t-il vraiment de thème par rapport au rangement appliqué ?
    const plan = await computePlan(mediaOf(before))
    const newTheme = plan.placement.get(props.id)?.themeId
    if (newTheme && newTheme !== before.themeId) {
      moved.value = await releasePlacement(edited.value, !edited.value.personalCompilation && !before.personalCompilation)
    }
  }
  original.value = clone(edited.value)
  saved.value = true
  setTimeout(() => (saved.value = false), 2500)
}

// --- Prêt et vente ---
const lendTo = ref('')
// Foyer : à qui appartient l'objet (facultatif). Les prénoms déjà utilisés sont proposés.
const owners = useLiveQuery(async () => ownersOf(await db.cds.toArray()), [] as string[])
const ownerDraft = ref<string | null>(null)
const ownerValue = computed({
  get: () => ownerDraft.value ?? live.value?.owner ?? '',
  set: (v: string) => (ownerDraft.value = v),
})
async function saveOwner() {
  if (ownerDraft.value === null) return
  await setOwner(props.id, ownerDraft.value)
  ownerDraft.value = null
}
// --- Étiquettes (2.2, option B) : enregistrées tout de suite, sans passer par « Modifier ». ---
const allTags = useLiveQuery(async () => tagCounts(await db.cds.toArray()).map((x) => x.name), [] as string[])
const tagDraft = ref('')
/** Suggestions : mes étiquettes déjà utilisées, puis quelques idées de départ, sauf celles déjà sur la fiche. */
const tagSuggestions = computed(() => {
  const mine = new Set((live.value?.tags ?? []).map(tagKey))
  return tagChoices(allTags.value, starterTags()).filter((x) => !mine.has(tagKey(x)))
})
async function addTag(raw: string) {
  tagDraft.value = ''
  if (cleanTag(raw)) await addTags(props.id, [raw])
}
async function removeTag(tag: string) {
  if (!live.value) return
  const tags = withoutTag(live.value.tags, tag)
  if (tags) await updateCd(props.id, { tags })
  else {
    await db.cds
      .where('id')
      .equals(props.id)
      .modify((cd) => {
        delete cd.tags
        cd.updatedAt = Date.now()
      })
  }
}
/** Une virgule tapée valide l'étiquette en cours (comme Entrée). */
function onTagInput() {
  if (!tagDraft.value.includes(',')) return
  const parts = tagDraft.value.split(',')
  tagDraft.value = parts.pop() ?? ''
  void addTags(props.id, parts)
}
async function lend() {
  if (!lendTo.value.trim()) return
  await lendItem(props.id, lendTo.value)
  lendTo.value = ''
}
const selling = ref(false)
const sellPrice = ref('')
const sellTo = ref('')
const sellError = ref('')
async function sell() {
  const price = sellPrice.value.trim() ? toNumber(sellPrice.value) : undefined
  if (sellPrice.value.trim() && (price == null || price < 0)) {
    sellError.value = t('Prix incompréhensible : tape un nombre (ex. 2 ou 2,50).')
    return
  }
  // Modifications pas encore enregistrées : on les garde avant que l'objet quitte la collection.
  if (dirty.value) await save()
  await sellItem(props.id, { price, to: sellTo.value })
  await router.push({ name: 'ventes', query: { vendu: props.id } })
}
// Autre fiche ouverte : on repart d'un formulaire de prêt et de vente vide.
watch(
  () => props.id,
  () => {
    lendTo.value = ''
    selling.value = false
    sellPrice.value = ''
    sellTo.value = ''
    sellError.value = ''
  },
)

// --- Lecture / modification ---
const editing = ref(false)
const whereOpen = ref(false)
const loanOpen = ref(false)
const loanBox = ref<HTMLDetailsElement>()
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
/** Liens vers les sites sources : la ligne n'existe que si elle a quelque chose (sinon, un trou dans la fiche). */
const hasLinks = computed(() => {
  const e = edited.value
  if (!e) return false
  return !!(
    e.mbReleaseId ||
    e.discogsReleaseId ||
    e.tmdbId ||
    e.rawgId ||
    e.googleBooksId ||
    e.bnfArk ||
    e.catalogNumber ||
    (e.releaseYear && e.releaseYear !== e.year)
  )
})
function openLoan() {
  loanOpen.value = true
  requestAnimationFrame(() => loanBox.value?.scrollIntoView({ behavior: 'smooth', block: 'start' }))
}
// Autre fiche ouverte : on revient en lecture.
watch(
  () => props.id,
  () => {
    editing.value = false
    completing.value = false
    whereOpen.value = false
    loanOpen.value = false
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
        <div class="head-more">
          <p v-if="live?.purchase" class="small"><Icon name="cart" /> {{ purchaseText(live.purchase) }}</p>
          <p v-if="live && mediaOf(live) === 'jeu' && gameCopyText(live)" class="small"><Icon name="game" /> {{ gameCopyText(live) }}</p>
          <p v-if="live && mediaOf(live) === 'societe' && boardDetails(live)" class="small">
            <Icon name="dice" /> {{ boardDetails(live) }}
          </p>
          <p v-if="live?.bggId" class="small">
            <a :href="`https://boardgamegeek.com/boardgame/${encodeURIComponent(live.bggId)}`" target="_blank" rel="noopener">{{
              t('Voir sur BoardGameGeek')
            }}</a>
          </p>
          <p v-if="live && mediaOf(live) === 'societe' && !(live.bggId && lang.current === 'en')" class="small">
            <a :href="boardSearchLink(live.title).url" target="_blank" rel="noopener">{{ boardSearchLink(live.title).label }}</a>
          </p>
          <p v-if="live?.missingPieces" class="small">{{ t('Manque : {what}', { what: live.missingPieces }) }}</p>
          <p v-if="live?.loan" class="small loan">
            {{ t('Prêté à {name} depuis le {date}', { name: live.loan.to, date: fmtDate(live.loan.at) }) }}
          </p>
          <p v-if="live?.forTrade" class="small">
            <span class="badge badge-info">{{ t('à échanger / à vendre') }}</span>
          </p>
          <p v-if="edited.rating !== undefined" class="my-rating">
            {{ t('Ma note :') }} <strong>{{ edited.rating }}</strong>/100
          </p>
          <ScoreChips :cd="edited" links />
          <EnjoyButton v-if="live" :cd="live" />
          <p v-if="live && (live.myValue != null || live.market)" class="value small">
            <Icon name="euro" />
            <template v-if="estimate">
              <strong>{{ money(estimate.value, estimate.currency) }}</strong>
              <span class="muted">
                ({{
                  estimate.source === 'moi'
                    ? t('ma valeur')
                    : estimate.source === 'conseille'
                      ? t('prix conseillé Discogs, état {condition}', { condition: estimate.condition ?? '' })
                      : t('le moins cher sur Discogs')
                }})</span
              >
            </template>
            <template v-else>{{ t('Pas de prix sur Discogs') }}</template>
            <template v-if="live.market?.lowest != null && estimate?.source !== 'plus-bas'">
              · {{ t('le moins cher {price}', { price: money(live.market.lowest, live.market.lowestCurrency ?? 'EUR') }) }}</template
            >
            <template v-if="live.market?.forSale != null"> · {{ t('{n} en vente', { n: live.market.forSale }) }}</template>
            <template v-if="live.market?.at"> · {{ t('le {date}', { date: fmtDate(live.market.at) }) }}</template>
            <a
              v-if="live.discogsReleaseId"
              :href="`https://www.discogs.com/sell/release/${live.discogsReleaseId}`"
              target="_blank"
              rel="noopener"
            >
              · {{ t('voir sur Discogs ↗') }}</a
            >
          </p>
        </div>
      </div>

      <section v-if="photoOpen" class="card stack">
        <h2>{{ t('Ma photo pour cette fiche') }}</h2>
        <PhotoCapture :has-photo="!!edited.coverPhoto" :max-size="480" @photo="setPhoto" />
        <button class="btn btn-small" @click="photoOpen = false">{{ t('Annuler') }}</button>
      </section>

      <!-- Meuble rangé sur place : on montre où il est, sans calcul de place. -->
      <!-- Rangé (ou noté sur place) : « Où il est » en premier, c'est la question qu'on se pose en ouvrant la fiche. -->
      <section v-if="live && live.location && (inFreeShelving(live) || live.shelvedAt)" class="card stack free-place">
        <p>
          <strong><Icon name="layers" /> {{ t('Où il est') }}</strong>
          <span v-if="live.shelvedAt && inFreeShelving(live)" class="badge badge-ok">{{
            t('✓ noté le {date}', { date: shelvedDate(live) })
          }}</span>
          <span v-else-if="live.shelvedAt" class="badge badge-ok">{{ t('✓ rangé le {date}', { date: shelvedDate(live) }) }}</span>
        </p>
        <div class="row free-where">
          <LocationMap
            v-if="freeFurnitureOf(live)"
            :furniture="freeFurnitureOf(live)!"
            :slot-id="live.location!.slotId"
            :position="live.location!.position"
            small
          />
          <span class="small grow">{{ locationLabel(live) }}</span>
        </div>
        <RouterLink v-if="inFreeShelving(live)" :to="{ name: 'sur-place', query: { meuble: live.location!.furnitureId } }" class="small">{{
          t('Rescanner ce niveau')
        }}</RouterLink>
        <button v-else-if="!whereOpen" class="linkish small" @click="whereOpen = true">{{ t('Voir où le ranger') }}</button>
        <WhereToShelve
          v-else
          :cd-id="live.id"
          :done-label="t('Fermer')"
          class="embedded"
          @close="whereOpen = false"
          @done="whereOpen = false"
        />
      </section>
      <details v-else-if="live && (live.location || live.noBox || layoutAppliedAtFor(mediaOf(live)))" class="card">
        <summary>
          <strong><Icon name="box" /> {{ t('Où le ranger') }}</strong>
          <span v-if="live.shelvedAt" class="badge badge-ok">{{ t('✓ rangé le {date}', { date: shelvedDate(live) }) }}</span>
          <span v-else-if="live.noBox" class="small muted"> · {{ t('à part (sans boîte)') }}</span>
          <span v-else-if="live.location" class="small muted"> · {{ locationLabel(live) }}</span>
        </summary>
        <WhereToShelve :cd-id="live.id" :done-label="t('Fermer')" class="embedded" />
      </details>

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

      <p v-if="hasLinks" class="muted small links">
        <a v-if="edited.mbReleaseId" :href="`https://musicbrainz.org/release/${edited.mbReleaseId}`" target="_blank" rel="noopener">
          {{ t('Voir sur {site}', { site: 'MusicBrainz' }) }}
        </a>
        <a
          v-if="edited.discogsReleaseId"
          :href="`https://www.discogs.com/release/${edited.discogsReleaseId}`"
          target="_blank"
          rel="noopener"
        >
          {{ t('Voir sur {site}', { site: 'Discogs' }) }}
        </a>
        <a v-if="edited.tmdbId" :href="`https://www.themoviedb.org/${edited.tmdbId.replace(':', '/')}`" target="_blank" rel="noopener">{{
          t('Voir sur {site}', { site: 'TMDB' })
        }}</a>
        <a v-if="edited.rawgId" :href="`https://rawg.io/games/${edited.rawgId}`" target="_blank" rel="noopener">{{
          t('Voir sur {site}', { site: 'RAWG' })
        }}</a>
        <a
          v-if="edited.googleBooksId"
          :href="`https://books.google.com/books?id=${encodeURIComponent(edited.googleBooksId)}`"
          target="_blank"
          rel="noopener"
          >{{ t('Voir sur {site}', { site: 'Google Books' }) }}</a
        >
        <a v-if="edited.bnfArk" :href="`https://catalogue.bnf.fr/${edited.bnfArk}`" target="_blank" rel="noopener">{{
          t('Voir à la BnF')
        }}</a>
        <span v-if="edited.releaseYear && edited.releaseYear !== edited.year">{{
          t('Cette édition : {year}', { year: edited.releaseYear })
        }}</span>
        <span v-if="edited.catalogNumber">{{ t('Réf. {ref}', { ref: edited.catalogNumber }) }}</span>
      </p>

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

      <!-- Étiquettes libres (« Dédicacé », « À revendre »…) -->
      <details v-if="live" class="card">
        <summary>
          <strong>{{ t('Mes étiquettes') }}</strong>
          <span v-if="live.tags?.length" class="small muted"> · {{ live.tags.join(', ') }}</span>
        </summary>
        <div class="stack tags-body">
          <form class="tag-box" @submit.prevent="addTag(tagDraft)">
            <button
              v-for="tag in live.tags ?? []"
              :key="tag"
              type="button"
              class="chip active tag-chip"
              :aria-label="t('Retirer {name}', { name: tag })"
              @click="removeTag(tag)"
            >
              {{ tag }} <Icon name="close" />
            </button>
            <input
              v-model="tagDraft"
              class="tag-input"
              type="text"
              autocomplete="off"
              enterkeyhint="done"
              :maxlength="30"
              :placeholder="t('Ajouter…')"
              :aria-label="t('Nouvelle étiquette')"
              @input="onTagInput"
              @blur="addTag(tagDraft)"
            />
          </form>
          <div v-if="tagSuggestions.length" class="chips sheet-chips">
            <button v-for="tag in tagSuggestions" :key="tag" type="button" class="chip" @click="addTag(tag)">
              <Icon name="plus" /> {{ tag }}
            </button>
          </div>
        </div>
      </details>

      <!-- Prêt et vente -->
      <details v-if="live" ref="loanBox" class="card" :open="!!live.loan || loanOpen">
        <summary>
          <strong>{{ t('Prêter ou vendre') }}</strong>
          <span v-if="live.owner" class="small muted"> · {{ t('à {name}', { name: live.owner }) }}</span>
          <span v-if="live.loan" class="small muted"> · {{ t('prêté à {name}', { name: live.loan.to }) }}</span>
        </summary>
        <div class="stack loan-body">
          <label class="field">
            {{ t('À qui (foyer, facultatif)') }}
            <input
              v-model="ownerValue"
              list="owners-list"
              :placeholder="t('Commun')"
              autocomplete="off"
              maxlength="40"
              @change="saveOwner"
              @blur="saveOwner"
            />
            <datalist id="owners-list">
              <option v-for="o in owners" :key="o" :value="o" />
            </datalist>
          </label>
          <div v-if="live.loan" class="row">
            <span class="grow small">{{ t('Prêté à {name} depuis le {date}', { name: live.loan.to, date: fmtDate(live.loan.at) }) }}</span>
            <button class="btn btn-small btn-primary" @click="returnItem(id)">{{ t('✓ Rendu') }}</button>
          </div>
          <form v-else class="row" @submit.prevent="lend">
            <input v-model="lendTo" class="grow" :placeholder="t('À qui ?')" :aria-label="t('Prêté à')" autocomplete="off" />
            <button class="btn btn-small" type="submit" :disabled="!lendTo.trim()">{{ t('Prêter') }}</button>
          </form>

          <button v-if="!selling" class="btn btn-small" @click="selling = true"><Icon name="euro" /> {{ t('Je l’ai vendu') }}</button>
          <form v-else class="stack sell" @submit.prevent="sell">
            <div class="row">
              <label class="field grow">
                {{ t('Vendu ({symbol})', { symbol: currencySymbol(settings.currency) }) }}
                <input v-model="sellPrice" inputmode="decimal" :placeholder="t('ex. 15')" autocomplete="off" />
              </label>
              <label class="field grow">
                {{ t('À qui, où (facultatif)') }}
                <input v-model="sellTo" autocomplete="off" />
              </label>
            </div>
            <p class="small muted">{{ t('Il quitte ta collection et rejoint tes ventes (tu pourras annuler).') }}</p>
            <p v-if="sellError" class="small notice notice-danger">{{ sellError }}</p>
            <div class="row">
              <button class="btn" type="button" @click="selling = false">{{ t('Annuler') }}</button>
              <button class="btn btn-primary grow" type="submit">{{ t('✓ Vendu') }}</button>
            </div>
          </form>
        </div>
      </details>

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
.free-place p {
  margin: 0;
  display: flex;
  flex-wrap: wrap;
  align-items: center;
  gap: 8px;
}
.free-where {
  align-items: center;
  flex-wrap: nowrap;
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

.loan {
  color: var(--warn);
  font-weight: 700;
}
.tags-body {
  margin-top: 10px;
}
.tag-box {
  display: flex;
  flex-wrap: wrap;
  align-items: center;
  gap: 6px;
  padding: 6px;
  border: 1px solid var(--border);
  border-radius: var(--radius-sm);
  background: var(--bg);
}
.tag-chip {
  padding: 4px 10px;
}
.tag-input {
  flex: 1 1 8rem;
  min-width: 6rem;
  border: 0;
  background: none;
  padding: 4px;
}
.sheet-chips {
  flex-wrap: wrap;
}
.loan-body {
  margin-top: 8px;
}
.sell {
  gap: 6px;
  padding: 8px;
  border-radius: 12px;
  background: var(--surface-2);
}
.links {
  display: flex;
  gap: 16px;
  flex-wrap: wrap;
}
</style>
