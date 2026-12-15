<script setup lang="ts">
import Icon from '../components/Icon.vue'
import SupportCard from '../components/SupportCard.vue'
import { computed, onMounted, ref } from 'vue'
import { useLiveQuery } from '../composables/useLiveQuery'
import { db, requestPersistentStorage } from '../db/database'
import type { CdFormat } from '../db/types'
import { DEFAULT_THICKNESS, FORMAT_LABELS } from '../lib/formats'
import { exportBackupNow, importBackup, shareOrDownload } from '../services/backup'
import { importSummary } from '../services/household'
import { buildCsv } from '../services/csvExport'
import { testToken } from '../services/discogs'
import { testTmdbKey } from '../services/tmdb'
import { testRawgKey } from '../services/rawg'
import { testOmdbKey } from '../services/omdb'
import { testAnthropicKey } from '../services/vision'
import { demo, demoConfigured, DEMO_SCANS } from '../services/demo'
import { testGoogleBooksKey } from '../services/googleBooks'
import { COUNTRIES, CURRENCIES, currencySymbol, type Country, type Currency } from '../lib/region'
import ApiKeyField from '../components/ApiKeyField.vue'
import ReaderSwitch from '../components/ReaderSwitch.vue'
import { saveSetting, settings, type Appearance } from '../services/settings'
import type { IconName } from '../lib/icons'
import { startProcessing } from '../services/scanQueue'
import DiagnosticPanel from '../components/DiagnosticPanel.vue'
import EnrichPanel from '../components/EnrichPanel.vue'
import { useRoute } from 'vue-router'
import { APP_VERSION } from '../version'
import { fmtDate, locale, plural, t } from '../i18n'
import type { Lang } from '../i18n/lang'
import { setLanguage } from '../services/languageDefaults'

const route = useRoute()

// Réglages, en rubriques dépliables : clés des services, avis et prix, sauvegarde, scan et rangement, diagnostic, effacement.

/** Dépense des photos, en dollars (Anthropic facture en dollars) : assez de décimales pour quelques centimes. */
function usd(value: number): string {
  return new Intl.NumberFormat(locale(), { style: 'currency', currency: 'USD', maximumFractionDigits: value < 1 ? 3 : 2 }).format(value)
}
function resetSpend() {
  void saveSetting('visionSpend', { usd: 0, photos: 0, since: 0 })
}

const cdCount = useLiveQuery(() => db.cds.count(), 0)

/** Clés configurées (pour le titre de la rubrique). */
const keyCount = computed(
  () =>
    (['discogsToken', 'tmdbKey', 'rawgKey', 'omdbKey', 'googleBooksKey', 'anthropicKey'] as const).filter((k) => settings[k].trim()).length,
)

// --- Pays et monnaie ---
const countryLabel = computed(() => t(COUNTRIES.find((c) => c.id === settings.country)?.label ?? settings.country))
/** Langues proposées (chacune écrite dans sa propre langue). */
const LANGUAGES: { id: Lang; label: string }[] = [
  { id: 'fr', label: 'Français' },
  { id: 'en', label: 'English' },
]
/** Changer de pays change aussi la monnaie, si c'était celle du pays précédent (sinon ton choix est gardé). */
async function setCountry(country: Country) {
  const before = COUNTRIES.find((c) => c.id === settings.country)
  const after = COUNTRIES.find((c) => c.id === country)!
  await saveSetting('country', country)
  if (before?.currency === settings.currency) await saveSetting('currency', after.currency)
}

// --- Épaisseurs ---
const thickness = ref({ ...settings.thickness })
async function saveThickness() {
  await saveSetting('thickness', { ...thickness.value })
}
function resetThickness() {
  thickness.value = { ...DEFAULT_THICKNESS }
  void saveThickness()
}

// --- Sauvegarde ---
const backupMessage = ref<{ text: string; cls: string } | null>(null)
const replaceRules = ref(false)

async function exportData() {
  const { how, name } = await exportBackupNow()
  backupMessage.value =
    how === 'annule'
      ? null
      : {
          text: how === 'partage' ? t('Sauvegarde prête à être partagée.') : t('Fichier « {name} » téléchargé.', { name }),
          cls: 'notice-ok',
        }
}

