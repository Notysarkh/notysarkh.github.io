<script setup lang="ts">
import Icon from './Icon.vue'
import KeyPrompt from './KeyPrompt.vue'
import { computed } from 'vue'
import { currentReader, averageClaudeCostUsd, phoneReaderAvailable, setReader, type PhotoReader } from '../services/photoReader'
import { hasAnthropicKey } from '../services/vision'
import { locale, t } from '../i18n'

// Le choix « qui lit les photos » : le téléphone (gratuit, appli Android) ou Claude (plus précis, clé).
// Les deux options restent toujours visibles : celle qui ne peut pas lire ici explique pourquoi et propose la solution.

const props = defineProps<{
  /** Ce que la lecture apporte sur cet écran (pour l'encart de la clé). */
  why: string
  /** Version courte (Scanner) : pas de texte d'explication sous les boutons. */
  compact?: boolean
}>()

const reader = computed<PhotoReader>(() => currentReader())
const phoneOk = phoneReaderAvailable()

/** Coût réel moyen d'une photo sur cet appareil, sinon l'ordre de grandeur. */
const cost = computed(() => {
  const avg = averageClaudeCostUsd()
  if (avg === undefined || avg < 0.01) return t('moins d’un centime la photo')
  const amount = new Intl.NumberFormat(locale(), { style: 'currency', currency: 'USD', maximumFractionDigits: 3 }).format(avg)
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
        <template v-if="!props.compact">{{ t('Gratuit, sans clé, sans internet. Moins sûr sur les titres abîmés ou stylisés.') }}</template>
      </p>
      <p v-else class="notice notice-warn small">
        {{ t('La lecture sur le téléphone n’existe que dans l’appli Android. Ici, choisis Claude, ou scanne le code-barres.') }}
      </p>
    </template>
    <template v-else>
      <p v-if="hasAnthropicKey()" class="small muted">
        <template v-if="!props.compact">{{ t('Plus précis : logos, titres stylisés, japonais.') }} </template>{{
          t('Avec ta clé : {cost}.', { cost })
        }}
      </p>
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
</style>
