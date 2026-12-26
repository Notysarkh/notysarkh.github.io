<script setup lang="ts">
import Icon from './Icon.vue'
import { computed } from 'vue'
import { buildPlan, UNCLASSIFIED_THEME } from '../classification/engine'
import { useLiveQuery } from '../composables/useLiveQuery'
import { db, itemsOf } from '../db/database'
import type { ArtistInfo, Cd } from '../db/types'
import { whereToShelve } from '../layout/assistant'
import { shelvedDate } from '../services/collection'
import { inFreeShelving, insertionsFor, locationLabel, locationParts, placeCd } from '../services/layout'
import { layoutAppliedAtFor, rulesFor, settings } from '../services/settings'
import { furnitureFor } from '../layout/furniture'
import { itemLabel } from '../lib/media'
import { platformLabel } from '../lib/platforms'
import { useMedia } from '../composables/useMedia'
import { setShelved } from '../services/shelving'
import CoverImage from './CoverImage.vue'
import LocationMap from './LocationMap.vue'
import { shown, isOne, t } from '../i18n'

// Fiche « Où le ranger » d'un CD, en trois blocs :
// 1. l'emplacement cible ; 2. la liste réelle (ses voisins parmi les CD déjà posés) avec la consigne ;
// 3. la liste théorique (le plan autour du CD).
// Gros bouton « Rangé ✓ » en bas, utilisable d'une main.

const props = defineProps<{ cdId: string; doneLabel?: string }>()
const emit = defineEmits<{ done: [cd: Cd]; close: [] }>()

const { media, w } = useMedia()
const all = useLiveQuery(() => itemsOf(media.value), [] as Cd[])
const artistInfos = useLiveQuery(
  async () => new Map((await db.artists.toArray()).map((a) => [a.mbArtistId, a])),
  new Map<string, ArtistInfo>(),
)

const cd = computed(() => all.value.find((c) => c.id === props.cdId))
// CD ajouté après le rangement : on calcule la place où le glisser (sans rien recalculer d'autre).
const insertion = computed(() => {
  if (!cd.value || cd.value.location || !layoutAppliedAtFor(media.value)) return null
  const plan = buildPlan(all.value, rulesFor(media.value), artistInfos.value)
  return { plan, ins: insertionsFor(plan, all.value, media.value)(cd.value) }
})
const info = computed(() =>
  cd.value
    ? whereToShelve(cd.value, all.value, furnitureFor(settings.furniture, media.value), settings.whereWindow, insertion.value?.ins ?? null)
    : null,
)
const parts = computed(() => {
  if (!cd.value || !info.value) return null
  const fake = {
    ...cd.value,
    location: { furnitureId: info.value.slot.furnitureId, slotId: info.value.slot.id, position: info.value.position },
  }
  return locationParts(fake)
})
const furniture = computed(() => settings.furniture.find((f) => f.id === info.value?.slot.furnitureId))
const theme = computed(() => {
  // Thème appliqué ; pour un CD ajouté (ou changé de thème) depuis, celui du classement actuel.
  const id = insertion.value?.plan.placement.get(props.cdId)?.themeId ?? cd.value?.themeId
  return (id && rulesFor(media.value).themes.find((th) => th.id === id)) || UNCLASSIFIED_THEME
})

const name = (c: Cd | undefined) => (c ? (c.personalCompilation ? c.title : itemLabel(c)) : '')
const cm = (mm: number) => Math.max(1, Math.round(mm / 10))
const pct = (p: { done: number; all: number }) => (p.all ? Math.round((p.done / p.all) * 100) : 0)

