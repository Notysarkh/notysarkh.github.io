<script setup lang="ts">
import Icon from '../components/Icon.vue'
import { currencySymbol } from '../lib/region'
import { computed, ref } from 'vue'
import CoverImage from '../components/CoverImage.vue'
import PlatformSelect from '../components/PlatformSelect.vue'
import { useLiveQuery } from '../composables/useLiveQuery'
import { db } from '../db/database'
import type { Cd, Platform } from '../db/types'
import { MEDIA, mediaInfo, type MediaKind } from '../lib/media'
import { platformLabel } from '../lib/platforms'
import { resolveSeenItem } from '../services/photoItems'
import { money } from '../services/prices'
import { currentMedia, settings } from '../services/settings'
import { activeWishes, addWish, ownedForWish, removeWish, updateWish, wishFromDraft, type Wish } from '../services/wishlist'
import { fmtDate, plural, t } from '../i18n'
import { shareLists, shareText } from '../services/shareLists'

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

async function add() {
  if (!title.value.trim()) return
  busy.value = true
  message.value = ''
  try {
    const extra = { maxPrice: toNumber(maxPrice.value), note: note.value.trim() || undefined }
    const seen = {
      title: title.value.trim(),
      creator: who.value.trim() || undefined,
      platform: platform.value,
      confidence: 'haute' as const,
    }
    // On cherche l'objet dans les bases pour retenir son vrai titre, son auteur et son image (si le réseau le permet).
    const r = navigator.onLine ? await resolveSeenItem(seen, media.value).catch(() => null) : null
    const w = r?.chosen
      ? wishFromDraft({ ...r.chosen.draft, ...(media.value === 'jeu' ? { platform: platform.value } : {}) }, media.value, extra)
      : { media: media.value, title: seen.title, creator: seen.creator, platform: seen.platform, ...extra }
    const saved = await addWish(w)
    message.value = t('« {title} » ajouté à tes envies.', { title: saved.title })
    title.value = ''
    who.value = ''
    maxPrice.value = ''
    note.value = ''
  } catch (e) {
    message.value = e instanceof Error ? t(e.message) : t('Ajout impossible.')
  } finally {
    busy.value = false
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

const subtitle = (w: Wish) => [w.creator, w.platform && platformLabel(w.platform)].filter(Boolean).join(' · ')
</script>

<template>
  <main class="page stack">
    <h1><Icon name="star" /> {{ t('Mes envies') }}</h1>
    <p class="small muted">
      {{
        t(
          'Ce que tu cherches, avec le prix maximum que tu es prêt à payer. En mode Brocante, l’appli te prévient quand tu tombes dessus ; une envie achetée quitte la liste toute seule.',
        )
      }}
    </p>

    <form class="card stack" @submit.prevent="add">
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
        <Icon name="star" /> {{ busy ? t('Recherche…') : t('Ajouter') }}
      </button>
      <p v-if="message" class="small notice">{{ message }}</p>
    </form>

    <section class="card stack">
      <h2><Icon name="upload" /> {{ t('Partager mes listes') }}</h2>
      <p class="small muted">
        {{ t('Pour tes amis : ce que tu cherches (tes envies) et ce dont tu veux te séparer (fiches cochées « À échanger / à vendre »).') }}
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
