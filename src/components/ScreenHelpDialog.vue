<script setup lang="ts">
import Icon from './Icon.vue'
import { computed, ref } from 'vue'
import { screenHelp } from '../services/screenHelp'
import { t } from '../i18n'

// L'aide de l'écran affiché (textes : services/screenHelp.ts), ouverte par le bouton « ? » du bandeau.
// Même présentation que le mode d'emploi général (HelpDialog).

const props = defineProps<{ screen: string }>()
/** « Mode d'emploi de MediaMwa » : le tuto général. */
const emit = defineEmits<{ guide: [] }>()
const help = computed(() => screenHelp(props.screen))

const dialog = ref<HTMLDialogElement>()
function open() {
  dialog.value?.showModal()
}
function close() {
  dialog.value?.close()
}
function openGuide() {
  close()
  emit('guide')
}
/** Un appui en dehors de la fenêtre (sur le fond grisé) la ferme. */
function onBackdrop(e: MouseEvent) {
  if (e.target === dialog.value) close()
}
defineExpose({ open })
</script>

<template>
  <dialog v-if="help" ref="dialog" class="help" :aria-label="t('Aide de cet écran')" @click="onBackdrop">
    <div class="stack inner">
      <div class="row head">
        <h2 class="grow"><Icon :name="help.icon" /> {{ help.title }}</h2>
        <button type="button" class="btn btn-small close" :aria-label="t('Fermer')" @click="close"><Icon name="close" /></button>
      </div>

      <ol class="steps">
        <li v-for="s in help.steps" :key="s.title">
          <Icon :name="s.icon" />
          <span
            ><strong>{{ s.title }}</strong> {{ s.text }}</span
          >
        </li>
      </ol>

      <button type="button" class="btn" @click="openGuide"><Icon name="help" /> {{ t('Mode d’emploi de MediaMwa') }}</button>
      <button type="button" class="btn" @click="close">{{ t('Fermer') }}</button>
    </div>
  </dialog>
</template>

<style scoped>
.help {
  width: min(92vw, 30rem);
  overflow: hidden;
  padding: 0;
  border: 0;
  border-radius: var(--radius);
  background: var(--surface);
  color: var(--text);
  box-shadow: 0 20px 60px rgba(0, 0, 0, 0.35);
}
.inner {
  max-height: 78vh;
  overflow-y: auto;
  overscroll-behavior: contain;
  padding: 18px 18px 16px;
}
@media (orientation: landscape) and (max-height: 500px) {
  .help {
    width: min(92vw, 36rem);
  }
  .inner {
    max-height: 94vh;
  }
}
.help::backdrop {
  background: rgba(10, 14, 24, 0.55);
}
.head {
  flex-wrap: nowrap;
  align-items: flex-start;
}
h2 {
  margin: 0;
  font-size: 1.2rem;
  display: flex;
  align-items: center;
  gap: 8px;
}
/* « .row > .btn » le rétrécirait à la largeur de sa croix. */
.head > .close {
  min-width: 40px;
  padding: 0;
}
.steps {
  margin: 0;
  padding: 0;
  list-style: none;
  display: flex;
  flex-direction: column;
  gap: 10px;
}
.steps li {
  font-size: 0.92rem;
  display: flex;
  gap: 10px;
  align-items: flex-start;
  line-height: 1.4;
}
.steps strong {
  display: block;
}
.steps li > :first-child {
  flex-shrink: 0;
  margin-top: 2px;
  color: var(--accent-text);
}
</style>