async function importData(event: Event) {
  const input = event.target as HTMLInputElement
  const file = input.files?.[0]
  input.value = ''
  if (!file) return
  try {
    const r = await importBackup(file, replaceRules.value)
    backupMessage.value = {
      text: importSummary(r),
      cls: 'notice-ok',
    }
  } catch (e) {
    backupMessage.value = { text: e instanceof Error ? t(e.message) : t('Import impossible.'), cls: 'notice-danger' }
  }
}

// --- Tableur (CSV) ---
async function exportCsv() {
  const file = await buildCsv()
  const how = await shareOrDownload(file)
  backupMessage.value =
    how === 'annule'
      ? null
      : {
          text: how === 'partage' ? t('Fichier CSV prêt à être partagé.') : t('Fichier « {name} » téléchargé.', { name: file.name }),
          cls: 'notice-ok',
        }
}

// --- Stockage ---
const persisted = ref<boolean | null>(null)
onMounted(async () => {
  persisted.value = (await navigator.storage?.persisted?.()) ?? null
})
async function askPersist() {
  persisted.value = await requestPersistentStorage()
}

// --- Effacement ---
async function clearQueue() {
  if (window.confirm(t('Vider la file d’attente ? Ta collection ne change pas.'))) {
    await db.scans.clear()
  }
}
async function wipeAll() {
  const answer = window.prompt(t('Efface TOUTE la collection de cet appareil (exporte une sauvegarde avant). Tape EFFACER pour confirmer.'))
  // Le mot à taper dépend de la langue (EFFACER, DELETE) ; le mot français marche toujours.
  if (['EFFACER', t('EFFACER')].includes(answer?.trim().toUpperCase() ?? '')) {
    await db.cds.clear()
    await db.scans.clear()
  }
}

/** Apparence : suit le téléphone, ou toujours claire / sombre. */
const APPEARANCES: { id: Appearance; label: string; icon: IconName }[] = [
  { id: 'auto', label: 'Auto', icon: 'sun-moon' },
  { id: 'clair', label: 'Clair', icon: 'sun' },
  { id: 'sombre', label: 'Sombre', icon: 'moon' },
]
</script>

