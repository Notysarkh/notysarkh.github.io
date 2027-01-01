<script setup lang="ts">
import { computed, nextTick, ref } from 'vue'
import type { Candidate, CdDraft } from '../db/types'
import { largeCover } from '../lib/largeCover'
import { mediaInfo } from '../lib/media'
import { platformLabel } from '../lib/platforms'
import { currencySymbol } from '../lib/region'
import { yearText } from '../lib/yearText'
import { VIDEO_FORMAT_LABELS } from '../lib/videoFormats'
import { pickedDetails } from '../services/addPicked'
import { useAllItems } from '../services/allItems'
import { editionOfDraft, type Edition } from '../services/editions'
import { settings } from '../services/settings'
import { ownedForWish, type NewWish, type Wish } from '../services/wishlist'
import { shown, t } from '../i18n'
import CoverImage from './CoverImage.vue'
import EditionPicker from './EditionPicker.vue'
import Icon from './Icon.vue'

// Une envie en grand, avant de l'ajouter (ou depuis « Ma liste ») : image, titre entier, édition, prix max, note.

const emit = defineEmits<{ save: [wish: NewWish, savedId?: string]; remove: [wish: Wish] }>()

const dialog = ref<HTMLDialogElement>()
/** L'envie telle qu'ouverte ; les champs modifiables sont à part. */
const wish = ref<Wish>()
const savedWish = ref<Wish>()
const draft = ref<CdDraft>()
const own = ref<Edition>()
const code = ref<string>()
const covers = ref<string[]>([])
const maxPrice = ref('')
const note = ref('')

const all = useAllItems()
const owned = computed(() => wish.value && ownedForWish(wish.value, all.value)[0])

/** Les grandes images d'abord, les petites en secours. */
const big = computed(() => [...new Set(covers.value.flatMap((u) => [largeCover(u), u]))])
/** L'image à l'écran : c'est elle que l'envie garde (les premières adresses n'existent pas toujours). */
const seen = ref<string>()
function onCover(url: string) {
  seen.value = covers.value.find((u) => u === url || largeCover(u) === url)
}

const details = computed(() => {
  const w = wish.value
  const d = draft.value
  if (!w) return ''
  return [
    w.creator ?? (d && !/inconnu/i.test(d.artist) ? shown(d.artist) : undefined),
    w.platform && platformLabel(w.platform),
    d && yearText(d),
    d?.media === 'livre' ? d.label : undefined,
    d?.videoFormat && VIDEO_FORMAT_LABELS[d.videoFormat],
  ]
    .filter(Boolean)
    .join(' · ')
})
const tome = computed(() =>
  // (une saison est déjà dans le titre)
  wish.value?.series && wish.value.volume && wish.value.media !== 'video'
    ? `${wish.value.series}, ${t('tome {n}', { n: wish.value.volume })}`
    : '',
)

/**
 * `candidate` : le résultat de recherche ; ses détails (réalisateur, affiche…) arrivent ensuite si la liste ne les avait
 * pas. `toWish` en fait une envie. `saved` : l'envie est déjà dans la liste.
 */
function open(o: { wish: NewWish; saved?: Wish; candidate?: Candidate; toWish?: (c: Candidate) => NewWish }) {
  const base = o.saved ?? { ...o.wish, id: '', addedAt: 0, updatedAt: 0 }
  opened++
  savedWish.value = o.saved
  draft.value = o.candidate?.draft
  wish.value = base
  code.value = base.barcode
  own.value =
    (o.candidate && base.barcode === o.candidate.draft.barcode && editionOfDraft(o.candidate.draft)) ||
    (base.barcode ? { code: base.barcode, label: t('Édition scannée'), detail: base.barcode } : undefined)
  covers.value = [...new Set([...(base.coverUrl ? [base.coverUrl] : []), ...(o.candidate?.draft.coverUrls ?? [])])]
  seen.value = undefined
  maxPrice.value = base.maxPrice != null ? String(base.maxPrice) : ''
  note.value = base.note ?? ''
  dialog.value?.showModal()
  void nextTick(() => dialog.value?.scrollTo(0, 0))
  if (o.candidate && o.toWish && !o.saved && !o.candidate.enriched && mediaInfo(base.media).id !== 'cd') void fillIn(o.candidate, o.toWish)
}
/** Change à chaque ouverture : des détails arrivés trop tard ne vont pas sur une autre envie. */
let opened = 0
async function fillIn(c: Candidate, toWish: (c: Candidate) => NewWish) {
  const mine = opened
  const full = await pickedDetails(c)
  if (mine !== opened || !wish.value) return
  draft.value = full.draft
  // Modifiée sur place : un nouvel objet relancerait la recherche des éditions.
  Object.assign(wish.value, toWish(full), { barcode: wish.value.barcode })
  covers.value = [...new Set([...covers.value, ...full.draft.coverUrls])]
}

