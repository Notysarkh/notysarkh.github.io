<script setup lang="ts">
import Icon from './Icon.vue'
import KeyPrompt from './KeyPrompt.vue'
import { computed, onMounted, ref } from 'vue'
import { currentReader, averageClaudeCostUsd, phoneReaderAvailable, setReader, type PhotoReader } from '../services/photoReader'
import { hasAnthropicKey } from '../services/vision'
import { demo, demoReady, prefetchDemoToken } from '../services/demo'
import { locale, plural, t } from '../i18n'

// Le choix « qui lit les photos » : le téléphone (gratuit, appli Android) ou Claude (plus précis, clé).
// Les deux options restent toujours visibles : celle qui ne peut pas lire ici explique pourquoi et propose la solution.

const props = defineProps<{
  /** Ce que la lecture apporte sur cet écran (pour l'encart de la clé). */
  why: string
  /** Version courte (Scanner) : pas de texte d'explication sous les boutons. */
  compact?: boolean
  /** Réglages : pas de lecture prévue, donc pas de jeton anti-robot préparé. */
  noPrefetch?: boolean
}>()

const reader = computed<PhotoReader>(() => currentReader())
/** Lectures offertes restantes : l'encart de la clé s'ouvre seulement si on le demande. */
const keyOpen = ref(false)
// Lecture offerte : la vérification anti-robot se prépare pendant qu'on cadre la photo.
onMounted(() => {
  if (reader.value === 'claude' && !hasAnthropicKey() && !props.noPrefetch) prefetchDemoToken()
})
function openKey() {
  keyOpen.value = true
}
const phoneOk = phoneReaderAvailable()

/** Coût réel moyen d'une photo sur cet appareil, sinon l'ordre de grandeur. */
const cost = computed(() => {
  const avg = averageClaudeCostUsd()
  if (avg === undefined || avg < 0.0005) return t('environ 1 centime pour 50 photos')
  const amount = new Intl.NumberFormat(locale(), { style: 'currency', currency: 'USD', maximumFractionDigits: 4 }).format(avg)
  return t('environ {amount} la photo', { amount })
})
</script>

<template>
  <div class="stack reader">
    <div class="segmented" role="radiogroup" :aria-label="t('Qui lit les photos')">
      <button
        type="button"
        role="radio"
        :aria-checked="reader === 'telephone'"
        :class="{ on: reader === 'telephone' }"
        @click="setReader('telephone')"
      >
        <Icon name="phone" /> {{ t('Téléphone') }}
      </button>
      <button
        type="button"
        role="radio"
        :aria-checked="reader === 'claude'"
        :class="{ on: reader === 'claude' }"
        @click="setReader('claude')"
      >
        <Icon name="new" /> {{ t('Claude') }}
      </button>
    </div>

    <template v-if="reader === 'telephone'">
      <p v-if="phoneOk" class="small muted">
        {{ props.compact ? t('Gratuit, sans clé.') : t('Gratuit, sans clé, sans internet. Moins sûr sur les titres abîmés ou stylisés.') }}
      </p>
      <p v-else class="notice notice-warn small">
        {{ t('La lecture sur le téléphone n’existe que dans l’appli Android. Ici, choisis Claude, ou scanne le code-barres.') }}
      </p>
    </template>
    <template v-else>
      <!-- Les deux phrases sont séparées par une vraie espace (Vue retire celle qui suit une balise). -->
      <p v-if="hasAnthropicKey()" class="small muted">
        {{ props.compact ? '' : `${t('Plus précis : logos, titres stylisés, japonais.')} ` }}{{ t('Avec ta clé : {cost}.', { cost }) }}
      </p>
      <template v-else-if="demoReady() && !keyOpen">
        <p class="small">
          <Icon name="new" />
          {{
            plural(demo.left, '{n} lecture offerte pour essayer Claude, sans clé.', '{n} lectures offertes pour essayer Claude, sans clé.')
          }}
          <button type="button" class="link" @click="openKey">{{ t('J’ai déjà ma clé') }}</button>
        </p>
      </template>
      <KeyPrompt v-else service="anthropic" :why="props.why" />
    </template>
  </div>
</template>

<style scoped>
.reader {
  gap: 6px;
}
.reader p {
  margin: 0;
}
.segmented {
  align-self: flex-start;
}
.link {
  font: inherit;
  color: var(--accent-text);
  text-decoration: underline;
  background: none;
  border: 0;
  padding: 0;
  cursor: pointer;
}
</style>
