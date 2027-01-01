<script setup lang="ts">
import { computed, ref, watch } from 'vue'
import { editionsOfWish, type Edition, type WishEditions } from '../services/editions'
import { useMood } from '../services/mood'
import type { Wish } from '../services/wishlist'
import { plural, t } from '../i18n'
import Icon from './Icon.vue'

// L'édition d'une envie, parmi celles que connaissent les bases : dans « Acheter » et dans la fiche d'une envie.

const props = defineProps<{
  /** L'envie dont on cherche les éditions. Un autre objet relance la recherche. */
  wish: Wish
  /** L'édition de départ, si les bases ne la donnent pas. */
  own?: Edition
}>()
const emit = defineEmits<{ found: [editions: WishEditions]; choose: [edition: Edition | undefined] }>()
/** Code-barres de l'édition choisie ; aucun = toutes les éditions. */
const code = defineModel<string | undefined>('code')

const searching = ref(false)
const failed = ref(false)
const found = ref<WishEditions>({ editions: [] })
const listOpen = ref(false)

const editions = computed<Edition[]>(() => {
  const list = found.value.editions
  const own = props.own
  return !own || list.some((e) => e.code === own.code) ? list : [own, ...list]
})
const chosen = computed(() => editions.value.find((e) => e.code === code.value))

async function search() {
  const w = props.wish
  searching.value = true
  failed.value = false
  // Hors connexion ou base muette : l'envie vaut pour toutes les éditions.
  const result = await editionsOfWish(w).catch(() => undefined)
  // Une autre envie a été ouverte entre-temps.
  if (props.wish !== w) return
  if (result) {
    found.value = result
    emit('found', result)
  } else failed.value = true
  searching.value = false
}
watch(
  () => props.wish,
  () => {
    found.value = { editions: [] }
    listOpen.value = false
    void search()
  },
  { immediate: true },
)
function choose(e: Edition | undefined) {
  code.value = e?.code
  listOpen.value = false
  emit('choose', e)
}
useMood(() => searching.value && 'search')
</script>

<template>
  <p v-if="searching && !chosen" class="small muted status" role="status">{{ t('Recherche des éditions…') }}</p>
  <p v-else-if="failed && !chosen" class="small muted status" role="status">
    {{ t('Éditions indisponibles pour le moment.') }}
    <button type="button" class="btn btn-small" @click="search">{{ t('Réessayer') }}</button>
  </p>
  <template v-else-if="editions.length">
    <button type="button" class="edition current" :aria-expanded="listOpen" @click="listOpen = !listOpen">
      <span class="text">
        <strong>{{ chosen?.label ?? t('Toutes les éditions') }}</strong>
        <span class="small muted">{{ chosen?.detail ?? plural(editions.length, '{n} édition', '{n} éditions') }}</span>
      </span>
      <Icon name="chevron-down" />
    </button>
    <div v-if="listOpen" class="list" role="radiogroup" :aria-label="t('Édition')">
      <button type="button" class="edition" role="radio" :aria-checked="!code" @click="choose(undefined)">
        <span class="text"
          ><strong>{{ t('Toutes les éditions') }}</strong></span
        >
        <Icon v-if="!code" name="check" />
      </button>
      <button
        v-for="e in editions"
        :key="e.code"
        type="button"
        class="edition"
        role="radio"
        :aria-checked="e.code === code"
        @click="choose(e)"
      >
        <span class="text">
          <strong>{{ e.label }}</strong>
          <span class="small muted">{{ e.detail }}</span>
        </span>
        <Icon v-if="e.code === code" name="check" />
      </button>
    </div>
  </template>
</template>

<style scoped>
.status {
  margin: 0;
}
.edition {
  display: flex;
  align-items: center;
  gap: 10px;
  width: 100%;
  padding: 8px 12px;
  border: 0;
  background: transparent;
  color: inherit;
  font: inherit;
  text-align: left;
  cursor: pointer;
}
.current {
  border-radius: 12px;
  background: var(--surface-2);
}
.edition .text {
  flex: 1;
  min-width: 0;
  display: flex;
  flex-direction: column;
}
.edition .text > * {
  overflow: hidden;
  white-space: nowrap;
  text-overflow: ellipsis;
}
/* Beaucoup d'éditions (un album connu en a des dizaines) : la liste défile seule, le reste du volet reste visible. */
.list {
  flex: none;
  max-height: 34vh;
  overflow-y: auto;
  overscroll-behavior: contain;
}
</style>
