<script lang="ts">
import { reactive } from 'vue'
import type { Cd as CdItem } from '../db/types'
import type { MediaKind as Kind } from '../lib/media'
import type { ScanOutcome as Outcome } from '../services/freeShelving'

/**
 * Le niveau en cours, gardé tant que l'appli est ouverte : ouvrir une fiche depuis la liste puis revenir
 * ne fait rien perdre (et surtout ne fait pas recommencer le niveau).
 */
const session = reactive({
  furnitureId: '',
  level: 1,
  phase: 'niveau' as 'niveau' | 'scan' | 'fin',
  slotIndex: 0,
  removedAtStart: [] as CdItem[],
  moved: [] as { cd: CdItem; from: string; putBack?: () => Promise<void> }[],
  last: null as Outcome | null,
  unknownMedia: '' as Kind | '',
})
</script>

<script setup lang="ts">
import { isDigitalOnly } from '../lib/digital'
import { fuzzyFilter } from '../lib/fuzzy'
import { computed, ref, toRefs, watch } from 'vue'
import { useRoute, useRouter } from 'vue-router'
import BarcodeScanner from '../components/BarcodeScanner.vue'
import CoverImage from '../components/CoverImage.vue'
import Icon from '../components/Icon.vue'
import ShelfIcon from '../components/ShelfIcon.vue'
import { useLiveQuery } from '../composables/useLiveQuery'
import { useAllItems } from '../services/allItems'
import { db } from '../db/database'
import type { Cd, ScanItem } from '../db/types'
import { mediaInfo, mediaOf, type MediaKind } from '../lib/media'
import { useUniverseOrder } from '../services/universeOrder'
import { normalizeText } from '../lib/text'
import {
  levelItems,
  levelSlots,
  likelyMedia,
  placeHere,
  removeFromShelf,
  scanOnShelf,
  slotFill,
  startLevel,
  lastSnapshot,
  undoLevel,
  type LevelSnapshot,
} from '../services/freeShelving'
import { currentMedia, settings } from '../services/settings'
import { fmtTime, shown as shownName, t, plural } from '../i18n'
import { stepsBackTo } from '../services/screenState'
import { offerUndo } from '../services/undo'
import { dropScan, finalDraft, isReady, validateReady } from '../services/scanQueue'
import { noteRecentAdds } from '../services/recentAdds'

/** Les univers, du plus rempli au moins rempli. */
const universeOrder = useUniverseOrder()

// « Scanner une étagère » : choisir un niveau d'un meuble rangé « sur place », puis scanner ce qui y est posé,
// de gauche à droite. Voir services/freeShelving.ts.
// Deux adresses : la liste des niveaux, puis un niveau (?meuble=…&niveau=…), pour que Retour revienne à la liste.

const route = useRoute()
const all = useAllItems()
const scans = useLiveQuery(() => db.scans.toArray(), [] as ScanItem[])

const freeList = computed(() => settings.furniture.filter((f) => f.freeShelving))
const { furnitureId, level, phase, slotIndex, removedAtStart, moved, last } = toRefs(session)
const router = useRouter()
/** Arrivée depuis un meuble, une fiche ou la liste des niveaux. */
if (route.query.meuble) {
  const id = String(route.query.meuble)
  const n = Number(route.query.niveau) || 1
  // Un autre niveau que celui en cours : on repart de zéro.
  if (session.furnitureId !== id || (route.query.niveau && session.level !== n))
    Object.assign(session, { furnitureId: id, level: n, phase: 'niveau', slotIndex: 0, removedAtStart: [], moved: [], last: null })
}
watch(
  freeList,
  (l) => {
    if (!l.some((f) => f.id === furnitureId.value)) furnitureId.value = l[0]?.id ?? ''
  },
  { immediate: true },
)
const furniture = computed(() => freeList.value.find((f) => f.id === furnitureId.value))
/** Un niveau est ouvert (sinon : la liste des niveaux). */
const onLevel = computed(() => !!route.query.niveau && !!furniture.value && level.value <= furniture.value.levels)
const slots = computed(() => (furniture.value ? levelSlots(furniture.value, level.value) : []))
/** Les niveaux du meuble, avec ce qui y est noté. */
const levels = computed(() => {
  const f = furniture.value
  if (!f) return []
  const here = all.value.filter((c) => c.location?.furnitureId === f.id)
  return Array.from({ length: f.levels }, (_, i) => ({ n: i + 1, items: levelItems(here, levelSlots(f, i + 1)) })).filter(
    // Un niveau tout entier réservé à autre chose n'a rien à scanner.
    (l) => levelSlots(f, l.n).length,
  )
})

