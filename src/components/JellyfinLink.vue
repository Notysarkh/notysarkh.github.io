<script setup lang="ts">
import { onBeforeUnmount, ref, shallowRef } from 'vue'
import { t } from '../i18n'
import { finishLink, jellyfinAvailable, startLink, unlink, type PendingLink } from '../services/jellyfin'
import { forgetPlaying } from '../services/nowPlaying'
import { settings } from '../services/settings'
import Icon from './Icon.vue'

// Réglages : relier l'appli au serveur Jellyfin de la maison, par sa connexion rapide (aucun mot de passe tapé ici).

/** Durée de vie d'un code chez Jellyfin : dix minutes. */
const LIFE = 10 * 60_000

/** Relié à l'instant : l'écran « Jellyfin » lit alors la bibliothèque. */
const emit = defineEmits<{ linked: [] }>()

const address = ref(settings.jellyfin?.url ?? '')
// shallowRef : comparée telle quelle dans wait().
const pending = shallowRef<PendingLink>()
const working = ref(false)
const error = ref('')
let timer: ReturnType<typeof setTimeout> | undefined

const say = (e: unknown) => (error.value = e instanceof Error ? e.message : String(e))
function stop() {
  clearTimeout(timer)
  pending.value = undefined
}
async function connect() {
  stop()
  error.value = ''
  working.value = true
  try {
    const p = await startLink(address.value)
    pending.value = p
    wait(p, Date.now() + LIFE)
  } catch (e) {
    say(e)
  } finally {
    working.value = false
  }
}
function wait(p: PendingLink, until: number) {
  timer = setTimeout(async () => {
    // Un autre code a été demandé, ou l'écran a été quitté.
    if (pending.value !== p) return
    try {
      if (await finishLink(p)) {
        emit('linked')
        return stop()
      }
      error.value = ''
    } catch (e) {
      say(e)
    }
    if (pending.value !== p) return
    if (Date.now() < until) return wait(p, until)
    stop()
    error.value = t('Code expiré : touche « Connecter » pour en avoir un autre.')
  }, 2000)
}
async function forget() {
  await forgetPlaying()
  await unlink()
  error.value = ''
}
onBeforeUnmount(stop)
</script>

<template>
  <p v-if="!jellyfinAvailable()" class="small">
    {{ t('Jellyfin se commande seulement depuis l’appli Android ou iPhone, pas depuis le site.') }}
  </p>
  <template v-else-if="settings.jellyfin">
    <div class="row linked">
      <span class="grow">
        <strong>{{ settings.jellyfin.server }}</strong> <span class="small muted">{{ settings.jellyfin.user }}</span>
      </span>
      <button type="button" class="btn btn-small" @click="forget">{{ t('Déconnecter') }}</button>
    </div>
    <RouterLink to="/jellyfin" class="btn"><Icon name="layers" /> {{ t('Comparer à ma collection') }}</RouterLink>
  </template>
  <template v-else>
    <form class="stack" @submit.prevent="connect">
      <label class="field">
        {{ t('Adresse du serveur') }}
        <input v-model="address" inputmode="url" autocomplete="off" autocapitalize="off" spellcheck="false" placeholder="192.168.1.20" />
      </label>
      <button class="btn btn-primary" type="submit" :disabled="working || !address.trim()">
        {{ working ? t('Connexion…') : t('Connecter') }}
      </button>
    </form>
    <div v-if="pending" class="code" role="status">
      <strong class="digits">{{ pending.code }}</strong>
      <p class="small"><Icon name="clock" /> {{ t('Tape ce code dans Jellyfin : ton profil, puis « Connexion rapide ».') }}</p>
    </div>
  </template>
  <p v-if="error" class="notice notice-danger small" role="alert">{{ error }}</p>
</template>

<style scoped>
.linked {
  align-items: center;
}
.code {
  text-align: center;
}
.digits {
  font-size: 2rem;
  letter-spacing: 0.15em;
}
</style>
