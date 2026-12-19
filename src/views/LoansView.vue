<script setup lang="ts">
import { computed, ref } from 'vue'
import CoverImage from '../components/CoverImage.vue'
import Icon from '../components/Icon.vue'
import { useLiveQuery } from '../composables/useLiveQuery'
import { db } from '../db/database'
import type { Cd } from '../db/types'
import { mediaInfo, mediaOf } from '../lib/media'
import { lendMany } from '../services/bulk'
import { borrowers, isLate, REMIND_CHOICES, reminderMessage, weeksSince, type Borrower } from '../services/loans'
import { shareMessage } from '../services/nativeShare'
import { saveSetting, settings } from '../services/settings'
import { fmtDate, plural, t } from '../i18n'

// « Prêtés » (2.1, lot G) : les prêts par personne, le plus ancien d'abord. « Rendu » par objet ou pour tout,
// « Relancer » ouvre le menu Partager du téléphone avec un message prêt (on choisit le contact et on envoie soi-même).

const all = useLiveQuery(() => db.cds.toArray(), [] as Cd[])
const people = computed(() => borrowers(all.value))
const weeks = computed(() => settings.loanRemindWeeks)
const late = (b: Borrower) => b.items.some((cd) => isLate(cd, weeks.value))

const returnedText = (n: number) => plural(n, '{n} objet rendu', '{n} objets rendus')
function giveBack(items: Cd[]) {
  void lendMany(items, '', returnedText)
}

const status = ref<{ name: string; text: string } | null>(null)
async function remind(b: Borrower) {
  status.value = null
  const text = reminderMessage(b)
  const r = await shareMessage(text, t('Relancer {name}', { name: b.name }))
  if (r === 'copie') status.value = { name: b.name, text: t('Message copié : colle-le dans un SMS ou WhatsApp.') }
  else if (r === undefined) window.prompt(t('Copie ce texte :'), text)
}

function setWeeks(e: Event) {
  void saveSetting('loanRemindWeeks', Number((e.target as HTMLSelectElement).value))
}
</script>

<template>
  <main class="page stack loans">
    <h1><Icon name="lend" /> {{ t('Prêtés') }}</h1>

    <p v-if="!people.length" class="notice">{{ t('Aucun prêt en cours.') }}</p>

    <section v-for="b in people" :key="b.name" class="card stack person">
      <div class="row head">
        <strong class="grow">{{ b.name }}</strong>
        <span class="badge" :class="late(b) ? 'badge-warn' : 'badge-info'">{{ t('{n} sem.', { n: weeksSince(b.since) }) }}</span>
      </div>
      <ul class="items">
        <li v-for="cd in b.items" :key="cd.id" class="item">
          <RouterLink :to="{ name: 'cd', params: { id: cd.id } }" class="link">
            <CoverImage :urls="cd.coverUrls" :photo="cd.coverPhoto" :label="cd.title" :size="40" />
            <span class="info">
              <strong>{{ cd.title }}</strong>
              <span class="small muted"
                ><Icon :name="mediaInfo(mediaOf(cd)).icon" /> {{ fmtDate(cd.loan!.at, { day: 'numeric', month: 'short' }) }}</span
              >
            </span>
          </RouterLink>
          <button type="button" class="btn btn-small" @click="giveBack([cd])">{{ t('Rendu') }}</button>
        </li>
      </ul>
      <div class="row actions">
        <button type="button" class="btn btn-small btn-accent" @click="remind(b)"><Icon name="share" /> {{ t('Relancer') }}</button>
        <button v-if="b.items.length > 1" type="button" class="btn btn-small" @click="giveBack(b.items)">{{ t('Tout rendu') }}</button>
      </div>
      <p v-if="status?.name === b.name" class="small" role="status">{{ status.text }}</p>
    </section>

    <label class="row remind small">
      <span class="grow">{{ t('Rappel sur l’accueil') }}</span>
      <select :value="weeks" @change="setWeeks">
        <option v-for="w in REMIND_CHOICES" :key="w" :value="w">{{ plural(w, 'après {n} semaine', 'après {n} semaines') }}</option>
        <option :value="0">{{ t('jamais') }}</option>
      </select>
    </label>
  </main>
</template>

<style scoped>
.loans h1 {
  display: flex;
  align-items: center;
  gap: 10px;
}
.person {
  gap: 8px;
}
.head {
  align-items: center;
  gap: 8px;
}
.head strong {
  font-size: 1.05rem;
}
.items {
  list-style: none;
  margin: 0;
  padding: 0;
  display: flex;
  flex-direction: column;
  gap: 8px;
}
.item {
  display: flex;
  align-items: center;
  gap: 10px;
}
.link {
  display: flex;
  align-items: center;
  gap: 10px;
  flex: 1;
  min-width: 0;
  color: var(--text);
  text-decoration: none;
}
.info {
  display: flex;
  flex-direction: column;
  min-width: 0;
}
.info strong {
  overflow-wrap: anywhere;
}
.info .small {
  display: flex;
  align-items: center;
  gap: 6px;
}
.actions {
  gap: 8px;
  flex-wrap: wrap;
}
.btn {
  flex: none;
}
.remind {
  flex-direction: row;
  align-items: center;
  gap: 10px;
  padding: 0 4px;
}
.remind select {
  width: auto;
}
</style>
