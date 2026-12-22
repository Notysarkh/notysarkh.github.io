<script setup lang="ts">
import { beginLongWork, LONG_ENOUGH } from '../services/longWork'
import Icon from '../components/Icon.vue'
import { currencySymbol } from '../lib/region'
import { computed, reactive, ref } from 'vue'
import BarcodeScanner from '../components/BarcodeScanner.vue'
import CoverImage from '../components/CoverImage.vue'
import PhotoCapture from '../components/PhotoCapture.vue'
import PlatformSelect from '../components/PlatformSelect.vue'
import type { CdDraft, GameCondition, Platform } from '../db/types'
import { CONDITION_RANK, CONDITION_SHORT } from '../lib/gameInfo'
import { canonicalBarcode, isValidGtin } from '../lib/barcode'
import { signal, unlockAudio } from '../lib/feedback'
import { MEDIA, itemLabel, mediaInfo, type MediaKind } from '../lib/media'
import { platformLabel } from '../lib/platforms'
import {
  buyItem,
  checkBarcode,
  checkFound,
  lotSummary,
  marketValue,
  ownedAs,
  purchaseSummary,
  saleLinks,
  searchText,
  splitLotPrice,
  universeLabel,
  verdictOf,
  versusMine,
  type BrocanteItem,
} from '../services/brocante'
import { brocante, putItem } from '../services/brocanteStore'
import { resolveSeenItem } from '../services/photoItems'
import { conditionShort, estimatedValue, money } from '../services/prices'
import { currentMedia, settings } from '../services/settings'
import { readPhoto, readerReady } from '../services/photoReader'
import { demoStepLabel } from '../services/demo'
import ReaderSwitch from '../components/ReaderSwitch.vue'
import ShopSheet from '../components/ShopSheet.vue'
import { addWish, wishFromDraft } from '../services/wishlist'
import { unitsOf } from '../services/gaps'
import { seasonsText } from '../lib/seasons'
import { plural, t } from '../i18n'
import { onMounted } from 'vue'

// Mode Brocante : scanne (ou photographie, ou cherche par titre) des objets des 4 univers, pour savoir tout de suite
// si tu les as déjà, et à combien ils se vendent. Rien n'est ajouté à ta collection.

const items = computed(() => brocante.items)

// --- Scan ---
const typed = ref('')
/** Code tapé à la main dont la clé de contrôle est fausse (comme au Scanner, on le dit au lieu de l'ignorer). */
const codeError = ref('')
async function onCode(raw: string) {
  unlockAudio()
  const id = brocante.nextId++
  const done = await checkBarcode(raw, id, putItem)
  // Bip d'alerte si tu l'as déjà (exactement), bip normal sinon.
  signal(done.exact.length ? 'warn' : 'ok')
}
function submitTyped() {
  if (!typed.value.trim()) {
    codeError.value = t('Tape d’abord le code-barres (sous les barres).')
    return
  }
  const code = canonicalBarcode(typed.value)
  if (!isValidGtin(code)) {
    codeError.value = t('Le code {code} semble faux (clé de contrôle incorrecte). Vérifie-le.', { code: typed.value.trim() })
    return
  }
  codeError.value = ''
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
  if (!title.value.trim()) {
    message.value = t('Tape d’abord un titre.')
    return
  }
  busy.value = true
  message.value = ''
  try {
    const seen = {
      title: title.value.trim(),
      creator: who.value.trim() || undefined,
      platform: platform.value,
      confidence: 'haute' as const,
    }
    const r = await resolveSeenItem(seen, media.value)
    const draft = r.chosen?.draft ?? typedDraft(seen.title, seen.creator, media.value, seen.platform)
    putItem(await checkFound(draft, media.value, brocante.nextId++))
    if (!r.chosen) message.value = t('Pas trouvé dans les bases : vérification faite sur le titre tapé.')
    title.value = ''
    who.value = ''
  } catch (e) {
    message.value = e instanceof Error ? t(e.message) : t('Recherche impossible.')
  } finally {
    busy.value = false
  }
}