// --- Scan d'un niveau ---
const slot = computed(() => slots.value[slotIndex.value])
/** Libellé court d'une rangée (sans le nom du meuble ni le niveau). */
const slotName = (i: number) => {
  const s = slots.value[i]
  const f = furniture.value
  if (!s || !f) return ''
  const parts: string[] = []
  if (f.columns > 1) parts.push(t('case {n}', { n: s.column }))
  if (f.layers > 1) parts.push(s.layer === 1 ? t('couche du haut') : t('couche du bas'))
  if (f.depthRows > 1) parts.push(s.depthRow === 1 ? t('devant') : t('derrière'))
  return parts.join(' · ')
}
const unknownMedia = computed({
  get: () => (session.unknownMedia || currentMedia()) as MediaKind,
  set: (m: MediaKind) => (session.unknownMedia = m),
})

async function start() {
  if (!furniture.value) return
  guessUniverse()
  removedAtStart.value = await startLevel(slots.value, level.value)
  snapshot.value = lastSnapshot()
  undone.value = ''
  moved.value = []
  last.value = null
  slotIndex.value = 0
  phase.value = 'scan'
}
/** Où chercher les codes inconnus : d'après ce qui est déjà sur le niveau (modifiable pendant le scan). */
function guessUniverse() {
  if (furniture.value) session.unknownMedia = likelyMedia(all.value, furniture.value, level.value)
}
/** Reprendre un niveau sans rien effacer : les nouveaux scans se posent après ce qui y est déjà noté. */
function continueLevel() {
  guessUniverse()
  removedAtStart.value = []
  moved.value = []
  last.value = null
  undone.value = ''
  slotIndex.value = 0
  phase.value = 'scan'
}

// Annuler le dernier niveau commencé : tout revient comme avant (voir undoLevel).
const snapshot = ref<LevelSnapshot | null>(lastSnapshot())
const snapshotName = computed(() => {
  const s = snapshot.value
  if (!s) return ''
  const f = settings.furniture.find((x) => x.id === s.furnitureId)
  return t('{furniture} · niveau {n}, commencé à {time}', {
    furniture: f?.name ?? '?',
    n: s.level,
    time: fmtTime(s.at),
  })
})
/** Le niveau affiché est celui qu'on peut remettre comme avant. */
const canUndoHere = computed(() => snapshot.value?.furnitureId === furnitureId.value && snapshot.value.level === level.value)
const undone = ref('')
async function undo() {
  const s = snapshot.value
  if (!s) return
  if (
    !confirm(
      t('Annuler tout ce qui a été fait depuis : {what} ? Les objets reprennent la place qu’ils avaient avant.', {
        what: snapshotName.value,
      }),
    )
  )
    return
  const name = snapshotName.value
  const n = await undoLevel(s, settings.furniture)
  snapshot.value = null
  moved.value = []
  removedAtStart.value = []
  last.value = null
  undone.value = t('Annulé ({what}) : {n} objet(s) remis à leur place d’avant.', { what: name, n })
  phase.value = 'niveau'
}

const STUCK: ScanItem['state'][] = ['a_choisir', 'introuvable', 'erreur']

const busy = ref(false)
/**
 * Les scans sont traités l'un après l'autre (deux codes lus coup sur coup auraient sinon pu recevoir
 * le même numéro de place).
 */
