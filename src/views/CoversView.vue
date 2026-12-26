<script setup lang="ts">
import { computed, onBeforeUnmount, onMounted, ref } from 'vue'
import CoverImage from '../components/CoverImage.vue'
import Icon from '../components/Icon.vue'
import { db } from '../db/database'
import type { Cd } from '../db/types'
import { mediaOf, type MediaKind } from '../lib/media'
import { useUniverseOrder } from '../services/universeOrder'
import { updateCd } from '../services/collection'
import { findCover, firstLoading, wantsCover } from '../services/covers'
import { hasRawgKey } from '../services/rawg'
import { hasTmdbKey } from '../services/tmdb'
import { plural, shown, t } from '../i18n'
import { kept } from '../services/screenState'
import BackLink from '../components/BackLink.vue'
import { beginLongWork } from '../services/longWork'
import { isNativeApp } from '../services/native'
import { isIosApp } from '../lib/device'

/** Les univers, du plus rempli au moins rempli. */
const universeOrder = useUniverseOrder()

// « Pochettes manquantes » : les fiches des 4 univers sans pochette (aucune adresse, ou aucune qui donne une image),
// complétées automatiquement. Une fiche restée sans résultat est notée et n'est plus recherchée d'office.

type Phase = 'checking' | 'ready' | 'running' | 'done'
const phase = kept('phase', ref<Phase>('checking'))
const checked = ref(0)
const toCheck = ref(0)
const missing = kept('missing', ref<Cd[]>([]))
const retry = kept('retry', ref(false))
const stop = ref(false)
const current = ref<Cd>()
const done = kept('done', ref(0))
const runTotal = kept('runTotal', ref(0))
const found = kept('found', ref<Cd[]>([]))
const notFound = kept('notFound', ref<Cd[]>([]))
/** Une base n'a pas répondu pour ces fiches : pas notées « cherchées », elles seront reprises la prochaine fois. */
const later = kept('later', ref(0))
const offline = ref(!navigator.onLine)

const fresh = computed(() => missing.value.filter((c) => !c.coverSearchedAt))
const tried = computed(() => missing.value.filter((c) => c.coverSearchedAt))
const todo = computed(() => (retry.value ? missing.value : fresh.value))
const perMedia = computed(() =>
  universeOrder.value.map((m) => ({ m, n: missing.value.filter((c) => mediaOf(c) === m.id).length })).filter((x) => x.n || has(x.m.id)),
)
const all = kept('all', ref<Cd[]>([]))
const has = (id: MediaKind) => all.value.some((c) => mediaOf(c) === id)
/** Environ 4 secondes par fiche (les bases demandent d'espacer les recherches). */
const minutes = computed(() => Math.max(1, Math.round((todo.value.length * 4) / 60)))
const keyNotes = computed(() => {
  const media = new Set(todo.value.map(mediaOf))
  return [
    ...(media.has('video') && !hasTmdbKey() ? [t('Films : avec une clé TMDB (gratuite), bien plus d’affiches sont trouvées.')] : []),
    ...(media.has('jeu') && !hasRawgKey() ? [t('Jeux : avec une clé RAWG (gratuite), bien plus de jaquettes sont trouvées.')] : []),
  ]
})

/** Vérifie, quelques-unes à la fois, les fiches qui ont des adresses de pochette : une au moins donne-t-elle une image ? */
async function check() {
  all.value = await db.cds.toArray()
  const candidates = all.value.filter(wantsCover)
  const noUrl = candidates.filter((c) => !c.coverUrls.length)
  const withUrl = candidates.filter((c) => c.coverUrls.length)
  toCheck.value = withUrl.length
  const broken: Cd[] = []
  let next = 0
  const worker = async () => {
    while (next < withUrl.length) {
      const c = withUrl[next++]!
      if (!(await firstLoading(c.coverUrls))) broken.push(c)
      checked.value++
    }
  }
  await Promise.all(Array.from({ length: 8 }, worker))
  missing.value = [...noUrl, ...broken].sort((a, b) => a.title.localeCompare(b.title, 'fr', { sensitivity: 'base' }))
  phase.value = 'ready'
}

async function run() {
  const list = [...todo.value]
  phase.value = 'running'
  stop.value = false
  done.value = 0
  runTotal.value = list.length
  found.value = []
  notFound.value = []
  later.value = 0
  // L'écran reste allumé pendant la recherche ; dans l'appli Android, elle continue aussi appli réduite.
  const end = beginLongWork({
    line: () => ({
      text: t('Pochettes manquantes : {done} / {total}', { done: done.value, total: runTotal.value }),
      done: done.value,
      total: runTotal.value,
    }),
    stop: () => (stop.value = true),
  })
  try {
    for (const c of list) {
      if (stop.value || !navigator.onLine) break
      current.value = c
      const { urls, failed } = await findCover(c).catch(() => ({ urls: undefined, failed: true }))
      if (urls) {
        await updateCd(c.id, { coverUrls: urls, coverSearchedAt: undefined })
        found.value.push({ ...c, coverUrls: urls })
        missing.value = missing.value.filter((x) => x.id !== c.id)
      } else if (failed) {
        later.value++
      } else {
        const now = Date.now()
        await updateCd(c.id, { coverSearchedAt: now })
        notFound.value.push(c)
        missing.value = missing.value.map((x) => (x.id === c.id ? { ...x, coverSearchedAt: now } : x))
      }
      done.value++
    }
  } finally {
    current.value = undefined
    offline.value = !navigator.onLine
    phase.value = 'done'
    end()
  }
}

