<script setup lang="ts">
import { computed, ref } from 'vue'
import type { Cd } from '../../db/types'
import { plural, t } from '../../i18n'
import { HttpError } from '../../lib/throttle'
import { updateCd } from '../../services/collection'
import { addToCollection, rateInstance, searchByBarcode, setInstanceField } from '../../services/discogs'
import { accountError, type DiscogsAccount } from '../../services/discogsAccount'
import { cdsToSend, discogsRating, discogsSearchUrl, notesForDiscogs } from '../../services/discogsSend'
import Icon from '../Icon.vue'
import RunProgress from './RunProgress.vue'
import { beginCountedWork } from '../../services/longWork'

// Envoyer vers Discogs (Mediamwa → Discogs) : ce qui manque là-bas, l'envoi, puis le résultat.

const props = defineProps<{ account: DiscogsAccount; all: Cd[] }>()
const emit = defineEmits<{ close: [] }>()

// Fixé à l'ouverture : la collection bouge pendant l'envoi (numéros d'édition retrouvés).
const plan = cdsToSend(props.all, props.account.items)
const onDiscogs = new Set(props.account.items.map((i) => i.releaseId))
const notesField = [...props.account.fields].find(([, name]) => name === 'Notes')?.[0]
const list = computed(() => [...plan.send, ...plan.lookup])
/** Au rythme de Discogs : 1,1 s par lecture, le double par envoi (ajout, note, notes). */
const minutes = computed(() => {
  const n = list.value.reduce(
    (s, c) => s + 2 + (c.discogsReleaseId ? 0 : 1.5) + (discogsRating(c.rating) ? 2 : 0) + (notesForDiscogs(c.notes) ? 2 : 0),
    0,
  )
  return Math.max(1, Math.round((n * 1.1) / 60))
})

const running = ref(false)
const stop = ref(false)
const done = ref(0)
/** Nombre de disques, fixé au départ. */
const runTotal = ref(0)
const report = ref<{ user: string; sent: number; already: number; stopped: boolean; notFound: Cd[]; error: string } | null>(null)

async function run() {
  const { user } = props.account
  running.value = true
  stop.value = false
  done.value = 0
  runTotal.value = list.value.length
  const r = { user, sent: 0, already: 0, stopped: false, notFound: [] as Cd[], error: '' }
  let failures = 0
  const end = beginCountedWork({ done, total: runTotal, stop }, (p) => t('Envoi à Discogs : {done} / {total}', p))
  try {
    for (const cd of list.value) {
      if (stop.value) {
        r.stopped = true
        break
      }
      try {
        let releaseId = cd.discogsReleaseId
        if (!releaseId && cd.barcode) {
          releaseId = (await searchByBarcode(cd.barcode)).find((x) => x.type === 'release')?.id
          if (releaseId) await updateCd(cd.id, { discogsReleaseId: releaseId })
        }
        if (!releaseId) {
          r.notFound.push(cd)
          if (cd.barcode) await updateCd(cd.id, { discogsUnknownBarcode: cd.barcode })
        } else if (onDiscogs.has(releaseId)) r.already++
        else {
          const instance = await addToCollection(user, releaseId)
          onDiscogs.add(releaseId)
          r.sent++
          // La note et les notes sont un plus : un refus ne bloque pas l'envoi.
          const stars = discogsRating(cd.rating)
          const notes = notesForDiscogs(cd.notes)
          if (instance && stars) await rateInstance(user, releaseId, instance, stars).catch(() => undefined)
          if (instance && notes && notesField) await setInstanceField(user, releaseId, instance, notesField, notes).catch(() => undefined)
        }
        failures = 0
      } catch (e) {
        // Toujours saturé malgré les pauses (la file a déjà attendu 1 min, trois fois) : on s'arrête proprement.
        if (e instanceof HttpError && (e.status === 429 || e.status === 503)) {
          r.error = t(
            'Discogs est saturé : envoi mis en pause. Relance-le dans quelques minutes, les disques déjà envoyés ne seront pas renvoyés.',
          )
          r.stopped = true
          break
        }
        // Trois refus de suite : Discogs ne répond plus, ou le jeton est refusé → on s'arrête.
        if (++failures >= 3) {
          r.error = accountError()
          r.stopped = true
          break
        }
      }
      done.value++
    }
  } finally {
    end()
    running.value = false
    report.value = r
  }
}
</script>

