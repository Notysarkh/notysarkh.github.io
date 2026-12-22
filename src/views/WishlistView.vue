<script setup lang="ts">
import Icon from '../components/Icon.vue'
import { currencySymbol } from '../lib/region'
import { computed, ref, watch } from 'vue'
import CoverImage from '../components/CoverImage.vue'
import UniverseChips from '../components/UniverseChips.vue'
import PlatformSelect from '../components/PlatformSelect.vue'
import { useLiveQuery } from '../composables/useLiveQuery'
import { db } from '../db/database'
import type { Candidate, Cd, Platform } from '../db/types'
import { MEDIA, mediaInfo, mediaOf, type MediaKind } from '../lib/media'
import { platformLabel } from '../lib/platforms'
import { searchItems } from '../services/photoItems'
import SourceCredits from '../components/SourceCredits.vue'
import ShopSheet from '../components/ShopSheet.vue'
import { sourceLabel } from '../lib/sources'
import { money } from '../services/prices'
import { offerUndo } from '../services/undo'
import { currentMedia, settings } from '../services/settings'
import { activeWishes, addWish, ownedForWish, removeWish, updateWish, wishFromDraft, type Wish } from '../services/wishlist'
import { fmtDate, shown, t } from '../i18n'
import { kept } from '../services/screenState'

// « Mes envies » : ce que tu cherches, avec le prix maximum que tu es prêt à payer.
// En mode Brocante, l'appli te prévient quand tu tombes dessus.

const all = useLiveQuery(() => db.cds.toArray(), [] as Cd[])
const wishes = computed(() => activeWishes(settings.wishlist))
const found = computed(() =>
  settings.wishlist
    .filter((w) => w.foundAt)
    .sort((a, b) => (b.foundAt ?? 0) - (a.foundAt ?? 0))
    .slice(0, 10),
)
/** Filtre par univers de « Ma liste », comme À compléter (18/12/2026). */
const filter = kept('filter', ref<MediaKind | 'any'>('any'))
const counts = computed(() => Object.fromEntries(MEDIA.map((m) => [m.id, wishes.value.filter((w) => w.media === m.id).length])))
const foundShown = computed(() => (filter.value === 'any' ? found.value : found.value.filter((w) => w.media === filter.value)))
const groups = computed(() =>
  MEDIA.filter((m) => filter.value === 'any' || m.id === filter.value)
    .map((m) => ({
      media: m,
      wishes: wishes.value.filter((w) => w.media === m.id).sort((a, b) => a.title.localeCompare(b.title, 'fr')),
    }))
    .filter((g) => g.wishes.length),
)

// Deux onglets (revue du 17/12/2026) : la liste de mes envies, et l'ajout d'une nouvelle envie.
const tab = kept('tab', ref<'liste' | 'ajouter'>(activeWishes(settings.wishlist).length ? 'liste' : 'ajouter'))

// --- Ajouter ---
const media = ref<MediaKind>(currentMedia())
const title = ref('')
const who = ref('')
const platform = ref<Platform | undefined>()
const maxPrice = ref('')
const note = ref('')
const busy = ref(false)
const message = ref('')
const toNumber = (v: string) => {
  const n = Number(v.replace(',', '.'))
  return v.trim() && n >= 0 ? n : undefined
}

/** Résultats de la recherche (null = pas encore cherché), comme « Par titre » au Scanner : on choisit avant d'ajouter. */
const results = ref<Candidate[] | null>(null)
const searchError = ref('')
// Changer d'univers, de titre ou d'auteur : les résultats affichés ne correspondent plus.
watch([media, title, who, platform], () => {
  results.value = null
  searchError.value = ''
})

async function search() {
  if (!title.value.trim()) {
    message.value = t('Tape d’abord un titre.')
    return
  }
  busy.value = true
  message.value = ''
  searchError.value = ''
  if (!navigator.onLine) {
    results.value = []
    searchError.value = t('Pas de réseau : recherche impossible.')
    busy.value = false
    return
  }
  try {
    // Les mêmes bases que la recherche par titre de l'univers choisi (livres : BnF, Google Books, Open Library…).
    const seen = {
      title: title.value.trim(),
      creator: who.value.trim() || undefined,
      platform: platform.value,
      confidence: 'haute' as const,
    }
    results.value = (await searchItems(seen, media.value)).filter((c) => mediaOf(c.draft) === media.value).slice(0, 12)
  } catch (e) {
    results.value = []
    searchError.value = e instanceof Error ? t(e.message) : t('Recherche impossible.')
  } finally {
    busy.value = false
  }
}

