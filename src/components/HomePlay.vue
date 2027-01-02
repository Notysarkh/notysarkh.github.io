<script setup lang="ts">
import { computed, onBeforeUnmount, onMounted, ref } from 'vue'
import { useRoute } from 'vue-router'
import type { Cd } from '../db/types'
import { t } from '../i18n'
import { mediaOf } from '../lib/media'
import { episodeChoice, seasonsOfItem, TICKS, type Player } from '../lib/jellyfin'
import { command, findAtHome, listPlayers, playOn, type AtHome } from '../services/jellyfin'
import { played, seePlayers } from '../services/nowPlaying'
import { opensHere, watchHere } from '../services/openMedia'
import { fmtMinutes } from '../services/tonight'
import Icon from './Icon.vue'
import PlayerTuning from './PlayerTuning.vue'

// « Chez moi », en haut du volet « Écouter / Regarder » : les lecteurs Jellyfin de la maison, et leurs commandes.
// Monté seulement quand le volet est ouvert et Jellyfin connecté.

/** L'état des lecteurs se relit seul : une télé qu'on allume apparaît, une lecture arrêtée ailleurs disparaît. */
const REFRESH = 3000

const props = defineProps<{
  cd: Cd
  /** Épisode touché sur la fiche : il est proposé d'office. */
  episode?: number
}>()
/** L'épisode demandé n'est pas dans Jellyfin : on le dit, sans en lancer un autre à sa place. */
const absent = ref(false)
const found = ref<AtHome | null>()
/** Film de la saga ou épisode à lancer. */
const picked = ref('')
const players = ref<Player[]>([])
const error = ref('')
/** L'erreur vient d'un bouton : elle reste jusqu'au prochain appui, la relecture ne l'efface pas. */
let refused = false
/** Lecteur à qui on vient de parler : ses boutons attendent la réponse. */
const busy = ref('')
let timer: ReturnType<typeof setTimeout> | undefined
let closed = false

const choices = computed(() => found.value?.choices ?? [])
const seasons = computed(() => [...new Set(choices.value.map((c) => c.season))].filter((n) => n !== undefined))
const season = computed(() => choices.value.find((c) => c.id === picked.value)?.season)
const listed = computed(() => choices.value.filter((c) => c.season === season.value))
const seasonName = (n: number) => (n ? t('Saison {n}', { n }) : t('Épisodes spéciaux'))
/** Changer de saison propose son premier épisode pas encore vu. */
function pickSeason(n: number) {
  const list = choices.value.filter((c) => c.season === n)
  picked.value = (list.find((c) => !c.seen) ?? list[0]).id
}

const say = (e: unknown) => (error.value = e instanceof Error ? e.message : String(e))

async function refresh() {
  clearTimeout(timer)
  if (closed || !found.value) return
  try {
    // Appli réduite : inutile d'interroger le serveur.
    if (!document.hidden) {
      const list = await listPlayers(props.cd)
      if (closed) return
      players.value = list
      seePlayers(list)
      if (!refused) error.value = ''
    }
  } catch (e) {
    say(e)
  }
  if (!closed) {
    clearTimeout(timer)
    timer = setTimeout(refresh, REFRESH)
  }
}
async function look() {
  error.value = ''
  found.value = undefined
  try {
    found.value = (await findAtHome(props.cd)) ?? null
    const wanted = props.episode === undefined ? undefined : episodeChoice(choices.value, seasonsOfItem(props.cd)[0] ?? 1, props.episode)
    absent.value = !!found.value && props.episode !== undefined && !wanted
    picked.value = (wanted ?? found.value?.first)?.id ?? ''
    await refresh()
    // Un film du coffret ou un épisode passe déjà : c'est lui qu'on montre.
    if (props.episode !== undefined) return
    const now = choices.value.find((c) => players.value.some((p) => p.ids.includes(c.id)))
    if (now) picked.value = now.id
  } catch (e) {
    say(e)
  }
}
async function run(player: Player, action: () => Promise<void>) {
  busy.value = player.id
  error.value = ''
  refused = false
  try {
    await action()
    // Le lecteur met un instant à obéir, puis à le dire au serveur.
    await new Promise((r) => setTimeout(r, 900))
    busy.value = ''
    await refresh()
  } catch (e) {
    refused = true
    say(e)
  } finally {
    busy.value = ''
  }
}
const route = useRoute()
/** Film ou épisode commencé : reprendre là, ou du début. */
const startedAt = computed(() => choices.value.find((c) => c.id === picked.value)?.at)
const play = (p: Player, at?: number) =>
  run(p, async () => {
    const choice = choices.value.find((c) => c.id === picked.value)!
    await playOn(p.id, choice.id, at)
    void played(p, choice, props.cd, route.fullPath)
  })
