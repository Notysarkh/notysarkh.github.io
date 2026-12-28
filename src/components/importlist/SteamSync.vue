<script setup lang="ts">
import { ref } from 'vue'
import { t } from '../../i18n'
import type { ListTable } from '../../services/listFile'
import { saveSetting, settings } from '../../services/settings'
import { hasSteamKey, readSteam, steamAvailable, testSteamKey } from '../../services/steam'
import ApiKeyField from '../ApiKeyField.vue'
import Icon from '../Icon.vue'

// Lire mes jeux Steam : la clé et le profil sont saisis ici, puis la liste passe par le même écran que les fichiers.

const emit = defineEmits<{ read: [table: ListTable] }>()

const profile = ref(settings.steamId)
const reading = ref(false)
const error = ref('')

async function read() {
  error.value = ''
  reading.value = true
  try {
    const table = await readSteam(profile.value)
    await saveSetting('steamId', profile.value.trim())
    emit('read', table)
  } catch (e) {
    error.value = e instanceof Error ? e.message : t('Steam ne répond pas : réessaie dans un moment.')
  } finally {
    reading.value = false
  }
}
</script>

<template>
  <details class="card group">
    <summary><Icon name="game" /> {{ t('Lire mes jeux Steam') }}</summary>
    <div class="stack group-body">
      <p v-if="!steamAvailable()" class="small">{{ t('Steam se lit seulement dans l’appli Android ou iPhone, pas sur le site.') }}</p>
      <template v-else>
        <ApiKeyField
          name="steamKey"
          title="Steam"
          :use="t('Gratuite. Elle ouvre ton compte en lecture : ne la donne à personne.')"
          url="https://steamcommunity.com/dev/apikey"
          :test="testSteamKey"
          :step="t('Nom de domaine demandé : « localhost » convient. Accepte les conditions.')"
        />
        <form class="stack" @submit.prevent="read">
          <label class="field">
            {{ t('Lien de ton profil Steam') }}
            <input v-model="profile" autocomplete="off" autocapitalize="off" placeholder="steamcommunity.com/id/…" />
          </label>
          <button class="btn btn-primary" type="submit" :disabled="reading || !hasSteamKey() || !profile.trim()">
            <Icon name="download" /> {{ reading ? t('Lecture…') : t('Lire mes jeux') }}
          </button>
        </form>
      </template>
      <p v-if="error" class="notice notice-danger small" role="alert">{{ error }}</p>
    </div>
  </details>
</template>
