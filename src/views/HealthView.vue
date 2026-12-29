<script setup lang="ts">
import BackupHeld from '../components/BackupHeld.vue'
import Icon from '../components/Icon.vue'
import { computed, onMounted, ref } from 'vue'
import { isIosApp } from '../lib/device'
import { useLiveQuery } from '../composables/useLiveQuery'
import { db } from '../db/database'
import { fmtDateTime, t } from '../i18n'
import { exportBackupNow } from '../services/backup'
import {
  autoBackupRunning,
  backupErrorText,
  backupPlace,
  chooseBackupTarget,
  isAutoBackupAvailable,
  runAutoBackup,
} from '../services/autoBackup'
import { coverStats, keepMissingCovers } from '../services/coverCache'
import { settings } from '../services/settings'
import { activeWishes } from '../services/wishlist'

// Santé de la collection (2.0, lot B) : dernière sauvegarde, où elle va, nombre d'objets, pochettes gardées
// sur le téléphone, place utilisée. Un seul bouton : « Sauvegarder maintenant ».

const native = isAutoBackupAvailable()
const ios = isIosApp()
const count = useLiveQuery(() => db.cds.count(), 0)
const wishes = computed(() => activeWishes(settings.wishlist).length)
const covers = ref<{ kept: number; total: number }>()
const usage = ref<{ used: number; quota: number }>()
const message = ref('')

const mb = (bytes: number) => `${Math.max(1, Math.round(bytes / 1_048_576)).toLocaleString()} ${t('Mo')}`
const when = (at: number) => fmtDateTime(at)

/** La sauvegarde auto, en une ligne d'état. */
const autoState = computed<{ text: string; cls: string }>(() => {
  if (!native) return { text: t('appli Android'), cls: 'muted' }
  if (!settings.autoBackupOn || !settings.autoBackupUri) return { text: t('désactivée'), cls: 'warn' }
  if (settings.backupHeld) return { text: t('en attente'), cls: 'warn' }
  if (settings.autoBackupError) return { text: t('en erreur'), cls: 'danger' }
  if (!settings.autoBackupAt) return { text: t('pas encore faite'), cls: 'warn' }
  return { text: `✓ ${when(settings.autoBackupAt)}`, cls: 'ok' }
})

async function refresh() {
  covers.value = await coverStats()
  const e = await navigator.storage?.estimate?.().catch(() => undefined)
  if (e?.usage !== undefined && e.quota) usage.value = { used: e.usage, quota: e.quota }
}

onMounted(async () => {
  await refresh()
  // Les pochettes qui manquent encore se gardent pendant qu'on regarde.
  if ((await keepMissingCovers()) > 0) await refresh()
})

async function saveNow() {
  message.value = ''
  if (native && settings.autoBackupOn && settings.autoBackupUri) {
    await runAutoBackup('manual')
    if (!settings.autoBackupError && !settings.backupHeld) message.value = t('Sauvegarde faite.')
    return
  }
  const { how } = await exportBackupNow()
  if (how !== 'annule') message.value = t('Sauvegarde faite.')
}
</script>

<template>
  <main class="page stack">
    <h1><Icon name="health" /> {{ t('Santé') }}</h1>

    <BackupHeld />
    <section class="card stack-tight">
      <div class="kv">
        <span>{{ t('Sauvegarde auto') }}</span><b :class="autoState.cls">{{ autoState.text }}</b>
      </div>
      <div v-if="native && settings.autoBackupUri" class="kv">
        <span>{{ t('Où') }}</span><b class="place">{{ backupPlace() }}</b>
      </div>
      <div v-if="native && settings.localBackupAt" class="kv">
        <span>{{ ios ? t('Copie pour iCloud') : t('Copie pour Google') }}</span><b class="ok">✓ {{ when(settings.localBackupAt) }}</b>
      </div>
      <div v-if="settings.lastBackupAt && !settings.autoBackupAt" class="kv">
        <span>{{ t('Dernière sauvegarde') }}</span><b>{{ when(settings.lastBackupAt) }}</b>
      </div>
    </section>
    <p v-if="native && settings.autoBackupOn && settings.autoBackupError" class="notice notice-warn small">
      {{ backupErrorText(settings.autoBackupError) }}
    </p>
    <button v-if="native && (!settings.autoBackupUri || settings.autoBackupError)" class="btn" type="button" @click="chooseBackupTarget">
      <Icon name="folder" /> {{ t('Choisir l’emplacement') }}
    </button>

    <section class="card stack-tight">
      <div class="kv">
        <span>{{ t('Objets') }}</span><b>{{ count.toLocaleString() }}</b>
      </div>
      <div class="kv">
        <span>{{ t('Envies') }}</span><b>{{ wishes.toLocaleString() }}</b>
      </div>
      <div v-if="covers" class="kv">
        <span>{{ t('Pochettes gardées') }}</span><b>{{ covers.kept.toLocaleString() }} / {{ covers.total.toLocaleString() }}</b>
      </div>
      <div v-if="usage" class="kv">
        <span>{{ t('Place utilisée') }}</span><b>{{ mb(usage.used) }}</b>
      </div>
    </section>
    <template v-if="usage">
      <div class="bar" role="presentation">
        <i :style="{ width: `${Math.min(100, Math.max(1, (usage.used / usage.quota) * 100))}%` }" />
      </div>
      <p class="small muted">{{ t('{used} sur {quota} possibles', { used: mb(usage.used), quota: mb(usage.quota) }) }}</p>
    </template>

    <p v-if="message" class="notice notice-ok small" role="status">{{ message }}</p>
    <button class="btn btn-primary btn-big" type="button" :disabled="autoBackupRunning" @click="saveNow">
      <Icon name="save" /> {{ autoBackupRunning ? t('Sauvegarde en cours…') : t('Sauvegarder maintenant') }}
    </button>
  </main>
</template>

<style scoped>
.kv {
  display: flex;
  justify-content: space-between;
  gap: 12px;
  padding: 6px 0;
  border-bottom: 1px solid var(--surface-2);
}
.kv:last-child {
  border-bottom: 0;
}
.kv b {
  text-align: right;
}
.place {
  overflow-wrap: anywhere;
}
.ok {
  color: var(--ok);
}
.warn {
  color: var(--warn);
}
.danger {
  color: var(--danger);
}
.muted {
  color: var(--muted);
  font-weight: 500;
}
.bar {
  height: 8px;
  border-radius: 4px;
  background: var(--surface-2);
  overflow: hidden;
}
.bar i {
  display: block;
  height: 100%;
  background: var(--ok);
}
</style>
