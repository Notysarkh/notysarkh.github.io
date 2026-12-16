<script setup lang="ts">
import Icon from '../components/Icon.vue'
import { computed, onMounted, ref } from 'vue'
import { db } from '../db/database'
import { activeWishes } from '../services/wishlist'
import { settings } from '../services/settings'
import { sendShare } from '../services/sharedCollection'
import { buildTransferFile } from '../services/transfer'
import { isNativeApp } from '../services/native'
import { fmtDate, plural, t } from '../i18n'

// Page du SITE, ouverte dans Chrome par la nouvelle appli Android (2.0) : Chrome garde la collection de l'ancienne
// appli Play. Un bouton l'envoie à l'appli par « Partager > Mediamwa ». Rien ne passe par un serveur.

const count = ref<number>()
const lastAdded = ref(0)
const wishes = computed(() => activeWishes(settings.wishlist).length)
const sending = ref(false)
const result = ref<'partage' | 'telecharge' | ''>('')
const error = ref('')

onMounted(async () => {
  const all = await db.cds.toArray()
  count.value = all.length
  lastAdded.value = Math.max(0, ...all.map((c) => c.createdAt ?? 0))
})

async function send() {
  sending.value = true
  error.value = ''
  result.value = ''
  try {
    const how = await sendShare(await buildTransferFile(), '')
    if (how !== 'annule') result.value = how
  } catch (e) {
    error.value = e instanceof Error ? e.message : t('Envoi impossible.')
  } finally {
    sending.value = false
  }
}
</script>

<template>
  <main class="page stack">
    <h1><Icon name="phone" /> {{ t('Transfert vers l’appli') }}</h1>

    <!-- Ouverte par erreur dans l'appli elle-même : elle ne sert que dans Chrome. -->
    <p v-if="isNativeApp()" class="notice">{{ t('Cette page sert dans Chrome, pas dans l’appli.') }}</p>

    <template v-else-if="count === undefined">
      <p class="muted">{{ t('Recherche de ta collection…') }}</p>
    </template>

    <template v-else-if="count === 0">
      <p class="notice notice-warn">{{ t('Aucune collection dans ce navigateur.') }}</p>
      <p class="small">
        {{
          t(
            'Ouvre notysarkh.github.io dans le navigateur où tu utilisais Mediamwa (Chrome, Samsung Internet…), puis Réglages > Sauvegarde et export.',
          )
        }}
      </p>
    </template>

    <template v-else>
      <p>{{ t('Sur ce téléphone, ce navigateur garde :') }}</p>
      <section class="card stack-tight">
        <div class="kv">
          <span>{{ t('Objets') }}</span><b>{{ count }}</b>
        </div>
        <div v-if="wishes" class="kv">
          <span>{{ t('Envies') }}</span><b>{{ wishes }}</b>
        </div>
        <div v-if="lastAdded" class="kv">
          <span>{{ t('Dernier ajout') }}</span><b>{{ fmtDate(lastAdded) }}</b>
        </div>
      </section>

      <p v-if="result === 'partage'" class="notice notice-ok">
        {{ t('Envoyé. Retourne dans l’appli pour valider.') }}
      </p>
      <p v-else-if="result === 'telecharge'" class="notice notice-ok">
        {{ t('Fichier enregistré dans Téléchargements. Dans l’appli, touche « J’ai un fichier de sauvegarde ».') }}
      </p>
      <p v-if="error" class="notice notice-danger">{{ error }}</p>

      <button class="btn btn-primary btn-big" type="button" :disabled="sending" @click="send">
        <Icon name="share" /> {{ sending ? t('Préparation…') : t('Envoyer vers l’appli') }}
      </button>
      <p class="small muted">
        {{ t('Dans la liste, choisis « Mediamwa ». Tes clés ne sont pas envoyées : tu les retaperas.') }}
      </p>
      <p class="small muted">{{ plural(count, '{n} objet sera copié.', '{n} objets seront copiés.') }}</p>
    </template>
  </main>
</template>

<style scoped>
.kv {
  display: flex;
  justify-content: space-between;
  gap: 12px;
}
</style>
