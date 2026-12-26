<script setup lang="ts">
import Icon from '../components/Icon.vue'
import { computed, reactive, ref, watch } from 'vue'
import { newId } from '../db/database'
import ShelfIcon from '../components/ShelfIcon.vue'
import {
  caseMediaOf,
  furnitureCapacity,
  furnitureFor,
  newFurniture,
  furnitureWarnings,
  MODELS,
  ORIENTATIONS,
  type Furniture,
  type Orientation,
} from '../layout/furniture'
import { offerUndo } from '../services/undo'
import { currentMedia, saveSetting, settings } from '../services/settings'
import { mediaInfo, type MediaKind } from '../lib/media'
import { useUniverseOrder } from '../services/universeOrder'
import { locale, t } from '../i18n'
import BackLink from '../components/BackLink.vue'

/** Les univers, du plus rempli au moins rempli. */
const universeOrder = useUniverseOrder()

// Configurateur de meubles : dimensions, nombre de niveaux, double rangée, univers de chaque case
// (CD, livres, films, jeux, ou réservée à autre chose), ordre de remplissage.
// Chaque modification est enregistrée immédiatement.

const list = reactive<Furniture[]>(JSON.parse(JSON.stringify(settings.furniture)))
watch(
  () => settings.furniture,
  (f) => list.splice(0, list.length, ...JSON.parse(JSON.stringify(f))),
)
function commit() {
  for (const f of list) {
    // Valeurs raisonnables, même si un champ a été vidé.
    f.levels = Math.min(30, Math.max(1, Math.round(Number(f.levels) || 1)))
    f.columns = Math.min(10, Math.max(1, Math.round(Number(f.columns) || 1)))
    f.innerWidthCm = Math.max(1, Number(f.innerWidthCm) || 1)
    f.innerHeightCm = Math.max(1, Number(f.innerHeightCm) || 1)
    f.depthCm = Math.max(1, Number(f.depthCm) || 1)
    f.reserved = f.reserved.filter((k) => {
      const [l, c] = k.split('-').map(Number)
      return l <= f.levels && c <= f.columns
    })
  }
  return saveSetting('furniture', JSON.parse(JSON.stringify(list)))
}

const total = computed(() => furnitureFor(list, 'cd').reduce((sum, f) => sum + furnitureCapacity(f).standardCds, 0))
/** Mètres de rangée d'un meuble (toutes ses cases utilisées). */
const meters = (f: Furniture) =>
  (furnitureCapacity(f).mm / 1000).toLocaleString(locale(), { minimumFractionDigits: 1, maximumFractionDigits: 1 })

function move(i: number, delta: number) {
  const j = i + delta
  if (j < 0 || j >= list.length) return
  const [f] = list.splice(i, 1)
  list.splice(j, 0, f)
  void commit()
}

function remove(f: Furniture) {
  const at = list.indexOf(f)
  const copy = JSON.parse(JSON.stringify(f)) as Furniture
  list.splice(at, 1)
  void commit()
  // Lu dans les réglages : « Annuler » marche aussi après avoir quitté l'écran.
  offerUndo(t('« {name} » retiré', { name: f.name }), async () => {
    const now = JSON.parse(JSON.stringify(settings.furniture)) as Furniture[]
    now.splice(at, 0, copy)
    await saveSetting('furniture', now)
  })
}

const modelKey = ref(MODELS[1].key)
function add() {
  const model = MODELS.find((m) => m.key === modelKey.value)!
  list.push(newFurniture(model, newId(), list, currentMedia()))
  void commit()
}

type CaseUse = MediaKind | 'reserve' | 'libre'
const RESERVED_LABEL = 'Autre chose'

function caseUse(f: Furniture, level: number, column: number): CaseUse {
  if (f.reserved.includes(`${level}-${column}`)) return 'reserve'
  return f.freeShelving ? 'libre' : caseMediaOf(f, level, column)
}

/** Univers d'une case (ou réservée à autre chose : déco, objets…). */
function setCase(f: Furniture, level: number, column: number, use: CaseUse) {
  const key = `${level}-${column}`
  const caseMedia = { ...f.caseMedia }
  delete caseMedia[key]
  f.reserved = f.reserved.filter((k) => k !== key)
  if (use === 'reserve') f.reserved.push(key)
  else if (use === 'libre') {
    // Meuble rangé sur place : la case sert au rangement ; son univers d'avant reste noté.
    if (f.caseMedia?.[key]) caseMedia[key] = f.caseMedia[key]
  } else if (use !== (f.media ?? 'cd')) caseMedia[key] = use
  f.caseMedia = Object.keys(caseMedia).length ? caseMedia : undefined
  void commit()
}

