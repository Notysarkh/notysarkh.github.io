<script setup lang="ts">
import Icon from '../components/Icon.vue'
import { computed, ref } from 'vue'
import CoverImage from '../components/CoverImage.vue'
import FurnitureDiagram from '../components/FurnitureDiagram.vue'
import ShelfIcon from '../components/ShelfIcon.vue'
import ShelfModels from '../components/ShelfModels.vue'
import { isOne, locale, plural, t } from '../i18n'
import { buildPlan } from '../classification/engine'
import { useLiveQuery } from '../composables/useLiveQuery'
import { db, itemsOf } from '../db/database'
import type { ArtistInfo, Cd } from '../db/types'
import { furnitureFor, furnitureWarnings, newFurniture, type FurnitureModel } from '../layout/furniture'
import { newId } from '../db/database'
import { itemLabel } from '../lib/media'
import { useMedia } from '../composables/useMedia'
import type { Insertion } from '../layout/insertion'
import { useAllItems } from '../services/allItems'
import { applyLayout, computeLayout, countMoves, inFreeShelving, insertionsFor, placeCd } from '../services/layout'
import { offerUndo } from '../services/undo'
import { layoutAppliedAtFor, layoutOptionsFor, layoutOptionsKey, rulesFor, saveSetting, settings } from '../services/settings'
import { kept } from '../services/screenState'

// Écran « Rangement » : répartition des objets de l'univers en cours dans ses meubles, case par case.
// Un seul bouton noir à la fois, celui de la situation (revue du 30/12/2026) : « Proposer les places » la première fois,
// « Ranger en scannant » tant qu'il reste des objets à poser, « Scanner une étagère » pour un meuble déjà rangé.
// « Tout réorganiser » recalcule tout et enregistre en une fois l'ordre (thèmes) et les emplacements.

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

const meters = (mm: number) => (mm / 1000).toLocaleString(locale(), { minimumFractionDigits: 1, maximumFractionDigits: 1 })
const fillPct = computed(() => Math.round((layout.value.neededMm / Math.max(1, layout.value.capacityMm)) * 100))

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
const NEWS_SHOWN = 5
const toInsert = computed(() => {
  if (!appliedAtMs.value) return []
  const list = unplaced.value.slice(0, NEWS_SHOWN)
  const findPlace = list.length ? insertionsFor(plan.value, cds.value, media.value) : undefined
  return list.map((cd) => ({ cd, ins: findPlace?.(cd) ?? null }))
})
/** Ceux qui ont une place, mais que tu n'as pas encore posés. */
const waiting = computed(() => cds.value.filter((cd) => cd.location && !cd.shelvedAt && !cd.noBox && !inFreeShelving(cd)).length)
const toShelve = computed(() => unplaced.value.length + waiting.value)
const count = (n: number) => `${n} ${isOne(n) ? w.value.one : w.value.many}`
/** « Billy · niveau 3 · après Untel » */
const insertText = (ins: Insertion) =>
  [
    ins.slot.label,
    ins.after
      ? t('après « {name} »', { name: neighbour(ins.after) })
      : ins.before
        ? t('avant « {name} »', { name: neighbour(ins.before) })
        : t('n° {n}', { n: ins.position }),
  ].join(' · ')
async function place(cd: Cd, ins: Insertion) {
  offerUndo(t('« {name} » rangé', { name: cd.title }), await placeCd(cd, ins, plan.value))
}
const neighbour = (cd: Cd | undefined) => (cd ? itemLabel(cd) : '')
/** « 22,5 » en français, « 22.5 » en anglais. */
const cmText = (n: number) => n.toLocaleString(locale())

// --- Meubles déjà rangés (« sur place ») : rien à calculer, l'appli note ce qui s'y trouve ---
const all = useAllItems()
const freeFurniture = computed(() =>
  settings.furniture
    .filter((f) => f.freeShelving)
    .map((f) => ({ ...f, count: all.value.filter((c) => c.location?.furnitureId === f.id).length })),
)
const hasFurniture = computed(() => myFurniture.value.length > 0 || freeFurniture.value.length > 0)
const onlyFree = computed(() => !myFurniture.value.length && freeFurniture.value.length > 0)

