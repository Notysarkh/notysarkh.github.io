<script setup lang="ts">
import Icon from '../components/Icon.vue'
import { computed, ref } from 'vue'
import { buildPlan, seriesLabel, type PlanArtist, type PlanTheme } from '../classification/engine'
import { UNCLASSIFIED } from '../classification/themes'
import { useLiveQuery } from '../composables/useLiveQuery'
import { db } from '../db/database'
import { mediaInfo, mediaOf } from '../lib/media'
import type { ArtistInfo, Cd } from '../db/types'
import { normalizeText } from '../lib/text'
import {
  applyPlan,
  cdsWithoutDiscogs,
  cdsWithoutReleaseDetails,
  artistsToCheckSortName,
  completeCollection,
  completion,
  countChanges,
  missingArtistIds,
  setOverride,
} from '../services/classification'
import { appliedAtFor, currentMedia, rulesFor } from '../services/settings'
import { hasTmdbKey } from '../services/tmdb'
import { shown, fmtDateTime, isOne, plural, t } from '../i18n'

// Écran « Classement » : l'appli propose un plan (thème → artiste → albums), tu l'ajustes, puis tu l'appliques.
// Le même écran sert aux livres (thème → auteur ou série → livres), avec leurs propres règles.

const media = computed(() => currentMedia())
const info = computed(() => mediaInfo(media.value))
const isCd = computed(() => media.value === 'cd')
const all = useLiveQuery(() => db.cds.toArray(), [] as Cd[])
const cds = computed(() => all.value.filter((c) => mediaOf(c) === media.value))
const rules = computed(() => rulesFor(media.value))
/** « 1 livre », « 3 livres », « 2 CD ». */
const count = (n: number) => `${n} ${isOne(n) ? info.value.one : info.value.many}`
const artistInfos = useLiveQuery(
  async () => new Map((await db.artists.toArray()).map((a) => [a.mbArtistId, a])),
  new Map<string, ArtistInfo>(),
)
const missingArtists = useLiveQuery(async () => (await missingArtistIds()).length, 0)
// Dépend du jeton Discogs : relu à chaque changement de la base (et donc des réglages).
const missingDiscogs = useLiveQuery(async () => (await cdsWithoutDiscogs()).length, 0)
const missingDetails = useLiveQuery(async () => (await cdsWithoutReleaseDetails()).length, 0)
const missingSorts = useLiveQuery(async () => (await artistsToCheckSortName()).length, 0)
const toComplete = computed(() =>
  isCd.value ? missingArtists.value + missingDiscogs.value + missingDetails.value + missingSorts.value : 0,
)

// Le plan est recalculé automatiquement à chaque changement de la collection ou des règles.
const plan = computed(() => buildPlan(cds.value, rules.value, isCd.value ? artistInfos.value : new Map()))
const changes = computed(() => countChanges(plan.value, cds.value))
const themes = computed(() => rules.value.themes)
const realThemes = computed(() => plan.value.themes.filter((t) => t.theme.id !== UNCLASSIFIED))

const appliedAt = computed(() =>
  appliedAtFor(media.value) ? fmtDateTime(appliedAtFor(media.value), { dateStyle: 'short', timeStyle: 'short' }) : null,
)

// --- Recherche d'un artiste dans le plan ---
const search = ref('')
function visibleArtists(pt: PlanTheme): PlanArtist[] {
  const q = normalizeText(search.value)
  if (!q) return pt.artists
  return pt.artists.filter((a) => normalizeText(`${a.name} ${a.cds.map((c) => c.title).join(' ')}`).includes(q))
}

// --- Thèmes dépliés ---
const open = ref(new Set<string>())
const showOrder = ref(new Set<string>())
function toggle(set: Set<string>, id: string) {
  if (set.has(id)) set.delete(id)
  else set.add(id)
}
const isOpen = (id: string) => open.value.has(id) || !!search.value.trim()