/** Ce téléphone : le film ou l'épisode s'ouvre dans une appli vidéo déjà installée. Un album y perdrait ses autres titres. */
const PHONE = 'phone'
const here = computed(() => opensHere() && mediaOf(props.cd) === 'video' && !!choices.value.length)
const resumeLabel = (at: number) => t('Reprendre à {time}', { time: fmtMinutes(Math.floor(at / TICKS / 60)) })
async function open(at = 0) {
  const choice = choices.value.find((c) => c.id === picked.value)!
  busy.value = PHONE
  error.value = ''
  refused = false
  try {
    // Un épisode porte aussi le nom de sa série.
    const title = choice.season === undefined ? choice.label : `${props.cd.title} · ${choice.label}`
    // De retour de l'appli vidéo : « Reprendre à » dit le nouvel endroit.
    if ((await watchHere(choice.id, title, at, choice.length)) && !closed) {
      const again = await findAtHome(props.cd)
      if (again) found.value = again
    }
  } catch (e) {
    refused = true
    say(e)
  } finally {
    busy.value = ''
  }
}
const send = (p: Player, what: Parameters<typeof command>[1]) => run(p, () => command(p.id, what))

onMounted(look)
onBeforeUnmount(() => {
  closed = true
  clearTimeout(timer)
})
</script>

