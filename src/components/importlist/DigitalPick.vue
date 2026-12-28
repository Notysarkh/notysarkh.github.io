<script setup lang="ts">
import { computed } from 'vue'
import { plural, shown, t } from '../../i18n'
import { digitalStores, storeLabel } from '../../lib/digital'
import type { MediaKind } from '../../lib/media'
import { platformLabel } from '../../lib/platforms'
import { useDrawn } from '../../composables/useDrawn'
import type { DigitalRow } from '../../services/listImport'

// Import d'une bibliothèque numérique : le service, puis les lignes à garder, une par une.
// Une œuvre que j'ai déjà en objet n'est pas ajoutée une 2e fois : sa fiche gagne « + Kindle ».

const props = defineProps<{
  rows: DigitalRow[]
  /** Lignes déjà notées dans ce service : pas montrées. */
  known: number
  media: MediaKind
  /** Le service est écrit dans le fichier, ligne par ligne. */
  storeInFile: boolean
  /** Liste lue chez Steam : le service ne se choisit pas. */
  fixedStore: boolean
  disabled: boolean
}>()
const store = defineModel<string>('store', { required: true })
/** Numéros des lignes décochées. */
const skipped = defineModel<Set<number>>('skipped', { required: true })

const drawn = useDrawn(() => props.rows.length)
const visible = computed(() => props.rows.slice(0, drawn.value))
const picked = computed(() => props.rows.filter((r) => !skipped.value.has(r.line)).length)
function toggle(line: number) {
  const next = new Set(skipped.value)
  if (!next.delete(line)) next.add(line)
  skipped.value = next
}
function toggleAll() {
  skipped.value = picked.value ? new Set(props.rows.map((r) => r.line)) : new Set()
}
const detail = (r: DigitalRow) =>
  [
    r.draft.media === 'jeu'
      ? platformLabel(r.draft.platform) || t('console ?')
      : /inconnu/i.test(r.draft.artist)
        ? ''
        : shown(r.draft.artist),
    r.draft.series && [r.draft.series, r.draft.volume].filter(Boolean).join(' '),
    r.draft.year,
    props.storeInFile && r.draft.digital!.stores.map(storeLabel).join(', '),
  ]
    .filter(Boolean)
    .join(' · ')
</script>

<template>
  <div class="stack">
    <div v-if="!storeInFile && !fixedStore" class="chips stores" role="radiogroup" :aria-label="t('Service')">
      <button
        v-for="s in digitalStores(media)"
        :key="s"
        type="button"
        class="chip"
        role="radio"
        :aria-checked="store === s"
        :class="{ active: store === s }"
        :disabled="disabled"
        @click="store = s"
      >
        {{ storeLabel(s) }}
      </button>
    </div>
    <div v-if="rows.length" class="row">
      <span class="small grow">{{ plural(picked, '{n} choisi sur {total}', '{n} choisis sur {total}', { total: rows.length }) }}</span>
      <button type="button" class="btn btn-small" :disabled="disabled" @click="toggleAll">
        {{ picked ? t('Tout décocher') : t('Tout cocher') }}
      </button>
    </div>
    <p v-if="known" class="small muted">{{ plural(known, '{n} déjà noté dans ce service', '{n} déjà notés dans ce service') }}</p>
    <ul v-if="rows.length" class="plain picks">
      <li v-for="r in visible" :key="r.line">
        <label class="row small">
          <input type="checkbox" :checked="!skipped.has(r.line)" :disabled="disabled" @change="toggle(r.line)" />
          <span class="grow">
            <strong>{{ r.draft.title }}</strong>
            <span v-if="detail(r)" class="muted"> · {{ detail(r) }}</span>
            <span v-if="r.mine" class="badge badge-ok state">{{ t('fiche à compléter') }}</span>
            <span v-else-if="r.elsewhere.length" class="badge badge-info state">{{
              t('aussi sur {platform}', { platform: r.elsewhere.map((p) => platformLabel(p)).join(', ') })
            }}</span>
          </span>
        </label>
      </li>
    </ul>
  </div>
</template>

<style scoped>
.stores {
  flex-wrap: wrap;
}
.picks {
  margin: 0;
  padding: 0;
  list-style: none;
  max-height: 55vh;
  overflow-y: auto;
  border: 1px solid var(--border);
  border-radius: var(--radius-sm);
}
.picks li + li {
  border-top: 1px solid var(--border);
}
.picks label {
  flex-wrap: nowrap;
  padding: 9px 10px;
  min-height: 44px;
}
.picks .state {
  display: block;
  width: fit-content;
  margin-top: 4px;
}
</style>
