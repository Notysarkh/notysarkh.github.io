<script setup lang="ts">
import Icon from '../components/Icon.vue'
import StatBars from '../components/StatBars.vue'
import ValueChart from '../components/ValueChart.vue'
import { computed, onMounted } from 'vue'
import { buildPlan, UNCLASSIFIED_THEME } from '../classification/engine'
import { useLiveQuery } from '../composables/useLiveQuery'
import { useMedia } from '../composables/useMedia'
import { db, itemsOf } from '../db/database'
import type { ArtistInfo, Cd } from '../db/types'
import { BOOK_KIND_LABELS } from '../lib/formats'
import { MEDIA, mediaOf } from '../lib/media'
import { MUSIC_FORMAT_LABELS } from '../lib/musicFormats'
import { platformLabel } from '../lib/platforms'
import { VIDEO_FORMAT_LABELS } from '../lib/videoFormats'
import { money, totalValue } from '../services/prices'
import { rulesFor } from '../services/settings'
import { collectionStats } from '../services/stats'
import { fmtDate, plural, t } from '../i18n'
import type { StatBar } from '../services/stats'
import { CONDITION_LABELS, PLAY_LABELS, conditionOf } from '../lib/gameInfo'
import { salesSummary } from '../services/sales'
import { settings } from '../services/settings'
import { historyFor, recordValues } from '../services/valueHistory'

// Statistiques de l'univers en cours : chiffres-clés, répartitions, achats des 12 derniers mois.

const { media, w } = useMedia()
const all = useLiveQuery(() => itemsOf(media.value), [] as Cd[])
const everything = useLiveQuery(() => db.cds.toArray(), [] as Cd[])
const artistInfos = useLiveQuery(
  async () => new Map((await db.artists.toArray()).map((a) => [a.mbArtistId, a])),
  new Map<string, ArtistInfo>(),
)

// Thème de chaque objet : celui du classement actuel (comme l'écran Classement).
const plan = computed(() => buildPlan(all.value, rulesFor(media.value), artistInfos.value))
const themeOf = (cd: Cd) => {
  const id = plan.value.placement.get(cd.id)?.themeId || cd.themeId
  return (id && rulesFor(media.value).themes.find((th) => th.id === id)) || UNCLASSIFIED_THEME
}

const formatTitle = computed(
  () => ({ cd: t('Par support'), livre: t('Par type'), video: t('Par support'), jeu: t('Par console') })[media.value],
)

const stats = computed(() =>
  collectionStats(all.value, {
    theme: (cd) => {
      const th = themeOf(cd)
      return { id: th.id, name: th.name, color: th.color }
    },
    format: (cd) =>
      media.value === 'cd'
        ? MUSIC_FORMAT_LABELS[cd.musicFormat ?? 'cd']
        : media.value === 'livre'
          ? BOOK_KIND_LABELS[cd.bookKind ?? 'livre']
          : media.value === 'video'
            ? VIDEO_FORMAT_LABELS[cd.videoFormat ?? 'dvd']
            : platformLabel(cd.platform) || t('Console inconnue'),
    // « Les plus présents » : artistes (musique) et auteurs (livres) ; pas de sens pour les films et les jeux.
    creator: (cd) =>
      media.value === 'cd'
        ? cd.isCompilation || cd.personalCompilation
          ? undefined
          : cd.artist
        : media.value === 'livre'
          ? cd.artist
          : undefined,
    decade: (d) => t('Années {decade}', { decade: d }),
    unknownYear: t('Année inconnue'),
    month: (d) => fmtDate(d, { month: 'short' }),
    unclassifiedId: UNCLASSIFIED_THEME.id,
  }),
)
const value = computed(() => totalValue(all.value))
// Courbe de la valeur : le relevé du mois est mis à jour à l'ouverture de l'écran.
onMounted(() => void recordValues())
const history = computed(() => historyFor(settings.valueHistory, media.value, settings.currency))
/** Mois du premier relevé (ce mois-ci s'il n'y en a pas encore). */
const firstRecord = computed(() => {
  const m = history.value[0]?.month
  const time = m ? new Date(Number(m.slice(0, 4)), Number(m.slice(5, 7)) - 1, 1).getTime() : Date.now()
  return fmtDate(time, { month: 'long', year: 'numeric' })
})
const unvalued = computed(() => all.value.length - value.value.counted)

