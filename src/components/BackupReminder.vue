<script setup lang="ts">
import Icon from './Icon.vue'
import { computed, ref } from 'vue'
import { useLiveQuery } from '../composables/useLiveQuery'
import { db } from '../db/database'
import { exportBackupNow } from '../services/backup'
import { backupDue, daysSince, REMIND_AFTER_DAYS, snoozeUntil } from '../services/backupReminder'
import { saveSetting, settings } from '../services/settings'
import { plural, t } from '../i18n'

// Rappel « Pense à sauvegarder ta collection » (écran Collection) : la collection n'existe que sur ce téléphone.

// Premier passage : le rappel démarre maintenant (premier rappel dans 14 jours si rien n'est jamais sauvegardé).
if (!settings.backupWatchSince) void saveSetting('backupWatchSince', Date.now())

const count = useLiveQuery(() => db.cds.count(), 0)
const done = ref(false)
const busy = ref(false)
const visible = computed(
  () =>
    done.value ||
    backupDue({
      count: count.value,
      lastBackupAt: settings.lastBackupAt,
      watchSince: settings.backupWatchSince,
      snoozedUntil: settings.backupSnoozedUntil,
    }),
)

async function backupNow() {
  busy.value = true
  try {
    const { how } = await exportBackupNow()
    if (how !== 'annule') done.value = true
  } finally {
    busy.value = false
  }
}
</script>

<template>
  <section v-if="visible" class="card stack reminder" role="status">
    <template v-if="done">
      <p>
        <Icon name="check" />
        {{ t('Sauvegarde faite. Garde le fichier hors du téléphone. Prochain rappel dans {n} jours.', { n: REMIND_AFTER_DAYS }) }}
      </p>
      <button type="button" class="btn btn-small" @click="done = false">{{ t('OK') }}</button>
    </template>
    <template v-else>
      <strong><Icon name="save" /> {{ t('Pense à sauvegarder ta collection') }}</strong>
      <p class="small">
        {{
          settings.lastBackupAt
            ? plural(daysSince(settings.lastBackupAt), 'Dernière sauvegarde il y a {n} jour.', 'Dernière sauvegarde il y a {n} jours.')
            : t('Aucune sauvegarde notée sur ce téléphone.')
        }}
        {{
          t(
            'Ta collection n’existe que sur ce téléphone : en cas de perte ou de panne, seule une sauvegarde permet de la retrouver. Garde le fichier ailleurs (Drive, e-mail, ordinateur).',
          )
        }}
      </p>
      <div class="row">
        <button type="button" class="btn btn-primary" :disabled="busy" @click="backupNow">
          <Icon name="download" /> {{ t('Sauvegarder maintenant') }}
        </button>
        <button type="button" class="btn" @click="saveSetting('backupSnoozedUntil', snoozeUntil())">{{ t('Plus tard') }}</button>
      </div>
    </template>
  </section>
</template>

<style scoped>
.reminder {
  border: 2px solid var(--accent);
}
.reminder p {
  margin: 0;
}
.reminder .btn-small {
  align-self: flex-start;
}
</style>
