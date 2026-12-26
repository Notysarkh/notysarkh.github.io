<script setup lang="ts">
import Icon from '../components/Icon.vue'
import { computed, ref } from 'vue'
import FurnitureDiagram from '../components/FurnitureDiagram.vue'
import ShelfIcon from '../components/ShelfIcon.vue'
import T from '../components/T.vue'
import { fmtDateTime, isOne, locale, plural, t } from '../i18n'
import { buildPlan } from '../classification/engine'
import { useLiveQuery } from '../composables/useLiveQuery'
import { db, itemsOf } from '../db/database'
import type { ArtistInfo, Cd } from '../db/types'
import { furnitureFor, furnitureWarnings, MODELS, newFurniture, type FurnitureModel } from '../layout/furniture'
import { newId } from '../db/database'
import { itemLabel } from '../lib/media'
import { useMedia } from '../composables/useMedia'
import { applyLayout, computeLayout, countMoves, insertionsFor, placeCd } from '../services/layout'
import { layoutAppliedAtFor, layoutOptionsFor, layoutOptionsKey, rulesFor, saveSetting, settings } from '../services/settings'
import { kept } from '../services/screenState'

// Écran « Rangement » : répartition des objets de l'univers en cours dans ses meubles, case par case.
// « Appliquer » enregistre en une fois le classement (thèmes, écran Classement) et les emplacements.

const { media, w } = useMedia()
const cds = useLiveQuery(() => itemsOf(media.value), [] as Cd[])
const artistInfos = useLiveQuery(
  async () => new Map((await db.artists.toArray()).map((a) => [a.mbArtistId, a])),
  new Map<string, ArtistInfo>(),
)

// Classement puis répartition, recalculés à chaque changement (collection, règles, meubles, options).
const plan = computed(() => buildPlan(cds.value, rulesFor(media.value), artistInfos.value))
const layout = computed(() => computeLayout(plan.value, media.value))
/** Les meubles (ou parties de meubles) de cet univers. */
const myFurniture = computed(() => furnitureFor(settings.furniture, media.value))
const appliedAtMs = computed(() => layoutAppliedAtFor(media.value))
const moves = computed(() => countMoves(layout.value, cds.value))
/**
 * Changements de thème venus du Classement pour des objets qui ne changent PAS de place dans les meubles
 * (sinon ils sont déjà comptés ci-dessus) : utile surtout sans meuble pour cet univers, ou pour les objets sans boîte.
 * Un simple décalage d'ordre sans changement de place n'est pas compté (rien à faire pour toi).
 */
const classOnly = computed(
  () =>
    cds.value.filter((cd) => {
      const p = plan.value.placement.get(cd.id)
      if (!p || cd.themeId === p.themeId) return false
      const lp = layout.value.placement.get(cd.id)
      const moved = (!!lp || !!cd.location) && (lp?.slotId !== cd.location?.slotId || lp?.position !== cd.location?.position)
      return !moved
    }).length,
)
const pending = computed(() => moves.value.total + classOnly.value)
/** Places calculées, et rien n'a bougé depuis. */
const upToDate = computed(() => !!appliedAtMs.value && !pending.value)

const meters = (mm: number) => (mm / 1000).toLocaleString(locale(), { minimumFractionDigits: 1, maximumFractionDigits: 1 })
const fillPct = computed(() => Math.round((layout.value.neededMm / Math.max(1, layout.value.capacityMm)) * 100))
const appliedAt = computed(() => (appliedAtMs.value ? fmtDateTime(appliedAtMs.value) : null))

// --- Options ---
// Propres à cet univers : changer la marge des jeux ne touche pas au plan des CD.
const options = computed(() => layoutOptionsFor(media.value))
const margin = ref(options.value.marginPct)
function saveMargin() {
  const m = Math.min(300, Math.max(0, Math.round(Number(margin.value) || 0)))
  margin.value = m
  void saveSetting(layoutOptionsKey(media.value), { ...options.value, marginPct: m })
}
function setNewSlot(v: boolean) {
  void saveSetting(layoutOptionsKey(media.value), { ...options.value, themeStartsNewSlot: v })
}

