<script setup lang="ts">
import { signal, unlockAudio } from '../lib/feedback'
import type { ScanSound } from '../services/settings'
import Icon from '../components/Icon.vue'
import JellyfinLink from '../components/JellyfinLink.vue'
import SupportCard from '../components/SupportCard.vue'
import { computed, onMounted, ref } from 'vue'
import { db, requestPersistentStorage } from '../db/database'
import type { CdFormat } from '../db/types'
import { DEFAULT_THICKNESS, FORMAT_LABELS } from '../lib/formats'
import { exportBackupNow, importBackup, shareOrDownload } from '../services/backup'
import { backupStatus } from '../services/backupReminder'
import { backupErrorText, backupPlace, chooseBackupTarget, isAutoBackupAvailable, setAutoBackup } from '../services/autoBackup'
import { importSummary } from '../services/household'
import { buildCsv } from '../services/csvExport'
import { testToken } from '../services/discogs'
import { testTmdbKey } from '../services/tmdb'
import { testRawgKey } from '../services/rawg'
import { steamAvailable, testSteamKey } from '../services/steam'
import { testOmdbKey } from '../services/omdb'
import { testAnthropicKey } from '../services/vision'
import { demo, demoConfigured, DEMO_SCANS } from '../services/demo'
import { testGoogleBooksKey } from '../services/googleBooks'
import { COUNTRIES, CURRENCIES, currencySymbol, type Country, type Currency } from '../lib/region'
import ApiKeyField from '../components/ApiKeyField.vue'
import ReaderSwitch from '../components/ReaderSwitch.vue'
import { saveSetting, settings, type Appearance } from '../services/settings'
import type { IconName } from '../lib/icons'
import { emptyQueue, startProcessing } from '../services/scanQueue'
import DiagnosticPanel from '../components/DiagnosticPanel.vue'
import { useRoute } from 'vue-router'
import { isNativeApp } from '../services/native'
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

/** Dernière sauvegarde, faite à la main ou automatique (0 : jamais). */
const lastBackup = computed(() => Math.max(settings.lastBackupAt, settings.autoBackupAt))
/** État de la sauvegarde, en icône dans le titre de la rubrique (la date est dedans). Une forme par état, pas seulement une couleur. */
const backupState = computed<{ icon: IconName; cls: string; label: string }>(() => {
  const date = fmtDate(lastBackup.value)
  const status = backupStatus({ ...settings, auto: autoAvailable && settings.autoBackupOn && !!settings.autoBackupUri })
  switch (status) {
    case 'ok':
      return { icon: 'check', cls: 'ok', label: t('dernière : {date}', { date }) }
    case 'jamais':
      return { icon: 'clock', cls: 'warn', label: t('jamais faite') }
    case 'ancienne':
      return { icon: 'clock', cls: 'warn', label: t('à refaire, dernière : {date}', { date }) }
    case 'attente':
      return { icon: 'warning', cls: 'danger', label: t('en attente') }
    default:
      return { icon: 'warning', cls: 'danger', label: t('en erreur') }
  }
})

/** Clés configurées (pour le titre de la rubrique). */
const keyCount = computed(
  () =>
    (['discogsToken', 'tmdbKey', 'rawgKey', 'omdbKey', 'googleBooksKey', 'anthropicKey', 'steamKey'] as const).filter((k) =>
      settings[k].trim(),
    ).length,
)
/** Steam ne se lit que dans les applis. */
const keyTotal = steamAvailable() ? 7 : 6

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
const autoAvailable = isAutoBackupAvailable()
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
    const r = await importBackup(file, replaceRules.value, true)
    thickness.value = { ...settings.thickness }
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

/** Le son choisi se fait entendre tout de suite (sans vibration en plus si elle est coupée). */
async function chooseSound(sound: ScanSound) {
  unlockAudio()
  await saveSetting('scanSound', sound)
  if (sound !== 'aucun') signal('ok')
}
const canVibrate = 'vibrate' in navigator
</script>

