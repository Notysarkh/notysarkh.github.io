<script setup lang="ts">
import Mwa from '../components/Mwa.vue'
import Icon from '../components/Icon.vue'
import StatBars from '../components/StatBars.vue'
import ValueChart from '../components/ValueChart.vue'
import UniverseChips from '../components/UniverseChips.vue'
import { computed, onMounted, ref } from 'vue'
import { useRoute } from 'vue-router'
import { buildPlan, UNCLASSIFIED_THEME } from '../classification/engine'
import { useLiveQuery } from '../composables/useLiveQuery'
import { useAllItems } from '../services/allItems'
import { db } from '../db/database'
import type { ArtistInfo, Cd } from '../db/types'
import { BOOK_KIND_LABELS } from '../lib/formats'
import { MEDIA, mediaInfo, mediaOf, type MediaKind } from '../lib/media'
import { useUniverseOrder } from '../services/universeOrder'
import { MUSIC_FORMAT_LABELS } from '../lib/musicFormats'
import { platformLabel } from '../lib/platforms'
import { VIDEO_FORMAT_LABELS } from '../lib/videoFormats'
import { money, totalValue } from '../services/prices'
import { currentMedia, rulesFor } from '../services/settings'
import { collectionStats } from '../services/stats'
import { fmtMonth, plural, t } from '../i18n'
import type { StatBar } from '../services/stats'
import { isDigitalOnly, storeCounts, storeLabel } from '../lib/digital'
import { CONDITION_LABELS, PLAY_LABELS, conditionOf } from '../lib/gameInfo'
import { salesSummary } from '../services/sales'
import { settings } from '../services/settings'
import { historyFor, historyForAllMedia, recordValues } from '../services/valueHistory'
import { kept } from '../services/screenState'
import BackLink from '../components/BackLink.vue'

/** Les univers, du plus rempli au moins rempli. */
const universeOrder = useUniverseOrder()

// Statistiques : chiffres-clés, répartitions, achats des 12 derniers mois.
// Depuis l'Accueil : toute la collection, avec un filtre par univers. Depuis la Collection (?univers=cd) :
// filtrées sur l'univers en cours, le filtre reste modifiable (revue du 17/12/2026).

const route = useRoute()
const isMedia = (v: unknown): v is MediaKind => MEDIA.some((m) => m.id === v)
const fromCollection = computed(() => isMedia(route.query.univers))
const filter = kept('filter', ref<MediaKind | 'any'>(isMedia(route.query.univers) ? route.query.univers : 'any'))
/** Univers de calcul des répartitions propres à un univers (thèmes, supports) ; 'any' = toute la collection. */
const media = computed(() => filter.value)
const single = computed(() => (filter.value === 'any' ? undefined : filter.value))
const w = computed(() => (single.value ? mediaInfo(single.value) : undefined))
const everything = useAllItems()
const all = computed(() => (single.value ? everything.value.filter((cd) => mediaOf(cd) === single.value) : everything.value))
/** Univers présents, avec leur nombre d'objets (dans les pastilles). */
const universes = computed(() => universeOrder.value.filter((m) => everything.value.some((cd) => mediaOf(cd) === m.id)))
const counts = computed(() => Object.fromEntries(MEDIA.map((m) => [m.id, everything.value.filter((cd) => mediaOf(cd) === m.id).length])))
const artistInfos = useLiveQuery(
  async () => new Map((await db.artists.toArray()).map((a) => [a.mbArtistId, a])),
  new Map<string, ArtistInfo>(),
)

// Thème de chaque objet : celui du classement actuel (comme l'écran Classement).
// Toute la collection : pas de thèmes (ils sont propres à chaque univers), on montre la répartition par univers.
const plan = computed(() => (single.value ? buildPlan(all.value, rulesFor(single.value), artistInfos.value) : undefined))
const themeOf = (cd: Cd) => {
  if (!single.value) return UNCLASSIFIED_THEME
  const id = plan.value?.placement.get(cd.id)?.themeId || cd.themeId
  return (id && rulesFor(single.value).themes.find((th) => th.id === id)) || UNCLASSIFIED_THEME
}
const byUniverse = computed<StatBar[]>(() =>
  universes.value
    .map((m) => ({ key: m.id, label: m.label, n: counts.value[m.id] ?? 0, color: `var(--tint-${m.id})` }))
    .sort((a, b) => b.n - a.n),
)

