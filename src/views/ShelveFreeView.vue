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
  phase: 'choix' as 'choix' | 'scan' | 'fin',
  slotIndex: 0,
  removedAtStart: [] as CdItem[],
  moved: [] as { cd: CdItem; from: string }[],
  last: null as Outcome | null,
  unknownMedia: '' as Kind | '',
})
</script>

<script setup lang="ts">
import { fuzzyFilter } from '../lib/fuzzy'
import { computed, ref, toRefs, watch } from 'vue'
import { useRoute } from 'vue-router'
import BarcodeScanner from '../components/BarcodeScanner.vue'
import CoverImage from '../components/CoverImage.vue'
import Icon from '../components/Icon.vue'
import ShelfIcon from '../components/ShelfIcon.vue'
import { useLiveQuery } from '../composables/useLiveQuery'
import { db } from '../db/database'
import type { Cd, ScanItem } from '../db/types'
import { MEDIA, mediaInfo, mediaOf, type MediaKind } from '../lib/media'
import { normalizeText } from '../lib/text'
import {
  levelItems,
  levelSlots,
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

// Rangement sur place : choisir un niveau d'un meuble « sur place », puis scanner ce qui y est posé,
// de gauche à droite. Voir services/freeShelving.ts.

const route = useRoute()
const all = useLiveQuery(() => db.cds.toArray(), [] as Cd[])
const scans = useLiveQuery(() => db.scans.toArray(), [] as ScanItem[])

const freeList = computed(() => settings.furniture.filter((f) => f.freeShelving))
const { furnitureId, level, phase, slotIndex, removedAtStart, moved, last } = toRefs(session)
// Arrivée depuis un meuble (« Scanner un niveau ») : ce meuble, sauf si un niveau est en cours.
if (session.phase === 'choix' && route.query.meuble) {
  if (session.furnitureId !== String(route.query.meuble)) session.level = 1
  session.furnitureId = String(route.query.meuble)
}
if (!session.unknownMedia) session.unknownMedia = currentMedia()
watch(
  freeList,
  (l) => {
    if (!l.some((f) => f.id === furnitureId.value)) furnitureId.value = l[0]?.id ?? ''
  },
  { immediate: true },
)
const furniture = computed(() => freeList.value.find((f) => f.id === furnitureId.value))
watch(furnitureId, () => (level.value = 1))
const slots = computed(() => (furniture.value ? levelSlots(furniture.value, level.value) : []))
/** Objets déjà notés sur chaque niveau du meuble (pour le choix du niveau). */
const countOnLevel = (n: number) => (furniture.value ? levelItems(all.value, levelSlots(furniture.value, n)).length : 0)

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
  removedAtStart.value = await startLevel(slots.value, level.value)
  snapshot.value = lastSnapshot()
  undone.value = ''
  moved.value = []
  last.value = null
  slotIndex.value = 0
  phase.value = 'scan'
}
/** Reprendre un niveau sans rien effacer : les nouveaux scans se posent après ce qui y est déjà noté. */
function continueLevel() {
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
    time: fmtTime(s.at, { hour: '2-digit', minute: '2-digit' }),
  })
})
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
  phase.value = 'choix'
}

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
    if (r.kind === 'pose' && r.movedFrom) moved.value.push({ cd: r.cd, from: r.movedFrom })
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
  return fuzzyFilter(all.value, query.value, (c) => `${c.title} ${c.artist}`).slice(0, 8)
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
    if (r.movedFrom) moved.value.push({ cd: r.cd, from: r.movedFrom })
    last.value = { kind: 'pose', ...r }
  })
}

