<script setup lang="ts">
import { computed, ref, shallowRef, watch } from 'vue'
import type { Cd } from '../../db/types'
import { fmtDate, plural, t } from '../../i18n'
import { boxTitles } from '../../lib/boxTitles'
import { seasonsText } from '../../lib/seasons'
import { readSeen, setAuto, takeSeen, type SeenRow } from '../../services/jellyfinSeen'
import { react } from '../../services/mood'
import { settings } from '../../services/settings'
import { titleName } from '../../services/titleName'
import { offerUndo } from '../../services/undo'
import CoverImage from '../CoverImage.vue'

// Onglet « Vus » de l'écran Jellyfin : ce que le serveur dit vu, à valider avant d'être noté sur mes fiches.

const props = defineProps<{ all: readonly Cd[]; readAt?: number }>()
const emit = defineEmits<{ count: [n: number] }>()
const rows = shallowRef<SeenRow[]>()
const error = ref('')
/** Décochées : tout est coché d'office, la liste ne contient que du « vu ». */
const refused = ref(new Set<string>())
const chosen = computed(() => (rows.value ?? []).filter((r) => !refused.value.has(r.id)))

async function read() {
  error.value = ''
  try {
    rows.value = await readSeen(props.all)
    emit('count', rows.value.length)
  } catch (e) {
    error.value = e instanceof Error ? e.message : String(e)
  }
}
// Le serveur vient d'être lu (ou relu).
watch(
  () => props.readAt,
  () => props.readAt && void read(),
  { immediate: true },
)

function toggle(id: string) {
  const next = new Set(refused.value)
  if (!next.delete(id)) next.add(id)
  refused.value = next
}
function toggleAll() {
  refused.value = chosen.value.length ? new Set((rows.value ?? []).map((r) => r.id)) : new Set()
}
function name(r: SeenRow) {
  const x = r.key && r.season === undefined && boxTitles(r.cd).find((b) => b.key === r.key)
  return x ? titleName(x) : r.cd.title
}
const details = (r: SeenRow) =>
  [
    // Une saison seule : sa fiche la nomme déjà.
    r.season !== undefined && boxTitles(r.cd).length > 0 && t('Saison {n}', { n: r.season }),
    r.episodes &&
      (r.done ? t('vue en entier') : plural(r.episodes.length, 'épisode {list}', 'épisodes {list}', { list: seasonsText(r.episodes) })),
    r.at && t('le {date}', { date: fmtDate(r.at) }),
  ]
    .filter(Boolean)
    .join(' · ')
async function take() {
  const n = chosen.value.length
  const undo = await takeSeen(
    chosen.value,
    (rows.value ?? []).filter((r) => refused.value.has(r.id)),
  )
  refused.value = new Set()
  await read()
  if (!n) return
  react('happy')
  offerUndo(plural(n, '{n} « Vu » noté', '{n} « Vu » notés'), async () => {
    await undo()
    await read()
  })
}
</script>

<template>
  <p v-if="error" class="notice notice-danger small" role="alert">{{ error }}</p>
  <template v-else-if="rows">
    <template v-if="rows.length">
      <div class="row">
        <span class="small grow">{{
          plural(chosen.length, '{n} choisi sur {total}', '{n} choisis sur {total}', { total: rows.length })
        }}</span>
        <button type="button" class="btn btn-small" @click="toggleAll">
          {{ chosen.length ? t('Tout décocher') : t('Tout cocher') }}
        </button>
      </div>
      <section class="card">
        <ul class="rows">
          <li v-for="r in rows" :key="r.id">
            <label class="compare-row">
              <input type="checkbox" :checked="!refused.has(r.id)" @change="toggle(r.id)" />
              <CoverImage :urls="r.cd.coverUrls" :photo="r.cd.coverPhoto" :label="r.cd.title" :size="48" later />
              <span class="text">
                <strong>{{ name(r) }}</strong>
                <span class="small muted">{{ details(r) }}</span>
              </span>
            </label>
          </li>
        </ul>
      </section>
      <button type="button" class="btn btn-primary btn-big act" @click="take">
        {{ chosen.length ? plural(chosen.length, 'Noter {n} « Vu »', 'Noter {n} « Vu »') : t('Tout écarter') }}
      </button>
    </template>
    <template v-else>
      <p class="notice">{{ t('Rien de nouveau : tes « Vu » de Jellyfin sont déjà notés.') }}</p>
      <!-- Seulement quand la première liste a été validée : rien n'est noté sans avoir été montré une fois. -->
      <label class="card auto">
        <input type="checkbox" :checked="!!settings.jellyfinSeen?.auto" @change="setAuto(($event.target as HTMLInputElement).checked)" />
        {{ t('Les noter tout seul à l’ouverture') }}
      </label>
    </template>
  </template>
</template>

<style scoped>
.auto {
  display: flex;
  align-items: center;
  gap: 10px;
  min-height: 44px;
}
input {
  flex: none;
}
</style>
