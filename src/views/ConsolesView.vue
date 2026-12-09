<script setup lang="ts">
import Icon from '../components/Icon.vue'
import { computed, nextTick, onBeforeUnmount, ref } from 'vue'
import { useRoute, useRouter } from 'vue-router'
import type { Platform } from '../db/types'
import { byMaker, PLATFORMS, platformLabel } from '../lib/platforms'
import { setMyPlatforms } from '../services/classification'
import { settings } from '../services/settings'
import { t } from '../i18n'

// « Mes consoles » : les consoles dont tu as des jeux, dans l'ordre de rangement.
// Demandé à la première ouverture de l'univers Jeux vidéo (chaque personne a ses propres consoles),
// puis modifiable à tout moment depuis « Thèmes et règles ».
// Chaque console choisie devient un thème ; les jeux des autres consoles vont dans « Autres consoles ».

const route = useRoute()
const router = useRouter()
const firstTime = !settings.platformsSetupDone
const chosen = ref<Platform[]>(firstTime ? [] : [...settings.myPlatforms])
const available = computed(() => byMaker(PLATFORMS.filter((p) => p.id !== 'autre' && !chosen.value.includes(p.id))))

function add(id: Platform) {
  chosen.value.push(id)
}
/** Dernière console retirée : un bandeau propose de l'annuler pendant quelques secondes. */
const removed = ref<{ id: Platform; index: number } | null>(null)
let removedTimer: ReturnType<typeof setTimeout> | undefined
function remove(i: number) {
  const [id] = chosen.value.splice(i, 1)
  removed.value = { id, index: i }
  clearTimeout(removedTimer)
  removedTimer = setTimeout(() => (removed.value = null), 8000)
}
function undoRemove() {
  const r = removed.value
  if (!r) return
  if (!chosen.value.includes(r.id)) chosen.value.splice(Math.min(r.index, chosen.value.length), 0, r.id)
  removed.value = null
  clearTimeout(removedTimer)
}
onBeforeUnmount(() => clearTimeout(removedTimer))
function move(i: number, delta: number) {
  const j = i + delta
  if (j < 0 || j >= chosen.value.length) return
  const [p] = chosen.value.splice(i, 1)
  chosen.value.splice(j, 0, p)
}

// Glisser-déposer : on tient la poignée et on glisse la console à sa place (plus rapide que ↑ ↓ pour aller loin).
const list = ref<HTMLOListElement>()
const dragging = ref<number | null>(null)
/** Hauteur du doigt dans l'écran pendant le glissé. */
let pointerY = 0
let scrollFrame = 0
function startDrag(i: number, e: PointerEvent) {
  dragging.value = i
  pointerY = e.clientY
  // Suivi au niveau de la page : la liste se réordonne pendant le glissé, la poignée perdrait le doigt.
  window.addEventListener('pointermove', onDrag)
  window.addEventListener('pointerup', endDrag)
  window.addEventListener('pointercancel', endDrag)
  scrollFrame = requestAnimationFrame(autoScroll)
}
/** Place la console tenue d'après la hauteur du doigt. */
function placeAt(y: number) {
  const i = dragging.value
  if (i === null || !list.value) return
  const mids = [...list.value.children].map((li) => {
    const r = li.getBoundingClientRect()
    return r.top + r.height / 2
  })
  let to = i
  // Vers le haut : la plus haute console dont on a dépassé le milieu ; vers le bas : la plus basse.
  for (let j = 0; j < i; j++)
    if (y < mids[j]) {
      to = j
      break
    }
  for (let j = i + 1; j < mids.length; j++) if (y > mids[j]) to = j
  if (to !== i) {
    move(i, to - i)
    dragging.value = to
  }
}
function onDrag(e: PointerEvent) {
  if (dragging.value === null) return
  pointerY = e.clientY
  placeAt(pointerY)
}
/** Doigt près du haut ou du bas de l'écran : la page défile, pour emmener une console hors de l'écran. */
function autoScroll() {
  if (dragging.value === null) return
  const edge = 90
  const bottom = window.innerHeight - 80 // au-dessus de la barre du bas
  const speed =
    pointerY < edge ? -Math.ceil((edge - pointerY) / 6) : pointerY > bottom - edge ? Math.ceil((pointerY - bottom + edge) / 6) : 0
  if (speed) {
    window.scrollBy(0, speed)
    placeAt(pointerY)
  }
  scrollFrame = requestAnimationFrame(autoScroll)
}
/** Au clavier : la console monte ou descend d'un cran, et la poignée garde le focus. */
async function moveByKey(i: number, delta: number) {
  const j = i + delta
  if (j < 0 || j >= chosen.value.length) return
  move(i, delta)
  await nextTick()
  ;(list.value?.children[j]?.querySelector('.handle') as HTMLElement | null)?.focus()
}
function endDrag() {
  dragging.value = null
  cancelAnimationFrame(scrollFrame)
  window.removeEventListener('pointermove', onDrag)
  window.removeEventListener('pointerup', endDrag)
  window.removeEventListener('pointercancel', endDrag)
}
onBeforeUnmount(endDrag)