// --- Les 3 étapes, au premier passage seulement : 1. Meubles, 2. Ordre, 3. Ranger ---
const step = computed(() => (hasFurniture.value ? 2 : 1))
const firstTime = computed(() => !onlyFree.value && (!hasFurniture.value || !appliedAtMs.value))
const STEPS = [
  { n: 1, label: 'Meubles', to: '/rangement/meubles' },
  { n: 2, label: 'Ordre', to: '/classement' },
  { n: 3, label: 'Ranger', to: '' },
] as const
const added = ref('')
async function addFirst(model: FurnitureModel) {
  const f = newFurniture(model, newId(), settings.furniture, media.value)
  await saveSetting('furniture', [...JSON.parse(JSON.stringify(settings.furniture)), f])
  added.value = t('« {name} » ajouté. Ses dimensions sont modifiables dans « Meubles ».', { name: f.name })
}

// --- Application ---
const applying = ref(false)
const message = ref('')
async function apply() {
  // Rien ne permet de revenir en arrière : on prévient si des objets déjà posés doivent bouger.
  const n = moves.value.shelvedToMove
  if (
    n &&
    !window.confirm(plural(n, '{n} objet déjà rangé sera à déplacer. Continuer ?', '{n} objets déjà rangés seront à déplacer. Continuer ?'))
  )
    return
  const again = !!appliedAtMs.value
  applying.value = true
  try {
    await applyLayout(plan.value, layout.value, media.value)
    message.value = again ? t('✓ Places à jour') : ''
  } finally {
    applying.value = false
  }
}
</script>