// Jeux : état des exemplaires et où j'en suis (seulement les jeux renseignés).
function bars<K extends string>(names: Record<K, string>, pick: (cd: Cd) => K | undefined): StatBar[] {
  const n = new Map<K, number>()
  for (const cd of all.value) {
    const k = pick(cd)
    if (k) n.set(k, (n.get(k) ?? 0) + 1)
  }
  return (Object.keys(names) as K[]).filter((k) => n.has(k)).map((k) => ({ key: k, label: names[k], n: n.get(k)! }))
}
const byCondition = computed(() => (media.value === 'jeu' ? bars(CONDITION_LABELS, conditionOf) : []))
const byPlay = computed(() => (media.value === 'jeu' ? bars(PLAY_LABELS, (cd) => cd.playStatus) : []))
const loaned = computed(() => all.value.filter((cd) => cd.loan).length)
// Ventes de cet univers.
const sales = computed(() => salesSummary(settings.soldItems.filter((s) => mediaOf(s.item) === media.value)))
const maxSpent = computed(() => Math.max(1, ...stats.value.months.map((m) => m.spent)))
const yearSpent = computed(() => stats.value.months.reduce((s, m) => s + m.spent, 0))
const yearBought = computed(() => stats.value.months.reduce((s, m) => s + m.n, 0))
const perUniverse = computed(() => MEDIA.map((m) => ({ m, n: everything.value.filter((cd) => mediaOf(cd) === m.id).length })))
</script>

<template>
  <main class="page stack">
    <RouterLink to="/collection" class="small"><Icon name="arrow-left" /> {{ t('Retour à la collection') }}</RouterLink>
    <h1><Icon name="chart" /> {{ t('Statistiques') }}</h1>

    <p v-if="!all.length" class="card muted">{{ t('Pas encore de {many} : les statistiques apparaîtront ici.', { many: w.many }) }}</p>

    <template v-else>
      <section class="tiles">
        <div class="tile">
          <span class="tile-label">{{ w.label }}</span>
          <strong class="tile-value">{{ stats.count }}</strong>
          <span class="small muted">{{ stats.count > 1 ? w.many : w.one }}</span>
        </div>
        <div class="tile">
          <span class="tile-label">{{ t('Valeur estimée') }}</span>
          <strong class="tile-value">{{ value.counted ? money(value.sum) : '—' }}</strong>
          <span class="small muted">{{ t('{n} avec un prix', { n: value.counted }) }}</span>
          <RouterLink v-if="unvalued" to="/a-coter" class="small">{{ t('Coter les autres') }}</RouterLink>
        </div>
        <div class="tile">
          <span class="tile-label">{{ t('Dépensé cette année') }}</span>
          <strong class="tile-value">{{ money(stats.spentThisYear) }}</strong>
          <span class="small muted">{{ t('{amount} en tout', { amount: money(stats.spent) }) }}</span>
        </div>
        <div class="tile">
          <span class="tile-label">{{ t('Ajoutés ce mois-ci') }}</span>
          <strong class="tile-value">{{ stats.addedThisMonth }}</strong>
          <span class="small muted">{{ fmtDate(Date.now(), { month: 'long', year: 'numeric' }) }}</span>
        </div>
      </section>

      <section class="card stack">
        <h2>{{ t('Valeur dans le temps') }}</h2>
        <ValueChart v-if="history.length > 1" :points="history" />
        <p v-else class="small muted">
          {{
            t('La courbe se dessine au fil des mois : un relevé de la valeur est noté chaque mois. Premier relevé : {month}.', {
              month: firstRecord,
            })
          }}
        </p>
      </section>

      <section class="card stack">
        <h2>{{ t('Par thème') }}</h2>
        <StatBars :bars="stats.byTheme" :total="stats.count" />
      </section>

      <section class="card stack">
        <h2>{{ formatTitle }}</h2>
        <StatBars :bars="stats.byFormat" :total="stats.count" />
      </section>

      <section v-if="byCondition.length" class="card stack">
        <h2>{{ t('État des jeux') }}</h2>
        <StatBars :bars="byCondition" :total="stats.count" />
      </section>

      <section v-if="byPlay.length" class="card stack">
        <h2>{{ t('Où j’en suis') }}</h2>
        <StatBars :bars="byPlay" :total="stats.count" />
      </section>

      <section class="card stack">
        <h2>{{ t('Par décennie') }}</h2>
        <StatBars :bars="stats.byDecade" :total="stats.count" />
      </section>

      <section v-if="stats.topCreators.length" class="card stack">
        <h2>{{ media === 'livre' ? t('Auteurs les plus présents') : t('Artistes les plus présents') }}</h2>
        <StatBars :bars="stats.topCreators" :total="stats.count" />
      </section>

      <section class="card stack">
        <h2>{{ t('Achats des 12 derniers mois') }}</h2>
        <template v-if="yearBought">
          <p class="small muted">
            {{
              plural(yearBought, '{amount} pour {n} achat dont le prix est noté.', '{amount} pour {n} achats dont le prix est noté.', {
                amount: money(yearSpent),
              })
            }}
          </p>
          <div class="months" role="table" :aria-label="t('Achats des 12 derniers mois')">
            <div v-for="m in stats.months" :key="m.key" class="month" role="row" :title="`${m.label} : ${money(m.spent)} · ${m.n}`">
              <span class="month-value" role="cell">{{ m.spent && m.spent === maxSpent ? money(m.spent) : '' }}</span>
              <span class="col" aria-hidden="true"
                ><span class="col-fill" :style="{ height: `${(m.spent / maxSpent) * 100}%` }"></span
              ></span>
              <span class="month-label" role="rowheader">{{ m.label }}</span>
            </div>
          </div>
        </template>
        <p v-else class="small muted">
          {{ t('Note le prix payé sur une fiche (« Prix payé », « Acheté le ») pour suivre tes achats ici.') }}
        </p>
      </section>

      <section class="card stack">
        <h2>{{ t('Ventes et prêts') }}</h2>
        <p v-if="sales.count" class="small">
          {{ plural(sales.count, '{n} vente', '{n} ventes') }} · {{ t('encaissé {amount}', { amount: money(sales.revenue) }) }}
          <template v-if="sales.withBoth">
            · {{ t('bénéfice {amount}', { amount: (sales.profit >= 0 ? '+' : '−') + money(Math.abs(sales.profit)) }) }}</template
          >
        </p>
        <p v-else class="small muted">{{ t('Aucune vente notée.') }}</p>
        <p class="small">{{ plural(loaned, '{n} prêté en ce moment', '{n} prêtés en ce moment') }}</p>
        <RouterLink to="/ventes" class="btn btn-small"><Icon name="euro" /> {{ t('Mes ventes') }}</RouterLink>
      </section>

      <section class="card stack">
        <h2>{{ t('Toutes tes collections') }}</h2>
        <ul class="universes">
          <li v-for="u in perUniverse" :key="u.m.id">
            <Icon :name="u.m.icon" /> <span class="grow">{{ u.m.label }}</span> <strong>{{ u.n }}</strong>
          </li>
        </ul>
      </section>
    </template>
  </main>
