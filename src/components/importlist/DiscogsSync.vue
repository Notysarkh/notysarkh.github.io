<script setup lang="ts">
import { computed, ref } from 'vue'
import { t } from '../../i18n'
import { hasDiscogsToken } from '../../services/discogs'
import { accountError, readAccount, type DiscogsAccount } from '../../services/discogsAccount'
import Icon from '../Icon.vue'
import KeyPrompt from '../KeyPrompt.vue'

// Synchroniser avec le compte Discogs (musique) : lit le compte, puis l'écran propose de récupérer ou d'envoyer.

defineProps<{ open?: boolean }>()
const emit = defineEmits<{ receive: [account: DiscogsAccount]; send: [account: DiscogsAccount] }>()

// Lu en direct : la clé peut être saisie sur cet écran même.
const withToken = computed(() => hasDiscogsToken())
const tokenAsked = ref(false)
/** Lecture du compte en cours : pour récupérer (« lire ») ou pour envoyer. */
const syncing = ref<'' | 'lire' | 'envoyer'>('')
const syncError = ref('')
const syncPage = ref<{ page: number; pages: number } | null>(null)
const syncLabel = computed(() =>
  syncPage.value ? t('Lecture de ta collection… {page} / {pages}', syncPage.value) : t('Connexion à Discogs…'),
)

async function sync(mode: 'lire' | 'envoyer') {
  // Sans jeton, les boutons restent là et proposent de le saisir.
  if (!withToken.value) {
    tokenAsked.value = true
    return
  }
  syncError.value = ''
  syncing.value = mode
  syncPage.value = null
  try {
    const account = await readAccount((page, pages) => (syncPage.value = { page, pages }))
    if (mode === 'lire') emit('receive', account)
    else emit('send', account)
  } catch {
    syncError.value = accountError()
  } finally {
    syncing.value = ''
    syncPage.value = null
  }
}
</script>

<template>
  <details class="card group" :open="open">
    <summary><Icon name="disc" /> {{ t('Synchroniser avec Discogs') }}</summary>
    <div class="stack group-body">
      <button class="btn btn-primary" :disabled="!!syncing" @click="sync('lire')">
        <Icon name="download" />
        {{ syncing === 'lire' ? syncLabel : t('Récupérer depuis Discogs') }}
      </button>
      <button class="btn" :disabled="!!syncing" @click="sync('envoyer')">
        <Icon name="upload" />
        {{ syncing === 'envoyer' ? syncLabel : t('Envoyer vers Discogs') }}
      </button>
      <template v-if="!withToken">
        <KeyPrompt
          v-if="tokenAsked"
          service="discogs"
          :why="t('Ton jeton Discogs (gratuit) permet de récupérer ta collection Discogs et d’y envoyer tes disques.')"
        />
        <p class="small muted">
          {{ t('Sans jeton : exporte ta collection sur discogs.com (Collection → Exporter), puis importe le fichier.') }}
        </p>
        <RouterLink to="/importer" class="btn btn-small"><Icon name="file-up" /> {{ t('Importer une liste') }}</RouterLink>
      </template>
      <p v-if="syncError" class="notice notice-danger small" role="alert">{{ syncError }}</p>
    </div>
  </details>
</template>
