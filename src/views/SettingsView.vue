<script setup lang="ts">
import Icon from '../components/Icon.vue'
import SupportCard from '../components/SupportCard.vue'
import { computed, onMounted, ref } from 'vue'
import { useLiveQuery } from '../composables/useLiveQuery'
import { db, requestPersistentStorage } from '../db/database'
import type { CdFormat } from '../db/types'
import { DEFAULT_THICKNESS, FORMAT_LABELS } from '../lib/formats'
import { exportBackupNow, importBackup, shareOrDownload } from '../services/backup'
import { buildCsv, importCsv } from '../services/csvExport'
import { testToken } from '../services/discogs'
import { testTmdbKey } from '../services/tmdb'
import { testRawgKey } from '../services/rawg'
import { testOmdbKey } from '../services/omdb'
import { testAnthropicKey } from '../services/vision'
import { testGoogleBooksKey } from '../services/googleBooks'
import { COUNTRIES, CURRENCIES, currencySymbol, type Country, type Currency } from '../lib/region'
import ApiKeyField from '../components/ApiKeyField.vue'
import { saveSetting, settings, type Appearance } from '../services/settings'
import type { IconName } from '../lib/icons'
import { startProcessing } from '../services/scanQueue'
import DiagnosticPanel from '../components/DiagnosticPanel.vue'
import ScoresPanel from '../components/ScoresPanel.vue'
import PricesPanel from '../components/PricesPanel.vue'
import { APP_VERSION } from '../version'
import { fmtDate, plural, t } from '../i18n'
import type { Lang } from '../i18n/lang'
import { setLanguage } from '../services/languageDefaults'