/** Ajoute le résultat choisi, ou (sans résultat choisi) le titre tel que tapé. */
async function add(c?: Candidate) {
  const extra = { maxPrice: toNumber(maxPrice.value), note: note.value.trim() || undefined }
  const w = c
    ? wishFromDraft({ ...c.draft, ...(media.value === 'jeu' && platform.value ? { platform: platform.value } : {}) }, media.value, extra)
    : { media: media.value, title: title.value.trim(), creator: who.value.trim() || undefined, platform: platform.value, ...extra }
  try {
    const saved = await addWish(w)
    message.value = t('« {title} » ajouté à tes envies.', { title: saved.title })
    title.value = ''
    who.value = ''
    maxPrice.value = ''
    note.value = ''
    results.value = null
  } catch (e) {
    message.value = e instanceof Error ? t(e.message) : t('Ajout impossible.')
  }
}

function setMax(w: Wish, v: string) {
  void updateWish(w.id, { maxPrice: toNumber(v) })
}
function remove(w: Wish) {
  void removeWish(w.id)
  offerUndo(t('« {title} » retiré de tes envies', { title: w.title }), () => updateWish(w.id, { removedAt: undefined }))
}
/** « Chercher chez… » : titre et créateur (et console pour un jeu), comme on le taperait dans une boutique. */
const shopSheet = ref<InstanceType<typeof ShopSheet>>()
function searchShops(w: Wish) {
  const q = [w.title, w.creator, w.platform && platformLabel(w.platform)].filter(Boolean).join(' ')
  shopSheet.value?.open({ query: q, media: w.media })
}
const subtitle = (w: Wish) => [w.creator, w.platform && platformLabel(w.platform)].filter(Boolean).join(' · ')
</script>

<template>
  <main class="page stack">
    <h1><Icon name="star" /> {{ t('Mes envies') }}</h1>

    <div class="segmented tabs" role="tablist" :aria-label="t('Mes envies')">
      <button
        id="tab-liste"
        type="button"
        role="tab"
        :aria-selected="tab === 'liste'"
        aria-controls="panel-liste"
        :class="{ on: tab === 'liste' }"
        @click="tab = 'liste'"
      >
        <Icon name="list" /> {{ t('Ma liste ({n})', { n: wishes.length }) }}
      </button>
      <button
        id="tab-ajouter"
        type="button"
        role="tab"
        :aria-selected="tab === 'ajouter'"
        aria-controls="panel-ajouter"
        :class="{ on: tab === 'ajouter' }"
        @click="tab = 'ajouter'"
      >
        <Icon name="plus" /> {{ t('Ajouter une envie') }}
      </button>
    </div>

    <form
      v-if="tab === 'ajouter'"
      id="panel-ajouter"
      role="tabpanel"
      aria-labelledby="tab-ajouter"
      class="card stack"
      @submit.prevent="search"
    >
      <div class="chips one-line" role="radiogroup" :aria-label="t('Univers')">
        <button v-for="m in MEDIA" :key="m.id" type="button" class="chip" :class="{ active: media === m.id }" @click="media = m.id">
          <Icon :name="m.icon" /> {{ m.label }}
        </button>
      </div>
      <input
        v-model="title"
        :placeholder="media === 'cd' ? t('Titre de l’album') : t('Titre')"
        :aria-label="t('Titre')"
        autocomplete="off"
      />
      <input
        v-if="media !== 'jeu'"
        v-model="who"
        :placeholder="media === 'cd' ? t('Artiste') : media === 'livre' ? t('Auteur') : t('Réalisateur (facultatif)')"
        autocomplete="off"
      />
      <PlatformSelect v-else v-model="platform" :empty-label="t('N’importe quelle console')" />
      <div class="row">
        <label class="field grow">
          {{ t('Prix max ({symbol})', { symbol: currencySymbol(settings.currency) }) }}
          <input v-model="maxPrice" inputmode="decimal" :placeholder="t('facultatif')" autocomplete="off" />
        </label>
        <label class="field grow">
          {{ t('Note') }}
          <input v-model="note" :placeholder="t('ex. édition originale')" autocomplete="off" />
        </label>
      </div>
      <button class="btn btn-primary" type="submit" :disabled="busy">
        <Icon name="search" /> {{ busy ? t('Recherche…') : t('Rechercher') }}
      </button>
      <p v-if="message" class="small notice notice-ok" role="status">{{ message }}</p>

      <!-- Comme « Par titre » au Scanner : la liste des objets trouvés, on touche le bon pour l'ajouter. -->
      <template v-if="results">
        <p v-if="searchError" class="notice notice-warn small">{{ searchError }}</p>
        <p v-else-if="!results.length" class="notice small">
          {{ t('Aucun résultat. Essaie avec moins de mots, ou ajoute le titre tel quel.') }}
        </p>
        <SourceCredits :keys="results.map((c) => c.key)" />
        <ul v-if="results.length" class="cd-list">
          <li v-for="c in results" :key="c.key">
            <button type="button" class="cd-row result" @click="add(c)">
              <CoverImage :urls="c.draft.coverUrls" :label="c.draft.title" />
              <span class="grow">
                <span class="title">{{ c.draft.title }}</span>
                <span class="artist">
                  <template v-if="c.draft.media === 'jeu'"
                    >{{ c.draft.platform ? platformLabel(c.draft.platform) : t('Console ?') }} ·
                  </template>
                  {{ shown(c.draft.artist) }}<template v-if="c.draft.year"> · {{ c.draft.year }}</template>
                  <template v-if="c.draft.label && c.draft.media === 'livre'"> · {{ c.draft.label }}</template>
                </span>
              </span>
              <span class="badge badge-info">{{ sourceLabel(c.key) }}</span>
            </button>
          </li>
        </ul>
        <button type="button" class="btn" @click="add()">
          <Icon name="pencil" /> {{ t('Pas dans la liste : ajouter « {title} » tel quel', { title: title.trim() }) }}
        </button>
      </template>
    </form>

    <div v-else id="panel-liste" role="tabpanel" aria-labelledby="tab-liste" class="stack">
      <div v-if="!wishes.length" class="card stack">
        <p class="muted">{{ t('Aucune envie pour l’instant.') }}</p>
        <button type="button" class="btn btn-primary" @click="tab = 'ajouter'"><Icon name="plus" /> {{ t('Ajouter une envie') }}</button>
      </div>
      <UniverseChips v-if="wishes.length" v-model="filter" :options="MEDIA" :counts="counts" />
      <p v-if="wishes.length && !groups.length" class="notice">{{ t('Aucune envie dans cet univers.') }}</p>
      <section v-for="g in groups" :key="g.media.id" class="stack">
        <h2><Icon :name="g.media.icon" /> {{ g.media.label }} ({{ g.wishes.length }})</h2>
        <!-- Une ligne par envie (design compact, 18/12/2026) : pochette, titre, prix max, retirer. -->
        <article v-for="w in g.wishes" :key="w.id" class="card wish">
          <CoverImage :urls="w.coverUrl ? [w.coverUrl] : []" :label="w.title" :size="40" />
          <div class="info">
            <strong class="line">{{ w.title }}</strong>
            <span v-if="subtitle(w) || w.note" class="small muted line">{{ [subtitle(w), w.note].filter(Boolean).join(' · ') }}</span>
            <span v-if="ownedForWish(w, all).length" class="small badge badge-info">{{
              t('Déjà dans ta collection ? (« {title} »)', { title: ownedForWish(w, all)[0].title })
            }}</span>
          </div>
          <label class="max small">
            <input
              :value="w.maxPrice ?? ''"
              inputmode="decimal"
              :placeholder="t('max')"
              :aria-label="t('Prix max')"
              @change="setMax(w, ($event.target as HTMLInputElement).value)"
            />
            {{ currencySymbol(settings.currency) }}
          </label>
          <button type="button" class="shop" :aria-label="t('Chercher {title} chez…', { title: w.title })" @click="searchShops(w)">
            <Icon name="search" />
          </button>
          <button type="button" class="remove" :aria-label="t('Retirer {title}', { title: w.title })" @click="remove(w)">
            <Icon name="close" />
          </button>
        </article>
      </section>

      <section v-if="foundShown.length" class="stack">
        <h2><Icon name="check" /> {{ t('Trouvées récemment') }}</h2>
        <p v-for="w in foundShown" :key="w.id" class="small">
          <Icon :name="mediaInfo(w.media).icon" /> {{ w.title }} · {{ t('le {date}', { date: fmtDate(w.foundAt!) })
          }}<template v-if="w.maxPrice != null"> ({{ t('max {price}', { price: money(w.maxPrice) }) }})</template>
        </p>
      </section>
    </div>
    <ShopSheet ref="shopSheet" />
  </main>
