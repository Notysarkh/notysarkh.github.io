<script setup lang="ts">
import { computed } from 'vue'
import { db } from '../db/database'
import type { Cd, PileStatus, PlayStatus } from '../db/types'
import { mediaOf } from '../lib/media'
import { PLAY_LABELS } from '../lib/gameInfo'
import { pileLabel, pileOf, pileStatusesFor, setPileStatus } from '../services/pile'
import { t } from '../i18n'

// Fiche : où j'en suis. Livre (à lire, en cours, lu), film (à voir, vu), jeu vidéo (jamais joué, en cours, terminé,
// fini à 100 %). Un appui sur le choix actif l'enlève.

const props = defineProps<{ cd: Cd }>()

const media = computed(() => mediaOf(props.cd))
const isGame = computed(() => media.value === 'jeu')
const PLAY_ORDER: PlayStatus[] = ['jamais', 'en_cours', 'termine', 'cent']

const choices = computed<{ key: string; label: string }[]>(() =>
  isGame.value
    ? PLAY_ORDER.map((s) => ({ key: s, label: PLAY_LABELS[s] }))
    : pileStatusesFor(media.value).map((s) => ({ key: s, label: pileLabel(media.value, s) })),
)
const current = computed<string | undefined>(() => (isGame.value ? props.cd.playStatus : pileOf(props.cd)))

function choose(key: string) {
  if (isGame.value) {
    const next = props.cd.playStatus === key ? undefined : (key as PlayStatus)
    // updatedAt : sinon le changement ne passe pas à l'autre téléphone du foyer.
    void db.cds.update(props.cd.id, { playStatus: next, updatedAt: Date.now() })
    return
  }
  // « Lu » déduit de l'historique (rien de noté) : un appui le note, il ne peut pas l'enlever.
  void setPileStatus(props.cd.id, props.cd.pileStatus === key ? undefined : (key as PileStatus))
}
</script>

<template>
  <div v-if="choices.length" class="segmented pile-switch" :class="{ game: isGame }" role="radiogroup" :aria-label="t('Où j’en suis')">
    <button
      v-for="c in choices"
      :key="c.key"
      type="button"
      role="radio"
      :aria-checked="current === c.key"
      :class="{ on: current === c.key }"
      @click="choose(c.key)"
    >
      {{ c.label }}
    </button>
  </div>
</template>

<style scoped>
.pile-switch {
  margin: 8px 0 4px;
}
.pile-switch button {
  padding: 0 10px;
  white-space: nowrap;
}
/* Quatre choix pour un jeu : plus serré pour tenir sur la largeur d'un téléphone. */
.pile-switch.game {
  max-width: 100%;
  overflow-x: auto;
}
.pile-switch.game button {
  padding: 0 6px;
  font-size: 0.8rem;
}
</style>
