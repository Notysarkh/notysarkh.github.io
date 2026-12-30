<script setup lang="ts">
import { computed, ref } from 'vue'
import type { Cd } from '../db/types'
import { isOne, plural, t } from '../i18n'
import type { MediaInfo } from '../lib/media'
import { cleanTag, hasTag, tagChoices, tagCounts, tagKey } from '../lib/tags'
import { borrowersOf, deleteMany, lendMany, markShelved, setOwnerMany, toggleTagMany, toggleTrade } from '../services/bulk'
import { ownersOf } from '../services/collection'
import { starterTags } from '../services/tags'
import Icon from './Icon.vue'

// Actions sur plusieurs objets choisis dans Collection : barre du bas (Rangé, À qui, Échanger, Prêter, Plus) et volet.

const props = defineProps<{ items: Cd[]; all: Cd[]; media: MediaInfo }>()
const emit = defineEmits<{ done: []; note: [text: string] }>()

/** « 3 jeux », « 1 livre »… pour les messages d'annulation. */
const nounFor = (n: number) => (isOne(n) ? props.media.one : props.media.many)
async function doShelve() {
  const n = await markShelved(props.items, (k) => plural(k, '{n} {item} noté rangé', '{n} {item} notés rangés', { item: nounFor(k) }))
  if (n) emit('done')
  else emit('note', t('Pas encore de place : dans Rangement, touche « Proposer les places ».'))
}
async function doTrade() {
  await toggleTrade(props.items, (k, on) =>
    on
      ? plural(k, '{n} {item} à échanger', '{n} {item} à échanger', { item: nounFor(k) })
      : plural(k, '{n} {item} retiré des échanges', '{n} {item} retirés des échanges', { item: nounFor(k) }),
  )
  emit('done')
}
/** Menu « Plus » de la barre de sélection : Étiquette, Supprimer. */
const moreOpen = ref(false)
function toggleMore() {
  moreOpen.value = !moreOpen.value
}
async function doDelete() {
  moreOpen.value = false
  await deleteMany(props.items, (k) => plural(k, '{n} {item} supprimé', '{n} {item} supprimés', { item: nounFor(k) }))
  emit('done')
}

// Petit volet « À qui » / « Prêter » : prénoms déjà utilisés en un appui, ou un nouveau.
const sheet = ref<HTMLDialogElement>()
const sheetMode = ref<'owner' | 'loan' | 'tags'>('owner')
const sheetName = ref('')
const owners = computed(() => ownersOf(props.all))
const borrowers = computed(() => borrowersOf(props.all))
const someLent = computed(() => props.items.some((cd) => cd.loan))
function openSheet(mode: 'owner' | 'loan' | 'tags') {
  moreOpen.value = false
  sheetMode.value = mode
  sheetName.value = ''
  sheet.value?.showModal()
}
function closeSheet() {
  sheet.value?.close()
}
function onSheetBackdrop(e: MouseEvent) {
  if (e.target === sheet.value) closeSheet()
}
async function applyOwner(name: string) {
  closeSheet()
  await setOwnerMany(props.items, name, (k) =>
    name.trim()
      ? plural(k, '{n} {item} à {name}', '{n} {item} à {name}', { item: nounFor(k), name: name.trim() })
      : plural(k, '{n} {item} en commun', '{n} {item} en commun', { item: nounFor(k) }),
  )
  emit('done')
}
async function applyLoan(name: string) {
  closeSheet()
  await lendMany(props.items, name, (k) =>
    name.trim()
      ? plural(k, '{n} {item} prêté à {name}', '{n} {item} prêtés à {name}', { item: nounFor(k), name: name.trim() })
      : plural(k, '{n} {item} rendu', '{n} {item} rendus', { item: nounFor(k) }),
  )
  emit('done')
}
// Étiquettes de la sélection : toutes mes étiquettes (tous univers) puis des idées ; un appui ajoute ou retire.
const sheetTags = computed(() =>
  tagChoices(
    tagCounts(props.all).map((x) => x.name),
    starterTags(),
  ),
)
/** Nombre d'objets sélectionnés qui portent l'étiquette. */
const taggedCount = (tag: string) => props.items.filter((cd) => hasTag(cd, tag)).length
async function applyTag(tag: string, force?: boolean) {
  const name = cleanTag(tag)
  if (!name) return
  sheetName.value = ''
  // Le volet reste ouvert : on peut mettre plusieurs étiquettes de suite à la même sélection.
  await toggleTagMany(
    props.items,
    name,
    (k, on) =>
      on
        ? plural(k, '« {tag} » ajoutée à {n} {item}', '« {tag} » ajoutée à {n} {item}', { item: nounFor(k), tag: name })
        : plural(k, '« {tag} » retirée de {n} {item}', '« {tag} » retirée de {n} {item}', { item: nounFor(k), tag: name }),
    force,
  )
}
function submitSheet() {
  if (!sheetName.value.trim()) return
  if (sheetMode.value === 'tags') void applyTag(sheetName.value, true)
  else if (sheetMode.value === 'owner') void applyOwner(sheetName.value)
  else void applyLoan(sheetName.value)
}
</script>

