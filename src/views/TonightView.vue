<script setup lang="ts">
import { computed, reactive, ref, watch } from 'vue'
import CoverImage from '../components/CoverImage.vue'
import EnjoyButton from '../components/EnjoyButton.vue'
import Icon from '../components/Icon.vue'
import { currentMedia } from '../services/settings'
import { useLiveQuery } from '../composables/useLiveQuery'
import { db } from '../db/database'
import type { Cd } from '../db/types'
import { MEDIA, mediaInfo, mediaOf, type MediaKind } from '../lib/media'
import { locationLabel } from '../services/layout'
import {
  affinityReason,
  candidates,
  draw,
  genresOf,
  reasonsFor,
  TIME_LIMITS,
  RATING_CHOICES,
  fmtMinutes,
  type TonightFilters,
} from '../services/tonight'
import { shown as shownName, t } from '../i18n'

// « Que lire, voir, écouter ou jouer ce soir ? » : 3 suggestions, et « Autre chose » pour en tirer 3 autres.

const all = useLiveQuery(() => db.cds.toArray(), [] as Cd[])
const loaded = ref(false)
/** La base a été lue au moins une fois (collection vide comprise : on affiche alors l'état vide). */
const ready = ref(false)
// L'univers en cours est présélectionné (sinon « Ce soir » propose des jeux vidéo depuis la Musique).
const filters = reactive<TonightFilters>({ media: currentMedia(), genre: '', time: 'any', mood: 'any', minRating: 0 })

/** Univers présents dans la collection (les autres ne sont pas proposés). */
const universes = computed(() => MEDIA.filter((m) => all.value.some((c) => mediaOf(c) === m.id)))
// Univers en cours vide : on repasse sur « Tout ».
watch(universes, (list) => {
  if (list.length && filters.media !== 'any' && !list.some((m) => m.id === filters.media)) filters.media = 'any'
})
const genres = computed(() => genresOf(all.value, filters.media))
/** Le temps disponible ne sert à rien pour les jeux. */
const timeUseful = computed(() => filters.media !== 'jeu')
/** Jeux de société : combien de joueurs ce soir ? */
const PLAYER_CHOICES = [1, 2, 3, 4, 5, 6, 8]
const found = computed(() => candidates(all.value, filters))

// Les suggestions : des identifiants, lus dans la collection à jour (le bouton « Vu ce soir » les modifie).
const pickedIds = ref<string[]>([])
const shownIds = new Set<string>()
const restarted = ref(false)
const byId = computed(() => new Map(all.value.map((c) => [c.id, c])))
const picks = computed(() => pickedIds.value.map((id) => byId.value.get(id)).filter((c): c is Cd => !!c))

function another() {
  const d = draw(found.value.items, shownIds, 3, Math.random, Date.now(), found.value.affinity)
  if (d.restarted) shownIds.clear()
  for (const c of d.picks) shownIds.add(c.id)
  pickedIds.value = d.picks.map((c) => c.id)
  restarted.value = d.restarted
}
function restart() {
  shownIds.clear()
  another()
}

// Premier tirage dès que la collection est lue ; nouveau tirage à chaque changement de filtre.
watch(all, (v) => {
  ready.value = true
  if (!loaded.value && v.length) {
    loaded.value = true
    another()
  }
})
watch(
  () => filters.media,
  () => {
    if (!genres.value.includes(filters.genre)) filters.genre = ''
    if (!timeUseful.value) filters.time = 'any'
    if (filters.media !== 'societe') filters.players = 0
  },
)
watch(() => ({ ...filters }), restart, { deep: true })

/** Ce que veulent dire « court » et « moyen », selon l'univers choisi. */
const timeHelp = computed(() => {
  if (filters.time === 'any') return ''
  const k = filters.time
  const parts: string[] = []
  const has = (m: MediaKind) => filters.media === 'any' || filters.media === m
  if (has('video')) parts.push(t('film de moins de {d}', { d: fmtMinutes(TIME_LIMITS.video![k]) }))
  if (has('cd')) parts.push(t('album de moins de {d}', { d: fmtMinutes(TIME_LIMITS.cd![k]) }))
  if (has('livre')) parts.push(t('livre de moins de {n} pages', { n: TIME_LIMITS.livre![k] }))
  if (has('societe')) parts.push(t('partie de moins de {d}', { d: fmtMinutes(TIME_LIMITS.societe![k]) }))
  return parts.join(', ')
})

