<script setup lang="ts">
import { computed, ref } from 'vue'
import { mediaInfo, type MediaInfo, type MediaKind } from '../lib/media'
import type { UniverseChoice } from '../services/universeFilter'
import { t } from '../i18n'
import Icon from './Icon.vue'
import UniverseMenu from './UniverseMenu.vue'

// La pastille d'univers, la même partout (demande du 30/12/2026) : dans le bandeau (ScreenBar.vue) et dans les
// formulaires où l'on dit à quel univers appartient ce qu'on cherche ou importe. Un appui ouvre la liste.

const props = defineProps<{
  /** Les univers proposés ; sans eux, la pastille se lit sans se changer. */
  options?: MediaInfo[]
  counts?: Partial<Record<MediaKind, number>>
  any?: boolean
  disabled?: boolean
  /** Bandeau d'un téléphone : l'icône et la couleur, sans le nom. */
  compact?: boolean
}>()
const model = defineModel<UniverseChoice>({ required: true })

const info = computed(() => (model.value === 'any' ? undefined : mediaInfo(model.value)))
const colors = computed(() => info.value && { '--uni': `var(--uni-${info.value.id})`, '--tint-uni': `var(--tint-${info.value.id})` })
const pill = ref<HTMLElement>()
const open = ref(false)
function pick(value: UniverseChoice) {
  open.value = false
  if (value !== model.value) model.value = value
}
</script>

<template>
  <component
    :is="props.options ? 'button' : 'span'"
    ref="pill"
    class="universe"
    :class="{ compact, all: !info }"
    :style="colors"
    :type="props.options ? 'button' : undefined"
    :disabled="(props.options && disabled) || undefined"
    :aria-haspopup="props.options ? 'dialog' : undefined"
    @click="open = !!props.options"
  >
    <Icon v-if="info" :name="info.icon" /><span class="universe-text">{{ info?.label ?? t('Tous') }}</span>
    <template v-if="props.options"
      ><Icon name="chevron-down" class="chevron" /><span class="sr-only">{{ t('changer d’univers') }}</span></template
    >
  </component>
  <UniverseMenu
    v-if="open && props.options && pill"
    :current="model"
    :options="props.options"
    :counts="counts"
    :any="any"
    :anchor="pill"
    @pick="pick"
    @close="open = false"
  />
</template>

<style scoped>
.universe {
  flex: none;
  /* Dans une colonne, la pastille garde sa largeur. */
  align-self: flex-start;
  position: relative;
  display: inline-flex;
  align-items: center;
  gap: 6px;
  min-height: 36px;
  padding: 0 12px;
  border: 0;
  border-radius: 999px;
  background: color-mix(in srgb, var(--tint-uni) var(--tint), var(--bg));
  color: var(--uni);
  font: inherit;
  font-size: 0.9rem;
  font-weight: 700;
  white-space: nowrap;
}
.universe.all {
  background: var(--surface-2);
  color: var(--text);
}
button.universe {
  cursor: pointer;
}
button.universe:disabled {
  opacity: 0.5;
  cursor: default;
}
/* Zone à toucher de 44 px, sans grossir la pastille. */
button.universe::after {
  content: '';
  position: absolute;
  inset: -4px 0;
}
.universe > .ico {
  font-size: 1.2rem;
}
.universe > .chevron {
  font-size: 0.75rem;
}
.compact {
  align-self: center;
  padding: 0 10px;
}
@media (max-width: 599px) {
  .compact:not(.all) .universe-text {
    position: absolute;
    width: 1px;
    height: 1px;
    overflow: hidden;
    clip-path: inset(50%);
  }
}
/* Téléphone plié : tout se resserre. */
@media (max-width: 340px) {
  .compact {
    gap: 4px;
    padding: 0 7px;
  }
}
</style>