function onEdition(e: Edition | undefined) {
  // L'image de cette édition ; celle de l'œuvre si elle n'en a pas.
  if (e?.covers?.length) covers.value = [...new Set([...e.covers, ...covers.value])]
}

const toNumber = (v: string) => {
  const n = Number(v.replace(',', '.'))
  return v.trim() && n >= 0 ? n : undefined
}
function save() {
  const w = wish.value
  if (!w) return
  const { id: _id, addedAt: _added, updatedAt: _updated, ...rest } = w
  emit(
    'save',
    {
      ...rest,
      barcode: code.value,
      coverUrl: seen.value ?? w.coverUrl ?? covers.value[0],
      maxPrice: toNumber(maxPrice.value),
      note: note.value.trim() || undefined,
    },
    savedWish.value?.id,
  )
  close()
}
function remove() {
  if (savedWish.value) emit('remove', savedWish.value)
  close()
}
function close() {
  dialog.value?.close()
}
/** Un appui sur le fond grisé ferme le volet. */
function onBackdrop(e: MouseEvent) {
  if (e.target === dialog.value) close()
}
defineExpose({ open })
</script>

<template>
  <dialog ref="dialog" class="wish-sheet" :aria-label="wish?.title" @click="onBackdrop" @close="wish = undefined">
    <form v-if="wish" class="stack inner" @submit.prevent="save">
      <button type="button" class="btn btn-small close" :aria-label="t('Fermer')" @click="close"><Icon name="close" /></button>
      <CoverImage class="big" :class="{ drawn: seen }" :urls="big" :label="wish.title" :size="240" @loaded="onCover" />
      <div class="text">
        <h2>{{ wish.title }}</h2>
        <p v-if="tome" class="small">{{ tome }}</p>
        <p v-if="details" class="small muted">{{ details }}</p>
        <span v-if="owned" class="badge badge-ok">{{ t('Déjà dans ta collection') }}</span>
      </div>
      <EditionPicker v-model:code="code" :wish="wish" :own="own" @choose="onEdition" />
      <div class="row">
        <label class="field grow">
          {{ t('Prix max ({symbol})', { symbol: currencySymbol(settings.currency) }) }}
          <input v-model="maxPrice" inputmode="decimal" :placeholder="t('facultatif')" autocomplete="off" />
        </label>
        <label class="field grow">
          {{ t('Note') }}
          <input v-model="note" :placeholder="t('facultatif')" autocomplete="off" />
        </label>
      </div>
      <button type="submit" class="btn btn-primary btn-big">
        <Icon v-if="!savedWish" name="star" /> {{ savedWish ? t('Enregistrer') : t('Ajouter à mes envies') }}
      </button>
      <button v-if="savedWish" type="button" class="btn" @click="remove">{{ t('Retirer de mes envies') }}</button>
    </form>
  </dialog>
</template>

<style scoped>
/* Volet collé en bas de l'écran, comme « Acheter ». */
.wish-sheet {
  width: min(100vw, 32rem);
  max-width: 100vw;
  max-height: 92vh;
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
.wish-sheet::backdrop {
  background: rgba(10, 14, 24, 0.55);
}
.inner {
  position: relative;
  padding: 16px 18px calc(20px + env(safe-area-inset-bottom, 0px));
  gap: 12px;
}
.close {
  position: absolute;
  top: 16px;
  right: 18px;
  z-index: 1;
}
.big {
  align-self: center;
  font-size: 2.4rem;
}
/* Image entière, jamais coupée : une affiche ou un livre est plus haut que large. */
.big.drawn {
  background: none;
  border-radius: 0;
}
.big :deep(img) {
  object-fit: contain;
}
.text {
  display: flex;
  flex-direction: column;
  align-items: center;
  gap: 4px;
  text-align: center;
}
.text :is(h2, p) {
  margin: 0;
  overflow-wrap: anywhere;
}
.field {
  min-width: 0;
}
</style>
