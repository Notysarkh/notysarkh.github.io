<script setup lang="ts">
import Icon from '../components/Icon.vue'
import AppLogo from '../components/AppLogo.vue'
import { computed, onMounted, ref, watch } from 'vue'
import { useRouter } from 'vue-router'
import { isIosApp } from '../lib/device'
import { mediaInfo } from '../lib/media'
import { saveSetting } from '../services/settings'
import { readLocalBackup } from '../services/autoBackup'
import { openSiteInBrowser, pendingTransfer } from '../services/native'
import { importTransfer, keyLabel, summarizeTransfer, type TransferSummary } from '../services/transfer'
import { fmtDateTime, plural, t } from '../i18n'

// Premier lancement de l'appli Android native (2.0) : la collection est restée dans Chrome (ancienne appli Play).
// 1. « Récupérer ma collection » ouvre Chrome sur #/transfert ; 2. « Envoyer vers l'appli », puis « Mediamwa » ;
// 3. l'appli montre ce qui arrive ; rien n'est ajouté avant « Valider » ; 4. il reste à retaper les clés.
// Secours : « J'ai un fichier de sauvegarde » (fichier choisi à la main).
// Nouveau téléphone (2.0, lot B) : la sauvegarde Google du téléphone a remis la copie de la collection : on la propose d'abord.

// iPhone : pas d'ancienne appli dans un navigateur à récupérer ; on propose un fichier de sauvegarde ou une collection vide.

const router = useRouter()
const ios = isIosApp()
type Step = 'debut' | 'attente' | 'apercu' | 'import' | 'fini'
const step = ref<Step>('debut')
const text = ref('')
const summary = ref<TransferSummary>()
const imported = ref(0)
const error = ref('')
const fileInput = ref<HTMLInputElement>()

function show(received: string) {
  error.value = ''
  try {
    summary.value = summarizeTransfer(received)
    text.value = received
    step.value = 'apercu'
  } catch (e) {
    error.value = e instanceof Error ? t(e.message) : t('Fichier illisible.')
  }
}

// Fichier arrivé par « Partager > Mediamwa » (depuis Chrome) : montré tout de suite.
watch(
  pendingTransfer,
  (received) => {
    if (!received) return
    pendingTransfer.value = null
    show(received)
  },
  { immediate: true },
)

async function fetchFromChrome() {
  error.value = ''
  step.value = 'attente'
  try {
    await openSiteInBrowser('/transfert')
  } catch {
    error.value = t('Chrome ne s’ouvre pas. Utilise plutôt « J’ai un fichier de sauvegarde ».')
  }
}

function pickFile() {
  fileInput.value?.click()
}

async function onFile(e: Event) {
  const input = e.target as HTMLInputElement
  const file = input.files?.[0]
  input.value = ''
  if (file) show(await file.text())
}

async function validate() {
  step.value = 'import'
  error.value = ''
  try {
    const report = await importTransfer(text.value)
    imported.value = report.added + report.updated + report.unchanged
    text.value = ''
    step.value = 'fini'
  } catch (e) {
    error.value = e instanceof Error ? t(e.message) : t('Import impossible.')
    step.value = 'apercu'
  }
}

async function startEmpty() {
  await saveSetting('nativeWelcomeDone', true)
  await router.replace('/')
}

/** Copie remise par la sauvegarde Google du téléphone (nouveau téléphone). */
const found = ref<{ text: string; summary: TransferSummary; at?: string }>()
onMounted(async () => {
  const local = await readLocalBackup()
  if (!local) return
  try {
    found.value = { text: local, summary: summarizeTransfer(local), at: (JSON.parse(local) as { exportedAt?: string }).exportedAt }
  } catch {
    // Copie illisible : on propose les autres moyens.
  }
})

const keys = computed(() => summary.value?.keys ?? [])
</script>