/** Univers du meuble entier : les cases attribuées à part le restent. */
function setMedia(f: Furniture, media: MediaKind) {
  f.media = media === 'cd' ? undefined : media
  if (f.caseMedia) {
    const kept = Object.fromEntries(Object.entries(f.caseMedia).filter(([, m]) => m !== media))
    f.caseMedia = Object.keys(kept).length ? kept : undefined
  }
  void commit()
}

/**
 * Rangement par thème (l'appli calcule les places) ou sur place (tu scannes ce qui y est déjà).
 * L'univers et les cases restent enregistrés : ils resservent si le meuble repasse en rangement par thème.
 */
function setFree(f: Furniture, free: boolean) {
  f.freeShelving = free || undefined
  void commit()
}

/** Debout (par défaut) ou couchés, tranche vers le haut (tiroirs, bacs). */
function setOrientation(f: Furniture, o: Orientation) {
  f.orientation = o === 'couche' ? 'couche' : undefined
  void commit()
}

/** Icône de l'univers du meuble (résumé du menu déroulant). */
const mediaIcon = (f: Furniture) => (f.freeShelving ? 'layers' : mediaInfo(f.media ?? 'cd').icon)

const modelNote = computed(() => MODELS.find((m) => m.key === modelKey.value)?.note)
</script>