</template>

<style scoped>
.tabs {
  align-self: flex-start;
  max-width: 100%;
}
.result {
  width: 100%;
  font: inherit;
  text-align: left;
  cursor: pointer;
}
/* Titres longs : coupés par « … » dans la ligne, sans déborder de la carte. */
.result > .grow {
  min-width: 0;
}
.result .title,
.result .artist {
  display: block;
}
.result .badge {
  flex-shrink: 0;
}
.chips {
  gap: 6px;
}
.wish {
  display: flex;
  align-items: center;
  gap: 10px;
  padding: 8px 10px;
}
.info {
  flex: 1;
  min-width: 0;
  display: flex;
  flex-direction: column;
}
/* Titres longs : coupés par « … » pour rester sur une ligne. */
.line {
  overflow: hidden;
  white-space: nowrap;
  text-overflow: ellipsis;
}
.max {
  display: flex;
  align-items: center;
  gap: 4px;
  flex: none;
}
.max input {
  width: 4.2em;
  padding: 6px 8px;
  text-align: right;
}
.shop,
.remove {
  flex: none;
  display: inline-flex;
  align-items: center;
  justify-content: center;
  width: 36px;
  height: 36px;
  border: 0;
  border-radius: 999px;
  background: transparent;
  color: var(--muted);
  font-size: 1.1rem;
  cursor: pointer;
}
.shop {
  background: var(--surface-2);
  color: var(--text);
}
.remove:active {
  background: var(--danger-bg);
  color: var(--danger);
}
</style>