/** Changements depuis le dernier rangement appliqué, en une ligne. */
const moveParts = computed(() => {
  const m = moves.value
  const p: string[] = []
  if (m.added) p.push(plural(m.added, '{n} nouveau à placer', '{n} nouveaux à placer'))
  if (m.otherRow) p.push(t('{n} à changer de rangée', { n: m.otherRow }))
  if (m.shifted) p.push(plural(m.shifted, '{n} décalé d’une place', '{n} décalés d’une place'))
  if (m.removed) p.push(t('{n} sans place', { n: m.removed }))
  return p
})

// --- Rangée sélectionnée (détail des CD) ---
const selected = kept('selected', ref<string>())
const selectedContent = computed(() => layout.value.slots.find((s) => s.slot.id === selected.value))
function select(id: string) {
  selected.value = selected.value === id ? undefined : id
}
const themeColor = (cd: Cd) => {
  const p = plan.value.placement.get(cd.id)
  return plan.value.themes.find((t) => t.theme.id === p?.themeId)?.theme.color ?? '#999'
}

// --- Nouveaux CD à glisser à leur place (sans tout recalculer) ---
// Les objets sans boîte n'ont jamais de place dans les meubles (rangés à part) : ils ne sont pas « nouveaux à ranger ».
const unplaced = computed(() => cds.value.filter((cd) => !cd.location && !cd.noBox))
const toInsert = computed(() => {
  if (!appliedAtMs.value) return []
  const list = unplaced.value.slice(0, 30)
  const findPlace = list.length ? insertionsFor(plan.value, cds.value, media.value) : undefined
  return list.map((cd) => ({ cd, ins: findPlace?.(cd) ?? null }))
})
const unplacedCount = computed(() => unplaced.value.length)
const neighbour = (cd: Cd | undefined) => (cd ? itemLabel(cd) : '')
/** « 22,5 » en français, « 22.5 » en anglais. */
const cmText = (n: number) => n.toLocaleString(locale())

// --- Les 3 étapes (revue UX du 13/12/2026) : 1. Meubles, 2. Ordre (calculer les places), 3. Ranger ---
/** Un meuble pour cet univers, ou un meuble rangé sur place : l'étape 1 est faite. */
const hasFurniture = computed(() => myFurniture.value.length > 0 || settings.furniture.some((f) => f.freeShelving))
const step = computed(() => (!hasFurniture.value ? 1 : !appliedAtMs.value ? 2 : 3))
const STEPS = [
  { n: 1, label: 'Meubles', to: '/rangement/meubles' },
  { n: 2, label: 'Ordre', to: '/classement' },
  { n: 3, label: 'Ranger', to: '/rangement/ranger' },
] as const
/** Modèles proposés pour le premier meuble (les autres sont dans « Mes meubles »). */
const STARTERS = ['billy-80', 'kallax-4x4', 'meuble-cd', 'generique']
const starters = computed(() => STARTERS.map((k) => MODELS.find((m) => m.key === k)!).filter(Boolean))
const added = ref('')
async function addFirst(model: FurnitureModel) {
  const f = newFurniture(model, newId(), settings.furniture, media.value)
  await saveSetting('furniture', [...JSON.parse(JSON.stringify(settings.furniture)), f])
  added.value = t('« {name} » ajouté. Ses dimensions sont modifiables dans « Mes meubles ».', { name: f.name })
}

// --- Application ---
const applying = ref(false)
const message = ref('')
async function apply() {
  applying.value = true
  try {
    await applyLayout(plan.value, layout.value, media.value)
    message.value = t('Places calculées : chaque {one} connaît maintenant son emplacement.', { one: w.value.one })
  } finally {
    applying.value = false
  }
}
</script>