async function onPhoto(dataUrl: string) {
  busy.value = true
  message.value = t('Lecture de la photo…')
  let end: (() => void) | undefined
  try {
    const seen = await readPhoto(dataUrl, media.value, media.value === 'jeu' ? platform.value : undefined)
    message.value = seen.length
      ? plural(seen.length, '{n} objet lu : recherche…', '{n} objets lus : recherche…')
      : t('Rien de reconnu sur la photo.')
    const progress = reactive({ done: 0, total: seen.length })
    if (seen.length >= LONG_ENOUGH)
      end = beginLongWork({
        line: () => ({ ...progress, text: t('Objets de la photo : {done} / {total}', progress) }),
      })
    for (const s of seen) {
      const r = await resolveSeenItem(s, media.value)
      const draft = r.chosen?.draft ?? typedDraft(s.title, s.creator, media.value, s.platform)
      putItem(await checkFound(draft, media.value, brocante.nextId++))
      progress.done++
    }
    if (seen.length) message.value = ''
  } catch (e) {
    message.value = e instanceof Error ? t(e.message) : t('Lecture impossible.')
  } finally {
    end?.()
    busy.value = false
  }
}

// --- Affichage ---
// Textes en français, traduits à l'affichage.
const VERDICT = {
  exact: { cls: 'exact', icon: 'check', text: "Tu l'as déjà" },
  oeuvre: { cls: 'oeuvre', icon: 'layers', text: 'Tu as déjà cette œuvre' },
  nouveau: { cls: 'nouveau', icon: 'new', text: "Tu ne l'as pas" },
  // Code-barres absent de tes fiches, et pas (encore) reconnu en ligne : la réponse à « je l'ai ? » est déjà connue.
  inconnu: { cls: 'nouveau', icon: 'new', text: 'Pas dans ta collection' },
} as const
// Lieu d'achat proposé par défaut : « Brocante », dans la langue choisie.
onMounted(() => {
  if (brocante.place === 'Brocante') brocante.place = t('Brocante')
})

function titleLine(item: BrocanteItem): string {
  const d = item.draft
  if (!d) return item.code ? t('Code {code}', { code: item.code }) : t('Objet inconnu')
  return itemLabel({ media: item.media, artist: d.artist || '?', title: d.title, isCompilation: d.isCompilation })
}
/** Ta propre valeur pour cet objet (ou la même œuvre), si tu en as une. */
function myValue(item: BrocanteItem): string | undefined {
  const e = [...item.exact, ...item.sameWork].map((c) => estimatedValue(c)).find(Boolean)
  return e ? money(e.value, e.currency) : undefined
}
// --- Jeux : état de l'exemplaire vu (comparé au tien) ---
const CONDITIONS = (Object.keys(CONDITION_RANK) as GameCondition[]).sort((a, b) => CONDITION_RANK[b] - CONDITION_RANK[a])
function setCondition(item: BrocanteItem, c: GameCondition) {
  putItem({ ...item, condition: item.condition === c ? undefined : c })
}
const VERSUS = {
  mieux: 'Mieux que le tien ({mine})',
  pareil: 'Même état que le tien ({mine})',
  moins: 'Moins bien que le tien ({mine})',
} as const

// --- « Je l'achète » ---
/** Objet dont le formulaire d'achat est ouvert. */
const buying = ref<number | null>(null)
const paid = ref('')
const buyMedia = ref<MediaKind>(currentMedia())
const buyError = ref('')
const saving = ref(false)
function openBuy(item: BrocanteItem) {
  buying.value = item.id
  paid.value = ''
  buyError.value = ''
  buyMedia.value = item.media ?? currentMedia()
}
async function confirmBuy(item: BrocanteItem) {
  const price = paid.value.trim() ? Number(paid.value.replace(',', '.')) : undefined
  if (price != null && !(price >= 0)) {
    buyError.value = t('Prix incompréhensible : tape un nombre (ex. 2 ou 2,50).')
    return
  }
  saving.value = true
  try {
    const id = await buyItem(item, { price, place: brocante.place, media: buyMedia.value, condition: item.condition })
    putItem({ ...item, media: item.media ?? buyMedia.value, bought: { id, price } })
    buying.value = null
  } catch (e) {
    buyError.value = e instanceof Error ? t(e.message) : t('Ajout impossible.')
  } finally {
    saving.value = false
  }
}
const summary = computed(() => purchaseSummary(brocante.items))