<template>
  <section class="home" :aria-label="t('Chez moi')">
    <h3><Icon name="home" /> {{ t('Chez moi') }}</h3>
    <p v-if="error" class="small error" role="alert">
      {{ error }} <button v-if="found === undefined" type="button" class="btn btn-small" @click="look">{{ t('Réessayer') }}</button>
    </p>
    <p v-else-if="found === undefined" class="small muted" role="status">{{ t('Recherche dans Jellyfin…') }}</p>
    <p v-else-if="found === null" class="small muted">{{ t('Pas trouvé dans Jellyfin.') }}</p>
    <p v-else-if="!players.length" class="small muted" role="status">{{ t('Aucun lecteur : ouvre Jellyfin sur ta télé.') }}</p>
    <p v-if="absent" class="small muted absent" role="status">
      {{ t('L’épisode {n} n’est pas dans Jellyfin.', { n: episode! }) }}
    </p>
    <div v-if="choices.length > 1" class="pick">
      <select
        v-if="seasons.length > 1"
        :value="season"
        :aria-label="t('Saison')"
        @change="pickSeason(Number(($event.target as HTMLSelectElement).value))"
      >
        <option v-for="n in seasons" :key="n" :value="n">{{ seasonName(n) }}</option>
      </select>
      <select v-model="picked" class="what" :aria-label="season === undefined ? t('Film') : t('Épisode')">
        <option v-for="c in listed" :key="c.id" :value="c.id">{{ c.seen ? `✓ ${c.label}` : c.label }}</option>
      </select>
    </div>
    <ul v-if="found && (players.length || here)">
      <li v-if="here" class="player">
        <div class="name" :class="{ alone: startedAt }">
          <strong>{{ t('Ce téléphone') }}</strong>
        </div>
        <button v-if="startedAt" type="button" class="btn btn-small btn-primary" :disabled="!!busy" @click="open(startedAt)">
          <Icon name="play" /> {{ resumeLabel(startedAt) }}
        </button>
        <button type="button" class="btn btn-small" :class="{ 'btn-primary': !startedAt }" :disabled="!!busy" @click="open()">
          <Icon v-if="!startedAt" name="play" /> {{ startedAt ? t('Depuis le début') : t('Ouvrir') }}
        </button>
      </li>
      <li v-for="p in players" :key="p.id" class="player">
        <div class="name" :class="{ alone: startedAt && !p.ids.includes(picked) }">
          <strong>{{ p.name }}</strong>
          <span v-if="p.playing" class="small muted now">{{ p.playing }}</span>
        </div>
        <template v-if="!p.ids.includes(picked)">
          <button v-if="startedAt" type="button" class="btn btn-small btn-primary" :disabled="!!busy" @click="play(p, startedAt)">
            <Icon name="play" /> {{ resumeLabel(startedAt) }}
          </button>
          <button
            type="button"
            class="btn btn-small"
            :class="{ 'btn-primary': !startedAt }"
            :disabled="!!busy"
            @click="play(p, startedAt && 0)"
          >
            <Icon v-if="!startedAt" name="play" /> {{ startedAt ? t('Depuis le début') : t('Lire ici') }}
          </button>
        </template>
        <template v-if="p.playing">
          <button
            type="button"
            class="btn btn-small"
            :disabled="!!busy"
            :aria-label="p.paused ? t('Reprendre') : t('Pause')"
            @click="send(p, 'PlayPause')"
          >
            <Icon :name="p.paused ? 'play' : 'pause'" />
          </button>
          <button
            v-if="mediaOf(cd) === 'cd'"
            type="button"
            class="btn btn-small"
            :disabled="!!busy"
            :aria-label="t('Titre suivant')"
            @click="send(p, 'NextTrack')"
          >
            <Icon name="next" />
          </button>
          <button type="button" class="btn btn-small" :disabled="!!busy" :aria-label="t('Arrêter')" @click="send(p, 'Stop')">
            <Icon name="stop" />
          </button>
        </template>
        <PlayerTuning v-if="p.playing" :player="p" class="tuning" />
      </li>
    </ul>
  </section>
</template>

<style scoped>
/* Hauteur d'un lecteur, dès la recherche : les liens du dessous ne descendent pas sous le doigt. */
.home {
  min-height: 76px;
}
h3 {
  display: flex;
  align-items: center;
  gap: 6px;
  margin: 6px 0;
  font-size: 0.85rem;
  font-weight: 600;
  color: var(--muted);
}
p {
  margin: 0;
}
.absent {
  margin-bottom: 8px;
}
.pick {
  display: flex;
  gap: 8px;
  margin-bottom: 8px;
}
.pick select {
  flex: none;
  width: auto;
  min-width: 0;
}
/* Le titre prend toute la place que la saison laisse. */
.pick .what {
  flex: 1 1 0;
}
.error {
  color: var(--danger);
}
ul {
  display: flex;
  flex-direction: column;
  gap: 8px;
  margin: 0;
  padding: 0;
  list-style: none;
}
/* Les réglages, sur leur propre ligne. */
.tuning {
  flex: 1 0 100%;
}
.player {
  display: flex;
  flex-wrap: wrap;
  align-items: center;
  gap: 8px;
}
.name {
  display: flex;
  flex: 1;
  flex-direction: column;
  min-width: 0;
}
/* Deux boutons larges : le nom passe au-dessus, sinon il serait coupé (« Ce té… »). */
.name.alone {
  flex-basis: 100%;
}
.name > * {
  overflow: hidden;
  white-space: nowrap;
  text-overflow: ellipsis;
}
</style>