// Réglages, en rubriques dépliables : clés des services, avis et prix, sauvegarde, scan et rangement, diagnostic, effacement.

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
      text:
        t('Import terminé : {added} ajouté(s), {updated} mis à jour, {unchanged} inchangé(s).', {
          added: r.added,
          updated: r.updated,
          unchanged: r.unchanged,
        }) +
        (r.sold
          ? ' ' + plural(r.sold, '{n} objet vendu sur l’autre appareil retiré.', '{n} objets vendus sur l’autre appareil retirés.')
          : '') +
        (r.layoutAdopted
          ? ' ' + t('Rangement, meubles et thèmes de l’autre appareil repris.')
          : r.rulesReplaced
            ? ' ' + t('Thèmes, règles et meubles remplacés.')
            : ''),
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
async function importCsvFile(event: Event) {
  const input = event.target as HTMLInputElement
  const file = input.files?.[0]
  input.value = ''
  if (!file) return
  try {
    const r = await importCsv(file)
    backupMessage.value = {
      text: r.skipped
        ? t('Import CSV terminé : {added} ajouté(s), {updated} mis à jour, {unchanged} inchangé(s), {skipped} ligne(s) ignorée(s).', {
            ...r,
          })
        : t('Import CSV terminé : {added} ajouté(s), {updated} mis à jour, {unchanged} inchangé(s).', { ...r }),
      cls: 'notice-ok',
    }
  } catch (e) {
    backupMessage.value = { text: e instanceof Error ? t(e.message) : t('Import impossible.'), cls: 'notice-danger' }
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
  if (window.confirm(t('Vider la file d’attente du scan ? Les objets déjà ajoutés à la collection ne sont pas touchés.'))) {
    await db.scans.clear()
  }
}
async function wipeAll() {
  const answer = window.prompt(
    t('Cela efface TOUTE la collection sur cet appareil. Pense à exporter une sauvegarde avant. Tape EFFACER pour confirmer.'),
  )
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
          {{ t('Ses bases sont interrogées en premier (les autres aussi) ; ses sites de vente sont proposés en Brocante.') }}
        </p>
        <label class="field">
          {{ t('Monnaie') }}
          <select :value="settings.currency" @change="saveSetting('currency', ($event.target as HTMLSelectElement).value as Currency)">
            <option v-for="c in CURRENCIES" :key="c.id" :value="c.id">{{ t(c.label) }}</option>
          </select>
        </label>
        <p class="small muted">
          {{ t('Prix payés, ma valeur, prix max et prix Discogs. Les montants déjà saisis ne sont pas convertis.') }}
        </p>
      </div>
    </details>

    <details class="card group">
      <summary>
        <Icon name="key" /> {{ t('Clés des services') }} <span class="muted small">({{ keyCount }}/6)</span>
      </summary>
      <div class="stack body">
        <p class="small">
          {{ t('Aucune clé n’est nécessaire : l’appli marche sans. Chaque clé est un bonus (images, notes, recherches plus précises).') }}
        </p>
        <p class="small muted">{{ t('Gratuites sauf Anthropic. Elles restent sur cet appareil (jamais dans les sauvegardes).') }}</p>
        <ApiKeyField
          name="discogsToken"
          title="Discogs"
          :use="t('Musique : genres précis, plus de disques reconnus, prix.')"
          url="https://www.discogs.com/settings/developers"
          :test="testToken"
          :on-ok="startProcessing"
          :step="t('Sur la page des réglages développeur, génère un jeton personnel (« token »).')"
        />
        <ApiKeyField
          name="tmdbKey"
          title="TMDB"
          :use="t('Films : affiches, sagas, recherche par titre plus précise.')"
          url="https://www.themoviedb.org/settings/api"
          :test="testTmdbKey"
          :step="t('Dans les réglages du compte, demande une clé API pour un usage personnel (gratuit).')"
        />
        <ApiKeyField
          name="rawgKey"
          title="RAWG"
          :use="t('Jeux : images, recherche par titre plus précise, Metacritic.')"
          url="https://rawg.io/apidocs"
          :test="testRawgKey"
          :step="t('Demande une clé API gratuite (le formulaire demande un nom d’appli : « Mediamwa »).')"
        />
        <ApiKeyField
          name="omdbKey"
          title="OMDb"
          :use="t('Films : Metacritic, IMDb, Rotten Tomatoes (clé à activer par e-mail).')"
          url="https://www.omdbapi.com/apikey.aspx"
          :test="testOmdbKey"
          :step="t('Choisis la formule gratuite : la clé arrive par e-mail, active-la avec le lien du message.')"
        />
        <ApiKeyField
          name="googleBooksKey"
          title="Google Books"
          :use="t('Livres américains et anglais (marche sans clé, mais souvent saturé).')"
          url="https://console.cloud.google.com/apis/library/books.googleapis.com"
          :test="testGoogleBooksKey"
          :step="t('Crée un projet Google Cloud, active « Books API », puis crée une clé API.')"
        />
        <ApiKeyField
          name="anthropicKey"
          title="Anthropic"
          :use="t('Reconnaissance par photo (payant, quelques centimes ; photos envoyées à Anthropic).')"
          url="https://console.anthropic.com/settings/keys"
          :test="testAnthropicKey"
          :step="t('Ajoute un peu de crédit (payant, quelques centimes par photo), puis crée une clé API.')"
        />
      </div>
    </details>

    <details class="card group">
      <summary><Icon name="star" /> {{ t('Avis et prix') }}</summary>
      <div class="stack body">
        <ScoresPanel />
        <PricesPanel />
      </div>
    </details>

    <details class="card group">
      <summary>
        <Icon name="save" /> {{ t('Sauvegarde et export') }}
        <span class="muted small">({{ plural(cdCount, '{n} objet', '{n} objets') }})</span>
      </summary>
      <div class="stack body">
        <p class="small muted">
          {{
            t('Données sur cet appareil uniquement. Exporte ici, importe sur l’autre appareil : l’import fusionne, sans rien supprimer.')
          }}
        </p>
        <p class="small">
          {{
            settings.lastBackupAt
              ? t('Dernière sauvegarde depuis ce téléphone : le {date}.', { date: fmtDate(settings.lastBackupAt) })
              : t('Pas encore de sauvegarde notée sur ce téléphone (les exports faits avant décembre 2026 ne sont pas comptés).')
          }}
        </p>
        <div class="row">
          <button class="btn btn-primary" @click="exportData"><Icon name="download" /> {{ t('Exporter') }}</button>
          <label class="btn">
            <Icon name="upload" /> {{ t('Importer') }}
            <input type="file" accept="application/json,.json" hidden @change="importData" />
          </label>
        </div>
        <h2 class="sub">{{ t('Tableur (CSV)') }}</h2>
        <p class="small muted">
          {{ t('Tous les univers. À l’import, une ligne avec un « id » connu met l’objet à jour ; sans id, elle l’ajoute.') }}
        </p>
        <div class="row">
          <button class="btn" @click="exportCsv"><Icon name="file-down" /> {{ t('Exporter') }}</button>
          <label class="btn">
            <Icon name="file-up" /> {{ t('Importer') }}
            <input type="file" accept=".csv,text/csv" hidden @change="importCsvFile" />
          </label>
        </div>
        <RouterLink to="/importer" class="btn btn-small"
          ><Icon name="file-up" /> {{ t('Importer une liste d’un autre tableur ou de PriceCharting') }}</RouterLink
        >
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
        <button class="btn btn-small" @click="resetThickness">{{ t('Valeurs par défaut') }}</button>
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
.appearance p {
  margin: 0;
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