let queue: Promise<unknown> = Promise.resolve()
function oneAtATime(task: () => Promise<void>): Promise<void> {
  const run = queue.then(async () => {
    busy.value = true
    try {
      await task()
    } finally {
      busy.value = false
    }
  })
  queue = run.catch(() => {})
  return run
}
function onCode(raw: string) {
  const code = raw.trim()
  if (!code || !slot.value || !furniture.value) return
  return oneAtATime(async () => {
    if (!slot.value) return
    const r = await scanOnShelf(code, slot.value, slots.value, settings.furniture, unknownMedia.value)
    if (r.kind === 'pose' && r.movedFrom) moved.value.push({ cd: r.cd, from: r.movedFrom, putBack: r.putBack })
    last.value = r
    navigator.vibrate?.(r.kind === 'invalide' ? [60, 60, 60] : 40)
  })
}
// La caméra lit souvent deux fois le même code : on l'ignore pendant 2,5 s (pas pour un code tapé :
// deux exemplaires du même disque se tapent l'un après l'autre).
let lastCode = ''
let lastAt = 0
function onCamera(raw: string) {
  const code = raw.trim()
  if (code === lastCode && Date.now() - lastAt < 2500) return
  lastCode = code
  lastAt = Date.now()
  void onCode(code)
}
const typed = ref('')
function submitTyped() {
  void onCode(typed.value)
  typed.value = ''
}

// « Sans code-barres » : chercher dans la collection.
const query = ref('')
const results = computed(() => {
  if (normalizeText(query.value).length < 2) return []
  // Tolérant : majuscules, accents et petites fautes de frappe ; les meilleures ressemblances d'abord.
  return fuzzyFilter(
    all.value.filter((c) => !isDigitalOnly(c)),
    query.value,
    (c) => `${c.title} ${c.artist}`,
  ).slice(0, 8)
})
function placeFound(picked: Cd) {
  query.value = ''
  return oneAtATime(async () => {
    if (!slot.value) return
    // Relu depuis la base : sa place a pu bouger depuis l'affichage de la recherche.
    const cd = (await db.cds.get(picked.id)) ?? picked
    const ids = new Set(slots.value.map((s) => s.id))
    if (cd.location && ids.has(cd.location.slotId)) {
      last.value = { kind: 'deja', cd, position: cd.location.position }
      return
    }
    const r = await placeHere(cd, slot.value, settings.furniture)
    if (r.movedFrom) moved.value.push({ cd: r.cd, from: r.movedFrom, putBack: r.putBack })
    last.value = { kind: 'pose', ...r }
  })
}

/** « Annuler » sur un objet déplacé ici : il retourne où il était. */
function putBack(m: (typeof session.moved)[number]) {
  return oneAtATime(async () => {
    await m.putBack?.()
    moved.value = moved.value.filter((x) => x !== m)
  })
}

/** Retour à la liste des niveaux (celle qu'on a quittée, si elle est juste derrière). */
function otherLevel() {
  phase.value = 'niveau'
  const steps = stepsBackTo('/rangement/sur-place')
  if (steps) router.go(steps)
  else void router.push('/rangement/sur-place')
}

async function remove(cd: Cd) {
  offerUndo(t('« {name} » retiré', { name: cd.title }), await removeFromShelf(cd, settings.furniture))
}

// Ce qui est noté sur le niveau, rangée par rangée, avec les objets en cours d'identification.
interface Line {
  position: number
  cd?: Cd
  scan?: ScanItem
}
const rows = computed(() =>
  slots.value.map((s, i) => {
    const lines: Line[] = [
      ...all.value.filter((c) => c.location?.slotId === s.id).map((cd) => ({ position: cd.location!.position, cd })),
      ...scans.value.filter((x) => x.placeAt?.slotId === s.id).map((scan) => ({ position: scan.placeAt!.position, scan })),
    ].sort((a, b) => a.position - b.position)
    return { index: i, name: slotName(i), lines, fill: slotFill(all.value, s) }
  }),
)
const placedCount = computed(() => levelItems(all.value, slots.value).length)
/** Pas encore dans la collection : ils attendent d'être validés. */
const pending = computed(() =>
  rows.value
    .flatMap((r) => r.lines)
    .filter((l) => l.scan)
    .map((l) => ({ position: l.position, scan: l.scan! })),
)
const ready = computed(() => pending.value.filter(({ scan }) => scan.include && isReady(scan)))
/** À régler dans le Scanner : plusieurs réponses, aucune, ou une panne. */
const toChoose = computed(() => pending.value.filter(({ scan }) => STUCK.includes(scan.state)))
const adding = ref(false)
function validate() {
  if (adding.value) return
  adding.value = true
  const ids = new Set(ready.value.map(({ scan }) => scan.id))
  return oneAtATime(async () => {
    noteRecentAdds(await validateReady(ids))
  }).finally(() => (adding.value = false))
}
const titleOf = (s: ScanItem) => (isReady(s) ? finalDraft(s)?.title : undefined) ?? s.barcode
/** Retirés au début et pas rescannés : ils sont maintenant sans place. */
const leftOut = computed(() => {
  const ids = new Set(slots.value.map((s) => s.id))
  return removedAtStart.value
    .map((c) => all.value.find((x) => x.id === c.id) ?? c)
    .filter((c) => !c.location || !ids.has(c.location.slotId))
})
const scanWaitingLabel = (s: ScanItem) =>
  isReady(s) ? shownName(finalDraft(s)?.artist ?? '') : STUCK.includes(s.state) ? t('à choisir') : t('identification en cours…')

