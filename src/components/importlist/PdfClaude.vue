<script setup lang="ts">
import Icon from '../Icon.vue'
import KeyPrompt from '../KeyPrompt.vue'
import RunProgress from './RunProgress.vue'
import { computed, onUnmounted, ref } from 'vue'
import type { MediaKind } from '../../lib/media'
import { demo, demoStepLabel } from '../../services/demo'
import type { ListTable } from '../../services/listFile'
import { beginCountedWork } from '../../services/longWork'
import { readPdfWithClaude } from '../../services/pdfList'
import { canReadWithClaude, hasAnthropicKey } from '../../services/vision'
import { plural, t } from '../../i18n'

// PDF scanné, ou tableau mal lu : Claude lit les pages en image. Rien ne part sans appui sur le bouton. Le bouton reste
// visible sans clé ; il propose alors les lectures offertes (une par page), puis la saisie d'une clé.

const props = defineProps<{ buffer: ArrayBuffer; pages: number; media: MediaKind; scan: boolean }>()
const emit = defineEmits<{ read: [table: ListTable] }>()

/** Sans clé : pas plus de pages que de lectures offertes restantes. */
const count = computed(() => (hasAnthropicKey() || !canReadWithClaude() ? props.pages : Math.min(props.pages, demo.left)))
const keyAsked = ref(false)
const error = ref('')
const running = ref(false)
const stop = ref(false)
const done = ref(0)
const total = ref(0)
// Écran quitté : la lecture s'arrête après la page en cours, les suivantes ne sont pas dépensées.
onUnmounted(() => (stop.value = true))

async function read() {
  error.value = ''
  if (!canReadWithClaude()) {
    keyAsked.value = true
    return
  }
  running.value = true
  stop.value = false
  done.value = 0
  total.value = count.value
  const end = beginCountedWork({ done, total, stop }, (p) => t('Lecture du PDF : {done} / {total}', p))
  try {
    const table = await readPdfWithClaude(
      props.buffer,
      props.media,
      { count: total.value, total: props.pages },
      { onPage: (n) => (done.value = n), stopped: () => stop.value },
    )
    if (table.rows.length) emit('read', table)
    else if (!stop.value) error.value = t('Aucune ligne trouvée dans ce PDF.')
  } catch (e) {
    error.value = e instanceof Error ? t(e.message) : t('Lecture impossible.')
  } finally {
    end()
    running.value = false
  }
}
</script>

<template>
  <div class="stack claude">
    <RunProgress
      v-if="running"
      :label="`${plural(total, '{done} / {n} page', '{done} / {n} pages', { done })} ${demoStepLabel()}`"
      :done="done"
      :total="total"
      @stop="stop = true"
    />
    <template v-else>
      <button class="btn" :class="{ 'btn-primary': scan }" @click="read">
        <Icon name="new" />
        {{ scan ? t('Lire avec Claude') : t('Mal lu ? Lire avec Claude') }}
      </button>
      <p v-if="hasAnthropicKey()" class="small muted">
        {{ plural(pages, '{n} page', '{n} pages') }} · {{ t('environ 1 centime pour 5 pages') }} ·
        {{ t('Pages envoyées à Anthropic') }}
      </p>
      <p v-else-if="canReadWithClaude()" class="small muted">
        <template v-if="count < pages">{{ t('{count} pages sur {pages}', { count, pages }) }} · </template
        >{{ plural(count, '{n} lecture offerte sur {left}', '{n} lectures offertes sur {left}', { left: demo.left }) }} ·
        {{ t('Pages envoyées à Anthropic') }}
      </p>
      <KeyPrompt v-else-if="keyAsked" service="anthropic" :why="t('Lire un PDF scanné.')" />
    </template>
    <p v-if="error" class="notice notice-danger small" role="alert">{{ error }}</p>
  </div>
</template>

<style scoped>
.claude {
  gap: 6px;
}
.claude p {
  margin: 0;
}
</style>