// --- Lot : plusieurs objets pour un seul prix ---
const lotOpen = ref(false)
const lotPrice = ref('')
/** Objets du lot : cochés d'office à l'ouverture, ceux vérifiés depuis ton dernier achat. */
const lotIn = ref(new Set<number>())
const keepOwned = ref(true)
const lotError = ref('')
const lotBusy = ref(false)
const lotItems = computed(() => items.value.filter((i) => !i.bought && lotIn.value.has(i.id)))
const lotPriceValue = computed(() => {
  const n = Number(lotPrice.value.replace(',', '.'))
  return lotPrice.value.trim() && n >= 0 ? n : undefined
})
const lot = computed(() => lotSummary(lotItems.value, lotPriceValue.value))
function toggleLot(id: number) {
  const next = new Set(lotIn.value)
  if (next.has(id)) next.delete(id)
  else next.add(id)
  lotIn.value = next
}
function openLot() {
  const lastBought = Math.max(0, ...items.value.filter((i) => i.bought).map((i) => i.at))
  lotIn.value = new Set(items.value.filter((i) => !i.bought && i.at > lastBought).map((i) => i.id))
  pending = null
  lotOpen.value = true
}
function closeLot() {
  lotOpen.value = false
  pending = null
}
/**
 * Répartition du lot en cours d'achat. Gardée si l'achat s'interrompt (erreur) : en recommençant, les objets restants
 * reçoivent leur part prévue, pas de nouveau tout le prix du lot.
 */
let pending: { price: number; parts: Map<number, number>; spent: number } | null = null
async function buyLot() {
  if (lotPrice.value.trim() && lotPriceValue.value == null) {
    lotError.value = t('Prix incompréhensible : tape un nombre (ex. 2 ou 2,50).')
    return
  }
  lotError.value = ''
  lotBusy.value = true
  try {
    const chosen = lotItems.value.filter((i) => keepOwned.value || !i.exact.length)
    const total = lotPriceValue.value
    let split = new Map<number, number>()
    if (total != null) {
      const same = pending?.price === total
      if (!pending || !same || chosen.some((i) => !pending!.parts.has(i.id))) {
        const spent = same ? pending!.spent : 0
        pending = { price: total, parts: splitLotPrice(chosen, Math.max(0, Math.round((total - spent) * 100) / 100)), spent }
      }
      split = pending.parts
    }
    for (const item of chosen) {
      const price = split.get(item.id)
      const m = item.media ?? currentMedia()
      const id = await buyItem(item, {
        price,
        place: brocante.place,
        media: m,
        forTrade: item.exact.length > 0,
        condition: item.condition,
      })
      putItem({ ...item, media: m, bought: { id, price } })
      if (pending && price != null) pending.spent = Math.round((pending.spent + price) * 100) / 100
    }
    pending = null
    lotOpen.value = false
    lotPrice.value = ''
    lotIn.value = new Set()
  } catch (e) {
    lotError.value = e instanceof Error ? t(e.message) : t('Ajout impossible.')
  } finally {
    lotBusy.value = false
  }
}

// --- Liste d'envies ---
async function wishIt(item: BrocanteItem) {
  if (!item.draft || !item.media) return
  const wish = await addWish(wishFromDraft(item.draft, item.media))
  putItem({ ...item, wish })
}

function clearAll() {
  if (window.confirm(t('Effacer la liste ? (Ta collection ne change pas.)'))) brocante.items.splice(0)
}

/** « Chercher chez… » : même recherche que les liens de prix (titre, artiste, console…), sinon le code-barres. */
const shopSheet = ref<InstanceType<typeof ShopSheet>>()
function searchShops(item: BrocanteItem) {
  shopSheet.value?.open({ query: searchText(item) || item.code || '', media: item.media, prices: saleLinks(item) })
}
</script>

