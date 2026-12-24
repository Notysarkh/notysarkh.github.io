<script setup lang="ts">
import Icon from './Icon.vue'
import ApiKeyField from './ApiKeyField.vue'
import KeyBenefits from './KeyBenefits.vue'
import { testAnthropicKey } from '../services/vision'
import { testTmdbKey } from '../services/tmdb'
import { testRawgKey } from '../services/rawg'
import { testToken } from '../services/discogs'
import { demo, demoConfigured, demoPaused, DEMO_SCANS } from '../services/demo'
import { isIosApp } from '../lib/device'
import { plural, t } from '../i18n'

// Une fonction qui a besoin d'une clé : on la montre quand même, et on propose de saisir la clé ici même
// (pas de détour par les Réglages). Dès que la clé est enregistrée, l'écran qui l'utilise se débloque.

const props = defineProps<{
  service: 'anthropic' | 'tmdb' | 'rawg' | 'discogs'
  /** Ce que la clé débloque ici, en une phrase (déjà traduite). */
  why: string
}>()

const FIELDS = {
  anthropic: {
    name: 'anthropicKey',
    title: 'Anthropic',
    url: 'https://console.anthropic.com/settings/keys',
    test: testAnthropicKey,
    // Appli iPhone : pas d'invitation à payer ailleurs (règle 3.1.1 d'Apple) ; le coût reste dit juste au-dessus.
    step: () =>
      isIosApp()
        ? t('Crée une clé API sur ton compte Anthropic.')
        : t('Ajoute un peu de crédit (payant, environ 1 centime pour 50 photos), puis crée une clé API.'),
    cost: () => t('Payant : environ 1 centime pour 50 photos. Les photos sont envoyées à Anthropic.'),
  },
  tmdb: {
    name: 'tmdbKey',
    title: 'TMDB',
    url: 'https://www.themoviedb.org/settings/api',
    test: testTmdbKey,
    step: () => t('Réglages du compte : demande une clé API d’usage personnel (gratuit).'),
    cost: () => t('Gratuite, en 2 minutes.'),
  },
  rawg: {
    name: 'rawgKey',
    title: 'RAWG',
    url: 'https://rawg.io/apidocs',
    test: testRawgKey,
    step: () => t('Demande une clé API gratuite (nom d’appli : « Mediamwa »).'),
    cost: () => t('Gratuite, en 2 minutes.'),
  },
  discogs: {
    name: 'discogsToken',
    title: 'Discogs',
    url: 'https://www.discogs.com/settings/developers',
    test: testToken,
    step: () => t('Réglages développeur : génère un jeton personnel (« token »).'),
    cost: () => t('Gratuite, en 2 minutes.'),
  },
} as const

const f = FIELDS[props.service]
</script>

<template>
  <section class="card stack key-prompt">
    <p class="lead">
      <Icon name="key" /> <strong>{{ t('Il manque ta clé {name}', { name: f.title }) }}</strong>
    </p>
    <!-- Après les lectures offertes : le bilan, pour donner envie de continuer avec sa clé. -->
    <template v-if="service === 'anthropic' && demoConfigured()">
      <p v-if="demo.left === 0" class="notice notice-ok small">
        {{
          plural(
            demo.items,
            'Tu as utilisé tes {total} lectures offertes ({n} objet lu). Continue avec ta propre clé :',
            'Tu as utilisé tes {total} lectures offertes ({n} objets lus). Continue avec ta propre clé :',
            { total: DEMO_SCANS },
          )
        }}
      </p>
      <p v-else-if="demoPaused()" class="notice small">
        {{ t('Les lectures offertes sont épuisées pour le moment : réessaie plus tard, ou ajoute ta clé Anthropic.') }}
      </p>
    </template>
    <p class="small">{{ why }} {{ f.cost() }}</p>
    <KeyBenefits :service="service" />
    <ApiKeyField :name="f.name" :title="f.title" :use="''" :url="f.url" :test="f.test" :step="f.step()" />
  </section>
</template>

<style scoped>
.key-prompt {
  border: 2px solid var(--warn, #e8b04b);
}
.lead,
.key-prompt p {
  margin: 0;
}
</style>