onMounted(() => {
  // Retour depuis une fiche : le bilan de la recherche est toujours là (quitter l'écran l'avait arrêtée).
  if (phase.value === 'running') phase.value = 'done'
  if (phase.value === 'checking') void check()
})
onBeforeUnmount(() => {
  stop.value = true
})
</script>

<template>
  <main class="page stack">
    <BackLink to="/reglages" class="small"><Icon name="arrow-left" /> {{ t('Retour aux réglages') }}</BackLink>
    <h1><Icon name="image" /> {{ t('Pochettes manquantes') }}</h1>

    <section v-if="phase === 'checking'" class="card stack" role="status">
      <p>{{ t('Vérification des pochettes…') }}</p>
      <progress :value="checked" :max="toCheck || 1"></progress>
      <span class="small muted">{{ t('{done} / {all} fiches', { done: checked, all: toCheck }) }}</span>
    </section>

    <template v-else>
      <section class="card stack">
        <ul class="counts">
          <li v-for="x in perMedia" :key="x.m.id" class="row">
            <Icon :name="x.m.icon" />
            <span class="grow">{{ x.m.label }}</span>
            <span v-if="x.n" class="badge badge-warn">{{ plural(x.n, '{n} sans pochette', '{n} sans pochette') }}</span>
            <span v-else class="badge badge-ok">{{ t('✓ complet') }}</span>
          </li>
        </ul>
        <label v-if="tried.length && phase !== 'running'" class="row small">
          <input v-model="retry" type="checkbox" />
          {{
            plural(
              tried.length,
              'Chercher à nouveau {n} fiche déjà cherchée sans succès',
              'Chercher à nouveau {n} fiches déjà cherchées sans succès',
            )
          }}
        </label>
        <p v-for="n in keyNotes" :key="n" class="small notice">
          {{ n }} <RouterLink to="/reglages">{{ t('Ajouter la clé dans les Réglages') }}</RouterLink>
        </p>

        <div v-if="phase === 'running'" class="stack" role="status">
          <progress :value="done" :max="runTotal || 1"></progress>
          <div class="row">
            <span class="grow small">
              {{ t('{done} / {all} fiches', { done, all: runTotal }) }}
              <template v-if="current"> · {{ current.title }}</template>
            </span>
            <button class="btn btn-small btn-stop" @click="stop = true">{{ t('Arrêter') }}</button>
          </div>
          <p v-if="!isNativeApp() || isIosApp()" class="small muted">
            {{ t('Garde l’écran allumé et l’appli ouverte pendant la recherche.') }}
          </p>
        </div>
        <template v-else>
          <p v-if="offline" class="small notice notice-warn">{{ t('Hors connexion : la recherche reprendra avec le réseau.') }}</p>
          <button v-if="todo.length" class="btn btn-primary" :disabled="offline" @click="run">
            <Icon name="search" /> {{ plural(todo.length, 'Chercher {n} pochette', 'Chercher {n} pochettes') }}
          </button>
          <p v-if="todo.length" class="small muted">{{ t('Environ {n} min.', { n: minutes }) }}</p>
          <p v-else-if="!missing.length" class="notice notice-ok small">{{ t('Toutes tes fiches ont une pochette.') }}</p>
        </template>
      </section>

      <section v-if="phase === 'done' || found.length || notFound.length" class="card stack">
        <h2>{{ t('Résultat') }}</h2>
        <p class="notice notice-ok small">{{ plural(found.length, '{n} pochette ajoutée', '{n} pochettes ajoutées') }}</p>
        <p v-if="later" class="small notice notice-warn">
          {{
            plural(
              later,
              '{n} fiche à reprendre plus tard : une base n’a pas répondu.',
              '{n} fiches à reprendre plus tard : une base n’a pas répondu.',
            )
          }}
        </p>
        <template v-if="notFound.length">
          <p class="small">
            {{
              plural(
                notFound.length,
                '{n} fiche sans pochette sûre : ouvre-la pour prendre une photo.',
                '{n} fiches sans pochette sûre : ouvre-les pour prendre une photo.',
              )
            }}
          </p>
          <ul class="cd-list">
            <li v-for="c in notFound" :key="c.id">
              <RouterLink :to="{ name: 'cd', params: { id: c.id } }" class="cd-row">
                <CoverImage :urls="[]" :label="c.title" :size="44" />
                <div class="grow">
                  <div class="title">{{ c.title }}</div>
                  <div class="artist">{{ shown(c.artist) }}</div>
                </div>
                <Icon name="camera" />
              </RouterLink>
            </li>
          </ul>
        </template>
      </section>
    </template>
  </main>
</template>

<style scoped>
.card p,
.card h2 {
  margin: 0;
}
.counts {
  list-style: none;
  margin: 0;
  padding: 0;
  display: flex;
  flex-direction: column;
  gap: 8px;
}
</style>