<template>
  <main class="page stack">
    <h1><Icon name="bag" /> {{ t('Brocante') }}</h1>

    <BarcodeScanner :paused="false" @detected="onCode" />
    <form class="row" @submit.prevent="submitTyped">
      <input
        v-model="typed"
        class="grow"
        inputmode="numeric"
        autocomplete="off"
        :placeholder="t('…ou tape le code-barres')"
        :aria-label="t('Code-barres')"
      />
      <button class="btn" type="submit">{{ t('Je l’ai déjà ?') }}</button>
    </form>
    <p v-if="codeError" class="notice notice-danger small" role="alert">{{ codeError }}</p>

    <section class="card stack">
      <div class="row">
        <button class="btn grow" :class="{ 'btn-primary': mode === 'titre' }" @click="mode = mode === 'titre' ? '' : 'titre'">
          <Icon name="search" /> {{ t('Chercher par titre') }}
        </button>
        <button class="btn grow" :class="{ 'btn-primary': mode === 'photo' }" @click="mode = mode === 'photo' ? '' : 'photo'">
          <Icon name="camera" /> {{ t('Lire une photo') }}
        </button>
      </div>
      <template v-if="mode">
        <div class="row chips" role="radiogroup" :aria-label="t('Univers')">
          <button
            v-for="m in MEDIA"
            :key="m.id"
            type="button"
            class="chip"
            :class="{ active: media === m.id }"
            role="radio"
            :aria-checked="media === m.id"
            @click="media = m.id"
          >
            <Icon :name="m.icon" /> {{ m.label }}
          </button>
        </div>
        <form v-if="mode === 'titre'" class="stack" @submit.prevent="searchTitle">
          <input
            v-model="title"
            type="search"
            :placeholder="media === 'cd' ? t('Titre de l’album') : t('Titre')"
            :aria-label="t('Titre')"
            autocomplete="off"
          />
          <input
            v-if="media === 'cd' || media === 'livre'"
            v-model="who"
            :placeholder="media === 'cd' ? t('Artiste') : t('Auteur (facultatif)')"
            autocomplete="off"
          />
          <PlatformSelect v-if="media === 'jeu'" v-model="platform" :empty-label="t('Toutes les consoles')" />
          <button class="btn btn-primary" type="submit" :disabled="busy">
            {{ busy ? t('Recherche…') : t('Je l’ai déjà ?') }}
          </button>
        </form>
        <template v-else>
          <PlatformSelect v-if="media === 'jeu'" v-model="platform" :empty-label="t('Console : à deviner')" />
          <!-- Qui lit la photo : le téléphone ou Claude ; sans clé ou hors de l'appli Android, explique et propose. -->
          <ReaderSwitch
            compact
            :why="t('Par photo, l’appli lit la pochette ou toute une rangée de tranches et te dit ce que tu as déjà.')"
          />
          <PhotoCapture
            v-if="readerReady()"
            :has-photo="false"
            hd
            reads
            :label="t('Photographier (pochette, jaquette ou rangée)')"
            @photo="onPhoto"
          />
        </template>
        <p v-if="message" class="notice small">{{ demoStepLabel() || message }}</p>
      </template>
    </section>

    <section v-if="items.length" class="stack">
      <p v-if="summary.count" class="card small summary">
        <Icon name="cart" /> {{ plural(summary.count, '{n} achat', '{n} achats') }} ·
        {{ t('dépensé {amount}', { amount: money(summary.spent) }) }}
        <template v-if="summary.valued">
          ·
          {{
            plural(
              summary.valued,
              'valeur Discogs de {n} disque : {value} pour {paid} payés',
              'valeur Discogs de {n} disques : {value} pour {paid} payés',
              { value: money(summary.value), paid: money(summary.paidForValued) },
            )
          }}
          <strong>({{ summary.value >= summary.paidForValued ? '+' : '' }}{{ money(summary.value - summary.paidForValued) }})</strong>
        </template>
      </p>
      <!-- Lot -->
      <section class="card stack lot">
        <button v-if="!lotOpen" class="btn" @click="openLot"><Icon name="layers" /> {{ t('Acheter un lot') }}</button>
        <template v-else>
          <h2><Icon name="layers" /> {{ t('Un lot pour un seul prix') }}</h2>
          <div class="row">
            <label class="field grow">
              {{ t('Prix du lot ({symbol})', { symbol: currencySymbol(settings.currency) }) }}
              <input v-model="lotPrice" inputmode="decimal" :placeholder="t('ex. 20')" autocomplete="off" />
            </label>
            <label class="field grow">
              {{ t('Où') }}
              <input v-model="brocante.place" autocomplete="off" />
            </label>
          </div>
          <p class="small">
            <strong>{{ plural(lot.count, '{n} objet', '{n} objets') }}</strong>
            <template v-if="lot.owned"> · {{ plural(lot.owned, '{n} déjà dans ta collection', '{n} déjà dans ta collection') }}</template>
            <template v-if="lot.perItem != null"> · {{ t('{price} par objet', { price: money(lot.perItem) }) }}</template>
          </p>
          <p v-if="lot.valued" class="small">
            {{
              lot.valued < lot.count
                ? t('Valeur connue pour {n} objets sur {total} : {value}', { n: lot.valued, total: lot.count, value: money(lot.value) })
                : t('Valeur connue du lot : {value}', { value: money(lot.value) })
            }}
            <strong v-if="lot.valued === lot.count && lotPriceValue != null">
              · {{ lot.value >= lotPriceValue ? t('bonne affaire') : t('plus cher que sa valeur') }}</strong
            >
          </p>
          <p v-else class="small muted">{{ t('Valeur inconnue : regarde la cote de chaque objet (liens plus bas).') }}</p>
          <label v-if="lot.owned" class="row small">
            <input v-model="keepOwned" type="checkbox" />
            {{ t('Ajouter aussi ceux que j’ai déjà (marqués « à échanger / à vendre »)') }}
          </label>
          <p v-if="lotError" class="small notice notice-danger">{{ lotError }}</p>
          <div class="row">
            <button class="btn" type="button" @click="closeLot">{{ t('Fermer') }}</button>
            <button
              class="btn btn-primary grow"
              :disabled="lotBusy || !lot.count || lotItems.some((i) => i.state === 'recherche')"
              @click="buyLot"
            >
              <Icon name="cart" /> {{ lotBusy ? t('Ajout…') : t('J’achète le lot') }}
            </button>
          </div>
        </template>
      </section>

      <div class="row">
        <h2 class="grow">{{ t('Vérifiés ({n})', { n: items.length }) }}</h2>
        <button class="btn btn-small" @click="clearAll">{{ t('Vider la liste vérifiée') }}</button>
      </div>
      <article v-for="item in items" :key="item.id" class="card stack result" :class="VERDICT[verdictOf(item)].cls">
        <div class="row head">
          <CoverImage :urls="item.draft?.coverUrls ?? []" :photo="item.exact[0]?.coverPhoto" :label="item.draft?.title ?? '?'" :size="56" />
          <div class="grow stack-tight">
            <strong>{{ titleLine(item) }}</strong>
            <span class="small muted">
              <Icon v-if="item.media" :name="mediaInfo(item.media).icon" /> {{ universeLabel(item.media)
              }}<template v-if="item.draft?.platform"> · {{ platformLabel(item.draft.platform) }}</template
              ><template v-if="item.draft?.year"> · {{ item.draft.year }}</template
              ><template v-if="item.code"> · {{ item.code }}</template>
            </span>
          </div>
        </div>

        <label v-if="lotOpen && !item.bought" class="row small in-lot">
          <input type="checkbox" :checked="lotIn.has(item.id)" @change="toggleLot(item.id)" /> {{ t('Dans le lot') }}
        </label>
        <p v-if="item.state === 'recherche' && !item.exact.length" class="verdict small">
          {{ t('Ce code n’est pas dans ta collection · recherche d’autres éditions…') }}
        </p>
        <template v-else>
          <p class="verdict"><Icon :name="VERDICT[verdictOf(item)].icon" /> {{ t(VERDICT[verdictOf(item)].text) }}</p>
          <p v-if="verdictOf(item) === 'inconnu' && item.state !== 'recherche'" class="small muted">
            {{ t('Aucune de tes fiches n’a ce code-barres. Titre inconnu pour l’instant.') }}
          </p>
          <ul v-if="item.exact.length || item.sameWork.length" class="plain small owned">
            <li v-for="c in item.exact" :key="c.id">
              <RouterLink :to="{ name: 'cd', params: { id: c.id } }">{{ t('Exactement celui-ci') }}</RouterLink> {{ ownedAs(c)
              }}<template v-if="c.shelvedAt"> · {{ t('rangé') }}</template>
            </li>
            <li v-for="c in item.sameWork" :key="c.id">
              <RouterLink :to="{ name: 'cd', params: { id: c.id } }">{{ c.title }}</RouterLink> {{ ownedAs(c) }}
            </li>
          </ul>
        </template>
        <div v-if="item.media === 'jeu' && !item.bought && item.state !== 'recherche'" class="stack-tight copy">
          <div class="row copy-chips" role="radiogroup" :aria-label="t('État de celui-ci')">
            <span class="small muted">{{ t('Celui-ci :') }}</span>
            <button
              v-for="c in CONDITIONS"
              :key="c"
              type="button"
              class="chip"
              role="radio"
              :aria-checked="item.condition === c"
              :class="{ active: item.condition === c }"
              @click="setCondition(item, c)"
            >
              {{ CONDITION_SHORT[c] }}
            </button>
          </div>
          <p v-if="versusMine(item)" class="small versus" :class="versusMine(item)!.verdict">
            {{ t(VERSUS[versusMine(item)!.verdict], { mine: CONDITION_SHORT[versusMine(item)!.mine] }) }}
          </p>
        </div>
        <p v-if="item.wish && !item.bought" class="wish-alert">
          <Icon name="star" /> {{ t('Dans ta liste d’envies')
          }}<template v-if="item.wish.maxPrice != null"> · {{ t('prix max {price}', { price: money(item.wish.maxPrice) }) }}</template
          ><template v-if="item.wish.note"> · {{ item.wish.note }}</template>
        </p>
        <p v-if="item.gap && !item.bought" class="gap-alert" :class="{ completes: item.gap.completes }">
          <Icon name="puzzle" />
          {{
            item.gap.completes
              ? t('Complète ta série « {name} »', { name: item.gap.series.name })
              : t('Tu as déjà ce numéro de ta série « {name} »', { name: item.gap.series.name })
          }}<template v-if="item.gap.numbers.length">
            : {{ unitsOf(item.gap.series)[item.gap.numbers.length > 1 ? 'many' : 'one'] }} {{ seasonsText(item.gap.numbers) }}</template
          >
          <span class="small"
            >{{ ' ' }}({{
              item.gap.series.missing.length
                ? t('tu as {owned}, il te manque {missing}', {
                    owned: seasonsText(item.gap.series.owned),
                    missing: seasonsText(item.gap.series.missing),
                  })
                : t('tu as {owned}', { owned: seasonsText(item.gap.series.owned) })
            }})</span
          >
        </p>
        <p v-if="item.onlineGap && !item.bought" class="gap-alert completes">
          <Icon name="puzzle" />
          {{
            item.onlineGap.media === 'cd'
              ? t('Complète ta discographie de « {name} »', { name: item.onlineGap.name })
              : t('Complète ta série « {name} »', { name: item.onlineGap.name })
          }}
        </p>
        <p v-if="item.state === 'hors-ligne'" class="small notice">
          {{ t('Hors connexion : seule ta collection a été vérifiée.') }}
        </p>
        <p v-if="item.state === 'erreur'" class="small notice">{{ item.error && t(item.error) }}</p>
        <p v-if="item.ambiguous" class="small muted">{{ t('Plusieurs éditions possibles : la première est affichée.') }}</p>

        <p v-if="item.price" class="small price">
          <Icon name="euro" /> {{ t('Discogs :') }}
          <template v-if="item.price.suggested != null">
            <strong>{{ money(item.price.suggested, item.price.currency) }}</strong>
            {{ t('conseillé (état {condition})', { condition: conditionShort(item.price.condition) || 'G' }) }} ·
          </template>
          <template v-if="item.price.lowest != null"
            >{{ t('le moins cher {price}', { price: money(item.price.lowest, item.price.lowestCurrency ?? 'EUR') }) }} ·
          </template>
          {{ t('{n} en vente', { n: item.price.forSale ?? 0 }) }}
        </p>
        <p v-if="myValue(item)" class="small">
          {{ t('Ta valeur :') }} <strong>{{ myValue(item) }}</strong>
        </p>

        <!-- Je l'achète -->
        <p v-if="item.bought" class="notice notice-ok small">
          <Icon name="cart" />
          {{
            item.bought.price != null
              ? t('Acheté {price} : ajouté à ta collection', { price: money(item.bought.price) })
              : t('Acheté : ajouté à ta collection')
          }}
          ·
          <RouterLink :to="{ name: 'cd', params: { id: item.bought.id } }">{{ t('voir la fiche') }}</RouterLink>
          <template v-if="item.wish"> · {{ t('retiré de tes envies') }}</template>
          <template v-if="item.bought.price != null && marketValue(item) != null">
            · {{ marketValue(item)! > item.bought.price ? t('bonne affaire') : t('au-dessus du prix Discogs') }}
          </template>
        </p>
        <form v-else-if="buying === item.id" class="stack buy" @submit.prevent="confirmBuy(item)">
          <div class="row">
            <label class="field grow">
              {{ t('Prix payé ({symbol})', { symbol: currencySymbol(settings.currency) }) }}
              <input v-model="paid" inputmode="decimal" :placeholder="t('ex. 2')" autocomplete="off" />
            </label>
            <label class="field grow">
              {{ t('Où') }}
              <input v-model="brocante.place" autocomplete="off" />
            </label>
          </div>
          <div v-if="!item.media" class="row chips" role="radiogroup" :aria-label="t('Univers')">
            <button
              v-for="m in MEDIA"
              :key="m.id"
              type="button"
              class="chip"
              :class="{ active: buyMedia === m.id }"
              @click="buyMedia = m.id"
            >
              <Icon :name="m.icon" /> {{ m.label }}
            </button>
          </div>
          <p v-if="!item.draft" class="small muted">{{ t('Non identifié : ajouté « à vérifier ».') }}</p>
          <p v-if="buyError" class="small notice notice-danger">{{ buyError }}</p>
          <div class="row">
            <button class="btn" type="button" @click="buying = null">{{ t('Annuler') }}</button>
            <button class="btn btn-primary grow" type="submit" :disabled="saving || item.state === 'recherche'">
              {{ saving ? t('Ajout…') : item.exact.length ? t('Ajouter un 2e exemplaire') : t('Ajouter à ma collection') }}
            </button>
          </div>
        </form>
        <div v-else class="row">
          <button class="btn btn-primary grow" :disabled="item.state === 'recherche'" @click="openBuy(item)">
            <Icon name="cart" /> {{ t('Je l’achète') }}
          </button>
          <button v-if="!item.wish && item.draft && item.media && !item.exact.length" class="btn" @click="wishIt(item)">
            <Icon name="star" /> {{ t('À mes envies') }}
          </button>
        </div>

        <!-- « Chercher chez… » (lot I) : boutiques et prix constatés dans un volet, un seul bouton sur la carte. -->
        <div v-if="saleLinks(item).length" class="links">
          <button type="button" class="btn btn-small" @click="searchShops(item)"><Icon name="search" /> {{ t('Chercher chez…') }}</button>
        </div>
      </article>
    </section>
    <ShopSheet ref="shopSheet" />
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
.buy {
  gap: 6px;
  padding: 8px;
  border-radius: 12px;
  background: var(--surface-2);
}
.wish-alert {
  margin: 0;
  padding: 8px 10px;
  border-radius: 12px;
  font-weight: 700;
  background: var(--warn-bg);
  color: var(--warn);
}
/* Sur le fond gris du formulaire, champs et boutons restent blancs pour bien se voir. */
.buy input,
.buy select,
.buy .btn:not(.btn-primary),
.buy .chip:not(.active) {
  background: var(--surface);
}
.gap-alert {
  margin: 0;
  padding: 8px 10px;
  border-radius: 12px;
  background: var(--surface-2);
}
.gap-alert.completes {
  font-weight: 700;
  background: var(--ok-bg);
  color: var(--ok);
}
.summary {
  margin: 0;
}
.lot p {
  margin: 0;
}
.in-lot {
  font-weight: 700;
}
.links {
  display: flex;
  flex-wrap: wrap;
  gap: 6px;
}
.copy-chips {
  gap: 6px;
}
.copy-chips .chip {
  padding: 4px 10px;
  font-size: 0.85rem;
}
.versus {
  margin: 0;
  font-weight: 600;
}
.versus.mieux {
  color: var(--ok);
}
.versus.moins {
  color: var(--warn);
}
</style>
