<script setup lang="ts">
import Icon from './Icon.vue'
import KeyBenefits, { type KeyService } from './KeyBenefits.vue'
import { ref } from 'vue'
import { saveSetting, settings } from '../services/settings'
import { t } from '../i18n'

// Une clé de service (Discogs, TMDB, RAWG, OMDb, Anthropic) : saisie, enregistrement et test.
// La clé reste sur l'appareil (jamais dans les sauvegardes).

type KeyName = 'discogsToken' | 'tmdbKey' | 'rawgKey' | 'omdbKey' | 'googleBooksKey' | 'anthropicKey' | 'steamKey'

const props = defineProps<{
  name: KeyName
  title: string
  /** À quoi sert la clé, en une ligne. */
  use: string
  url: string
  test: () => Promise<boolean>
  /** Appelé après un test réussi. */
  onOk?: () => void
  /** L'étape propre à ce service, pour le guide « Comment l'obtenir ? » (déjà traduite). */
  step?: string
  /** Tableau « Sans clé / Avec la clé » (Réglages). */
  compare?: KeyService
}>()

const value = ref(settings[props.name])
const show = ref(false)
const status = ref<'' | 'test' | 'ok' | 'ko'>('')

async function save() {
  await saveSetting(props.name, value.value.trim())
  if (!value.value.trim()) {
    status.value = ''
    return
  }
  status.value = 'test'
  status.value = (await props.test()) ? 'ok' : 'ko'
  if (status.value === 'ok') props.onOk?.()
}
</script>

<template>
  <div class="stack key">
    <div class="row head">
      <strong class="grow">{{ title }}</strong>
      <span v-if="settings[name].trim()" class="badge badge-ok">✓</span>
    </div>
    <p class="small muted">
      {{ use }} <a :href="url" target="_blank" rel="noopener">{{ t('Obtenir la clé ↗') }}</a>
    </p>
    <details v-if="compare" class="small guide">
      <summary>{{ t('Sans clé ou avec la clé ?') }}</summary>
      <KeyBenefits :service="compare" class="benefits" />
    </details>
    <!-- Guide en 3 étapes, volontairement générique : les pages des services changent souvent. -->
    <details v-if="step" class="small guide">
      <summary>{{ t('Comment l’obtenir ?') }}</summary>
      <ol>
        <li>{{ t('Ouvre « Obtenir la clé » et crée un compte gratuit (ou connecte-toi).') }}</li>
        <li>{{ step }}</li>
        <li>{{ t('Copie la clé dans le champ ci-dessous, puis touche « Enregistrer et tester ».') }}</li>
      </ol>
    </details>
    <div class="row key-row">
      <input
        v-model="value"
        class="grow key-input"
        :type="show ? 'text' : 'password'"
        autocomplete="off"
        :placeholder="t('Clé {name}', { name: title })"
        :aria-label="t('Clé {name}', { name: title })"
      />
      <button class="btn btn-small" type="button" :aria-label="show ? t('Masquer') : t('Afficher')" @click="show = !show">
        <Icon :name="show ? 'eye-off' : 'eye'" />
      </button>
      <button class="btn btn-small btn-primary" type="button" @click="save">{{ t('Enregistrer et tester') }}</button>
    </div>
    <p v-if="status === 'test'" class="small muted">{{ t('Test…') }}</p>
    <p v-if="status === 'ok'" class="notice notice-ok small">{{ t('Clé valide.') }}</p>
    <p v-if="status === 'ko'" class="notice notice-danger small">{{ t('Clé refusée (ou service injoignable).') }}</p>
  </div>
</template>

<style scoped>
.key {
  gap: 6px;
}
.key p {
  margin: 0;
}
.head {
  flex-wrap: nowrap;
}
/* La clé est longue : le champ prend toute la ligne, les boutons passent dessous. */
.key-row {
  flex-wrap: wrap;
}
.key-input {
  flex: 1 1 100%;
  min-width: 0;
}
.guide summary {
  cursor: pointer;
  color: var(--primary);
}
.benefits {
  margin-top: 6px;
}
.guide ol {
  margin: 6px 0 0;
  padding-left: 20px;
}
</style>