<template>
  <!-- Envoi vers Discogs : résultat -->
  <section v-if="report" class="card stack">
    <p class="notice notice-ok" role="status">
      {{ plural(report.sent, '{n} disque envoyé vers Discogs.', '{n} disques envoyés vers Discogs.') }}
      <template v-if="report.already"> {{ plural(report.already, '{n} y était déjà.', '{n} y étaient déjà.') }}</template>
    </p>
    <p v-if="report.error" class="notice notice-danger small" role="alert">{{ report.error }}</p>
    <p v-else-if="report.stopped" class="small">{{ t('Envoi arrêté : relance-le pour envoyer le reste.') }}</p>
    <details v-if="report.notFound.length">
      <summary class="small">
        {{
          plural(
            report.notFound.length,
            '{n} code-barres inconnu de Discogs : à ajouter sur discogs.com',
            '{n} codes-barres inconnus de Discogs : à ajouter sur discogs.com',
          )
        }}
      </summary>
      <ul class="small send-list">
        <li v-for="c in report.notFound" :key="c.id">
          <a :href="discogsSearchUrl(c)" target="_blank" rel="noopener">{{ c.artist }} — {{ c.title }}</a>
        </li>
      </ul>
    </details>
    <div class="row">
      <a
        :href="`https://www.discogs.com/user/${encodeURIComponent(report.user)}/collection`"
        target="_blank"
        rel="noopener"
        class="btn btn-primary grow"
        >{{ t('Voir ma collection Discogs') }}</a
      >
      <button class="btn" @click="emit('close')">{{ t('Fermer') }}</button>
    </div>
  </section>

  <!-- Envoi vers Discogs : ce qui manque -->
  <section v-else class="card stack">
    <h2><Icon name="upload" /> {{ t('Envoyer vers Discogs') }}</h2>
    <p class="small">
      {{ plural(account.items.length, '{n} disque sur ton compte Discogs', '{n} disques sur ton compte Discogs') }}
      <template v-if="plan.already"> · {{ plural(plan.already, '{n} fiche déjà sur Discogs', '{n} fiches déjà sur Discogs') }}</template>
    </p>
    <template v-if="list.length">
      <p>
        <strong>{{ plural(list.length, '{n} disque à envoyer', '{n} disques à envoyer') }}</strong>
        · {{ t('environ {n} min', { n: minutes }) }}
      </p>
      <p v-if="plan.lookup.length" class="small muted">
        {{
          plural(
            plan.lookup.length,
            'Dont {n} retrouvé sur Discogs par son code-barres au moment de l’envoi.',
            'Dont {n} retrouvés sur Discogs par leur code-barres au moment de l’envoi.',
          )
        }}
      </p>
      <p class="small muted">
        {{ t('Ajoutés dans le dossier « Uncategorized », avec ta note et tes notes. Rien n’est retiré de Discogs.') }}
      </p>
      <RunProgress
        v-if="running"
        :label="t('{done} / {all} disques', { done, all: runTotal })"
        :done="done"
        :total="runTotal"
        @stop="stop = true"
      />
      <div v-else class="row">
        <button class="btn btn-primary grow" @click="run">
          <Icon name="upload" /> {{ plural(list.length, 'Envoyer {n} disque', 'Envoyer {n} disques') }}
        </button>
        <button class="btn" @click="emit('close')">{{ t('Annuler') }}</button>
      </div>
    </template>
    <template v-else>
      <p class="notice notice-ok small">{{ t('✓ Tout est déjà sur Discogs.') }}</p>
      <button class="btn" @click="emit('close')">{{ t('Fermer') }}</button>
    </template>
    <p v-if="plan.toCheck" class="small">
      {{
        plural(
          plan.toCheck,
          '{n} fiche à vérifier pas envoyée : confirme-la d’abord (Collection → À vérifier).',
          '{n} fiches à vérifier pas envoyées : confirme-les d’abord (Collection → À vérifier).',
        )
      }}
    </p>
    <details v-if="plan.noEdition.length">
      <summary class="small">
        {{
          plural(
            plan.noEdition.length,
            '{n} disque introuvable automatiquement : à ajouter sur discogs.com',
            '{n} disques introuvables automatiquement : à ajouter sur discogs.com',
          )
        }}
      </summary>
      <ul class="small send-list">
        <li v-for="c in plan.noEdition" :key="c.id">
          <a :href="discogsSearchUrl(c)" target="_blank" rel="noopener">{{ c.artist }} — {{ c.title }}</a>
        </li>
      </ul>
    </details>
  </section>
</template>

<style scoped>
h2 {
  margin: 0;
}
.send-list {
  margin: 6px 0 0;
  padding-left: 18px;
  display: grid;
  gap: 4px;
}
</style>
