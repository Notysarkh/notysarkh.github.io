<script setup lang="ts">
import Icon from '../components/Icon.vue'
import { currencySymbol } from '../lib/region'
import { computed, ref, watch } from 'vue'
import CoverImage from '../components/CoverImage.vue'
import PlatformSelect from '../components/PlatformSelect.vue'
import { useLiveQuery } from '../composables/useLiveQuery'
import { db } from '../db/database'
import type { Candidate, Cd, Platform } from '../db/types'
import { MEDIA, mediaInfo, mediaOf, type MediaKind } from '../lib/media'
import { platformLabel } from '../lib/platforms'
import { searchItems } from '../services/photoItems'
import SourceCredits from '../components/SourceCredits.vue'
import { sourceLabel } from '../lib/sources'
import { money } from '../services/prices'
import { currentMedia, saveSetting, settings } from '../services/settings'
import { activeWishes, addWish, ownedForWish, removeWish, updateWish, wishFromDraft, type Wish } from '../services/wishlist'
import { fmtDate, plural, shown, t } from '../i18n'
import { shareLists, shareText } from '../services/shareLists'
import { buildShare, sendShare, shareFile, shareLink, shareMessage as giftMessage } from '../services/sharedCollection'
import { newId } from '../db/database'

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
const groups = computed(() =>
  MEDIA.map((m) => ({
    media: m,
    wishes: wishes.value.filter((w) => w.media === m.id).sort((a, b) => a.title.localeCompare(b.title, 'fr')),
  })).filter((g) => g.wishes.length),
)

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
  if (!title.value.trim()) return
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
  if (window.confirm(t('Retirer « {title} » de tes envies ?', { title: w.title }))) void removeWish(w.id)
}
// --- Partager mes listes (envies + objets à échanger / à vendre) ---
const lists = computed(() => shareLists(all.value, settings.wishlist))
const tradeCount = computed(() => lists.value.trade.reduce((n, g) => n + g.lines.length, 0))
const shareMessage = ref('')
async function share() {
  const text = shareText(lists.value)
  shareMessage.value = ''
  if (navigator.share) {
    try {
      await navigator.share({ title: t('Mes listes Mediamwa'), text })
      return
    } catch (e) {
      if (e instanceof DOMException && e.name === 'AbortError') return
    }
  }
  try {
    await navigator.clipboard.writeText(text)
    shareMessage.value = t('Listes copiées : colle-les dans un message.')
  } catch {
    window.prompt(t('Copie ce texte :'), text)
  }
}

// --- Partager ma collection (cadeaux) : toute la collection + les envies, en fichier, pour les proches ---
const giftName = ref(settings.shareName)
const giftBusy = ref(false)
const giftStatus = ref('')
async function shareCollection() {
  giftBusy.value = true
  giftStatus.value = ''
  try {
    const name = giftName.value.trim()
    if (name !== settings.shareName) await saveSetting('shareName', name)
    if (!settings.shareId) await saveSetting('shareId', newId())
    const file = shareFile(buildShare(all.value, settings.wishlist, name, settings.shareId))
    const how = await sendShare(file, giftMessage(shareLink()))
    if (how === 'telecharge') {
      giftStatus.value = t('Fichier « {name} » téléchargé. Envoie-le avec ce lien : {link}', { name: file.name, link: shareLink() })
    } else if (how === 'partage') {
      giftStatus.value = t('Collection envoyée.')
    }
  } finally {
    giftBusy.value = false
  }
}

const subtitle = (w: Wish) => [w.creator, w.platform && platformLabel(w.platform)].filter(Boolean).join(' · ')
</script>