/** La consigne de placement, en une phrase. */
const instruction = computed(() => {
  const r = info.value?.real
  if (!r) return ''
  if (cd.value?.shelvedAt) {
    if (r.before && r.after) return t('Il est rangé entre « {before} » et « {after} ».', { before: name(r.before), after: name(r.after) })
    if (r.before) return t('Il est rangé juste à droite de « {before} ».', { before: name(r.before) })
    if (r.after) return t('Il est rangé juste à gauche de « {after} ».', { after: name(r.after) })
    return t('C’est le seul {one} déjà posé dans cette rangée.', { one: w.value.one })
  }
  if (r.emptyRow) return t('Premier {one} de cette rangée : place-le {hint}.', { one: w.value.one, hint: t(r.hint) })
  if (r.before && r.after) return t('Place-le entre « {before} » et « {after} ».', { before: name(r.before), after: name(r.after) })
  // Un seul voisin posé : « début / fin de rangée » seulement si aucun autre CD n'est prévu de ce côté.
  if (r.after) {
    return r.gapBefore.count
      ? t('Place-le à gauche de « {after} ».', { after: name(r.after) })
      : t('Place-le au début de la rangée, avant « {after} ».', { after: name(r.after) })
  }
  if (r.before) {
    return r.gapAfter.count
      ? t('Place-le à droite de « {before} ».', { before: name(r.before) })
      : t('Place-le à la fin de la rangée, après « {before} ».', { before: name(r.before) })
  }
  return ''
})

async function shelve() {
  const c = cd.value
  if (!c) return
  if (c.location || c.noBox) await setShelved(c.id, true)
  else if (insertion.value?.ins) await placeCd(c, insertion.value.ins, insertion.value.plan)
  emit('done', c)
}
async function unshelve() {
  if (cd.value) await setShelved(cd.value.id, false)
}
</script>