function remove(cd: Cd) {
  void removeFromShelf(cd, settings.furniture)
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
const waitingCount = computed(() => rows.value.reduce((n, r) => n + r.lines.filter((l) => l.scan).length, 0))
/** Retirés au début et pas rescannés : ils sont maintenant sans place. */
const leftOut = computed(() => {
  const ids = new Set(slots.value.map((s) => s.id))
  return removedAtStart.value
    .map((c) => all.value.find((x) => x.id === c.id) ?? c)
    .filter((c) => !c.location || !ids.has(c.location.slotId))
})
const scanWaitingLabel = (s: ScanItem) =>
  s.state === 'a_choisir' || s.state === 'erreur' ? t('à choisir dans le Scanner') : t('identification en cours…')

const lastText = computed(() => {
  const r = last.value
  if (!r) return ''
  if (r.kind === 'pose')
    return r.movedFrom
      ? t('✓ {title} : n° {n}, déplacé depuis {from}', { title: r.cd.title, n: r.position, from: r.movedFrom })
      : t('✓ {title} : n° {n}', { title: r.cd.title, n: r.position })
  if (r.kind === 'deja') return t('{title} est déjà noté sur ce niveau (n° {n}).', { title: r.cd.title, n: r.position })
  if (r.kind === 'file')
    return t('Pas encore dans ta collection : identification en cours, il sera ajouté à la place n° {n}.', { n: r.position })
  return t('Code « {code} » non reconnu.', { code: r.code })
})
</script>

<template>
  <main class="page stack">
    <RouterLink to="/rangement/meubles" class="small"><Icon name="arrow-left" /> {{ t('Mes meubles') }}</RouterLink>
    <h1><Icon name="layers" /> {{ t('Rangement sur place') }}</h1>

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
    <section v-else-if="phase === 'choix'" class="card stack">
      <p v-if="undone" class="notice notice-ok small" role="status">{{ undone }}</p>
      <div v-if="snapshot" class="notice small undo-box">
        <span>{{ t('Dernier niveau commencé : {what}.', { what: snapshotName }) }}</span>
        <button class="btn btn-small" @click="undo"><Icon name="undo" /> {{ t('Annuler ce niveau') }}</button>
      </div>
      <label class="field">
        {{ t('Meuble') }}
        <select v-model="furnitureId">
          <option v-for="f in freeList" :key="f.id" :value="f.id">{{ f.name }}</option>
        </select>
      </label>
      <label v-if="furniture" class="field">
        {{ t('Niveau (de haut en bas)') }}
        <select v-model.number="level">
          <option v-for="n in furniture.levels" :key="n" :value="n">
            {{ t('Niveau {n}', { n })
            }}<template v-if="countOnLevel(n)"> · {{ t('{count} noté(s)', { count: countOnLevel(n) }) }}</template>
          </option>
        </select>
      </label>
      <p class="small muted">
        {{ t('Scanne les objets de ce niveau de gauche à droite, tous univers mélangés.') }}
        <template v-if="countOnLevel(level)">
          {{
            t(
              'Les {n} objets déjà notés ici seront remplacés par ce que tu scannes ; ceux que tu ne rescannes pas passeront « sans place ».',
              { n: countOnLevel(level) },
            )
          }}
        </template>
      </p>
      <button class="btn btn-primary" :disabled="!slots.length" @click="start"><Icon name="scan" /> {{ t('Scanner ce niveau') }}</button>
      <button v-if="countOnLevel(level)" class="btn" @click="continueLevel">
        <Icon name="plus" /> {{ t('Compléter ce niveau sans rien effacer') }}
      </button>
    </section>

    <!-- 2. Scan -->
    <template v-else-if="phase === 'scan' && furniture">
      <section class="card stack">
        <p class="where">
          <strong>{{ furniture.name }} · {{ t('niveau {n}', { n: level }) }}</strong>
          <template v-if="slots.length === 1 && slotName(0)"> · {{ slotName(0) }}</template>
        </p>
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
            class="grow"
            inputmode="numeric"
            :placeholder="t('…ou tape le code-barres')"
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
            <option v-for="m in MEDIA" :key="m.id" :value="m.id">{{ m.label }}</option>
          </select>
        </label>
      </section>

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
              <span class="grow name muted">{{ l.scan!.barcode }} · {{ scanWaitingLabel(l.scan!) }}</span>
            </template>
          </li>
        </ol>
        <p v-else class="small muted">{{ t('Rien de scanné ici pour l’instant.') }}</p>
      </section>

      <button class="btn btn-primary" @click="phase = 'fin'"><Icon name="check" /> {{ t('Terminer ce niveau') }}</button>
      <button v-if="snapshot" class="btn" @click="undo"><Icon name="undo" /> {{ t('Annuler : remettre comme avant') }}</button>
    </template>

    <!-- 3. Bilan -->
    <section v-else-if="phase === 'fin' && furniture" class="card stack" role="status">
      <h2 class="sub">{{ furniture.name }} · {{ t('niveau {n}', { n: level }) }}</h2>
      <p>{{ t('{n} objet(s) noté(s) sur ce niveau.', { n: placedCount }) }}</p>
      <div v-if="moved.length">
        <p class="small">{{ t('Déplacés ici :') }}</p>
        <ul class="small">
          <li v-for="m in moved" :key="m.cd.id">
            {{ m.cd.title }} <span class="muted">({{ t('était : {from}', { from: m.from }) }})</span>
          </li>
        </ul>
      </div>
      <div v-if="leftOut.length">
        <p class="small">{{ t('Notés ici avant, pas rescannés : maintenant sans place.') }}</p>
        <ul class="small">
          <li v-for="c in leftOut" :key="c.id">
            <RouterLink :to="{ name: 'cd', params: { id: c.id } }">{{ c.title }}</RouterLink>
          </li>
        </ul>
      </div>
      <p v-if="waitingCount" class="notice small">
        {{
          t('{n} objet(s) attendent ton choix ou leur identification dans le Scanner ; ils seront posés à leur place dès leur ajout.', {
            n: waitingCount,
          })
        }}
        <RouterLink to="/scan">{{ t('Ouvrir le Scanner') }}</RouterLink>
      </p>
      <div class="row">
        <button class="btn" @click="phase = 'scan'">{{ t('Reprendre ce niveau') }}</button>
        <button class="btn btn-primary" @click="phase = 'choix'">{{ t('Un autre niveau') }}</button>
      </div>
      <button v-if="snapshot" class="btn btn-small undo-end" @click="undo">
        <Icon name="undo" /> {{ t('Annuler : remettre comme avant') }}
      </button>
    </section>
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
.undo-end {
  align-self: flex-start;
}
.where {
  margin: 0;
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