const creatorOf = (cd: Cd) => shownName(cd.artist)
/** Raisons affichées : d'abord la ressemblance avec un coup de cœur (envie « dans la veine… »). */
function reasons(cd: Cd): string[] {
  const a = found.value.affinity?.get(cd.id)
  return a ? [affinityReason(cd, a), ...reasonsFor(cd)] : reasonsFor(cd)
}
</script>

<template>
  <main class="page stack tonight">
    <h1><Icon name="moon" /> {{ t('Ce soir ?') }}</h1>
    <p class="small muted">
      {{ t('Trois idées tirées de ta collection. Les objets bien notés ou oubliés depuis longtemps sortent plus souvent.') }}
      <RouterLink to="/historique">{{ t('Mon historique') }}</RouterLink>
    </p>

    <div class="chips" role="radiogroup" :aria-label="t('Univers')">
      <button
        class="chip"
        :class="{ active: filters.media === 'any' }"
        role="radio"
        :aria-checked="filters.media === 'any'"
        @click="filters.media = 'any'"
      >
        {{ t('Peu importe') }}
      </button>
      <button
        v-for="m in universes"
        :key="m.id"
        class="chip"
        :class="{ active: filters.media === m.id }"
        role="radio"
        :aria-checked="filters.media === m.id"
        @click="filters.media = m.id"
      >
        <Icon :name="m.icon" /> {{ m.label }}
      </button>
    </div>

    <div class="filters">
      <label class="field">
        {{ t('Envie') }}
        <select v-model="filters.mood">
          <option value="any">{{ t('Peu importe') }}</option>
          <option value="new">{{ t('Jamais vu, lu, écouté…') }}</option>
          <option value="loved">{{ t('Déjà aimé') }}</option>
          <option value="similar">{{ t('Ce que j’aime') }}</option>
        </select>
      </label>
      <label class="field">
        {{ t('Genre') }}
        <select v-model="filters.genre">
          <option value="">{{ t('Tous') }}</option>
          <option v-for="g in genres" :key="g" :value="g">{{ g }}</option>
        </select>
      </label>
      <label v-if="timeUseful" class="field">
        {{ t('Temps') }}
        <select v-model="filters.time">
          <option value="any">{{ t('Peu importe') }}</option>
          <option value="court">{{ t('Court') }}</option>
          <option value="moyen">{{ t('Pas trop long') }}</option>
        </select>
      </label>
      <label v-if="filters.media === 'societe'" class="field">
        {{ t('Joueurs') }}
        <select v-model.number="filters.players">
          <option :value="0">{{ t('Peu importe') }}</option>
          <option v-for="n in PLAYER_CHOICES" :key="n" :value="n">{{ n }}</option>
        </select>
      </label>
      <label class="field">
        {{ t('Note') }}
        <select v-model.number="filters.minRating">
          <option :value="0">{{ t('Peu importe') }}</option>
          <option v-for="r in RATING_CHOICES" :key="r" :value="r">{{ t('{n}/100 et plus', { n: r }) }}</option>
        </select>
      </label>
    </div>
    <p v-if="timeHelp" class="small muted">{{ timeHelp }}.</p>
    <p v-if="found.unknownLength" class="small muted">
      {{ t('{n} sans durée connue, écarté(s) par le filtre de temps.', { n: found.unknownLength }) }}
      <RouterLink to="/reglages">{{ t('Compléter mes fiches') }}</RouterLink>
    </p>

    <p v-if="found.unrated" class="small muted">
      {{ t('{n} sans note (ni la tienne ni d’avis extérieurs), écarté(s) par le filtre de note.', { n: found.unrated }) }}
      <RouterLink to="/reglages">{{ t('Compléter mes fiches') }}</RouterLink>
    </p>
    <p v-if="filters.minRating" class="small muted">{{ t('Note : la tienne, sinon la moyenne des avis extérieurs.') }}</p>

    <p v-if="filters.mood === 'similar'" class="small muted">
      <template v-if="found.noFavorites">
        {{
          t(
            'Pas encore de coup de cœur : sur la fiche d’un objet que tu as aimé, touche « Lu / Vu / Écouté / Joué ce soir » ou « Une fois passée », et donne-lui 70/100 ou plus.',
          )
        }}
      </template>
      <template v-else>
        {{ t('Même artiste, auteur, réalisateur ou série que ce que tu as aimé récemment, ou un genre en commun.') }}
      </template>
    </p>
    <p v-if="restarted" class="notice small">{{ t('Tout a été proposé : on recommence.') }}</p>

    <template v-if="loaded || all.length || ready">
      <ul v-if="picks.length" class="picks">
        <li v-for="cd in picks" :key="cd.id" class="card pick">
          <RouterLink :to="{ name: 'cd', params: { id: cd.id } }" class="cover">
            <CoverImage :urls="cd.coverUrls" :photo="cd.coverPhoto" :label="cd.title" :size="96" />
          </RouterLink>
          <div class="stack info">
            <p class="kind small muted"><Icon :name="mediaInfo(mediaOf(cd)).icon" /> {{ mediaInfo(mediaOf(cd)).label }}</p>
            <RouterLink :to="{ name: 'cd', params: { id: cd.id } }" class="title">{{ cd.title }}</RouterLink>
            <p class="small muted">
              {{ creatorOf(cd) }}<template v-if="cd.year"> · {{ cd.year }}</template>
            </p>
            <ul class="reasons">
              <li v-for="r in reasons(cd)" :key="r" class="badge badge-info">{{ r }}</li>
            </ul>
            <p class="small where">
              <Icon name="pin" />
              {{ locationLabel(cd) ?? (cd.noBox ? t('Rangé à part (sans boîte)') : t('Pas encore rangé')) }}
            </p>
            <EnjoyButton :cd="cd" compact />
          </div>
        </li>
      </ul>
      <p v-else-if="all.length" class="notice">{{ t('Rien ne correspond à ces critères.') }}</p>
      <div v-else class="card stack">
        <p>{{ t('Ta collection est vide : scanne quelques objets, et les idées arrivent ici.') }}</p>
        <RouterLink to="/scan" class="btn btn-primary"><Icon name="scan" /> {{ t('Scanner') }}</RouterLink>
      </div>
      <button v-if="found.items.length" class="btn btn-primary" @click="another"><Icon name="dice" /> {{ t('Autre chose') }}</button>
    </template>
  </main>
</template>

<style scoped>
.tonight h1 {
  display: flex;
  align-items: center;
  gap: 10px;
}
.chips {
  display: flex;
  flex-wrap: wrap;
  gap: 8px;
}
.filters {
  display: grid;
  grid-template-columns: repeat(auto-fit, minmax(min(100%, 9rem), 1fr));
  gap: 8px;
}
.picks {
  list-style: none;
  margin: 0;
  padding: 0;
  display: grid;
  grid-template-columns: repeat(auto-fill, minmax(min(100%, 22rem), 1fr));
  gap: 12px;
}
.pick {
  display: flex;
  gap: 14px;
  align-items: flex-start;
}
.cover {
  flex: none;
}
.info {
  gap: 6px;
  min-width: 0;
}
.info p {
  margin: 0;
}
.kind,
.where {
  display: flex;
  align-items: center;
  gap: 6px;
}
.title {
  font-weight: 700;
  font-size: 1.05rem;
  color: var(--text);
  text-decoration: none;
}
.reasons {
  list-style: none;
  margin: 0;
  padding: 0;
  display: flex;
  flex-wrap: wrap;
  gap: 4px;
}
</style>