const lastText = computed(() => {
  const r = last.value
  if (!r) return ''
  if (r.kind === 'pose')
    return r.movedFrom
      ? t('✓ {title} : n° {n}, déplacé depuis {from}', { title: r.cd.title, n: r.position, from: r.movedFrom })
      : t('✓ {title} : n° {n}', { title: r.cd.title, n: r.position })
  if (r.kind === 'deja') return t('{title} est déjà noté sur ce niveau (n° {n}).', { title: r.cd.title, n: r.position })
  if (r.kind === 'file') return t('Pas encore dans ta collection : à valider, place n° {n} gardée.', { n: r.position })
  return t('Code « {code} » non reconnu.', { code: r.code })
})
</script>

<template>
  <main class="page stack scan-page">
    <h1>
      {{ onLevel && furniture ? `${furniture.name} · ${t('niveau {n}', { n: level })}` : t('Scanner une étagère') }}
    </h1>

    <!-- Aucun meuble rangé sur place -->
    <section v-if="!freeList.length" class="card stack">
      <p>{{ t('Aucun meuble n’est rangé sur place.') }}</p>
      <p class="small muted">
        {{
          t(
            'Dans Mes meubles, ouvre un meuble et choisis « Rangement : Sur place ». L’appli n’y calculera rien : tu scannes ce qui y est déjà.',
          )
        }}
      </p>
      <RouterLink to="/rangement/meubles" class="btn"><ShelfIcon /> {{ t('Mes meubles') }}</RouterLink>
    </section>

    <!-- 1. Choix du niveau -->
    <template v-else-if="!onLevel">
      <p v-if="undone" class="notice notice-ok small" role="status">{{ undone }}</p>
      <div v-if="snapshot" class="notice small undo-box">
        <span>{{ t('Dernier niveau rescanné : {what}.', { what: snapshotName }) }}</span>
        <button class="btn btn-small" @click="undo"><Icon name="undo" /> {{ t('Annuler ce niveau') }}</button>
      </div>
      <label class="field">
        {{ t('Meuble') }}
        <select v-model="furnitureId">
          <option v-for="f in freeList" :key="f.id" :value="f.id">{{ f.name }}</option>
        </select>
      </label>
      <RouterLink
        v-for="l in levels"
        :key="l.n"
        :to="{ name: 'sur-place', query: { meuble: furnitureId, niveau: l.n } }"
        class="card level"
      >
        <span class="grow">
          <strong>{{ t('Niveau {n}', { n: l.n }) }}</strong>
          <span class="muted small">{{ l.items.length ? plural(l.items.length, '{n} objet', '{n} objets') : t('vide') }}</span>
        </span>
        <CoverImage v-for="c in l.items.slice(0, 4)" :key="c.id" :urls="c.coverUrls" :photo="c.coverPhoto" :label="c.title" :size="40" />
        <Icon name="chevron-right" class="muted" />
      </RouterLink>
    </template>

    <!-- 2. Un niveau : ce qui y est noté -->
    <template v-else-if="phase === 'niveau'">
      <p v-if="undone" class="notice notice-ok small" role="status">{{ undone }}</p>
      <button class="btn btn-big door" :class="{ 'btn-primary': !ready.length }" :disabled="!slots.length" @click="continueLevel">
        <Icon name="scan" /> {{ placedCount || pending.length ? t('Ajouter à la suite') : t('Scanner ce niveau') }}
      </button>
    </template>

    <!-- 3. Scan -->
    <template v-else-if="phase === 'scan'">
      <section class="card stack">
        <div v-if="slots.length > 1" class="row">
          <label class="field grow">
            {{ t('Rangée en cours') }}
            <select v-model.number="slotIndex">
              <option v-for="(s, i) in slots" :key="s.id" :value="i">{{ slotName(i) }}</option>
            </select>
          </label>
          <button class="btn" :disabled="slotIndex >= slots.length - 1" @click="slotIndex++">{{ t('Rangée suivante →') }}</button>
        </div>
        <BarcodeScanner compact @detected="onCamera" />
        <form class="row" @submit.prevent="submitTyped">
          <input
            v-model="typed"
            class="grow code-field"
            inputmode="numeric"
            :placeholder="t('Code-barres')"
            :aria-label="t('Code-barres')"
          />
          <button class="btn" type="submit" :disabled="busy">{{ t('Noter sur ce niveau') }}</button>
        </form>
        <p
          v-if="lastText"
          class="notice small"
          :class="last?.kind === 'invalide' ? 'notice-warn' : last?.kind === 'pose' ? 'notice-ok' : ''"
          role="status"
        >
          {{ lastText }}
        </p>
        <details class="small">
          <summary>{{ t('Sans code-barres : chercher dans ma collection') }}</summary>
          <div class="stack found">
            <input v-model="query" :placeholder="t('Titre ou artiste…')" :aria-label="t('Titre ou artiste')" />
            <button v-for="c in results" :key="c.id" class="btn btn-small result" @click="placeFound(c)">
              <Icon :name="mediaInfo(mediaOf(c)).icon" /> {{ c.title }} <span class="muted">· {{ shownName(c.artist) }}</span>
            </button>
          </div>
        </details>
        <label class="field small">
          {{ t('Objet absent de ta collection : l’ajouter dans') }}
          <select v-model="unknownMedia">
            <option v-for="m in universeOrder" :key="m.id" :value="m.id">{{ m.label }}</option>
          </select>
        </label>
      </section>
    </template>

    <!-- Bilan -->
    <template v-else>
      <section v-if="moved.length" class="card stack" role="status">
        <h2 class="sub">
          {{ t('Déplacés ici') }} <span class="muted small">· {{ plural(moved.length, '{n} objet', '{n} objets') }}</span>
        </h2>
        <ul class="lines">
          <li v-for="m in moved" :key="m.cd.id">
            <CoverImage :urls="m.cd.coverUrls" :photo="m.cd.coverPhoto" :label="m.cd.title" :size="36" />
            <span class="grow name">
              {{ m.cd.title }} <span class="muted small below">{{ t('était : {from}', { from: m.from }) }}</span>
            </span>
            <button
              v-if="m.putBack"
              class="btn btn-small"
              :aria-label="t('Remettre {title} où il était', { title: m.cd.title })"
              @click="putBack(m)"
            >
              {{ t('Annuler') }}
            </button>
          </li>
        </ul>
      </section>
      <section v-if="leftOut.length" class="card stack">
        <p class="small">{{ t('Notés ici avant, pas rescannés : maintenant sans place.') }}</p>
        <ul class="small">
          <li v-for="c in leftOut" :key="c.id">
            <RouterLink :to="{ name: 'cd', params: { id: c.id } }">{{ c.title }}</RouterLink>
          </li>
        </ul>
      </section>
    </template>

    <template v-if="onLevel">
      <!-- Pas encore dans la collection : rien n'y entre sans ce bouton. -->
      <section v-if="pending.length && phase !== 'scan'" class="card stack">
        <h2 class="sub">
          {{ t('Nouveaux') }} <span class="muted small">· {{ t('{n} à valider', { n: pending.length }) }}</span>
        </h2>
        <ul class="lines">
          <li v-for="p in pending" :key="p.scan.id">
            <span class="pos">{{ p.position }}</span>
            <CoverImage :urls="(isReady(p.scan) && finalDraft(p.scan)?.coverUrls) || []" :label="titleOf(p.scan)" :size="36" />
            <span class="grow name"
              >{{ titleOf(p.scan) }} <span class="muted small below">{{ scanWaitingLabel(p.scan) }}</span></span
            >
            <span class="badge badge-info">{{ mediaInfo(p.scan.media ?? 'cd').label }}</span>
            <button class="btn btn-small" :aria-label="t('Retirer {title}', { title: titleOf(p.scan) })" @click="dropScan(p.scan.id)">
              <Icon name="close" />
            </button>
          </li>
        </ul>
        <RouterLink v-if="toChoose.length" to="/scan" class="btn">{{
          t('Choisir dans le Scanner ({n})', { n: toChoose.length })
        }}</RouterLink>
      </section>
      <button v-if="ready.length && phase !== 'scan'" class="btn btn-primary" :disabled="adding" @click="validate">
        {{ t('✓ Ajouter {n} à ma collection', { n: ready.length }) }}
      </button>

      <section v-for="r in rows" :key="r.index" class="card stack">
        <h2 class="sub">
          {{ r.name || t('De gauche à droite') }}
          <span class="muted small">· {{ plural(r.lines.length, '{n} objet', '{n} objets') }}</span>
        </h2>
        <p v-if="r.fill.over" class="notice notice-warn small">
          {{
            t('Plus large que la rangée d’après les épaisseurs estimées ({used} cm pour {cap} cm). Rien n’est bloqué.', {
              used: Math.round(r.fill.usedMm / 10),
              cap: Math.round(r.fill.capacityMm / 10),
            })
          }}
        </p>
        <ol v-if="r.lines.length" class="lines">
          <li v-for="l in r.lines" :key="l.cd?.id ?? l.scan!.id">
            <span class="pos">{{ l.position }}</span>
            <template v-if="l.cd">
              <CoverImage :urls="l.cd.coverUrls" :photo="l.cd.coverPhoto" :label="l.cd.title" :size="36" />
              <RouterLink :to="{ name: 'cd', params: { id: l.cd.id } }" class="grow name">
                {{ l.cd.title }} <span class="muted small">· {{ shownName(l.cd.artist) }}</span>
              </RouterLink>
              <button class="btn btn-small" :aria-label="t('Retirer {title}', { title: l.cd.title })" @click="remove(l.cd)">
                <Icon name="close" />
              </button>
            </template>
            <template v-else>
              <span class="grow name muted">{{ titleOf(l.scan!) }} · {{ scanWaitingLabel(l.scan!) }}</span>
              <span class="badge badge-info">{{ t('Nouveau') }}</span>
            </template>
          </li>
        </ol>
        <p v-else class="small muted">{{ t('Rien de scanné ici pour l’instant.') }}</p>
      </section>

      <template v-if="phase === 'niveau'">
        <button v-if="placedCount" class="btn door" @click="start"><Icon name="repeat" /> {{ t('Tout rescanner') }}</button>
      </template>
      <button v-else-if="phase === 'scan'" class="btn" @click="phase = 'fin'"><Icon name="check" /> {{ t('Terminer ce niveau') }}</button>
      <div v-else class="row">
        <button class="btn grow" @click="phase = 'scan'">{{ t('Reprendre ce niveau') }}</button>
        <button class="btn grow" @click="otherLevel">{{ t('Un autre niveau') }}</button>
      </div>
      <button v-if="canUndoHere" class="btn" @click="undo"><Icon name="undo" /> {{ t('Annuler : remettre comme avant') }}</button>
    </template>
  </main>
