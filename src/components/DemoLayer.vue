<script setup lang="ts">
import Icon from './Icon.vue'
import { ref, watch } from 'vue'
import { answerConsent, demo, DEMO_SCANS } from '../services/demo'
import { PRIVACY_URL } from '../services/native'
import { t } from '../i18n'

// Mode démo, partout dans l'appli : l'accord avant la 1re lecture offerte, la case anti-robot (si Cloudflare a un doute)
// et le message bref après chaque lecture offerte (« il t'en reste 4 »).

const dialog = ref<HTMLDialogElement>()
watch(
  () => demo.asking,
  (asking) => {
    if (asking) dialog.value?.showModal()
    else dialog.value?.close()
  },
)

let timer: ReturnType<typeof setTimeout> | undefined
watch(
  () => demo.notice,
  (notice) => {
    clearTimeout(timer)
    if (notice) timer = setTimeout(() => (demo.notice = ''), 6000)
  },
)

function refuse() {
  answerConsent(false)
}
/** Fenêtre fermée sans réponse (bouton Retour d'Android, qui ferme toute fenêtre ouverte) : vaut un refus. */
function onClose() {
  if (demo.asking) answerConsent(false)
}
function accept() {
  answerConsent(true)
}
function hideNotice() {
  demo.notice = ''
}
</script>

<template>
  <dialog
    ref="dialog"
    class="demo-consent"
    :aria-label="demo.askingKey ? t('Lecture par Claude') : t('Lectures offertes')"
    @cancel.prevent="refuse"
    @close="onClose"
  >
    <div class="stack">
      <p class="lead">
        <Icon name="new" />
        <strong>{{
          demo.askingKey ? t('Envoyer tes images à Claude ?') : t('{n} lectures offertes pour essayer Claude', { n: DEMO_SCANS })
        }}</strong>
      </p>
      <p v-if="demo.askingKey" class="small">
        {{ t('Chaque photo ou page de PDF à lire part chez Anthropic (Claude), avec ta clé. Anthropic l’efface sous 30 jours.') }}
      </p>
      <p v-else class="small">
        {{
          t(
            'Ta photo ou ta page de PDF passe par le serveur de Mediamwa, sans y être gardée, jusqu’à Claude (Anthropic), qui l’efface sous 30 jours.',
          )
        }}
      </p>
      <p class="small muted">{{ t('Claude peut se tromper : tu vérifies avant de valider.') }}</p>
      <p class="small">
        <a :href="PRIVACY_URL" target="_blank" rel="noopener">{{ t('Politique de confidentialité') }}</a>
      </p>
      <div class="row actions">
        <button class="btn" type="button" @click="refuse">{{ t('Non merci') }}</button>
        <button class="btn btn-primary" type="button" autofocus @click="accept">{{ t('D’accord, lire') }}</button>
      </div>
    </div>
  </dialog>
  <!-- Case anti-robot de Cloudflare : vide, sauf si une vérification est nécessaire. -->
  <div id="demo-turnstile" class="demo-turnstile" />
  <div v-if="demo.notice" class="demo-toast" role="status" @click="hideNotice">
    <Icon name="new" /> <span class="grow">{{ demo.notice }}</span>
  </div>
</template>

<style scoped>
.demo-consent {
  max-width: 420px;
  border: 0;
  border-radius: var(--radius-sm);
  padding: 18px;
  background: var(--surface);
  color: var(--text);
}
.demo-consent::backdrop {
  background: rgb(0 0 0 / 45%);
}
.demo-consent p {
  margin: 0;
}
.actions {
  justify-content: flex-end;
  gap: 8px;
}
.demo-turnstile {
  position: fixed;
  left: calc(50% + (var(--rail-left) - var(--rail-right)) / 2);
  bottom: calc(var(--nav-height) + env(safe-area-inset-bottom) + 12px);
  transform: translateX(-50%);
  z-index: 60;
}
.demo-toast {
  position: fixed;
  left: calc(12px + var(--rail-left));
  right: calc(12px + var(--rail-right));
  top: calc(env(safe-area-inset-top) + 12px);
  z-index: 50;
  max-width: 560px;
  margin: 0 auto;
  display: flex;
  align-items: center;
  gap: 10px;
  padding: 12px 14px;
  border-radius: var(--radius-sm);
  background: #222;
  color: #fff;
  box-shadow: 0 6px 20px rgb(0 0 0 / 30%);
}
</style>