<template>
  <main class="page stack">
    <h1 class="brand"><AppLogo class="logo" />Mediamwa</h1>

    <template v-if="step === 'debut' || step === 'attente'">
      <section v-if="found && step === 'debut'" class="card stack-tight">
        <div class="kv">
          <span>{{ t('Sauvegarde trouvée') }}</span><b>{{ ios ? 'iCloud' : t('Google') }}</b>
        </div>
        <div class="kv">
          <span>{{ t('Objets') }}</span><b>{{ found.summary.total }}</b>
        </div>
        <div v-if="found.at" class="kv">
          <span>{{ t('Date') }}</span><b>{{ fmtDateTime(new Date(found.at)) }}</b>
        </div>
        <button class="btn btn-primary btn-big" type="button" @click="show(found.text)">
          <Icon name="download" /> {{ t('Reprendre ma collection') }}
        </button>
      </section>
      <template v-if="ios">
        <h2>{{ t('Bienvenue') }}</h2>
        <p>{{ t('Scanne, identifie et range tes disques, livres, films et jeux.') }}</p>
        <p v-if="error" class="notice notice-danger">{{ error }}</p>
        <button class="btn btn-big" :class="{ 'btn-primary': !found }" type="button" @click="startEmpty">
          <Icon name="plus" /> {{ t('Commencer ma collection') }}
        </button>
        <button class="btn" type="button" @click="pickFile"><Icon name="upload" /> {{ t('J’ai un fichier de sauvegarde') }}</button>
      </template>
      <template v-else>
        <h2>{{ t('Récupère ta collection') }}</h2>
        <p>{{ t('Elle est restée dans Chrome. On l’ouvre, tu touches « Envoyer », c’est tout.') }}</p>
        <ol class="card steps">
          <li>{{ t('Chrome s’ouvre sur Mediamwa.') }}</li>
          <li>{{ t('Touche « Envoyer vers l’appli », puis choisis « Mediamwa ».') }}</li>
          <li>{{ t('Vérifie ici, puis valide.') }}</li>
        </ol>
        <template v-if="step === 'attente'">
          <p class="notice">{{ t('En attente du fichier envoyé par Chrome…') }}</p>
          <!-- Chrome garde parfois l'ancienne version du site au 1er passage : elle se met à jour toute seule, la 2e ouverture est la bonne. -->
          <p class="small muted">{{ t('Page vide dans Chrome ? Ferme l’onglet, puis touche « Rouvrir Chrome ».') }}</p>
        </template>
        <p v-if="error" class="notice notice-danger">{{ error }}</p>
        <button class="btn btn-primary btn-big" type="button" @click="fetchFromChrome">
          <Icon name="download" /> {{ step === 'attente' ? t('Rouvrir Chrome') : t('Récupérer ma collection') }}
        </button>
        <button class="btn" type="button" @click="pickFile"><Icon name="upload" /> {{ t('J’ai un fichier de sauvegarde') }}</button>
        <button class="btn btn-small linkish" type="button" @click="startEmpty">{{ t('Commencer une collection vide') }}</button>
      </template>
      <input ref="fileInput" type="file" accept=".json,.txt,application/json,text/plain" hidden @change="onFile" />
    </template>

    <template v-else-if="(step === 'apercu' || step === 'import') && summary">
      <h2>{{ t('Ta collection arrive') }}</h2>
      <p>{{ t('Vérifie avant d’importer.') }}</p>
      <section class="card stack-tight">
        <div v-for="m in summary.perMedia" :key="m.media" class="kv">
          <span>{{ mediaInfo(m.media).label }}</span><b>{{ m.count }}</b>
        </div>
        <div v-if="summary.wishes" class="kv">
          <span>{{ t('Envies') }}</span><b>{{ summary.wishes }}</b>
        </div>
        <div class="kv">
          <span>{{ t('Meubles et rangement') }}</span><b>{{ summary.arranged ? t('oui') : t('non') }}</b>
        </div>
      </section>
      <p v-if="!summary.total" class="notice notice-warn">{{ t('Ce fichier ne contient aucun objet.') }}</p>
      <p v-if="error" class="notice notice-danger">{{ error }}</p>
      <button class="btn btn-primary btn-big" type="button" :disabled="step === 'import'" @click="validate">
        <Icon name="check" /> {{ step === 'import' ? t('Import en cours…') : t('Valider et importer') }}
      </button>
      <button class="btn" type="button" :disabled="step === 'import'" @click="step = 'debut'">{{ t('Annuler') }}</button>
    </template>

    <template v-else-if="step === 'fini'">
      <h2>{{ t('C’est bon !') }}</h2>
      <p>{{ plural(imported, '{n} objet récupéré.', '{n} objets récupérés.') }}</p>
      <section v-if="keys.length" class="card stack-tight">
        <b>{{ t('Il reste à retaper tes clés') }}</b>
        <p class="small muted">{{ t('Elles ne voyagent jamais dans un fichier.') }}</p>
        <ul class="small">
          <li v-for="k in keys" :key="k">{{ keyLabel(k) }}</li>
        </ul>
        <RouterLink class="btn" :to="{ path: '/reglages', query: { ouvrir: 'cles' } }">
          <Icon name="key" /> {{ t('Retaper mes clés') }}
        </RouterLink>
      </section>
      <RouterLink class="btn btn-primary btn-big" to="/">{{ t('Voir ma collection') }}</RouterLink>
    </template>
  </main>
</template>

<style scoped>
.brand {
  display: flex;
  align-items: center;
  gap: 8px;
}
.logo {
  width: 1.45em;
  height: 1.05em;
  flex: none;
}
.steps {
  margin: 0;
  padding-left: 32px;
}
.steps li + li {
  margin-top: 4px;
}
.kv {
  display: flex;
  justify-content: space-between;
  gap: 12px;
}
.linkish {
  background: none;
  border: none;
  text-decoration: underline;
}
</style>
