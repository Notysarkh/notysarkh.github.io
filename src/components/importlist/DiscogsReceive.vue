<script setup lang="ts">
import { computed, ref } from 'vue'
import type { Cd } from '../../db/types'
import { plural, t } from '../../i18n'
import { addCd } from '../../services/collection'
import { getRelease, hasDiscogsToken } from '../../services/discogs'
import { draftFromDiscogsItem, itemsToAdd, mergeRelease, type DiscogsItem } from '../../services/discogsImport'
import { resolveSeenItem } from '../../services/photoItems'
import Icon from '../Icon.vue'
import RunProgress from './RunProgress.vue'
import { beginCountedWork } from '../../services/longWork'

// Récupérer une collection Discogs (fichier exporté ou compte) : seuls les disques manquants sont ajoutés.

const props = defineProps<{ items: DiscogsItem[]; fromAccount: boolean; all: Cd[] }>()
const emit = defineEmits<{ done: [report: { added: number; completed: number; toCheck: number }]; close: [] }>()
/** Compléter chaque disque en ligne. */
const enrich = defineModel<boolean>('enrich', { required: true })

const plan = computed(() => itemsToAdd(props.items, props.all))
const withToken = computed(() => hasDiscogsToken())

const running = ref(false)
const stop = ref(false)
const done = ref(0)
/** Nombre de disques, fixé au départ. */
const runTotal = ref(0)
/** Environ 1 s par disque avec le jeton (limite Discogs), 1,5 s par la recherche du titre. */
const minutes = computed(() => Math.max(1, Math.round((plan.value.add.length * (withToken.value ? 1.1 : 1.5)) / 60)))
async function run() {
  running.value = true
  stop.value = false
  done.value = 0
  const list = [...plan.value.add]
  runTotal.value = list.length
  const r = { added: 0, completed: 0, toCheck: 0 }
  const end = beginCountedWork({ done, total: runTotal, stop }, (p) => t('Import : {done} / {total}', p))
  try {
    for (const item of list) {
      if (stop.value) break
      let draft = draftFromDiscogsItem(item)
      if (enrich.value && navigator.onLine) {
        try {
          if (withToken.value) draft = mergeRelease(draft, await getRelease(item.releaseId))
          else {
            // Sans jeton : la pochette et les genres de l'album, trouvés par son titre (pas son code-barres :
            // celui d'une autre édition ferait croire en brocante qu'on a déjà la bonne).
            const found = await resolveSeenItem({ title: draft.title, creator: draft.artist, confidence: 'haute' }, 'cd')
            const f = found.chosen?.draft
            if (f)
              draft = {
                ...draft,
                genres: draft.genres.length ? draft.genres : f.genres,
                styles: draft.styles.length ? draft.styles : f.styles,
                coverUrls: draft.coverUrls.length ? draft.coverUrls : f.coverUrls,
              }
          }
          if (draft.genres.length || draft.coverUrls.length) r.completed++
        } catch {
          // Hors ligne ou limite atteinte : la fiche garde ce que dit le fichier.
        }
      }
      await addCd(draft)
      r.added++
      done.value++
    }
  } finally {
    end()
    running.value = false
    emit('done', r)
  }
}
</script>

<template>
  <section class="card stack">
    <h2><Icon name="disc" /> {{ t('Ta collection Discogs') }}</h2>
    <p class="small">
      {{
        fromAccount
          ? plural(items.length, '{n} disque sur ton compte Discogs', '{n} disques sur ton compte Discogs')
          : plural(items.length, '{n} disque dans le fichier', '{n} disques dans le fichier')
      }}
      <template v-if="plan.owned"> · {{ plural(plan.owned, '{n} déjà dans ta collection', '{n} déjà dans ta collection') }}</template>
    </p>
    <template v-if="plan.add.length">
      <label class="row small">
        <input v-model="enrich" type="checkbox" :disabled="running" />
        {{
          withToken
            ? t('Compléter avec Discogs (genres, code-barres, pochette) : environ {n} min', { n: minutes })
            : t('Compléter par le titre (pochette, genres) : environ {n} min', { n: minutes })
        }}
      </label>
      <RunProgress
        v-if="running"
        :label="t('{done} / {all} lignes', { done, all: runTotal })"
        :done="done"
        :total="runTotal"
        @stop="stop = true"
      />
      <div v-else class="row">
        <button class="btn btn-primary grow" @click="run">
          {{ plural(plan.add.length, 'Ajouter {n} disque', 'Ajouter {n} disques') }}
        </button>
        <button class="btn" @click="emit('close')">{{ t('Annuler') }}</button>
      </div>
    </template>
    <template v-else>
      <p class="notice notice-ok small">{{ t('✓ Tout est déjà dans ta collection.') }}</p>
      <button class="btn" @click="emit('close')">{{ t('Importer une autre liste') }}</button>
    </template>
  </section>
</template>

<style scoped>
h2 {
  margin: 0;
}
</style>