// --- Changer le thème d'un artiste ---
async function choose(a: PlanArtist, value: string) {
  await setOverride(a.key, a.isCompilation, value || null, media.value)
}
const themeName = (id: string) => (id === UNCLASSIFIED ? t('À classer') : (themes.value.find((th) => th.id === id)?.name ?? id))

// --- Application ---
const applying = ref(false)
const message = ref('')
async function apply() {
  applying.value = true
  try {
    await applyPlan(plan.value, media.value)
    message.value = t('Classement appliqué à {what}.', { what: count(plan.value.cdCount) })
  } finally {
    applying.value = false
  }
}

/** Libellé d'un CD selon l'ordre du thème (artiste, titre ou compositeur), pour l'en-tête « premier → dernier ». */
function cdLabel(t: PlanTheme, cd: Cd | undefined): string {
  if (!cd) return ''
  if (t.theme.sortBy === 'titre') return cd.title
  if (t.theme.sortBy === 'compositeur') return cd.composer || cd.artist
  if (t.theme.sortBy === 'serie' && cd.series) return seriesLabel(cd.series)
  if (mediaOf(cd) === 'video') return cd.title
  return cd.isCompilation ? cd.title : cd.artist
}

// Libellés en français, traduits à l'affichage.
const PHASES: Record<string, string> = {
  noms: 'Noms de tri des artistes (MusicBrainz)',
  editions: 'Langue et type des albums (MusicBrainz)',
  artistes: 'Fiches des artistes (MusicBrainz)',
  discogs: 'Styles des CD (Discogs)',
  '': '',
}

const etaMinutes = computed(() => Math.max(1, Math.ceil((toComplete.value * 1.1) / 60)))
</script>