const formatTitle = computed(() =>
  single.value
    ? { cd: t('Par support'), livre: t('Par type'), video: t('Par support'), jeu: t('Par console'), societe: t('Par type') }[single.value]
    : '',
)

const stats = computed(() =>
  collectionStats(all.value, {
    theme: (cd) => {
      const th = themeOf(cd)
      return { id: th.id, name: th.name, color: th.color }
    },
    format: (cd) =>
      // Un jeu Steam reste un jeu PC ; ailleurs, le support n'a pas de sens sans objet.
      isDigitalOnly(cd) && mediaOf(cd) !== 'jeu' && mediaOf(cd) !== 'livre'
        ? t('Numérique')
        : mediaOf(cd) === 'cd'
          ? MUSIC_FORMAT_LABELS[cd.musicFormat ?? 'cd']
          : mediaOf(cd) === 'livre'
            ? BOOK_KIND_LABELS[cd.bookKind ?? 'livre']
            : mediaOf(cd) === 'video'
              ? VIDEO_FORMAT_LABELS[cd.videoFormat ?? 'dvd']
              : platformLabel(cd.platform) || t('Console inconnue'),
    // « Les plus présents » : artistes (musique) et auteurs (livres) ; pas de sens pour les films et les jeux.
    creator: (cd) =>
      mediaOf(cd) === 'cd'
        ? cd.isCompilation || cd.personalCompilation
          ? undefined
          : cd.artist
        : mediaOf(cd) === 'livre'
          ? cd.artist
          : undefined,
    decade: (d) => t('Années {decade}', { decade: d }),
    unknownYear: t('Année inconnue'),
    month: (d) => fmtMonth(d, { month: 'short' }),
    unclassifiedId: UNCLASSIFIED_THEME.id,
  }),
)
const value = computed(() => totalValue(all.value))
// Courbe de la valeur : le relevé du mois est mis à jour à l'ouverture de l'écran.
onMounted(() => void recordValues())
const history = computed(() =>
  single.value
    ? historyFor(settings.valueHistory, single.value, settings.currency)
    : historyForAllMedia(settings.valueHistory, settings.currency),
)
const unvalued = computed(() => all.value.filter((cd) => !isDigitalOnly(cd)).length - value.value.counted)

// Jeux : état des exemplaires et où j'en suis (seulement les jeux renseignés).
function bars<K extends string>(names: Record<K, string>, pick: (cd: Cd) => K | undefined): StatBar[] {
  const n = new Map<K, number>()
  for (const cd of all.value) {
    const k = pick(cd)
    if (k) n.set(k, (n.get(k) ?? 0) + 1)
  }
  return (Object.keys(names) as K[]).filter((k) => n.has(k)).map((k) => ({ key: k, label: names[k], n: n.get(k)! }))
}
const byCondition = computed(() => (single.value === 'jeu' ? bars(CONDITION_LABELS, conditionOf) : []))
const byPlay = computed(() => (single.value === 'jeu' ? bars(PLAY_LABELS, (cd) => cd.playStatus) : []))
const byStore = computed<StatBar[]>(() => storeCounts(all.value).map((s) => ({ key: s.store, label: storeLabel(s.store), n: s.n })))
const loaned = computed(() => all.value.filter((cd) => cd.loan).length)
// Ventes de cet univers (ou toutes).
const sales = computed(() => salesSummary(settings.soldItems.filter((s) => !single.value || mediaOf(s.item) === single.value)))
/** « À coter » travaille sur l'univers en cours : le lien n'est proposé que pour lui. */
const canRate = computed(() => single.value === currentMedia())
const maxSpent = computed(() => Math.max(1, ...stats.value.months.map((m) => m.spent)))
const yearSpent = computed(() => stats.value.months.reduce((s, m) => s + m.spent, 0))
const yearBought = computed(() => stats.value.months.reduce((s, m) => s + m.n, 0))
</script>