<template>
  <section v-if="cd" class="where-card stack" :style="{ '--theme': theme.color }">
    <!-- En-tête : le CD -->
    <div class="row head">
      <CoverImage :urls="cd.coverUrls" :photo="cd.coverPhoto" :label="cd.title" :size="56" />
      <div class="grow">
        <div class="theme-name">{{ theme.name }}</div>
        <template v-if="media === 'cd'">
          <strong>{{ cd.personalCompilation ? cd.title : cd.isCompilation ? cd.title : cd.artist }}</strong>
          <div v-if="!cd.isCompilation && !cd.personalCompilation" class="small">
            {{ cd.title }}<template v-if="cd.year"> ({{ cd.year }})</template>
          </div>
        </template>
        <template v-else>
          <strong>{{ cd.title }}</strong>
          <div class="small">
            <template v-if="cd.platform">{{ platformLabel(cd.platform) }} · </template>{{ shown(cd.artist)
            }}<template v-if="cd.year"> ({{ cd.year }})</template>
          </div>
        </template>
      </div>
      <span v-if="cd.shelvedAt" class="badge badge-ok">{{ t('✓ rangé le {date}', { date: shelvedDate(cd) }) }}</span>
    </div>

    <p v-if="cd.noBox" class="notice">
      <Icon name="box" />
      {{ t('Sans boîte : rangé à part, avec tes autres {many} en vrac.', { one: w.one, many: w.many }) }}
    </p>

    <p v-else-if="inFreeShelving(cd)" class="notice">
      <Icon name="layers" />
      {{ t('Rangé sur place : {where}.', { where: locationLabel(cd) ?? '' }) }}
    </p>

    <p v-else-if="!info" class="notice notice-warn">
      {{ t('Pas encore d’emplacement : applique d’abord le rangement.', { one: w.one }) }}
    </p>

    <template v-else>
      <!-- Bloc 1 : emplacement cible -->
      <!-- Compact : le texte à gauche, le meuble en petit à droite, pour voir les listes sans faire défiler. -->
      <div class="block target">
        <div class="grow">
          <h3><Icon name="pin" /> {{ t('Emplacement') }}</h3>
          <div class="big">{{ parts?.furniture }} · {{ t('niveau {n}', { n: parts?.level }) }}</div>
          <div class="big">
            <template v-if="parts?.column">{{ t('case {n}', { n: parts.column }) }} · </template>
            <template v-if="parts?.layer">{{ t(parts.layer) }} · </template>
            <template v-if="parts?.side">{{ t(parts.side) }} · </template
            >{{ info.position === 1 ? t('1re position') : t('{n}e position', { n: info.position }) }}
          </div>
          <p v-if="!info.located" class="small added">{{ t('Ajouté après le rangement : place proposée sans rien décaler.') }}</p>
        </div>
        <LocationMap v-if="furniture" small :furniture="furniture" :slot-id="info.slot.id" :position="info.position" />
      </div>

      <!-- Bloc 2 : liste réelle (ce qui est déjà posé), en premier -->
      <div class="block real">
        <h3>{{ t('Liste réelle ({many} déjà posés)', { many: w.many }) }}</h3>
        <p v-if="info.real.sameAsPlan && !info.real.emptyRow" class="same">{{ t('Identique au plan ✓') }}</p>
        <template v-else-if="!info.real.emptyRow">
          <div class="line">
            <span class="arrow"><Icon name="arrow-left" /></span>
            <template v-if="info.real.before">
              <CoverImage
                :urls="info.real.before.coverUrls"
                :photo="info.real.before.coverPhoto"
                :label="info.real.before.title"
                :size="32"
              />
              <span class="grow text">{{ name(info.real.before) }}</span>
            </template>
            <span v-else class="grow text muted">
              {{ info.real.gapBefore.count ? t('Aucun {one} posé à sa gauche pour l’instant', { one: w.one }) : t('Début de rangée')
              }}<template v-if="info.real.nearestBefore">
                {{
                  t('(plus proche : « {name} », {slot})', { name: name(info.real.nearestBefore.cd), slot: info.real.nearestBefore.slot })
                }}</template
              >
            </span>
          </div>
          <div class="line">
            <span class="arrow"><Icon name="arrow-right" /></span>
            <template v-if="info.real.after">
              <CoverImage :urls="info.real.after.coverUrls" :photo="info.real.after.coverPhoto" :label="info.real.after.title" :size="32" />
              <span class="grow text">{{ name(info.real.after) }}</span>
            </template>
            <span v-else class="grow text muted">
              {{ info.real.gapAfter.count ? t('Aucun {one} posé à sa droite pour l’instant', { one: w.one }) : t('Fin de rangée')
              }}<template v-if="info.real.nearestAfter">
                {{
                  t('(plus proche : « {name} », {slot})', { name: name(info.real.nearestAfter.cd), slot: info.real.nearestAfter.slot })
                }}</template
              >
            </span>
          </div>
        </template>
        <p class="instruction">{{ instruction }}</p>
        <p v-if="info.real.gapBefore.count" class="small gap">
          <Icon name="arrow-left" />
          {{
            t('{n} {word} encore à venir à sa gauche : laisse environ {cm} cm.', {
              n: info.real.gapBefore.count,
              word: isOne(info.real.gapBefore.count) ? w.one : w.many,
              cm: cm(info.real.gapBefore.mm),
            })
          }}
        </p>
        <p v-if="info.real.gapAfter.count" class="small gap">
          <Icon name="arrow-right" />
          {{
            t('{n} {word} encore à venir à sa droite : laisse environ {cm} cm.', {
              n: info.real.gapAfter.count,
              word: isOne(info.real.gapAfter.count) ? w.one : w.many,
              cm: cm(info.real.gapAfter.mm),
            })
          }}
        </p>
      </div>

      <!-- Bloc 3 : liste théorique (le plan) -->
      <div class="block">
        <h3>{{ t('Liste théorique (le plan)') }}</h3>
        <ul class="lines">
          <li v-for="l in info.theoretical" :key="l.cd.id" :class="{ me: l.isTarget }">
            <span v-if="l.otherSlot" class="other small muted">{{ l.otherSlot }}</span>
            <div class="line">
              <CoverImage :urls="l.cd.coverUrls" :photo="l.cd.coverPhoto" :label="l.cd.title" :size="32" />
              <span class="grow text">{{ name(l.cd) }}</span>
              <span v-if="l.isTarget" class="badge badge-info">{{ t('ce {one}', { one: w.one }) }}</span>
              <span v-else-if="l.cd.shelvedAt" class="badge badge-ok">{{ t('Rangé ✓') }}</span>
              <span v-else class="badge badge-warn">{{ t('À ranger') }}</span>
            </div>
          </li>
        </ul>
      </div>

      <!-- Progression -->
      <div class="block progress small">
        <div class="row">
          <span class="grow"
            ><strong>{{ info.progress.total.done }} / {{ info.progress.total.all }}</strong>
            {{ t('{many} rangés', { many: w.many }) }}</span
          >
          <span>{{ pct(info.progress.total) }} %</span>
        </div>
        <progress :value="info.progress.total.done" :max="info.progress.total.all || 1"></progress>
        <span class="muted">
          {{ parts?.furniture }} : {{ info.progress.furniture.done }} / {{ info.progress.furniture.all }} ·
          {{ t('cette rangée : {done} / {all}', { done: info.progress.row.done, all: info.progress.row.all }) }}
        </span>
      </div>
    </template>

    <!-- Actions, toujours visibles en bas de l'écran -->
    <div class="actions">
      <template v-if="!cd.shelvedAt">
        <button class="btn btn-primary btn-big" :disabled="!info && !cd.noBox" @click="shelve">{{ t('✓ Rangé') }}</button>
        <button class="btn" @click="emit('close')">{{ t('Annuler') }}</button>
      </template>
      <template v-else>
        <button class="btn btn-primary btn-big" @click="emit('close')">{{ doneLabel ?? 'OK' }}</button>
        <button class="btn" @click="unshelve">{{ t('Annuler le rangement') }}</button>
      </template>
    </div>
  </section>
