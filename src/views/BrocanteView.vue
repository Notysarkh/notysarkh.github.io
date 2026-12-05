<script setup lang="ts">
import { computed, ref } from 'vue'
import BarcodeScanner from '../components/BarcodeScanner.vue'
import CoverImage from '../components/CoverImage.vue'
import PhotoCapture from '../components/PhotoCapture.vue'
import PlatformSelect from '../components/PlatformSelect.vue'
import type { CdDraft, Platform } from '../db/types'
import { canonicalBarcode, isValidGtin } from '../lib/barcode'
import { signal, unlockAudio } from '../lib/feedback'
import { MEDIA, itemLabel, type MediaKind } from '../lib/media'
import { platformLabel } from '../lib/platforms'
import { checkBarcode, checkFound, ownedAs, saleLinks, universeLabel, verdictOf, type BrocanteItem } from '../services/brocante'
import { brocante, putItem } from '../services/brocanteStore'
import { resolveSeenItem } from '../services/photoItems'
import { estimatedValue, money } from '../services/prices'
import { currentMedia } from '../services/settings'
import { hasAnthropicKey, readItemsFromPhoto } from '../services/vision'

// Mode Brocante : scanne (ou photographie, ou cherche par titre) des objets des 4 univers, pour savoir tout de suite
// si tu les as déjà, et à combien ils se vendent. Rien n'est ajouté à ta collection.

const items = computed(() => brocante.items)

// --- Scan ---
const typed = ref('')
async function onCode(raw: string) {
  unlockAudio()
  const id = brocante.nextId++
  const done = await checkBarcode(raw, id, putItem)
  // Bip d'alerte si tu l'as déjà (exactement), bip normal sinon.
  signal(done.exact.length ? 'warn' : 'ok')
}
function submitTyped() {
  const code = canonicalBarcode(typed.value)
  if (!isValidGtin(code)) return
  typed.value = ''
  void onCode(code)
}

// --- Par titre ou par photo : il faut dire l'univers ---
const mode = ref<'' | 'titre' | 'photo'>('')
const media = ref<MediaKind>(currentMedia())
const title = ref('')
const who = ref('')
const platform = ref<Platform | undefined>()
const busy = ref(false)
const message = ref('')

/** Fiche minimale quand la recherche ne trouve rien : ce que tu as tapé ou ce qui a été lu. */
const typedDraft = (t: string, creator: string | undefined, m: MediaKind, p?: Platform): CdDraft => ({
  media: m === 'cd' ? undefined : m,
  title: t,
  artist: creator ?? '',
  artistSort: creator ?? '',
  platform: p,
  genres: [],
  styles: [],
  format: 'autre',
  discCount: 1,
  thicknessMm: 10,
  coverUrls: [],
  isCompilation: false,
  status: 'a_verifier',
  confidence: 0,
  confidenceReasons: [],
  source: 'manuel',
})

async function searchTitle() {
  if (!title.value.trim()) return
  busy.value = true
  message.value = ''
  try {
    const seen = { title: title.value.trim(), creator: who.value.trim() || undefined, platform: platform.value, confidence: 'haute' as const }
    const r = await resolveSeenItem(seen, media.value)
    const draft = r.chosen?.draft ?? typedDraft(seen.title, seen.creator, media.value, seen.platform)
    putItem(await checkFound(draft, media.value, brocante.nextId++))
    if (!r.chosen) message.value = 'Pas trouvé dans les bases : vérification faite sur le titre tapé.'
    title.value = ''
    who.value = ''
  } catch (e) {
    message.value = e instanceof Error ? e.message : 'Recherche impossible.'
  } finally {
    busy.value = false
  }
}

async function onPhoto(dataUrl: string) {
  busy.value = true
  message.value = 'Lecture de la photo…'
  try {
    const seen = await readItemsFromPhoto(dataUrl, media.value, media.value === 'jeu' ? platform.value : undefined)
    message.value = seen.length ? `${seen.length} objet${seen.length > 1 ? 's' : ''} lu${seen.length > 1 ? 's' : ''} : recherche…` : 'Rien de reconnu sur la photo.'
    for (const s of seen) {
      const r = await resolveSeenItem(s, media.value)
      const draft = r.chosen?.draft ?? typedDraft(s.title, s.creator, media.value, s.platform)
      putItem(await checkFound(draft, media.value, brocante.nextId++))
    }
    if (seen.length) message.value = ''
  } catch (e) {
    message.value = e instanceof Error ? e.message : 'Lecture impossible.'
  } finally {
    busy.value = false
  }
}

