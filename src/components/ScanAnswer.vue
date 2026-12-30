<script setup lang="ts">
import type { IconName } from '../lib/icons'
import Icon from './Icon.vue'

// La réponse à un scan, posée en bas de l'image de la caméra : le reste de l'écran est trop bas pour la montrer.
// Les lecteurs d'écran ont la leur à part (role="status" dans l'écran), d'où aria-hidden.

/** `ok` : réponse en vert. `icon` : à défaut, ✓ ou attention selon `ok`. */
defineProps<{ ok: boolean; icon?: IconName; text: string; detail?: string }>()
</script>

<template>
  <div class="answer" aria-hidden="true">
    <Icon :name="icon ?? (ok ? 'check' : 'warning')" class="sign" :class="{ ok, warn: !ok && !icon }" />
    <div class="words">
      <strong>{{ text }}</strong>
      <span v-if="detail">{{ detail }}</span>
    </div>
  </div>
</template>

<style scoped>
.answer {
  position: absolute;
  left: 8px;
  right: 8px;
  bottom: 8px;
  display: flex;
  align-items: center;
  gap: 12px;
  padding: 8px 12px;
  border-radius: var(--radius-sm);
  background: var(--bg);
  color: var(--text);
  line-height: 1.25;
  /* « Touchez pour scanner le suivant » est dessous : l'appui doit l'atteindre. */
  pointer-events: none;
}
.sign {
  flex: none;
  font-size: 1.6rem;
}
.sign.ok {
  color: var(--ok);
}
.sign.warn {
  color: var(--warn);
}
.words {
  min-width: 0;
}
.words strong {
  display: block;
}
.words span {
  display: block;
  overflow: hidden;
  white-space: nowrap;
  text-overflow: ellipsis;
  font-size: 0.85rem;
  color: var(--muted);
}
</style>