</template>

<style scoped>
.undo-box {
  display: flex;
  flex-wrap: wrap;
  align-items: center;
  justify-content: space-between;
  gap: 8px;
}
.level {
  display: flex;
  align-items: center;
  gap: 10px;
  min-height: 72px;
  padding: 14px 16px;
  color: inherit;
  text-decoration: none;
}
.level .grow {
  display: flex;
  flex-direction: column;
  min-width: 0;
}
.door {
  justify-content: flex-start;
  gap: 14px;
  padding: 12px 20px;
  border-radius: 18px;
}
.below {
  display: block;
  white-space: normal;
}
.lines .badge {
  flex-shrink: 0;
}
.found .result {
  justify-content: flex-start;
  text-align: left;
}
.lines {
  list-style: none;
  margin: 0;
  padding: 0;
  display: flex;
  flex-direction: column;
  gap: 6px;
}
.lines li {
  display: flex;
  align-items: center;
  gap: 8px;
}
.pos {
  min-width: 2ch;
  text-align: right;
  font-weight: 700;
  color: var(--muted);
}
.name {
  min-width: 0;
  overflow: hidden;
  text-overflow: ellipsis;
  white-space: nowrap;
  color: var(--text);
  text-decoration: none;
}
.card h2,
.card p {
  margin: 0;
}
</style>