const saving = ref(false)
async function save() {
  saving.value = true
  try {
    await setMyPlatforms([...chosen.value])
    const next = typeof route.query.suite === 'string' && route.query.suite !== '/consoles' ? route.query.suite : '/collection'
    await router.replace(next)
  } finally {
    saving.value = false
  }
}
</script>

<template>
  <main class="page stack">
    <RouterLink v-if="!firstTime" to="/classement/themes" class="small">{{ t('← Retour aux thèmes') }}</RouterLink>
    <h1><Icon name="game" /> {{ t('Mes consoles') }}</h1>
    <p v-if="firstTime" class="notice">
      {{
        t(
          'Bienvenue ! Choisis les consoles dont tu as des jeux, dans l’ordre voulu : chacune aura sa place dans tes meubles. Modifiable plus tard (Classement → Thèmes et règles).',
        )
      }}
    </p>
    <p v-else class="small muted">
      {{ t('Chaque console a sa place, dans cet ordre. Les autres vont dans « Autres consoles ».') }}
    </p>

    <section class="card stack">
      <h2>{{ t('Ordre de rangement') }}</h2>
      <p v-if="!chosen.length" class="muted small">{{ t('Aucune console : touche celles que tu possèdes ci-dessous.') }}</p>
      <p v-if="chosen.length > 1" class="small muted">{{ t('Tiens la poignée et glisse une console pour la déplacer.') }}</p>
      <ol ref="list" class="chosen">
        <li v-for="(id, i) in chosen" :key="id" class="row" :class="{ dragging: dragging === i }">
          <!-- Poignée : on la tient et on glisse ; au clavier, flèches haut et bas. -->
          <button
            type="button"
            class="handle"
            :aria-label="t('Déplacer {name} (flèches haut et bas)', { name: platformLabel(id) })"
            @pointerdown.prevent="startDrag(i, $event)"
            @keydown.up.prevent="moveByKey(i, -1)"
            @keydown.down.prevent="moveByKey(i, 1)"
          >
            <Icon name="grip" />
          </button>
          <span class="badge badge-info">{{ i + 1 }}</span>
          <strong class="grow">{{ platformLabel(id) }}</strong>
          <button class="btn btn-small btn-danger" :aria-label="t('Retirer {title}', { title: platformLabel(id) })" @click="remove(i)">
            ✕
          </button>
        </li>
      </ol>
      <p v-if="removed" class="notice row undo" role="status">
        <span class="grow">{{ t('{name} retirée.', { name: platformLabel(removed.id) }) }}</span>
        <button class="btn btn-small" @click="undoRemove"><Icon name="undo" /> {{ t('Annuler le retrait') }}</button>
      </p>
    </section>

    <section class="card stack">
      <h2>{{ t('Ajouter une console') }}</h2>
      <div v-for="g in available" :key="g.maker" class="group">
        <h3 class="small muted">{{ t(g.maker) }}</h3>
        <div class="choices">
          <button v-for="p in g.platforms" :key="p.id" class="chip" @click="add(p.id)">+ {{ t(p.label) }}</button>
        </div>
      </div>
    </section>

    <button class="btn btn-primary btn-big" :disabled="!chosen.length || saving" @click="save">
      <template v-if="!chosen.length">{{ t('Choisis au moins une console') }}</template>
      <template v-else-if="chosen.length === 1">{{ t('✓ Valider ma console') }}</template>
      <template v-else>{{ t('✓ Valider mes {n} consoles', { n: chosen.length }) }}</template>
    </button>
  </main>
</template>

<style scoped>
.chosen {
  list-style: none;
  margin: 0;
  padding: 0;
  display: flex;
  flex-direction: column;
  gap: 6px;
}
.chosen li {
  flex-wrap: nowrap;
  border-radius: var(--radius-sm);
}
.chosen li.dragging {
  background: var(--surface-2);
  box-shadow: var(--shadow);
}
/* Poignée : assez grande pour le doigt, et le glissé ne fait pas défiler la page. */
.handle {
  background: none;
  border: 0;
  padding: 0;
  border-radius: var(--radius-sm);
  display: inline-flex;
  align-items: center;
  justify-content: center;
  width: 32px;
  min-height: 40px;
  flex-shrink: 0;
  color: var(--muted);
  cursor: grab;
  touch-action: none;
}
.handle:focus-visible {
  outline: 2px solid var(--accent);
}
.dragging .handle {
  cursor: grabbing;
}
/* Boutons ↑ ↓ ✕ resserrés : le nom de la console garde la place de tenir sur une ligne. */
.chosen .btn-small {
  min-width: 38px;
  padding-left: 8px;
  padding-right: 8px;
}
.chosen li {
  gap: 6px;
}
.undo {
  flex-wrap: nowrap;
}
.group h3 {
  margin: 0 0 4px;
  font-weight: 600;
}
.choices {
  display: flex;
  flex-wrap: wrap;
  gap: 6px;
}
</style>
