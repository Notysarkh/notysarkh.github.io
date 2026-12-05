<script setup lang="ts">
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
  MEDIA.map((m) => ({ media: m, wishes: wishes.value.filter((w) => w.media === m.id).sort((a, b) => a.title.localeCompare(b.title, 'fr')) })).filter(
    (g) => g.wishes.length,
  ),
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
    const seen = { title: title.value.trim(), creator: who.value.trim() || undefined, platform: platform.value, confidence: 'haute' as const }
    // On cherche l'objet dans les bases pour retenir son vrai titre, son auteur et son image (si le réseau le permet).
    const r = navigator.onLine ? await resolveSeenItem(seen, media.value).catch(() => null) : null
    const w = r?.chosen
      ? wishFromDraft({ ...r.chosen.draft, ...(media.value === 'jeu' ? { platform: platform.value } : {}) }, media.value, extra)
      : { media: media.value, title: seen.title, creator: seen.creator, platform: seen.platform, ...extra }
    const saved = await addWish(w)
    message.value = `⭐ « ${saved.title} » ajouté à tes envies.`
    title.value = ''
    who.value = ''
    maxPrice.value = ''
    note.value = ''
  } catch (e) {
    message.value = e instanceof Error ? e.message : 'Ajout impossible.'
  } finally {
    busy.value = false
  }
}

function setMax(w: Wish, v: string) {
  void updateWish(w.id, { maxPrice: toNumber(v) })
}
function remove(w: Wish) {
  if (window.confirm(`Retirer « ${w.title} » de tes envies ?`)) void removeWish(w.id)
}
const subtitle = (w: Wish) => [w.creator, w.platform && platformLabel(w.platform)].filter(Boolean).join(' · ')
</script>

<template>
  <main class="page stack">
    <div class="row">
      <RouterLink to="/" class="small grow">← Accueil</RouterLink>
      <RouterLink to="/manques" class="small">🧩 Mes manques</RouterLink>
      <RouterLink to="/brocante" class="small">🛍️ Mode Brocante</RouterLink>
    </div>
    <h1>⭐ Mes envies</h1>
    <p class="small muted">
      Ce que tu cherches, avec le prix maximum que tu es prêt à payer. En mode Brocante, l'appli te prévient quand tu
      tombes dessus ; une envie achetée quitte la liste toute seule.
    </p>

    <form class="card stack" @submit.prevent="add">
      <h2>Ajouter une envie</h2>
      <div class="row chips" role="radiogroup" aria-label="Univers">
        <button v-for="m in MEDIA" :key="m.id" type="button" class="chip" :class="{ active: media === m.id }" @click="media = m.id">{{ m.icon }} {{ m.label }}</button>
      </div>
      <input v-model="title" :placeholder="media === 'cd' ? 'Titre de l\'album' : 'Titre'" aria-label="Titre" autocomplete="off" />
      <input v-if="media !== 'jeu'" v-model="who" :placeholder="media === 'cd' ? 'Artiste' : media === 'livre' ? 'Auteur' : 'Réalisateur (facultatif)'" autocomplete="off" />
      <PlatformSelect v-else v-model="platform" empty-label="N'importe quelle console" />
      <div class="row">
        <label class="field grow">
          Prix max (€)
          <input v-model="maxPrice" inputmode="decimal" placeholder="facultatif" autocomplete="off" />
        </label>
        <label class="field grow">
          Note
          <input v-model="note" placeholder="ex. édition originale" autocomplete="off" />
        </label>
      </div>
      <button class="btn btn-primary" type="submit" :disabled="busy || !title.trim()">{{ busy ? 'Recherche…' : '⭐ Ajouter' }}</button>
      <p v-if="message" class="small notice">{{ message }}</p>
    </form>

    <p v-if="!wishes.length" class="muted">Aucune envie pour l'instant.</p>
    <section v-for="g in groups" :key="g.media.id" class="stack">
      <h2>{{ g.media.icon }} {{ g.media.label }} ({{ g.wishes.length }})</h2>
      <article v-for="w in g.wishes" :key="w.id" class="card row wish">
        <CoverImage :urls="w.coverUrl ? [w.coverUrl] : []" :label="w.title" :size="48" />
        <div class="grow stack-tight info">
          <strong>{{ w.title }}</strong>
          <span v-if="subtitle(w)" class="small muted">{{ subtitle(w) }}</span>
          <span v-if="w.note" class="small">{{ w.note }}</span>
          <span v-if="ownedForWish(w, all).length" class="small badge badge-info">Déjà dans ta collection ? (« {{ ownedForWish(w, all)[0].title }} »)</span>
          <label class="row small max">
            Prix max
            <input :value="w.maxPrice ?? ''" inputmode="decimal" placeholder="—" aria-label="Prix max" @change="setMax(w, ($event.target as HTMLInputElement).value)" />
            €
          </label>
        </div>
        <button class="btn btn-small btn-danger" :aria-label="`Retirer ${w.title}`" @click="remove(w)">✕</button>
      </article>
    </section>

    <section v-if="found.length" class="stack">
      <h2>✅ Trouvées récemment</h2>
      <p v-for="w in found" :key="w.id" class="small">
        {{ mediaInfo(w.media).icon }} {{ w.title }} · le {{ new Date(w.foundAt!).toLocaleDateString('fr-FR') }}<template v-if="w.maxPrice != null"> (max {{ money(w.maxPrice) }})</template>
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