<template>
  <main class="page stack">
    <BackLink v-if="fromCollection" to="/collection" class="small"><Icon name="arrow-left" /> {{ t('Retour à la collection') }}</BackLink>
    <h1><Icon name="chart" /> {{ t('Statistiques') }}</h1>
    <UniverseChips v-if="universes.length" v-model="filter" :options="universes" :counts="counts" />

    <p v-if="!all.length" class="card muted mwa-line">
      <Mwa face="asleep" :size="48" /><span>{{
        w
          ? t('Pas encore de {many} : les statistiques apparaîtront ici.', { many: w.many })
          : t('Ta collection est vide : les statistiques apparaîtront ici.')
      }}</span>
    </p>

    <template v-else>
      <section class="tiles">
        <div class="tile">
          <span class="tile-label">{{ w ? w.label : t('Toute la collection') }}</span>
          <strong class="tile-value">{{ stats.count }}</strong>
          <span class="small muted">{{ w ? (stats.count > 1 ? w.many : w.one) : stats.count > 1 ? t('objets') : t('objet') }}</span>
        </div>
        <div class="tile">
          <span class="tile-label">{{ t('Valeur estimée') }}</span>
          <strong class="tile-value">{{ value.counted ? money(value.sum) : '—' }}</strong>
          <span class="small muted">{{ t('{n} avec un prix', { n: value.counted }) }}</span>
          <RouterLink v-if="unvalued && canRate" to="/a-coter" class="small">{{ t('Estimer les autres') }}</RouterLink>
        </div>
        <div class="tile">
          <span class="tile-label">{{ t('Dépensé cette année') }}</span>
          <strong class="tile-value">{{ money(stats.spentThisYear) }}</strong>
          <span class="small muted">{{ t('{amount} en tout', { amount: money(stats.spent) }) }}</span>
        </div>
        <div class="tile">
          <span class="tile-label">{{ t('Ajoutés ce mois-ci') }}</span>
          <strong class="tile-value">{{ stats.addedThisMonth }}</strong>
          <span class="small muted">{{ fmtMonth(Date.now(), { month: 'long', year: 'numeric' }) }}</span>
        </div>
      </section>

      <!-- Courbe seulement à partir de deux relevés mensuels (pas de texte d'attente : règle « écrans compacts »). -->
      <section v-if="history.length > 1" class="card stack">
        <h2>{{ t('Valeur dans le temps') }}</h2>
        <ValueChart :points="history" />
      </section>

      <section v-if="!single" class="card stack">
        <h2>{{ t('Par univers') }}</h2>
        <StatBars :bars="byUniverse" :total="stats.count" />
      </section>

      <!-- Jeux vidéo : la répartition par console, juste après, dit déjà tout. -->
      <section v-if="single && single !== 'jeu'" class="card stack">
        <h2>{{ t('Par thème') }}</h2>
        <StatBars :bars="stats.byTheme" :total="stats.count" />
      </section>

      <section v-if="single" class="card stack">
        <h2>{{ formatTitle }}</h2>
        <StatBars :bars="stats.byFormat" :total="stats.count" />
      </section>

      <section v-if="byCondition.length" class="card stack">
        <h2>{{ t('État des jeux') }}</h2>
        <StatBars :bars="byCondition" :total="stats.count" />
      </section>

      <section v-if="byStore.length" class="card stack">
        <h2>{{ t('En numérique') }}</h2>
        <StatBars :bars="byStore" :total="stats.count" />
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
        <h2>
          {{
            media === 'livre'
              ? t('Auteurs les plus présents')
              : media === 'any'
                ? t('Artistes et auteurs les plus présents')
                : t('Artistes les plus présents')
          }}
        </h2>
        <StatBars :bars="stats.topCreators" :total="stats.count" />
      </section>

      <section v-if="yearBought" class="card stack">
        <h2>{{ t('Achats des 12 derniers mois') }}</h2>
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
            <span class="col" aria-hidden="true"><span class="col-fill" :style="{ height: `${(m.spent / maxSpent) * 100}%` }"></span></span>
            <span class="month-label" role="rowheader">{{ m.label }}</span>
          </div>
        </div>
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
</style>