</template>

<style scoped>
.where-card {
  border-left: 8px solid var(--theme);
  background: var(--surface);
  border-radius: var(--radius);
  padding: 12px;
}
.head {
  flex-wrap: nowrap;
  align-items: flex-start;
}
.theme-name {
  font-size: 0.8rem;
  font-weight: 700;
  color: var(--theme);
}
.block {
  border-top: 1px solid var(--border);
  padding-top: 8px;
}
h3 {
  margin: 0 0 6px;
  font-size: 0.85rem;
  color: var(--muted);
  font-weight: 700;
  text-transform: uppercase;
  letter-spacing: 0.03em;
}
.target {
  display: flex;
  align-items: flex-start;
  gap: 10px;
  background: var(--surface-2);
  border: 0;
  border-radius: var(--radius-sm);
  padding: 8px 10px;
}
.big {
  font-size: 1.15rem;
  font-weight: 800;
  line-height: 1.25;
}
.added {
  margin: 4px 0 0;
}
.lines {
  list-style: none;
  margin: 0;
  padding: 0;
  display: flex;
  flex-direction: column;
  gap: 4px;
}
.line {
  display: flex;
  align-items: center;
  gap: 8px;
  min-height: 36px;
}
.text {
  overflow: hidden;
  text-overflow: ellipsis;
  white-space: nowrap;
  font-size: 0.9rem;
}
.lines li.me .line {
  background: var(--surface-2);
  outline: 2px solid var(--theme);
  border-radius: 6px;
  padding: 2px 4px;
  font-weight: 700;
}
.other {
  display: block;
  margin-top: 4px;
}
.arrow {
  width: 20px;
  text-align: center;
}
.same {
  margin: 0;
  color: var(--ok);
  font-weight: 700;
}
.instruction {
  margin: 6px 0 0;
  font-weight: 700;
  font-size: 1.05rem;
}
.gap {
  margin: 4px 0 0;
  color: var(--warn);
}
.actions {
  position: sticky;
  bottom: calc(var(--nav-height) + 8px + env(safe-area-inset-bottom));
  display: grid;
  grid-template-columns: 2fr 1fr;
  gap: 8px;
  padding-top: 8px;
  background: var(--surface);
}
</style>