<template>
  <main class="page stack">
    <BackLink to="/rangement" class="small">{{ t('← Rangement') }}</BackLink>
    <h1><ShelfIcon /> {{ t('Mes meubles') }}</h1>
    <p class="small muted">
      {{ t('Capacité : ≈ {n} CD.', { n: total }) }}
    </p>

    <!-- Un menu déroulant par meuble : la liste reste lisible, on n'ouvre que celui qu'on modifie. -->
    <details v-for="(f, i) in list" :key="f.id" class="card group">
      <summary>
        <span class="badge badge-info">{{ i + 1 }}</span>
        {{ f.name }}
        <span class="muted small sum"
          ><Icon :name="mediaIcon(f)" /> · {{ f.levels }} niv.<template v-if="f.columns > 1"> × {{ f.columns }}</template> ·
          {{ meters(f) }} m</span
        >
        <span v-if="furnitureWarnings(f).length" class="warn-icon" role="img" :aria-label="t('À vérifier')"><Icon name="warning" /></span>
      </summary>
      <div class="stack group-body">
        <div class="row">
          <input v-model="f.name" class="grow name" :aria-label="t('Nom du meuble {n}', { n: i + 1 })" @change="commit" />
          <button class="btn btn-small" :disabled="i === 0" :aria-label="t('Remplir avant')" @click="move(i, -1)">↑</button>
          <button class="btn btn-small" :disabled="i === list.length - 1" :aria-label="t('Remplir après')" @click="move(i, 1)">↓</button>
        </div>
        <p class="small muted">
          {{ t(f.model)
          }}<template v-if="(f.media ?? 'cd') === 'cd' && !f.freeShelving">
            · {{ t('{n} CD par rangée', { n: furnitureCapacity(f).perRow }) }} · ≈ {{ furnitureCapacity(f).standardCds }} CD</template
          >
        </p>

        <label class="field">
          {{ t('Rangement') }}
          <select :value="f.freeShelving ? 'libre' : 'theme'" @change="setFree(f, ($event.target as HTMLSelectElement).value === 'libre')">
            <option value="theme">{{ t('Par thème : l’appli calcule les places') }}</option>
            <option value="libre">{{ t('Sur place : je scanne ce qui y est') }}</option>
          </select>
        </label>
        <p v-if="f.freeShelving" class="small muted">
          {{ t('Rien n’y sera déplacé. Tous les univers peuvent s’y mélanger. Scanne chaque niveau de gauche à droite.') }}
          <RouterLink :to="{ name: 'sur-place', query: { meuble: f.id } }"><Icon name="scan" /> {{ t('Scanner un niveau') }}</RouterLink>
        </p>

        <label v-if="!f.freeShelving" class="field">
          {{ t('Univers') }}
          <select :value="f.media ?? 'cd'" @change="setMedia(f, ($event.target as HTMLSelectElement).value as MediaKind)">
            <option v-for="m in universeOrder" :key="m.id" :value="m.id">{{ m.label }}</option>
          </select>
        </label>

        <div class="form-grid">
          <label class="field">
            {{ t('Niveaux') }}
            <input v-model.number="f.levels" type="number" min="1" max="30" @change="commit" />
          </label>
          <label class="field">
            {{ t('Cases par niveau') }}
            <input v-model.number="f.columns" type="number" min="1" max="10" @change="commit" />
          </label>
          <label class="field">
            {{ t("Largeur d'une case (cm)") }}
            <input v-model.number="f.innerWidthCm" type="number" step="0.5" min="1" @change="commit" />
          </label>
          <label class="field">
            {{ t("Hauteur d'une case (cm)") }}
            <input v-model.number="f.innerHeightCm" type="number" step="0.5" min="1" @change="commit" />
          </label>
          <label class="field">
            {{ t('Profondeur (cm)') }}
            <input v-model.number="f.depthCm" type="number" step="0.5" min="1" @change="commit" />
          </label>
          <label class="field">
            {{ t('Rangées en profondeur') }}
            <select v-model.number="f.depthRows" @change="commit">
              <option :value="1">{{ t('1 rangée') }}</option>
              <option :value="2">{{ t('2 (devant + derrière)') }}</option>
            </select>
          </label>
          <label class="field">
            {{ t('Position') }}
            <select
              :value="f.orientation ?? 'debout'"
              @change="setOrientation(f, ($event.target as HTMLSelectElement).value as Orientation)"
            >
              <option v-for="o in ORIENTATIONS" :key="o.id" :value="o.id">{{ o.label }}</option>
            </select>
          </label>
          <label class="field">
            {{ t('Couches en hauteur') }}
            <select v-model.number="f.layers" @change="commit">
              <option :value="1">{{ t('1 couche') }}</option>
              <option :value="2">{{ t('2 (avec plateau)') }}</option>
            </select>
          </label>
        </div>

        <ul v-if="furnitureWarnings(f).length" class="warnings small">
          <li v-for="w in furnitureWarnings(f)" :key="w">{{ w }}</li>
        </ul>

        <div>
          <p class="small muted label">{{ t('Contenu de chaque case') }}</p>
          <div class="cases" :style="{ gridTemplateColumns: `repeat(${f.columns}, minmax(0, 1fr))` }">
            <template v-for="level in f.levels" :key="level">
              <label
                v-for="column in f.columns"
                :key="`${level}-${column}`"
                class="case"
                :class="{ off: caseUse(f, level, column) === 'reserve' }"
              >
                <span class="case-name"
                  >{{ t('Niv. {n}', { n: level }) }}<template v-if="f.columns > 1"> · {{ t('case {n}', { n: column }) }}</template></span
                >
                <select
                  :value="caseUse(f, level, column)"
                  :aria-label="
                    f.columns > 1
                      ? t('Contenu du niveau {level} case {n}', { level, n: column })
                      : t('Contenu du niveau {level}', { level })
                  "
                  @change="setCase(f, level, column, ($event.target as HTMLSelectElement).value as CaseUse)"
                >
                  <option v-if="f.freeShelving" value="libre">{{ t('Rangement') }}</option>
                  <template v-else>
                    <option v-for="m in universeOrder" :key="m.id" :value="m.id">{{ m.label }}</option>
                  </template>
                  <option value="reserve">{{ t(RESERVED_LABEL) }}</option>
                </select>
              </label>
            </template>
          </div>
        </div>

        <button class="btn btn-small btn-danger remove" @click="remove(f)">{{ t('Retirer ce meuble') }}</button>
      </div>
    </details>

    <section class="card stack">
      <h2>{{ t('Ajouter un meuble') }}</h2>
      <div class="row">
        <select v-model="modelKey" class="grow" :aria-label="t('Modèle')">
          <option v-for="m in MODELS" :key="m.key" :value="m.key">{{ t(m.model) }}</option>
        </select>
        <button class="btn btn-primary" @click="add">{{ t('+ Ajouter ce meuble') }}</button>
      </div>
      <p v-if="modelNote" class="small muted">{{ t(modelNote) }}</p>
    </section>
  </main>
</template>

<style scoped>
.warn-icon {
  margin-left: 4px;
  color: var(--warn);
}
.name {
  font-weight: 600;
  min-width: 0;
}
.warnings {
  margin: 0;
  padding: 10px 12px 10px 28px;
  border-radius: var(--radius-sm);
  background: var(--warn-bg);
  color: var(--warn);
}
.label {
  margin: 0 0 6px;
}
.cases {
  display: grid;
  gap: 4px;
}
.case {
  display: flex;
  align-items: center;
  gap: 6px;
  padding: 4px 10px;
  border-radius: 999px;
  font-size: 0.8rem;
  background: var(--surface-2);
  cursor: pointer;
}
.case select {
  flex: 1;
  min-width: 0;
  font-size: 0.8rem;
  padding: 2px 20px 2px 4px;
  background-position: right 4px center;
  background-size: 12px;
  min-height: 32px;
}
.case-name {
  white-space: nowrap;
}
.case.off {
  background: repeating-linear-gradient(45deg, transparent 0 6px, var(--border) 6px 8px);
  color: var(--muted);
}
.remove {
  align-self: flex-start;
}
.sum {
  font-weight: 400;
}
</style>