<template>
  <main class="page stack">
    <div class="row">
      <h1 class="grow">{{ t('Classement') }}</h1>
      <RouterLink class="btn btn-small" to="/classement/themes"><Icon name="settings" /> {{ t('Thèmes et règles') }}</RouterLink>
    </div>

    <p v-if="!cds.length" class="notice">
      {{ t('Scanne d’abord quelques {many} : le classement se calcule à partir de ta collection.', { many: info.many }) }}
    </p>

    <template v-else>
      <!-- Résumé -->
      <section class="card stack">
        <p class="small muted summary">
          {{ count(plan.cdCount) }} · {{ plural(realThemes.length, '{n} thème', '{n} thèmes') }}
          <template v-if="appliedAt"> · {{ t('dernier classement appliqué le {date}', { date: appliedAt }) }}</template>
        </p>
        <div class="bar" aria-hidden="true">
          <span
            v-for="th in plan.themes"
            :key="th.theme.id"
            :style="{ background: th.theme.color, flexGrow: th.cds.length }"
            :title="`${th.theme.name} : ${th.cds.length} ${info.many}`"
          ></span>
        </div>
        <p v-if="changes.theme || changes.order || !appliedAt" class="small">
          <template v-if="!appliedAt">{{ t('Ce classement n’a pas encore été appliqué.') }}</template>
          <template v-else>
            {{
              changes.order
                ? t('{n} {many} changeraient de thème, {order} de place.', { n: changes.theme, many: info.many, order: changes.order })
                : t('{n} {many} changeraient de thème.', { n: changes.theme, many: info.many })
            }}
          </template>
        </p>
        <p v-else class="small muted">{{ t('✓ Le classement appliqué est à jour.') }}</p>
        <button class="btn btn-primary btn-big" :disabled="applying || (!!appliedAt && !changes.theme && !changes.order)" @click="apply">
          {{ t('✓ Appliquer ce classement') }}
        </button>
        <p v-if="message" class="notice notice-ok small" role="status">{{ message }}</p>
      </section>

      <!-- Points d'attention -->
      <section v-if="plan.unclassified.length" class="notice notice-warn stack">
        <strong>{{
          isCd
            ? t('{n} artiste(s) sans genre connu', { n: plan.unclassified.length })
            : media === 'video'
              ? t('{n} film(s) ou série(s) sans genre connu', { n: plan.unclassified.length })
              : media === 'jeu'
                ? t('{n} jeu(x) sans console connue', { n: plan.unclassified.length })
                : t('{n} auteur(s) ou série(s) sans genre connu', { n: plan.unclassified.length })
        }}</strong>
        <span v-if="isCd" class="small">
          {{
            t(
              'Ils sont dans « À classer » (en fin de liste). Choisis leur thème ci-dessous, ou laisse l’appli chercher les genres des artistes sur MusicBrainz.',
            )
          }}
        </span>
        <span v-else-if="media === 'livre'" class="small">
          {{
            t(
              'Ils sont dans « À classer » (en fin de liste). Choisis leur genre ci-dessous : il vaudra pour tous les livres de cet auteur (ou de cette série), y compris les prochains.',
            )
          }}
        </span>
        <span v-else-if="media === 'jeu'" class="small">
          {{ t('Ils sont dans « À classer » (en fin de liste). Indique leur console sur leur fiche (ou choisis leur thème ci-dessous).') }}
        </span>
        <span v-else class="small">
          {{
            hasTmdbKey()
              ? t('Ils sont dans « À classer » (en fin de liste). Choisis leur genre ci-dessous.')
              : t(
                  'Ils sont dans « À classer » (en fin de liste). Choisis leur genre ci-dessous, ou ajoute ta clé TMDB dans les Réglages : les prochains films auront leur genre automatiquement.',
                )
          }}
        </span>
      </section>
      <section v-if="toComplete || completion.running" class="card stack">
        <template v-if="completion.running">
          <p class="small">{{ t(PHASES[completion.phase]) }} : {{ completion.done }} / {{ completion.total }}</p>
          <progress :value="completion.done" :max="completion.total || 1"></progress>
          <button class="btn btn-small btn-stop" @click="completion.cancelled = true">{{ t('Arrêter') }}</button>
        </template>
        <template v-else>
          <p class="small">
            {{ t("Pour un classement plus juste, l'appli peut compléter ta collection :") }}
            <template v-if="missingSorts"
              ><br />·
              {{
                t('{n} artiste(s) au nom de tri à vérifier (ex. « Joan Baez » au lieu de « Baez, Joan ») ;', { n: missingSorts })
              }}</template
            >
            <template v-if="missingDetails"
              ><br />·
              {{ t('{n} CD sans langue des textes ni type d’album (scannés avant la mise à jour) ;', { n: missingDetails }) }}</template
            >
            <template v-if="missingArtists"
              ><br />· {{ t('{n} fiche(s) d’artiste MusicBrainz (genres, pays → artistes français) ;', { n: missingArtists }) }}</template
            >
            <template v-if="missingDiscogs"
              ><br />· {{ t('{n} CD sans styles Discogs (recherche par artiste + titre).', { n: missingDiscogs }) }}</template
            >
            <br />{{ t('Durée : environ {n} min. Tu peux continuer à utiliser l’appli pendant ce temps.', { n: etaMinutes }) }}
          </p>
          <button class="btn" @click="completeCollection"><Icon name="search" /> {{ t('Compléter ma collection') }}</button>
        </template>
        <p v-if="completion.errors" class="small muted">{{ t('{n} élément(s) non récupéré(s).', { n: completion.errors }) }}</p>
        <details v-if="completion.sortChanges.length" class="small">
          <summary>{{ t('{n} nom(s) de tri corrigé(s)', { n: completion.sortChanges.length }) }}</summary>
          <ul>
            <li v-for="c in completion.sortChanges" :key="c">{{ c }}</li>
          </ul>
          <p class="muted">{{ t('Un nom ne te convient pas ? Corrige le champ « Nom de tri » sur la fiche d’un de ses CD.') }}</p>
        </details>
      </section>

      <details v-if="plan.disputed.length" class="card">
        <summary>
          <strong>{{ t('{n} {creators} à cheval sur plusieurs thèmes', { n: plan.disputed.length, creators: info.creators }) }}</strong>
          <span class="muted small"> — {{ t('vérifie que le thème choisi te convient') }}</span>
        </summary>
        <ul class="plain">
          <li v-for="a in plan.disputed" :key="a.key" class="small">
            <strong>{{ a.name }}</strong> → {{ themeName(a.themeId) }} ({{ Math.round(a.agreement * 100) }} %)
            <span class="muted">
              ·
              {{
                t('aussi : {list}', {
                  list: a.alternatives.map((x) => `${themeName(x.themeId)} ${Math.round(x.share * 100)} %`).join(', '),
                })
              }}
            </span>
          </li>
        </ul>
      </details>

      <details v-if="plan.merges.length" class="card">
        <summary>
          <strong>{{ t('{n} thème(s) regroupé(s) automatiquement', { n: plan.merges.length }) }}</strong>
        </summary>
        <ul class="plain">
          <li v-for="m in plan.merges" :key="m.from.id" class="small">
            {{ m.from.name }} ({{ m.count }} {{ info.many }}) → {{ m.into.name }} <span class="muted">— {{ t(m.reason) }}</span>
          </li>
        </ul>
        <p class="small muted">{{ t('Tu peux changer ces seuils ou le thème parent dans « Thèmes et règles ».') }}</p>
      </details>

      <!-- Le plan -->
      <input
        v-model="search"
        type="search"
        :placeholder="isCd ? t('Chercher un artiste ou un album dans le plan…') : t('Chercher un auteur, une série ou un titre…')"
        :aria-label="t('Chercher')"
      />

      <section v-for="th in plan.themes" :key="th.theme.id" class="theme" :style="{ '--theme': th.theme.color }">
        <button class="theme-head" :aria-expanded="isOpen(th.theme.id)" @click="toggle(open, th.theme.id)">
          <span class="swatch"></span>
          <span class="grow">
            <strong>{{ th.theme.name }}</strong><br />
            <span class="small muted">
              {{ count(th.cds.length) }} ·
              {{
                isCd
                  ? plural(th.artists.length, '{n} artiste', '{n} artistes')
                  : media === 'video' || media === 'jeu'
                    ? plural(th.artists.length, '{n} titre', '{n} titres')
                    : th.theme.sortBy === 'serie'
                      ? plural(th.artists.length, '{n} série ou auteur', '{n} séries ou auteurs')
                      : plural(th.artists.length, '{n} auteur', '{n} auteurs')
              }}
              · {{ cdLabel(th, th.cds[0])
              }}<template v-if="cdLabel(th, th.cds.at(-1)) !== cdLabel(th, th.cds[0])"> → {{ cdLabel(th, th.cds.at(-1)) }}</template>
            </span>
          </span>
          <span aria-hidden="true">{{ isOpen(th.theme.id) ? '▾' : '▸' }}</span>
        </button>

        <div v-if="isOpen(th.theme.id)" class="theme-body">
          <button class="btn btn-small" @click="toggle(showOrder, th.theme.id)">
            {{
              showOrder.has(th.theme.id)
                ? t('Voir les {creators}', { creators: info.creators })
                : t('Voir l’ordre de rangement ({what})', { what: count(th.cds.length) })
            }}
          </button>

          <ol v-if="showOrder.has(th.theme.id)" class="order small">
            <li v-for="cd in th.cds" :key="cd.id">
              <template v-if="th.theme.sortBy === 'serie' && cd.series">
                <strong>{{ seriesLabel(cd.series) }}</strong><template v-if="cd.volume"> {{ cd.volume }}</template> — {{ cd.title }}
              </template>
              <template v-else-if="mediaOf(cd) === 'video'">
                <strong>{{ cd.title }}</strong><template v-if="cd.year"> ({{ cd.year }})</template> — {{ shown(cd.artist) }}
              </template>
              <template v-else>
                <strong>{{ th.theme.sortBy === 'compositeur' ? cd.composer || cd.artistSort : cd.artistSort }}</strong>
                — {{ cd.title }}<template v-if="cd.year"> ({{ cd.year }})</template>
              </template>
            </li>
          </ol>

          <ul v-else class="artists">
            <li v-for="a in visibleArtists(th)" :key="a.key" class="artist">
              <div class="grow">
                <div>
                  <strong>{{ a.name }}</strong>
                  <span v-if="a.personal" class="muted small"> · {{ t('compilation perso') }}</span>
                  <span class="muted small"> · {{ count(a.cds.length) }}</span>
                  <span v-if="a.forced" class="badge badge-info">{{ t('forcé') }}</span>
                  <span v-else-if="!a.isCompilation && a.cds.length > 1 && a.agreement < 0.6" class="badge badge-warn">
                    {{ t('à cheval') }}
                  </span>
                </div>
                <div class="small muted">
                  {{ t(a.reason)
                  }}<template v-if="a.initialThemeId !== a.themeId">
                    · {{ t('regroupé depuis {name}', { name: themeName(a.initialThemeId) }) }}</template
                  >
                </div>
                <div class="small muted albums">
                  {{ a.cds.map((c) => (c.volume ? `${c.volume}. ${c.title}` : c.year ? `${c.title} (${c.year})` : c.title)).join(' · ') }}
                </div>
              </div>
              <select
                class="choose"
                :value="a.forced ? a.themeId : ''"
                :aria-label="t('Thème de {name}', { name: a.name })"
                @change="choose(a, ($event.target as HTMLSelectElement).value)"
              >
                <option value="">{{ t('Auto') }}</option>
                <option v-for="opt in themes" :key="opt.id" :value="opt.id">{{ opt.name }}</option>
              </select>
            </li>
          </ul>
        </div>
      </section>
    </template>
  </main>