<template>
  <main class="page stack">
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
    </section>

    <!-- En premier (30/12/2026) : la collection n'est que sur cet appareil. -->
    <details class="card group" data-section="sauvegarde" :open="route.query.ouvrir === 'sauvegarde'">
      <summary>
        <Icon name="save" /> {{ t('Sauvegarde et export') }}
        <span class="state" :class="backupState.cls" role="img" :aria-label="backupState.label"><Icon :name="backupState.icon" /></span>
      </summary>
      <div class="stack body">
        <template v-if="autoAvailable">
          <label class="row small">
            <input type="checkbox" :checked="settings.autoBackupOn" @change="setAutoBackup(($event.target as HTMLInputElement).checked)" />
            {{ t('Sauvegarde auto') }}
          </label>
          <p v-if="settings.autoBackupUri" class="small">{{ t('Où : {place}', { place: backupPlace() }) }}</p>
          <p v-if="settings.backupHeld" class="notice notice-warn small">{{ t('Ta sauvegarde auto est en attente') }}</p>
          <p v-if="settings.autoBackupOn && settings.autoBackupError" class="notice notice-warn small">
            {{ backupErrorText(settings.autoBackupError) }}
          </p>
          <button class="btn" type="button" @click="chooseBackupTarget">
            <Icon name="folder" /> {{ settings.autoBackupUri ? t('Changer l’emplacement') : t('Choisir l’emplacement') }}
          </button>
        </template>
        <p v-else class="small muted">{{ t('Sauvegarde auto : appli Android') }}</p>
        <RouterLink to="/sante" class="btn"><Icon name="health" /> {{ t('Santé de la collection') }}</RouterLink>
        <p class="small">
          {{
            lastBackup
              ? t('Dernière sauvegarde depuis cet appareil : le {date}.', { date: fmtDate(lastBackup) })
              : t('Pas encore de sauvegarde notée sur cet appareil.')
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
        <div class="row">
          <button class="btn" @click="exportCsv"><Icon name="file-down" /> {{ t('Exporter pour Excel') }}</button>
          <RouterLink to="/importer" class="btn"><Icon name="file-up" /> {{ t('Importer une liste') }}</RouterLink>
        </div>
        <label class="row small">
          <input v-model="replaceRules" type="checkbox" />
          {{ t('À l’import : remplacer aussi thèmes, règles et meubles') }}
        </label>
        <p v-if="backupMessage" class="notice small" :class="backupMessage.cls">{{ backupMessage.text }}</p>
        <!-- Dans l'appli, il n'y a ni navigateur ni bouton utile : la protection est la sauvegarde auto, réglée plus haut. -->
        <p v-if="persisted === false && !isNativeApp()" class="notice notice-warn small">
          {{ t('Le navigateur pourrait effacer les données si l’appareil manque de place.') }}
          <button class="btn btn-small" @click="askPersist">{{ t('Protéger mes données') }}</button>
        </p>
        <p v-else-if="persisted" class="small muted">{{ t('✓ Données protégées contre l’effacement automatique.') }}</p>
      </div>
    </details>

    <details class="card group">
      <summary>
        <Icon name="globe" /> {{ t('Localisation') }}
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
        <label class="field">
          {{ t('Monnaie') }}
          <select :value="settings.currency" @change="saveSetting('currency', ($event.target as HTMLSelectElement).value as Currency)">
            <option v-for="c in CURRENCIES" :key="c.id" :value="c.id">{{ t(c.label) }}</option>
          </select>
        </label>
      </div>
    </details>

    <!-- Ordre : affichage, sauvegarde, usage au quotidien (scan, photos, rangement), services, dépannage, effacement en dernier. -->
    <!-- « Scan et photos » et « Rangement » séparés le 29/12/2026 (revue UX) ; ?ouvrir=lecture ouvre la première. -->
    <details class="card group" data-section="lecture" :open="route.query.ouvrir === 'lecture'">
      <summary><Icon name="scan" /> {{ t('Scan et photos') }}</summary>
      <div class="stack body">
        <label class="field">
          {{ t('Son à chaque code lu') }}
          <select :value="settings.scanSound" @change="chooseSound(($event.target as HTMLSelectElement).value as ScanSound)">
            <option value="bip">{{ t('Bip') }}</option>
            <option value="mwa">{{ t('Mwa, la mascotte') }}</option>
            <option value="aucun">{{ t('Aucun') }}</option>
          </select>
        </label>
        <label v-if="canVibrate" class="row small">
          <input
            type="checkbox"
            :checked="settings.scanVibration"
            @change="saveSetting('scanVibration', ($event.target as HTMLInputElement).checked)"
          />
          {{ t('Vibration à chaque code lu') }}
        </label>
        <h2 class="sub">{{ t('Qui lit les titres sur tes photos ?') }}</h2>
        <ReaderSwitch no-prefetch :why="t('Claude lit les couvertures et les rangées de tranches, même les titres stylisés.')" />
      </div>
    </details>

    <details class="card group" data-section="rangement" :open="route.query.ouvrir === 'rangement'">
      <summary><Icon name="box" /> {{ t('Rangement') }}</summary>
      <div class="stack body">
        <label class="field">
          {{ t('« Où le ranger » : voisins affichés') }}
          <select :value="settings.whereWindow" @change="saveSetting('whereWindow', Number(($event.target as HTMLSelectElement).value))">
            <option v-for="n in [1, 2, 3, 4, 5]" :key="n" :value="n">{{ t('{n} avant / {n} après', { n }) }}</option>
          </select>
        </label>
        <h2 class="sub">{{ t('Épaisseur des CD par boîtier (mm)') }}</h2>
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

    <details class="card group" data-section="jellyfin" :open="route.query.ouvrir === 'jellyfin'">
      <summary>
        <Icon name="home" /> {{ t('Lire chez moi (Jellyfin)') }}
        <span v-if="settings.jellyfin" class="state ok" role="img" :aria-label="t('connecté')"><Icon name="check" /></span>
      </summary>
      <div class="stack body"><JellyfinLink /></div>
    </details>

    <details class="card group" data-section="cles" :open="route.query.ouvrir === 'cles'">
      <summary>
        <Icon name="key" /> {{ t('Clés des services') }}
        <span class="muted small">{{ t('({n} sur {total}, facultatives)', { n: keyCount, total: keyTotal }) }}</span>
      </summary>
      <div class="stack body">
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
        <RouterLink to="/partager?ouvrir=discogs" class="btn btn-small sync-link"
          ><Icon name="disc" /> {{ t('Synchroniser avec Discogs') }}</RouterLink
        >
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
          :step="t('Demande une clé API gratuite (nom d’appli : « MediaMwa »).')"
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
          v-if="steamAvailable()"
          name="steamKey"
          title="Steam"
          :use="t('Jeux : lire ta bibliothèque Steam (Importer une liste).')"
          url="https://steamcommunity.com/dev/apikey"
          :test="testSteamKey"
          :step="t('Nom de domaine demandé : « localhost » convient. Accepte les conditions.')"
        />
        <ApiKeyField
          name="anthropicKey"
          compare="anthropic"
          title="Anthropic"
          :use="t('Reconnaissance par photo (payant, moins de 1 centime pour 10 photos ; photos envoyées à Anthropic).')"
          url="https://console.anthropic.com/settings/keys"
          :test="testAnthropicKey"
          :step="t('Ajoute un peu de crédit (payant, moins de 1 centime pour 10 photos), puis crée une clé API.')"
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

    <details class="card group">
      <summary><Icon name="wrench" /> {{ t('Diagnostic') }}</summary>
      <div class="stack body"><DiagnosticPanel /></div>
    </details>

    <details class="card group">
      <summary><Icon name="trash" /> {{ t('Effacer') }}</summary>
      <div class="row body">
        <button class="btn" @click="emptyQueue">{{ t('Vider la file de scan') }}</button>
        <button class="btn btn-danger" @click="wipeAll">{{ t('Effacer toute la collection') }}</button>
      </div>
    </details>

    <SupportCard />

    <p class="small center">
      {{ t('MediaMwa · version') }} <strong>{{ APP_VERSION }}</strong>
    </p>
    <p class="small center">
      <RouterLink to="/a-propos"><Icon name="lock" /> {{ t('Confidentialité et sources des données') }}</RouterLink>
    </p>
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
/* Le titre des rubriques est réglé dans styles.css (place du chevron comprise) : ne pas le refaire ici. */
.state {
  margin-left: 4px;
}
.state.ok {
  color: var(--ok);
}
.state.warn {
  color: var(--warn);
}
.state.danger {
  color: var(--danger);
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