</template>

<style scoped>
h2 {
  margin: 0;
}
.tiles {
  display: grid;
  grid-template-columns: repeat(2, minmax(0, 1fr));
  gap: 10px;
}
.tile {
  display: flex;
  flex-direction: column;
  gap: 2px;
  padding: 14px;
  border-radius: var(--radius-sm);
  background: var(--surface);
  box-shadow: var(--shadow);
}
.tile-label {
  font-size: 0.85rem;
  color: var(--muted);
}
.tile-value {
  font-size: 1.6rem;
  font-weight: 700;
  line-height: 1.2;
  overflow-wrap: anywhere;
}
.months {
  display: grid;
  grid-template-columns: repeat(12, minmax(0, 1fr));
  gap: 4px;
  align-items: end;
}
.month {
  display: flex;
  flex-direction: column;
  align-items: center;
  gap: 4px;
  min-width: 0;
}
.month-value {
  font-size: 0.6rem;
  color: var(--muted);
  white-space: nowrap;
  min-height: 0.8rem;
}
.col {
  display: flex;
  align-items: flex-end;
  width: 100%;
  max-width: 24px;
  height: 90px;
}
.col-fill {
  display: block;
  width: 100%;
  min-height: 0;
  border-radius: 4px 4px 0 0;
  background: var(--primary);
}
.month-label {
  font-size: 0.7rem;
  color: var(--muted);
  white-space: nowrap;
}
.universes {
  list-style: none;
  margin: 0;
  padding: 0;
  display: flex;
  flex-direction: column;
  gap: 8px;
}
.universes li {
  display: flex;
  align-items: center;
  gap: 8px;
}
</style>