</template>

<style scoped>
.summary {
  margin: 0;
}
.bar {
  display: flex;
  height: 14px;
  border-radius: 7px;
  overflow: hidden;
  gap: 2px;
}
.bar span {
  min-width: 4px;
}
.plain {
  margin: 8px 0 0;
  padding-left: 18px;
}
.plain li {
  margin: 4px 0;
}
.theme {
  box-shadow: var(--shadow);
  border-left: 6px solid var(--theme);
  border-radius: var(--radius);
  background: var(--surface);
}
.theme-head {
  display: flex;
  align-items: center;
  gap: 12px;
  width: 100%;
  padding: 12px;
  background: none;
  border: 0;
  color: inherit;
  font: inherit;
  text-align: left;
  cursor: pointer;
}
.swatch {
  width: 16px;
  height: 16px;
  border-radius: 4px;
  background: var(--theme);
  flex: none;
}
.theme-body {
  padding: 0 12px 12px;
  display: flex;
  flex-direction: column;
  gap: 8px;
  align-items: flex-start;
}
.artists {
  list-style: none;
  padding: 0;
  margin: 0;
  width: 100%;
}
.artist {
  display: flex;
  gap: 8px;
  align-items: center;
  padding: 8px 0;
  border-top: 1px solid var(--border);
}
.albums {
  overflow: hidden;
  text-overflow: ellipsis;
  white-space: nowrap;
  max-width: 100%;
}
.artist .grow {
  min-width: 0;
}
.choose {
  width: auto;
  max-width: 40%;
  min-height: 36px;
  padding: 4px 8px;
  font-size: 0.875rem;
}
.order {
  margin: 0;
  padding-left: 28px;
}
.order li {
  margin: 2px 0;
}
.badge {
  margin-left: 6px;
}
</style>
