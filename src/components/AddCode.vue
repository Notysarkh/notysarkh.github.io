<script setup lang="ts">
import { computed, onMounted, ref, watch } from 'vue'
import type { Cd } from '../db/types'
import { readCode } from '../lib/barcode'
import { mediaOf } from '../lib/media'
import { checkCode, saveCode, type CodeCheck, type CodeSaved } from '../services/addBarcode'
import { knownCreator } from '../services/covers'
import { shown, t } from '../i18n'
import BarcodeScanner from './BarcodeScanner.vue'
import CoverImage from './CoverImage.vue'
import Icon from './Icon.vue'

// Donner son code-barres à une fiche : le scanner, ou le taper (ISBN à 10 chiffres accepté). Le code est écrit tout de
// suite s'il correspond à la fiche, ou si les bases ne le connaissent pas ; sinon, on demande.

const props = defineProps<{
  cd: Cd
  /** Allume la caméra tout de suite. */
  autostart?: boolean
  /** Remplit aussi les cases vides, sans rien demander (fiches l'une après l'autre). */
  fill?: boolean
}>()
const emit = defineEmits<{ saved: [CodeSaved] }>()

const isBook = computed(() => mediaOf(props.cd) === 'livre')
const typed = ref('')
const error = ref('')
const checking = ref('')
/** Code qui demande un accord : celui d'un autre objet, ou déjà dans la collection. */
const doubt = ref<{ code: string; check: CodeCheck }>()
/** Le dernier code enregistré, encore devant la caméra quand la fiche suivante s'affiche. */
let last = ''
let run = 0

function reset() {
  run++
  typed.value = ''
  error.value = ''
  checking.value = ''
  doubt.value = undefined
}
watch(() => props.cd.id, reset)

const scanner = ref<InstanceType<typeof BarcodeScanner>>()
onMounted(() => {
  if (props.autostart) void scanner.value?.start()
})

function onScan(raw: string) {
  if (checking.value || doubt.value || readCode(raw) === last) return
  void onCode(raw)
}

async function onCode(raw: string) {
  const code = readCode(raw)
  doubt.value = undefined
  error.value = code ? '' : t('Le code {code} semble faux (clé de contrôle incorrecte). Vérifie-le.', { code: raw.trim() })
  if (!code) return
  const mine = ++run
  checking.value = code
  const check = await checkCode(props.cd, code)
  // Autre fiche affichée, ou autre code tapé, pendant la recherche.
  if (mine !== run) return
  checking.value = ''
  if (check.owned.length || check.verdict === 'other') doubt.value = { code, check }
  else await save(code, check)
}

async function save(code: string, check: CodeCheck) {
  const mine = run
  const byCode = check.verdict === 'failed' ? undefined : check.verdict === 'unknown' ? [] : check.candidates
  const saved = await saveCode(props.cd.id, code, props.fill ? { byCode } : undefined)
  if (mine !== run) return
  last = code
  reset()
  if (saved) emit('saved', { ...saved, found: check.verdict === 'unknown' ? undefined : check.candidates[0] })
}

const other = computed(() => (doubt.value?.check.verdict === 'other' ? doubt.value.check.candidates[0]?.draft : undefined))
const subtitle = computed(() =>
  other.value
    ? [knownCreator(other.value.artist) && shown(other.value.artist), other.value.year, isBook.value && other.value.label]
        .filter(Boolean)
        .join(' · ')
    : '',
)
</script>

<template>
  <div class="stack">
    <BarcodeScanner ref="scanner" compact :boards="mediaOf(cd) === 'societe'" @detected="onScan" />
    <form v-if="!doubt" class="row entry" @submit.prevent="onCode(typed)">
      <input
        v-model="typed"
        class="grow code-field"
        :inputmode="isBook ? 'text' : 'numeric'"
        autocomplete="off"
        enterkeyhint="done"
        :placeholder="isBook ? t('…ou tape l’ISBN') : t('…ou tape le code-barres')"
        :aria-label="t('Code-barres')"
      />
      <button class="btn" type="submit" :disabled="!typed.trim() || !!checking">{{ t('Ajouter') }}</button>
    </form>
    <p v-if="checking" class="small muted" role="status">{{ t('Recherche…') }} {{ checking }}</p>
    <p v-if="error" class="notice notice-danger small" role="alert">{{ error }}</p>

    <div v-if="doubt" class="notice notice-warn stack" role="alert">
      <span v-if="doubt.check.owned.length">
        {{ t('Ce code est déjà sur une autre fiche :') }}
        <RouterLink :to="`/cd/${doubt.check.owned[0].id}`">{{ doubt.check.owned[0].title }}</RouterLink>
      </span>
      <template v-if="other">
        <span>{{ t('Ce code correspond à :') }}</span>
        <span class="row other">
          <CoverImage :urls="other.coverUrls" :label="other.title" :size="52" />
          <span class="grow">
            <strong>{{ other.title }}</strong><br />
            <span class="small">{{ subtitle }}</span>
          </span>
        </span>
      </template>
      <div class="row">
        <button type="button" class="btn btn-small" @click="reset"><Icon name="undo" /> {{ t('Un autre code') }}</button>
        <button type="button" class="btn btn-small" @click="save(doubt.code, doubt.check)">{{ t('Garder ce code') }}</button>
      </div>
    </div>
  </div>
</template>

<style scoped>
.entry,
.other {
  flex-wrap: nowrap;
}
.entry input,
.other .grow {
  min-width: 0;
}
</style>