<template>
  <main class="page stack">
    <!-- Premier passage : où on en est, et ce qui vient ensuite. -->
    <ol v-if="firstTime" class="steps" :aria-label="t('Étapes du rangement')">
      <li
        v-for="s in STEPS"
        :key="s.n"
        :class="{ done: s.n < step, current: s.n === step }"
        :aria-current="s.n === step ? 'step' : undefined"
      >
        <RouterLink v-if="s.to" :to="s.to"><template v-if="s.n < step">✓ </template>{{ s.n }}. {{ t(s.label) }}</RouterLink>
        <span v-else>{{ s.n }}. {{ t(s.label) }}</span>
      </li>
    </ol>

    <section v-if="!hasFurniture" class="card stack">
      <h2 class="first-title">{{ t('Décris ton premier meuble') }}</h2>
      <ShelfModels @pick="addFirst" />
      <RouterLink to="/rangement/meubles" class="small">{{ t('Autres modèles et dimensions sur mesure') }}</RouterLink>
    </section>
    <p v-if="added && firstTime" class="notice notice-ok small" role="status">{{ added }}</p>

    <div v-if="!cds.length" class="card stack">
      <p>{{ t('Scanne d’abord des {many} : l’appli calculera ensuite la place de chacun dans tes meubles.', { many: w.many }) }}</p>
      <RouterLink to="/scan" class="btn btn-primary"><Icon name="scan" /> {{ t('Scanner') }}</RouterLink>
    </div>

    <template v-else-if="hasFurniture">
      <!-- 1. Ce qu'il y a à faire -->
      <section v-if="onlyFree" class="card stack">
        <RouterLink v-for="f in freeFurniture" :key="f.id" class="free" :to="{ name: 'sur-place', query: { meuble: f.id } }">
          <strong class="grow">{{ f.name }}</strong>
          <span class="muted small">{{ plural(f.count, '{n} objet', '{n} objets') }}</span>
          <Icon name="chevron-right" />
        </RouterLink>
        <p v-if="unplaced.length" class="small muted">{{ t('{what} sans place', { what: count(unplaced.length) }) }}</p>
        <RouterLink class="btn btn-primary" to="/rangement/sur-place"><Icon name="layers" /> {{ t('Scanner une étagère') }}</RouterLink>
      </section>

      <section v-else-if="!appliedAtMs" class="card stack">
        <h2 class="first-title">{{ count(plan.cdCount) }}</h2>
        <button class="btn btn-primary" :disabled="applying" @click="apply">{{ t('Proposer les places') }}</button>
      </section>

      <section v-else-if="toShelve" class="card stack">
        <h2 class="first-title">
          {{
            waiting ? t('{what} à ranger', { what: count(toShelve) }) : plural(toShelve, '{n} nouveau à ranger', '{n} nouveaux à ranger')
          }}
        </h2>
        <ul v-if="toInsert.length" class="news">
          <li v-for="x in toInsert" :key="x.cd.id">
            <CoverImage :urls="x.cd.coverUrls" :photo="x.cd.coverPhoto" :label="x.cd.title" :size="44" />
            <span class="grow">
              <RouterLink :to="{ name: 'cd', params: { id: x.cd.id } }"
                ><strong>{{ x.cd.title }}</strong></RouterLink
              >
              <span v-if="x.ins" class="small muted">{{ insertText(x.ins) }}</span>
              <span v-if="x.ins && !x.ins.fits" class="small warn-text">{{
                t('Rangée pleine : pousse le dernier dans la rangée suivante.')
              }}</span>
              <span v-if="!x.ins" class="small muted">{{
                layout.placement.has(x.cd.id) ? t('Place à trouver : touche « Tout réorganiser ».') : t('Plus de place dans tes meubles.')
              }}</span>
            </span>
            <button
              v-if="x.ins"
              class="btn btn-small"
              :aria-label="t('Rangé : {title}', { title: x.cd.title })"
              @click="place(x.cd, x.ins)"
            >
              {{ t('Rangé') }}
            </button>
          </li>
        </ul>
        <p v-if="unplaced.length > toInsert.length" class="small muted">
          {{ plural(unplaced.length - toInsert.length, 'et {n} autre nouveau', 'et {n} autres nouveaux') }}
        </p>
        <RouterLink class="btn btn-primary" to="/rangement/ranger"><Icon name="scan" /> {{ t('Ranger en scannant') }}</RouterLink>
      </section>
      <p v-else class="notice notice-ok all-done" role="status">
        <Icon name="check" /> <strong>{{ t('{what} : tout est rangé', { what: count(cds.length) }) }}</strong>
      </p>

      <p v-if="!onlyFree && layout.overflow.length" class="notice notice-warn small">
        {{ t('Il manque de la place pour {what}.', { what: count(layout.overflow.length) }) }}
      </p>

      <!-- 2. Les meubles, dessinés -->
      <details class="card group" :open="!onlyFree && !!appliedAtMs && !toShelve">
        <summary>
          <ShelfIcon /> {{ t('Meubles') }} <span class="muted small">({{ myFurniture.length + freeFurniture.length }})</span>
        </summary>
        <div class="stack group-body">
          <p v-if="myFurniture.length" class="small muted">
            {{ meters(layout.neededMm) }} / {{ meters(layout.capacityMm) }} m ({{ fillPct }} %)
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
          <RouterLink v-if="freeFurniture.length && !onlyFree" class="btn" to="/rangement/sur-place"
            ><Icon name="layers" /> {{ t('Scanner une étagère') }}</RouterLink
          >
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
          <RouterLink class="btn" to="/rangement/meubles"><Icon name="pencil" /> {{ t('Modifier les meubles') }}</RouterLink>
        </div>
      </details>

      <!-- 3. L'ordre : où commence et où finit chaque thème -->
      <details v-if="!onlyFree" class="card group">
        <summary>
          <Icon name="palette" /> {{ t('Ordre') }}
          <span class="muted small">({{ plural(layout.themeRanges.length, '{n} thème', '{n} thèmes') }})</span>
        </summary>
        <div class="stack group-body">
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
          <RouterLink class="btn" to="/classement"><Icon name="pencil" /> {{ t('Modifier l’ordre') }}</RouterLink>
        </div>
      </details>

      <details class="card group">
        <summary><Icon name="printer" /> {{ t('Imprimer') }}</summary>
        <div class="row group-body">
          <RouterLink class="btn grow" to="/imprimer/plan">{{ t('Plan') }}</RouterLink>
          <RouterLink class="btn grow" to="/imprimer/etiquettes">{{ t('Étiquettes') }}</RouterLink>
        </div>
      </details>

      <template v-if="!onlyFree">
        <button v-if="appliedAtMs && pending" class="btn" :disabled="applying" @click="apply">{{ t('Tout réorganiser') }}</button>
        <p v-if="message && !pending" class="small muted" role="status">{{ message }}</p>
      </template>
    </template>
    <!-- Sinon, 5 appuis plus loin : Ordre, Modifier l'ordre, Thèmes et règles (30/12/2026). -->
    <RouterLink v-if="media === 'jeu'" class="btn" :to="{ path: '/consoles', query: { suite: '/rangement' } }"
      ><Icon name="game" /> {{ t('Mes consoles') }}</RouterLink
    >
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

.news {
  display: flex;
  flex-direction: column;
  gap: 12px;
  margin: 0;
  padding: 0;
  list-style: none;
}
.news li {
  display: flex;
  align-items: center;
  gap: 10px;
}
.news .grow {
  display: flex;
  flex-direction: column;
  line-height: 1.3;
}
.warn-text {
  color: var(--warn);
}
.free {
  display: flex;
  align-items: center;
  gap: 8px;
  width: 100%;
  min-height: 44px;
  text-decoration: none;
}
.all-done {
  display: flex;
  align-items: center;
  gap: 8px;
}
.plain {
  margin: 8px 0 0;
  padding-left: 18px;
}
h2 {
  margin-bottom: 0;
}
h2.sub {
  margin: 0;
  font-size: 1rem;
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