<template>
  <main class="page stack">
    <h1><Icon name="star" /> {{ t('Mes envies') }}</h1>
    <p class="small muted">
      {{
        t(
          'Ce que tu cherches, avec ton prix maximum. En Brocante, l’appli te prévient quand tu tombes dessus ; une envie achetée quitte la liste.',
        )
      }}
    </p>

    <form class="card stack" @submit.prevent="search">
      <h2>{{ t('Ajouter une envie') }}</h2>
      <div class="row chips" role="radiogroup" :aria-label="t('Univers')">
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
      <button class="btn btn-primary" type="submit" :disabled="busy || !title.trim()">
        <Icon name="search" /> {{ busy ? t('Recherche…') : t('Rechercher') }}
      </button>
      <p v-if="message" class="small notice notice-ok" role="status">{{ message }}</p>

      <!-- Comme « Par titre » au Scanner : la liste des objets trouvés, on touche le bon pour l'ajouter. -->
      <template v-if="results">
        <p v-if="searchError" class="notice notice-warn small">{{ searchError }}</p>
        <p v-else-if="!results.length" class="notice small">
          {{ t('Aucun résultat. Essaie avec moins de mots, ou ajoute le titre tel quel.') }}
        </p>
        <p v-else class="small muted">{{ t('Touche le bon pour l’ajouter à tes envies :') }}</p>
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

    <section class="card stack">
      <h2><Icon name="upload" /> {{ t('Partager mes listes') }}</h2>
      <p class="small muted">
        {{ t('Pour tes amis : tes envies et tes objets « À échanger / à vendre ».') }}
      </p>
      <p class="small">
        {{ plural(wishes.length, '{n} envie', '{n} envies') }} · {{ plural(tradeCount, '{n} objet à échanger', '{n} objets à échanger') }}
      </p>
      <div class="row">
        <button class="btn grow" :disabled="!wishes.length && !tradeCount" @click="share">
          <Icon name="upload" /> {{ t('Envoyer en texte') }}
        </button>
        <RouterLink class="btn grow" to="/imprimer/listes"><Icon name="printer" /> {{ t('Imprimer / PDF') }}</RouterLink>
      </div>
      <p v-if="shareMessage" class="small notice notice-ok" role="status">{{ shareMessage }}</p>
    </section>

    <section class="card stack">
      <h2><Icon name="gift" /> {{ t('Partager ma collection') }}</h2>
      <p class="small muted">
        {{
          t(
            'Pour tes proches, avant un cadeau : la liste de tout ce que tu as déjà, et tes envies en idées cadeaux. Ils cherchent un titre ou scannent en magasin, sans appli ni compte.',
          )
        }}
      </p>
      <p class="small">{{ plural(all.length, '{n} objet', '{n} objets') }} · {{ plural(wishes.length, '{n} envie', '{n} envies') }}</p>
      <label class="stack-tight">
        <span class="small">{{ t('Ton prénom (affiché chez eux)') }}</span>
        <input v-model="giftName" type="text" autocomplete="given-name" maxlength="40" />
      </label>
      <p class="small muted">
        {{ t('Le fichier ne contient ni prix, ni emplacements, ni notes. C’est une photo du moment : renvoie-le après de gros ajouts.') }}
      </p>
      <div class="row">
        <button class="btn btn-primary grow" :disabled="giftBusy || !all.length" @click="shareCollection">
          <Icon name="upload" /> {{ t('Envoyer ma collection') }}
        </button>
        <RouterLink class="btn grow" to="/partage"><Icon name="gift" /> {{ t('Collections reçues') }}</RouterLink>
      </div>
      <p v-if="giftStatus" class="small notice notice-ok" role="status">{{ giftStatus }}</p>
    </section>

    <p v-if="!wishes.length" class="muted">{{ t('Aucune envie pour l’instant.') }}</p>
    <section v-for="g in groups" :key="g.media.id" class="stack">
      <h2><Icon :name="g.media.icon" /> {{ g.media.label }} ({{ g.wishes.length }})</h2>
      <article v-for="w in g.wishes" :key="w.id" class="card row wish">
        <CoverImage :urls="w.coverUrl ? [w.coverUrl] : []" :label="w.title" :size="48" />
        <div class="grow stack-tight info">
          <strong>{{ w.title }}</strong>
          <span v-if="subtitle(w)" class="small muted">{{ subtitle(w) }}</span>
          <span v-if="w.note" class="small">{{ w.note }}</span>
          <span v-if="ownedForWish(w, all).length" class="small badge badge-info">{{
            t('Déjà dans ta collection ? (« {title} »)', { title: ownedForWish(w, all)[0].title })
          }}</span>
          <label class="row small max">
            {{ t('Prix max') }}
            <input
              :value="w.maxPrice ?? ''"
              inputmode="decimal"
              placeholder="—"
              :aria-label="t('Prix max')"
              @change="setMax(w, ($event.target as HTMLInputElement).value)"
            />
            {{ currencySymbol(settings.currency) }}
          </label>
        </div>
        <button class="btn btn-small btn-danger" :aria-label="t('Retirer {title}', { title: w.title })" @click="remove(w)">✕</button>
      </article>
    </section>

    <section v-if="found.length" class="stack">
      <h2><Icon name="check" /> {{ t('Trouvées récemment') }}</h2>
      <p v-for="w in found" :key="w.id" class="small">
        <Icon :name="mediaInfo(w.media).icon" /> {{ w.title }} · {{ t('le {date}', { date: fmtDate(w.foundAt!) })
        }}<template v-if="w.maxPrice != null"> ({{ t('max {price}', { price: money(w.maxPrice) }) }})</template>
      </p>
    </section>
  </main>
</template>

<style scoped>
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
  flex-wrap: nowrap;
  align-items: flex-start;
}
.info {
  min-width: 0;
}
.max input {
  width: 5em;
  min-height: 32px;
  padding: 2px 6px;
}
</style>
