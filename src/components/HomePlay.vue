<script setup lang="ts">
import { onBeforeUnmount, onMounted, ref } from 'vue'
import type { Cd } from '../db/types'
import { t } from '../i18n'
import { mediaOf } from '../lib/media'
import type { JellyfinItem, Player } from '../lib/jellyfin'
import { command, findAtHome, listPlayers, playOn } from '../services/jellyfin'
import Icon from './Icon.vue'

// « Chez moi », en haut du volet « Écouter / Regarder » : les lecteurs Jellyfin de la maison, et leurs commandes.
// Monté seulement quand le volet est ouvert et Jellyfin connecté.

/** L'état des lecteurs se relit seul : une télé qu'on allume apparaît, une lecture arrêtée ailleurs disparaît. */
const REFRESH = 3000

const props = defineProps<{ cd: Cd }>()
const found = ref<JellyfinItem | null>()
const players = ref<Player[]>([])
const error = ref('')
/** L'erreur vient d'un bouton : elle reste jusqu'au prochain appui, la relecture ne l'efface pas. */
let refused = false
/** Lecteur à qui on vient de parler : ses boutons attendent la réponse. */
const busy = ref('')
let timer: ReturnType<typeof setTimeout> | undefined
let closed = false

const say = (e: unknown) => (error.value = e instanceof Error ? e.message : String(e))

async function refresh() {
  clearTimeout(timer)
  if (closed || !found.value) return
  try {
    // Appli réduite : inutile d'interroger le serveur.
    if (!document.hidden) {
      const list = await listPlayers(props.cd, found.value.Id)
      if (closed) return
      players.value = list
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
    await refresh()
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
const play = (p: Player) => run(p, () => playOn(p.id, found.value!.Id))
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
    <ul v-if="found && players.length">
      <li v-for="p in players" :key="p.id" class="player">
        <div class="name">
          <strong>{{ p.name }}</strong>
          <span v-if="p.playing" class="small muted now">{{ p.playing }}</span>
        </div>
        <button v-if="!p.mine" type="button" class="btn btn-small btn-primary" :disabled="!!busy" @click="play(p)">
          <Icon name="play" /> {{ t('Lire ici') }}
        </button>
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
.player {
  display: flex;
  align-items: center;
  gap: 8px;
}
.name {
  display: flex;
  flex: 1;
  flex-direction: column;
  min-width: 0;
}
.name > * {
  overflow: hidden;
  white-space: nowrap;
  text-overflow: ellipsis;
}
</style>