<template>
  <!-- Actions sur la sélection : au-dessus de la barre de navigation. -->
  <nav class="bulk-bar" :aria-label="t('Actions sur la sélection')">
    <button type="button" @click="doShelve">
      <Icon name="pin" /><span>{{ t('Rangé') }}</span>
    </button>
    <button type="button" @click="openSheet('owner')">
      <Icon name="user" /><span>{{ t('À qui') }}</span>
    </button>
    <button type="button" @click="doTrade">
      <Icon name="repeat" /><span>{{ t('Échanger') }}</span>
    </button>
    <button type="button" @click="openSheet('loan')">
      <Icon name="lend" /><span>{{ t('Prêter') }}</span>
    </button>
    <button type="button" :aria-expanded="moreOpen" @click="toggleMore">
      <Icon name="more" /><span>{{ t('Plus') }}</span>
    </button>
    <div v-if="moreOpen" class="more-menu" role="menu">
      <button type="button" role="menuitem" @click="openSheet('tags')"><Icon name="tag" /> {{ t('Étiquette…') }}</button>
      <button type="button" role="menuitem" class="danger" @click="doDelete"><Icon name="trash" /> {{ t('Supprimer') }}</button>
    </div>
  </nav>

  <dialog ref="sheet" class="sheet" @click="onSheetBackdrop">
    <form class="stack sheet-inner" @submit.prevent="submitSheet">
      <div class="row">
        <strong class="grow">
          {{
            sheetMode === 'owner'
              ? t('À qui ? ({n})', { n: items.length })
              : sheetMode === 'tags'
                ? t('Étiquettes ({n})', { n: items.length })
                : plural(items.length, 'Prêter {n} {item}', 'Prêter {n} {item}', { item: nounFor(items.length) })
          }}
        </strong>
        <button type="button" class="btn btn-small" :aria-label="t('Fermer')" @click="closeSheet"><Icon name="close" /></button>
      </div>
      <div class="chips sheet-chips">
        <template v-if="sheetMode === 'tags'">
          <button
            v-for="tg in sheetTags"
            :key="tagKey(tg)"
            type="button"
            class="chip"
            :class="{ active: taggedCount(tg) === items.length, partial: taggedCount(tg) > 0 && taggedCount(tg) < items.length }"
            :aria-pressed="taggedCount(tg) === items.length"
            @click="applyTag(tg)"
          >
            <Icon v-if="taggedCount(tg) === items.length" name="tick" /> {{ tg
            }}<template v-if="taggedCount(tg) && taggedCount(tg) < items.length"> · {{ taggedCount(tg) }}/{{ items.length }}</template>
          </button>
        </template>
        <template v-else-if="sheetMode === 'owner'">
          <button type="button" class="chip" @click="applyOwner('')">{{ t('Commun') }}</button>
          <button v-for="o in owners" :key="o" type="button" class="chip" @click="applyOwner(o)">{{ o }}</button>
        </template>
        <template v-else>
          <button v-for="b in borrowers" :key="b" type="button" class="chip" @click="applyLoan(b)">{{ b }}</button>
        </template>
      </div>
      <div class="row">
        <input
          v-model="sheetName"
          class="grow"
          type="text"
          autocomplete="off"
          enterkeyhint="done"
          :maxlength="sheetMode === 'tags' ? 30 : undefined"
          :placeholder="sheetMode === 'tags' ? t('Nouvelle étiquette') : sheetMode === 'owner' ? t('Autre prénom') : t('À qui ?')"
          :aria-label="sheetMode === 'tags' ? t('Nouvelle étiquette') : sheetMode === 'owner' ? t('Autre prénom') : t('À qui ?')"
        />
        <button type="submit" class="btn btn-primary" :disabled="!sheetName.trim()">{{ t('OK') }}</button>
      </div>
      <button v-if="sheetMode === 'loan' && someLent" type="button" class="btn" @click="applyLoan('')">
        <Icon name="undo" /> {{ t('Rendus') }}
      </button>
    </form>
  </dialog>
</template>

<style scoped>
.bulk-bar {
  position: fixed;
  left: calc(12px + var(--rail-left));
  right: calc(12px + var(--rail-right));
  bottom: calc(var(--nav-height) + env(safe-area-inset-bottom) + 10px);
  z-index: 40;
  max-width: 560px;
  margin: 0 auto;
  display: grid;
  grid-template-columns: repeat(5, 1fr);
  padding: 6px;
  border-radius: var(--radius-sm);
  background: var(--primary);
  box-shadow: var(--shadow-strong);
}
.bulk-bar button {
  display: flex;
  flex-direction: column;
  align-items: center;
  gap: 2px;
  min-height: 54px;
  padding: 6px 2px;
  border: 0;
  border-radius: 10px;
  background: none;
  color: var(--primary-text);
  font: inherit;
  font-size: 0.72rem;
  cursor: pointer;
}
.bulk-bar button :deep(svg) {
  font-size: 1.25rem;
}
.bulk-bar button:active {
  background: rgb(255 255 255 / 14%);
}
.sheet {
  width: min(92vw, 26rem);
  padding: 0;
  border: 0;
  border-radius: var(--radius);
  background: var(--surface);
  color: var(--text);
  box-shadow: 0 20px 60px rgba(0, 0, 0, 0.35);
}
.sheet::backdrop {
  background: rgba(10, 14, 24, 0.55);
}
.sheet-inner {
  padding: 16px;
}
.sheet-chips {
  flex-wrap: wrap;
}
.sheet-chips .chip.partial {
  border-color: var(--primary);
}
.more-menu {
  position: absolute;
  right: 6px;
  bottom: calc(100% + 8px);
  min-width: 190px;
  padding: 6px 0;
  border-radius: 12px;
  background: var(--surface);
  box-shadow: var(--shadow-strong);
}
.bulk-bar .more-menu button {
  flex-direction: row;
  justify-content: flex-start;
  gap: 10px;
  width: 100%;
  min-height: 44px;
  padding: 10px 16px;
  border-radius: 0;
  color: var(--text);
  font-size: 1rem;
}
.bulk-bar .more-menu button.danger {
  color: var(--danger);
}
.sheet-chips:empty {
  display: none;
}
</style>