<template>
  <main class="page stack">
    <h1 class="title">{{ t('Rangement') }}</h1>
    <!-- Les 3 étapes, toujours visibles : où on en est, et ce qui vient ensuite. -->
    <ol class="steps" :aria-label="t('Étapes du rangement')">
      <li
        v-for="s in STEPS"
        :key="s.n"
        :class="{ done: s.n < step, current: s.n === step }"
        :aria-current="s.n === step ? 'step' : undefined"
      >
        <RouterLink v-if="s.n < step || (s.n === 3 && step === 3)" :to="s.to"
          ><template v-if="s.n < step">✓ </template>{{ s.n }}. {{ t(s.label) }}</RouterLink
        >
        <span v-else>{{ s.n }}. {{ t(s.label) }}</span>
      </li>
    </ol>

    <section v-if="!hasFurniture" class="card stack">
      <h2 class="first-title">{{ t('Décris ton premier meuble') }}</h2>
      <div class="models">
        <button v-for="m in starters" :key="m.key" type="button" class="model" @click="addFirst(m)">
          <span
            class="shelf"
            :style="{ gridTemplateColumns: `repeat(${m.columns}, 1fr)`, gridTemplateRows: `repeat(${Math.min(m.levels, 8)}, 1fr)` }"
          >
            <i v-for="k in m.columns * Math.min(m.levels, 8)" :key="k" />
          </span>
          <strong>{{ t(m.name) }}</strong>
          <small
            >{{ plural(m.levels, '{n} niveau', '{n} niveaux') }}<template v-if="m.columns > 1"> × {{ m.columns }}</template></small
          >
        </button>
      </div>
      <RouterLink to="/rangement/meubles" class="small">{{ t('Autres modèles et dimensions sur mesure') }}</RouterLink>
    </section>
    <p v-if="added" class="notice notice-ok small" role="status">{{ added }}</p>
    <div class="row links">
      <RouterLink class="btn grow" to="/classement"><Icon name="themes" /> {{ t('Classement') }}</RouterLink>
      <RouterLink class="btn grow" to="/rangement/meubles"><ShelfIcon /> {{ t('Mes meubles') }}</RouterLink>
    </div>

    <div v-if="!cds.length" class="card stack">
      <p>{{ t('Scanne d’abord des {many} : l’appli calculera ensuite la place de chacun dans tes meubles.', { many: w.many }) }}</p>
      <RouterLink to="/scan" class="btn btn-primary"><Icon name="scan" /> {{ t('Scanner') }}</RouterLink>
    </div>

    <template v-else-if="hasFurniture">
      <!-- 1. Rangement : état, application, nouveaux à glisser, alertes -->
      <details class="card group" open>
        <summary>
          <Icon name="ruler" /> {{ t('Rangement') }}
          <span class="muted small">
            <template v-if="!appliedAt">· {{ t('places pas encore calculées') }}</template>
            <template v-else-if="pending">· {{ plural(pending, '{n} changement', '{n} changements') }}</template>
            <template v-else>· {{ t('à jour') }}</template>
          </span>
        </summary>
        <div class="stack group-body">
          <!-- Une ligne de chiffres, une ligne de changements, puis les actions sur une seule ligne. -->
          <p class="small summary">
            <strong>{{ plan.cdCount }} {{ isOne(plan.cdCount) ? w.one : w.many }}</strong> · {{ meters(layout.neededMm) }} /
            {{ meters(layout.capacityMm) }} m ({{ fillPct }} %)<template v-if="appliedAt">
              · {{ t('calculé le {date}', { date: appliedAt }) }}</template
            >
          </p>
          <p v-if="layout.overflow.length" class="notice notice-danger small">
            <strong>{{ t('Surcharge :') }}</strong> {{ t('{n} {many} sans place.', { n: layout.overflow.length, many: w.many }) }}
          </p>
          <p v-if="appliedAt && pending" class="small summary">
            {{ [...moveParts, ...(classOnly ? [plural(classOnly, '{n} changement de thème', '{n} changements de thème')] : [])].join(' · ')
            }}<template v-if="moves.shelvedToMove">
              · <strong>{{ plural(moves.shelvedToMove, '{n} déjà rangé à déplacer', '{n} déjà rangés à déplacer') }}</strong></template
            >
          </p>

          <div class="row actions">
            <button class="btn grow" :class="{ 'btn-primary': !upToDate }" :disabled="applying || upToDate" @click="apply">
              {{ t('✓ Calculer les places') }}
            </button>
            <RouterLink class="btn" to="/imprimer/plan" :aria-label="t('Plan imprimable')"
              ><Icon name="printer" /> {{ t('Plan') }}</RouterLink
            >
            <RouterLink class="btn" to="/imprimer/etiquettes" :aria-label="t('Étiquettes intercalaires')"
              ><Icon name="tag" /> {{ t('Étiquettes') }}</RouterLink
            >
          </div>
          <!-- Places à jour : la suite, c'est ranger. -->
          <RouterLink v-if="appliedAt" class="btn" :class="{ 'btn-primary': upToDate }" to="/rangement/ranger"
            ><Icon name="scan" /> {{ t('Ranger ma pile') }}</RouterLink
          >
          <RouterLink v-if="settings.furniture.some((f) => f.freeShelving)" class="btn" to="/rangement/sur-place"
            ><Icon name="layers" /> {{ t('Scanner mes étagères') }}</RouterLink
          >
          <p v-if="message" class="notice notice-ok small" role="status">{{ message }}</p>

          <details class="sub">
            <summary>
              {{ layout.suggestions.length ? t('Options et conseils ({n})', { n: layout.suggestions.length }) : t('Options') }}
            </summary>
            <div class="stack opts">
              <label class="row small inline">
                {{ t('Place libre par rangée') }}
                <input
                  v-model.number="margin"
                  class="pct"
                  type="number"
                  min="0"
                  max="300"
                  :aria-label="t('Place libre par rangée, en %')"
                  @change="saveMargin"
                />
                %
              </label>
              <label class="row small inline">
                <input
                  type="checkbox"
                  :checked="options.themeStartsNewSlot"
                  @change="setNewSlot(($event.target as HTMLInputElement).checked)"
                />
                {{ t('Chaque thème dans une nouvelle rangée') }}
              </label>
              <ul v-if="layout.suggestions.length" class="small plain muted">
                <li v-for="s in layout.suggestions" :key="s">{{ t(s) }}</li>
              </ul>
            </div>
          </details>

          <section v-if="toInsert.length" class="stack">
            <h2 class="sub">{{ t('Nouveaux à ranger ({n})', { n: unplacedCount }) }}</h2>
            <ul class="plain inserts">
              <li v-for="x in toInsert" :key="x.cd.id" class="stack">
                <RouterLink :to="{ name: 'cd', params: { id: x.cd.id } }"
                  ><strong>{{ neighbour(x.cd) }}</strong></RouterLink
                >
                <template v-if="x.ins">
                  <span class="small">
                    <Icon name="pin" /> {{ t('{slot}, place n° {n}', { slot: x.ins.slot.label, n: x.ins.position }) }}
                    <template v-if="x.ins.after"><br />{{ t('après « {name} »', { name: neighbour(x.ins.after) }) }}</template>
                    <template v-if="x.ins.before"><br />{{ t('avant « {name} »', { name: neighbour(x.ins.before) }) }}</template>
                  </span>
                  <span v-if="!x.ins.fits" class="small notice notice-warn">{{
                    t('Rangée pleine : pousse le dernier dans la rangée suivante.')
                  }}</span>
                  <button class="btn btn-small" @click="placeCd(x.cd, x.ins, plan)">{{ t('✓ C’est rangé') }}</button>
                </template>
                <span v-else class="small muted">{{ t('Pas de voisin rangé : applique le rangement.') }}</span>
              </li>
            </ul>
          </section>

          <details v-if="layout.tooTall.length" class="sub">
            <summary>{{ t('Trop hauts pour leur case ({n})', { n: layout.tooTall.length }) }}</summary>
            <p class="small muted">{{ t('Remonte la tablette, corrige la hauteur, ou passe le meuble en « Couchés ».') }}</p>
            <ul class="small plain">
              <li v-for="th in layout.tooTall.slice(0, 50)" :key="th.cd.id">
                <RouterLink :to="{ name: 'cd', params: { id: th.cd.id } }">{{ neighbour(th.cd) }}</RouterLink> :
                {{
                  (th.lying ? t('{h} cm de large (couché) pour {s} cm ({slot})') : t('{h} cm pour {s} cm ({slot})'))
                    .replace('{h}', cmText(th.heightCm))
                    .replace('{s}', cmText(th.shelfCm))
                    .replace('{slot}', th.slotLabel)
                }}
              </li>
            </ul>
          </details>
          <details v-if="layout.apart.length" class="sub">
            <summary><Icon name="box" /> {{ t('Sans boîte, rangés à part ({n})', { n: layout.apart.length }) }}</summary>
            <p class="small muted">{{ t('Hors meubles. Décoche « Sans boîte » sur la fiche pour les y remettre.') }}</p>
            <ul class="small plain">
              <li v-for="cd in layout.apart" :key="cd.id">
                <RouterLink :to="{ name: 'cd', params: { id: cd.id } }">{{ neighbour(cd) }}</RouterLink>
              </li>
            </ul>
          </details>
          <details v-if="layout.cuts.length" class="sub">
            <summary>
              {{
                media === 'cd'
                  ? plural(layout.cuts.length, '{n} artiste sur plusieurs rangées', '{n} artistes sur plusieurs rangées')
                  : t('{n} {creators} sur plusieurs rangées', { n: layout.cuts.length, creators: w.creators })
              }}
            </summary>
            <ul class="small plain">
              <li v-for="c in layout.cuts" :key="c.label + c.slotLabels[0]">
                <strong>{{ c.label }}</strong> : {{ c.slotLabels.join(' → ') }}
              </li>
            </ul>
          </details>
          <details v-if="layout.overflow.length" class="sub">
            <summary>{{ t('{n} {many} sans place', { n: layout.overflow.length, many: w.many }) }}</summary>
            <ul class="small plain">
              <li v-for="cd in layout.overflow" :key="cd.id">{{ neighbour(cd) }}</li>
            </ul>
          </details>
        </div>
      </details>

      <!-- 2. Meubles : le plan de chaque meuble, case par case -->
      <details class="card group">
        <summary>
          <ShelfIcon /> {{ t('Meubles') }} <span class="muted small">({{ myFurniture.length }})</span>
        </summary>
        <div class="stack group-body">
          <p v-if="!myFurniture.length" class="notice notice-warn small">
            <T k="Aucun meuble pour les {many} : attribue-en un dans {link}." :params="{ many: w.many }"
              ><template #link
                ><RouterLink to="/rangement/meubles">{{ t('Mes meubles') }}</RouterLink></template
              ></T
            >
          </p>
          <section v-for="f in myFurniture" :key="f.id" class="stack">
            <h2 class="sub">{{ f.name }}</h2>
            <p v-for="fw in furnitureWarnings(f)" :key="fw" class="small muted warn"><Icon name="warning" /> {{ fw }}</p>
            <FurnitureDiagram :furniture="f" :slots="layout.slots" :selected="selected" @select="select" />
            <div v-if="selectedContent && selectedContent.slot.furnitureId === f.id" class="card detail">
              <div class="row">
                <strong class="grow">{{ selectedContent.slot.label }}</strong>
                <button class="btn btn-small" @click="selected = undefined">{{ t('Fermer') }}</button>
              </div>
              <p class="small muted">
                {{ selectedContent.cds.length }} {{ isOne(selectedContent.cds.length) ? w.one : w.many }} ·
                {{ Math.round(selectedContent.usedMm / 10) }} / {{ Math.round(selectedContent.slot.capacityMm / 10) }} cm ·
                {{ t('de gauche à droite :') }}
              </p>
              <ol class="small cds">
                <li v-for="cd in selectedContent.cds" :key="cd.id">
                  <span class="dot" :style="{ background: themeColor(cd) }"></span>
                  <RouterLink :to="{ name: 'cd', params: { id: cd.id } }">{{ neighbour(cd) }}</RouterLink>
                  <span v-if="cd.year" class="muted"> ({{ cd.year }})</span>
                </li>
              </ol>
            </div>
          </section>
        </div>
      </details>

      <!-- 3. Thèmes : où commence et où finit chaque thème -->
      <details class="card group">
        <summary>
          <Icon name="palette" /> {{ t('Thèmes') }} <span class="muted small">({{ layout.themeRanges.length }})</span>
        </summary>
        <div class="group-body">
          <ul class="legend">
            <li v-for="r in layout.themeRanges" :key="r.theme.id">
              <span class="dot" :style="{ background: r.theme.color }"></span>
              <span class="grow">
                <strong>{{ r.theme.name }}</strong> <span class="muted">({{ r.cdCount }})</span><br />
                <span class="small muted">
                  {{ layout.slots[r.from].slot.label }}<template v-if="r.to !== r.from"> → {{ layout.slots[r.to].slot.label }}</template>
                </span>
              </span>
            </li>
          </ul>
        </div>
      </details>
    </template>
  </main>