<template>
  <main class="page stack">
    <h1>{{ t('Réglages') }}</h1>

    <section class="card stack appearance">
      <div class="row">
        <strong class="grow">{{ t('Apparence') }}</strong>
        <div class="segmented" role="radiogroup" :aria-label="t('Apparence')">
          <button
            v-for="a in APPEARANCES"
            :key="a.id"
            type="button"
            role="radio"
            :aria-checked="settings.appearance === a.id"
            :class="{ on: settings.appearance === a.id }"
            @click="saveSetting('appearance', a.id)"
          >
            <Icon :name="a.icon" /> {{ t(a.label) }}
          </button>
        </div>
      </div>
      <p v-if="settings.appearance === 'auto'" class="small muted">{{ t('Suit le mode clair ou sombre du téléphone.') }}</p>
    </section>

    <details class="card group">
      <summary>
        <Icon name="globe" /> {{ t('Langue, pays et monnaie') }}
        <span class="muted small">({{ countryLabel }} · {{ currencySymbol(settings.currency) }})</span>
      </summary>
      <div class="stack body">
        <label class="field">
          {{ t('Langue') }}
          <select :value="settings.language" @change="setLanguage(($event.target as HTMLSelectElement).value as Lang)">
            <option v-for="l in LANGUAGES" :key="l.id" :value="l.id">{{ l.label }}</option>
          </select>
        </label>
        <label class="field">
          {{ t('Pays de ma collection') }}
          <select :value="settings.country" @change="setCountry(($event.target as HTMLSelectElement).value as Country)">
            <option v-for="c in COUNTRIES" :key="c.id" :value="c.id">{{ t(c.label) }}</option>
          </select>
        </label>
        <p class="small muted">
          {{ t('Ses bases passent en premier, et ses sites de vente sont proposés en Brocante.') }}
        </p>
        <label class="field">
          {{ t('Monnaie') }}
          <select :value="settings.currency" @change="saveSetting('currency', ($event.target as HTMLSelectElement).value as Currency)">
            <option v-for="c in CURRENCIES" :key="c.id" :value="c.id">{{ t(c.label) }}</option>
          </select>
        </label>
        <p class="small muted">
          {{ t('Pour tous les montants. Ceux déjà saisis ne sont pas convertis.') }}
        </p>
      </div>
    </details>

    <details class="card group" data-section="lecture" :open="route.query.ouvrir === 'lecture'">
      <summary><Icon name="camera" /> {{ t('Lecture des photos') }}</summary>
      <div class="stack body">
        <p class="small">
          {{ t('Qui lit les titres sur tes photos (une couverture, ou toute une rangée de tranches) ?') }}
        </p>
        <ReaderSwitch :why="t('Claude lit les couvertures et les rangées de tranches, même les titres stylisés.')" />
        <p class="small muted">
          {{ t('Le code-barres et la recherche par titre marchent toujours, sans clé.') }}
        </p>
      </div>
    </details>

    <details class="card group" data-section="cles" :open="route.query.ouvrir === 'cles'">
      <summary>
        <Icon name="key" /> {{ t('Clés des services') }}
        <span class="muted small">{{ t('({n} sur 6, facultatives)', { n: keyCount }) }}</span>
      </summary>
      <div class="stack body">
        <p class="small">
          {{ t('Aucune clé n’est nécessaire : chacune est un bonus (images, notes, recherches plus précises).') }}
        </p>
        <p class="small muted">{{ t('Gratuites sauf Anthropic. Elles restent sur cet appareil, hors sauvegardes.') }}</p>
        <ApiKeyField
          name="discogsToken"
          compare="discogs"
          title="Discogs"
          :use="
            t('Musique : genres précis, plus de disques reconnus, prix, synchronisation de ta collection Discogs (dans les deux sens).')
          "
          url="https://www.discogs.com/settings/developers"
          :test="testToken"
          :on-ok="startProcessing"
          :step="t('Réglages développeur : génère un jeton personnel (« token »).')"
        />
        <RouterLink to="/importer" class="btn btn-small sync-link"><Icon name="disc" /> {{ t('Synchroniser avec Discogs') }}</RouterLink>
        <ApiKeyField
          name="tmdbKey"
          compare="tmdb"
          title="TMDB"
          :use="t('Films : affiches, sagas, recherche par titre plus précise.')"
          url="https://www.themoviedb.org/settings/api"
          :test="testTmdbKey"
          :step="t('Réglages du compte : demande une clé API d’usage personnel (gratuit).')"
        />
        <ApiKeyField
          name="rawgKey"
          compare="rawg"
          title="RAWG"
          :use="t('Jeux : images, recherche par titre plus précise, Metacritic.')"
          url="https://rawg.io/apidocs"
          :test="testRawgKey"
          :step="t('Demande une clé API gratuite (nom d’appli : « Mediamwa »).')"
        />
        <ApiKeyField
          name="omdbKey"
          compare="omdb"
          title="OMDb"
          :use="t('Films : Metacritic, IMDb, Rotten Tomatoes (clé à activer par e-mail).')"
          url="https://www.omdbapi.com/apikey.aspx"
          :test="testOmdbKey"
          :step="t('Formule gratuite : la clé arrive par e-mail, active-la avec son lien.')"
        />
        <ApiKeyField
          name="googleBooksKey"
          compare="googleBooks"
          title="Google Books"
          :use="t('Livres américains et anglais (marche sans clé, mais souvent saturé).')"
          url="https://console.cloud.google.com/apis/library/books.googleapis.com"
          :test="testGoogleBooksKey"
          :step="t('Crée un projet Google Cloud, active « Books API », puis crée une clé API.')"
        />
        <ApiKeyField
          name="anthropicKey"
          compare="anthropic"
          title="Anthropic"
          :use="t('Reconnaissance par photo (payant, environ 1 centime pour 10 photos ; photos envoyées à Anthropic).')"
          url="https://console.anthropic.com/settings/keys"
          :test="testAnthropicKey"
          :step="t('Ajoute un peu de crédit (payant, environ 1 centime pour 10 photos), puis crée une clé API.')"
        />
        <p v-if="!settings.anthropicKey.trim() && demoConfigured()" class="small muted">
          {{ t('Lectures offertes sur cet appareil : {left} sur {n}.', { left: demo.left, n: DEMO_SCANS }) }}
        </p>
        <!-- Dépense estimée des lectures de photos (d'après les jetons comptés par Anthropic), propre à l'appareil. -->
        <div v-if="settings.anthropicKey.trim()" class="stack spend">
          <p v-if="settings.visionSpend.photos" class="small">
            {{
              plural(
                settings.visionSpend.photos,
                'Dépense estimée : {usd} pour {n} photo, depuis le {date}.',
                'Dépense estimée : {usd} pour {n} photos, depuis le {date}.',
                {
                  usd: usd(settings.visionSpend.usd),
                  date: fmtDate(settings.visionSpend.since),
                },
              )
            }}
            <button class="btn btn-small" type="button" @click="resetSpend">{{ t('Remettre la dépense à zéro') }}</button>
          </p>
          <p class="small muted">
            {{ t('Conseil : fixe un plafond de dépense mensuel dans la console Anthropic, tu ne paieras jamais plus.') }}
            <a href="https://console.anthropic.com/settings/limits" target="_blank" rel="noopener">{{ t('Fixer un plafond ↗') }}</a>
          </p>
        </div>
      </div>
    </details>

    <!-- Ouvert d'office quand on arrive depuis le Classement (?ouvrir=completer). -->
    <details class="card group" data-section="completer" :open="route.query.ouvrir === 'completer'">
      <summary><Icon name="search" /> {{ t('Compléter mes fiches') }}</summary>
      <div class="stack body">
        <EnrichPanel />
        <h2 class="sub">{{ t('Pochettes et valeurs') }}</h2>
        <p class="small muted">
          {{ t('Cherche les pochettes qui manquent dans tes 4 univers, ou donne une valeur aux objets qui n’en ont pas.') }}
        </p>
        <div class="row">
          <RouterLink to="/pochettes" class="btn"><Icon name="image" /> {{ t('Trouver les pochettes manquantes') }}</RouterLink>
          <RouterLink to="/a-coter" class="btn"><Icon name="euro" /> {{ t('Estimer les autres') }}</RouterLink>
        </div>
      </div>
    </details>

    <details class="card group">
      <summary>
        <Icon name="save" /> {{ t('Sauvegarde et export') }}
        <span class="muted small">({{ plural(cdCount, '{n} objet', '{n} objets') }})</span>
      </summary>
      <div class="stack body">
        <p class="small muted">
          {{ t('Exporte ici, importe sur l’autre appareil : l’import fusionne sans rien supprimer.') }}
        </p>
        <p class="small">
          {{
            settings.lastBackupAt
              ? t('Dernière sauvegarde depuis ce téléphone : le {date}.', { date: fmtDate(settings.lastBackupAt) })
              : t('Pas encore de sauvegarde notée sur ce téléphone.')
          }}
        </p>
        <div class="row">
          <button class="btn btn-primary" @click="exportData"><Icon name="download" /> {{ t('Faire une sauvegarde') }}</button>
          <label class="btn">
            <Icon name="upload" /> {{ t('Restaurer une sauvegarde') }}
            <input type="file" accept="application/json,.json" hidden @change="importData" />
          </label>
        </div>
        <h2 class="sub">{{ t('Tableur (CSV)') }}</h2>
        <p class="small muted">
          {{ t('Toute ta collection, pour Excel. L’import reconnaît aussi les listes PriceCharting ou d’autres applis.') }}
        </p>
        <div class="row">
          <button class="btn" @click="exportCsv"><Icon name="file-down" /> {{ t('Exporter pour Excel') }}</button>
          <RouterLink to="/importer" class="btn"><Icon name="file-up" /> {{ t('Importer un tableur') }}</RouterLink>
        </div>
        <label class="row small">
          <input v-model="replaceRules" type="checkbox" />
          {{ t('À l’import : remplacer aussi thèmes, règles et meubles') }}
        </label>
        <p v-if="backupMessage" class="notice small" :class="backupMessage.cls">{{ backupMessage.text }}</p>
        <p v-if="persisted === false" class="notice notice-warn small">
          {{ t('Le navigateur pourrait effacer les données si l’appareil manque de place.') }}
          <button class="btn btn-small" @click="askPersist">{{ t('Protéger mes données') }}</button>
        </p>
        <p v-else-if="persisted" class="small muted">{{ t('✓ Données protégées contre l’effacement automatique.') }}</p>
      </div>
    </details>

    <details class="card group">
      <summary><Icon name="settings" /> {{ t('Scan et rangement') }}</summary>
      <div class="stack body">
        <label class="row small">
          <input
            type="checkbox"
            :checked="settings.feedback"
            @change="saveSetting('feedback', ($event.target as HTMLInputElement).checked)"
          />
          {{ t('Bip et vibration à chaque code lu') }}
        </label>
        <label class="field">
          {{ t('« Où le ranger » : voisins affichés') }}
          <select :value="settings.whereWindow" @change="saveSetting('whereWindow', Number(($event.target as HTMLSelectElement).value))">
            <option v-for="n in [1, 2, 3, 4, 5]" :key="n" :value="n">{{ t('{n} avant / {n} après', { n }) }}</option>
          </select>
        </label>
        <h2 class="sub">{{ t('Épaisseur des CD par boîtier (mm)') }}</h2>
        <p class="small muted">{{ t('Pour les CD ajoutés ensuite. Standard et slim sont fiables ; mesure les autres.') }}</p>
        <div class="form-grid">
          <label v-for="(label, key) in FORMAT_LABELS" :key="key" class="field">
            {{ t(label) }}
            <input
              v-model.number="thickness[key as CdFormat]"
              type="number"
              step="0.1"
              min="1"
              inputmode="decimal"
              @change="saveThickness"
            />
          </label>
        </div>
        <button class="btn btn-small" @click="resetThickness">{{ t('Remettre les épaisseurs d’origine') }}</button>
      </div>
    </details>

    <details class="card group">
      <summary><Icon name="wrench" /> {{ t('Diagnostic') }}</summary>
      <div class="stack body"><DiagnosticPanel /></div>
    </details>

    <details class="card group">
      <summary><Icon name="trash" /> {{ t('Effacer') }}</summary>
      <div class="row body">
        <button class="btn" @click="clearQueue">{{ t('Vider la file de scan') }}</button>
        <button class="btn btn-danger" @click="wipeAll">{{ t('Effacer toute la collection') }}</button>
      </div>
    </details>

    <SupportCard />

    <p class="small center">
      {{ t('Mediamwa · version') }} <strong>{{ APP_VERSION }}</strong>
    </p>
    <p class="small center">
      <RouterLink to="/a-propos"><Icon name="lock" /> {{ t('Confidentialité et sources des données') }}</RouterLink>
    </p>
    <p class="small muted center">{{ t('Sans compte ni serveur : ta collection reste sur cet appareil.') }}</p>
  </main>
</template>

<style scoped>
.sync-link {
  align-self: flex-start;
}
.appearance p {
  margin: 0;
}
/* Écran étroit : « Apparence » reste entier, le choix Auto / Clair / Sombre passe dessous s'il manque de place. */
.appearance .row {
  flex-wrap: wrap;
}
.appearance strong {
  flex: 1 0 auto;
  white-space: nowrap;
}
.group {
  padding: 0;
}
.group > summary {
  padding: 14px 16px;
  font-weight: 700;
  cursor: pointer;
  list-style-position: inside;
}
.group[open] > summary {
  border-bottom: 1px solid var(--border);
}
.body {
  padding: 12px 16px 16px;
}
.body p,
.body h2.sub {
  margin: 0;
}
h2.sub {
  font-size: 0.95rem;
}
.center {
  text-align: center;
  margin: 0;
}
</style>