// --- Affichage ---
const VERDICT = {
  exact: { cls: 'exact', text: '✅ Tu l\'as déjà' },
  oeuvre: { cls: 'oeuvre', text: '🟡 Tu as déjà cette œuvre' },
  nouveau: { cls: 'nouveau', text: '🆕 Tu ne l\'as pas' },
  inconnu: { cls: 'inconnu', text: '❓ Pas trouvé' },
} as const

function titleLine(item: BrocanteItem): string {
  const d = item.draft
  if (!d) return item.code ? `Code ${item.code}` : 'Objet inconnu'
  return itemLabel({ media: item.media, artist: d.artist || '?', title: d.title, isCompilation: d.isCompilation })
}
/** Ta propre valeur pour cet objet (ou la même œuvre), si tu en as une. */
function myValue(item: BrocanteItem): string | undefined {
  const e = [...item.exact, ...item.sameWork].map((c) => estimatedValue(c)).find(Boolean)
  return e ? money(e.value, e.currency) : undefined
}
function clearAll() {
  if (window.confirm('Effacer la liste de la brocante ? (Rien n\'est retiré de ta collection.)')) brocante.items.splice(0)
}
</script>

<template>
  <main class="page stack">
    <RouterLink to="/" class="small">← Accueil</RouterLink>
    <h1>🛍️ Mode Brocante</h1>
    <p class="small muted">
      Scanne un objet de n'importe quel univers : l'appli te dit tout de suite si tu l'as déjà (même sans réseau), puis
      à combien il se vend. Rien n'est ajouté à ta collection.
    </p>

    <BarcodeScanner :paused="false" @detected="onCode" />
    <form class="row" @submit.prevent="submitTyped">
      <input v-model="typed" class="grow" inputmode="numeric" autocomplete="off" placeholder="…ou tape le code-barres" aria-label="Code-barres" />
      <button class="btn" type="submit" :disabled="!typed.trim()">Vérifier</button>
    </form>

    <section class="card stack">
      <div class="row">
        <button class="btn grow" :class="{ 'btn-primary': mode === 'titre' }" @click="mode = mode === 'titre' ? '' : 'titre'">🔎 Par titre</button>
        <button v-if="hasAnthropicKey()" class="btn grow" :class="{ 'btn-primary': mode === 'photo' }" @click="mode = mode === 'photo' ? '' : 'photo'">
          📸 Par photo
        </button>
      </div>
      <template v-if="mode">
        <p class="small muted">Sans code-barres (vinyle ancien, jeu en loose, vieux livre…) : choisis l'univers.</p>
        <div class="row chips" role="radiogroup" aria-label="Univers">
          <button v-for="m in MEDIA" :key="m.id" type="button" class="chip" :class="{ active: media === m.id }" role="radio" :aria-checked="media === m.id" @click="media = m.id">
            {{ m.icon }} {{ m.label }}
          </button>
        </div>
        <form v-if="mode === 'titre'" class="stack" @submit.prevent="searchTitle">
          <input v-model="title" type="search" :placeholder="media === 'cd' ? 'Titre de l\'album' : 'Titre'" aria-label="Titre" autocomplete="off" />
          <input v-if="media === 'cd' || media === 'livre'" v-model="who" :placeholder="media === 'cd' ? 'Artiste' : 'Auteur (facultatif)'" autocomplete="off" />
          <PlatformSelect v-if="media === 'jeu'" v-model="platform" empty-label="Toutes les consoles" />
          <button class="btn btn-primary" type="submit" :disabled="busy || !title.trim()">{{ busy ? 'Recherche…' : 'Vérifier' }}</button>
        </form>
        <template v-else>
          <PlatformSelect v-if="media === 'jeu'" v-model="platform" empty-label="Console : à deviner" />
          <PhotoCapture :has-photo="false" hd label="Photographier (pochette, jaquette ou rangée)" @photo="onPhoto" />
        </template>
        <p v-if="message" class="notice small">{{ message }}</p>
      </template>
    </section>

    <section v-if="items.length" class="stack">
      <div class="row">
        <h2 class="grow">Vérifiés ({{ items.length }})</h2>
        <button class="btn btn-small" @click="clearAll">Effacer la liste</button>
      </div>
      <article v-for="item in items" :key="item.id" class="card stack result" :class="VERDICT[verdictOf(item)].cls">
        <div class="row head">
          <CoverImage :urls="item.draft?.coverUrls ?? []" :photo="item.exact[0]?.coverPhoto" :label="item.draft?.title ?? '?'" :size="56" />
          <div class="grow stack-tight">
            <strong>{{ titleLine(item) }}</strong>
            <span class="small muted">
              {{ universeLabel(item.media) }}<template v-if="item.draft?.platform"> · {{ platformLabel(item.draft.platform) }}</template><template v-if="item.draft?.year"> · {{ item.draft.year }}</template><template v-if="item.code"> · {{ item.code }}</template>
            </span>
          </div>
        </div>

        <p v-if="item.state === 'recherche' && !item.exact.length" class="verdict small">Recherche…</p>
        <template v-else>
          <p class="verdict">{{ VERDICT[verdictOf(item)].text }}</p>
          <ul v-if="item.exact.length || item.sameWork.length" class="plain small owned">
            <li v-for="c in item.exact" :key="c.id">
              <RouterLink :to="{ name: 'cd', params: { id: c.id } }">Exactement celui-ci</RouterLink> {{ ownedAs(c) }}<template v-if="c.shelvedAt"> · rangé</template>
            </li>
            <li v-for="c in item.sameWork" :key="c.id">
              <RouterLink :to="{ name: 'cd', params: { id: c.id } }">{{ c.title }}</RouterLink> {{ ownedAs(c) }}
            </li>
          </ul>
        </template>
        <p v-if="item.state === 'hors-ligne'" class="small notice">
          Hors connexion : seule ta collection a été vérifiée. Identification et prix au retour du réseau (scanne-le à nouveau).
        </p>
        <p v-if="item.state === 'erreur'" class="small notice notice-danger">{{ item.error }}</p>
        <p v-if="item.ambiguous" class="small muted">Plusieurs éditions possibles pour ce code : la première est affichée.</p>

        <p v-if="item.price" class="small price">
          💶 Discogs :
          <template v-if="item.price.suggested != null">
            <strong>{{ money(item.price.suggested, item.price.currency) }}</strong> conseillé (état VG+) ·
          </template>
          <template v-if="item.price.lowest != null">le moins cher {{ money(item.price.lowest) }} · </template>
          {{ item.price.forSale ?? 0 }} en vente
        </p>
        <p v-if="myValue(item)" class="small">Ta valeur pour ton exemplaire : <strong>{{ myValue(item) }}</strong></p>

        <div v-if="saleLinks(item).length" class="links">
          <a v-for="(l, i) in saleLinks(item)" :key="`${i}-${l.label}`" :href="l.url" target="_blank" rel="noopener" class="btn btn-small">{{ l.label }} ↗</a>
        </div>
      </article>
    </section>
  </main>
</template>

<style scoped>
.chips {
  gap: 6px;
}
.result {
  border-left: 8px solid var(--border);
}
.result.exact {
  border-left-color: var(--ok, #2e7d32);
}
.result.oeuvre {
  border-left-color: var(--warn, #c77700);
}
.result.nouveau {
  border-left-color: var(--primary);
}
.head {
  flex-wrap: nowrap;
  align-items: flex-start;
}
.verdict {
  margin: 0;
  font-size: 1.25rem;
  font-weight: 700;
}
.owned {
  margin: 0;
  display: flex;
  flex-direction: column;
  gap: 2px;
}
.price {
  margin: 0;
}
.links {
  display: flex;
  flex-wrap: wrap;
  gap: 6px;
}
</style>