</template>

<style scoped>
.steps {
  display: flex;
  gap: 6px;
  margin: 0;
  padding: 0;
  list-style: none;
}
.steps li {
  flex: 1;
  border-radius: 12px;
  background: var(--surface);
  color: var(--muted);
  font-size: 0.8125rem;
  font-weight: 700;
  text-align: center;
}
.steps li > * {
  display: block;
  padding: 10px 4px;
  color: inherit;
  text-decoration: none;
}
.steps li.current {
  background: var(--primary);
  color: var(--primary-text);
}
.steps li.done {
  background: var(--ok-bg, #dcefe0);
  color: var(--ok, #2e7d32);
}
.first-title {
  margin: 0;
  font-size: 1.1rem;
}
.models {
  display: grid;
  grid-template-columns: repeat(2, minmax(0, 1fr));
  gap: 10px;
}
.model {
  display: flex;
  flex-direction: column;
  align-items: flex-start;
  gap: 2px;
  padding: 12px;
  border: 1px solid var(--border);
  border-radius: 16px;
  background: var(--surface);
  color: var(--text);
  font: inherit;
  text-align: left;
  cursor: pointer;
}
.model small {
  color: var(--muted);
}
.shelf {
  display: grid;
  gap: 3px;
  width: 100%;
  height: 64px;
  margin-bottom: 6px;
  padding: 3px;
  border: 3px solid var(--text);
  border-radius: 4px;
}
.shelf i {
  background: var(--surface-2);
}
.summary {
  margin: 0;
}

.legend {
  list-style: none;
  margin: 0;
  padding: 0;
  display: flex;
  flex-direction: column;
  gap: 8px;
}
.legend li {
  display: flex;
  gap: 10px;
  align-items: flex-start;
}
.dot {
  display: inline-block;
  width: 12px;
  height: 12px;
  border-radius: 3px;
  flex: none;
  margin-top: 4px;
}
.warn {
  margin: 0;
}
.detail {
  display: flex;
  flex-direction: column;
  gap: 6px;
}
.cds {
  margin: 0;
  padding-left: 28px;
}
.cds li {
  margin: 3px 0;
}
.cds .dot {
  margin: 0 6px 0 0;
  vertical-align: middle;
}

.inserts li {
  gap: 4px;
  padding: 8px 0;
  border-top: 1px solid var(--border);
}
.inserts .btn {
  align-self: flex-start;
}
.plain {
  margin: 8px 0 0;
  padding-left: 18px;
}
h2 {
  margin-bottom: 0;
}
.title {
  margin: 0;
}
.links {
  flex-wrap: nowrap;
}
.links .btn {
  justify-content: center;
}
h2.sub {
  margin: 0;
  font-size: 1rem;
}
/* Sur un petit écran, les boutons passent à la ligne au lieu d'être coupés. */
.actions {
  gap: 6px;
  flex-wrap: wrap;
}
.actions .btn {
  flex: 1 0 auto;
  padding-left: 10px;
  padding-right: 10px;
  white-space: nowrap;
}
.opts {
  gap: 8px;
  margin-top: 8px;
}
.inline {
  flex-wrap: nowrap;
  align-items: center;
  gap: 6px;
}
.pct {
  width: 72px;
  padding: 6px 8px;
}
.sub > summary {
  cursor: pointer;
  font-weight: 600;
  font-size: 0.9rem;
}
.sub > p {
  margin: 6px 0 0;
}
</style>
