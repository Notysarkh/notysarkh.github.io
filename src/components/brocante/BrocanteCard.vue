<script setup lang="ts">
import Mwa from '../Mwa.vue'
import { computed, ref } from 'vue'
import type { GameCondition } from '../../db/types'
import { t } from '../../i18n'
import { CONDITION_RANK, CONDITION_SHORT } from '../../lib/gameInfo'
import { itemLabel, mediaInfo, type MediaKind } from '../../lib/media'
import { useUniverseOrder } from '../../services/universeOrder'
import { platformLabel } from '../../lib/platforms'
import { currencySymbol } from '../../lib/region'
import { seasonsText } from '../../lib/seasons'
import {
  buyItem,
  marketValue,
  ownedAs,
  ownsObject,
  saleLinks,
  universeLabel,
  verdictOf,
  versusMine,
  type BrocanteItem,
} from '../../services/brocante'
import { brocante, putItem } from '../../services/brocanteStore'
import { unitsOf } from '../../services/gaps'
import { conditionShort, estimatedValue, money } from '../../services/prices'
import { currentMedia, settings } from '../../services/settings'
import { activeWishes, removeWish, starWish, wishFromDraft } from '../../services/wishlist'
import CoverImage from '../CoverImage.vue'
import Icon from '../Icon.vue'

/** Les univers, du plus rempli au moins rempli. */
const universeOrder = useUniverseOrder()

// Brocante : un objet vérifié. « Je l'ai déjà ? », manques et envies, prix, puis « Je l'achète ».

const props = defineProps<{
  item: BrocanteItem
  lotOpen: boolean
  inLot: boolean
  /** Le dernier vérifié (en haut de la liste) : lui seul montre la mascotte. */
  latest?: boolean
}>()
const emit = defineEmits<{ toggleLot: []; shops: [] }>()
/** Le formulaire d'achat est ouvert (un seul à la fois dans la liste). */
const buying = defineModel<boolean>('buying', { required: true })

// Textes en français, traduits à l'affichage.
const VERDICT = {
  exact: { cls: 'exact', icon: 'check', face: 'wide', text: "Tu l'as déjà" },
  numerique: { cls: 'oeuvre', icon: 'layers', face: 'wide', text: "Tu l'as en numérique" },
  oeuvre: { cls: 'oeuvre', icon: 'layers', face: 'wide', text: 'Tu as déjà cette œuvre' },
  nouveau: { cls: 'nouveau', icon: 'new', face: 'happy', text: "Tu ne l'as pas" },
  // Code-barres absent de tes fiches, et pas (encore) reconnu en ligne : la réponse à « je l'ai ? » est déjà connue.
  inconnu: { cls: 'nouveau', icon: 'new', face: 'puzzled', text: 'Pas dans ta collection' },
} as const
const verdict = computed(() => VERDICT[verdictOf(props.item)])

const titleLine = computed(() => {
  const { draft: d, code, media } = props.item
  if (!d) return code ? t('Code {code}', { code }) : t('Objet inconnu')
  return itemLabel({ media, artist: d.artist || '?', title: d.title, isCompilation: d.isCompilation })
})
/** Ta propre valeur pour cet objet (ou la même œuvre), si tu en as une. */
const myValue = computed(() => {
  const e = [...props.item.exact, ...props.item.sameWork].map((c) => estimatedValue(c)).find(Boolean)
  return e ? money(e.value, e.currency) : undefined
})

// --- Jeux : état de l'exemplaire vu (comparé au tien) ---
const CONDITIONS = (Object.keys(CONDITION_RANK) as GameCondition[]).sort((a, b) => CONDITION_RANK[b] - CONDITION_RANK[a])
function setCondition(c: GameCondition) {
  putItem({ ...props.item, condition: props.item.condition === c ? undefined : c })
}
const VERSUS = {
  mieux: 'Mieux que le tien ({mine})',
  pareil: 'Même état que le tien ({mine})',
  moins: 'Moins bien que le tien ({mine})',
} as const
const versus = computed(() => versusMine(props.item))

// --- « Je l'achète » ---
const paid = ref('')
const buyMedia = ref<MediaKind>(currentMedia())
const buyError = ref('')
const saving = ref(false)
function openBuy() {
  buying.value = true
  paid.value = ''
  buyError.value = ''
  buyMedia.value = props.item.media ?? currentMedia()
}
async function confirmBuy() {
  const item = props.item
  const price = paid.value.trim() ? Number(paid.value.replace(',', '.')) : undefined
  if (price != null && !(price >= 0)) {
    buyError.value = t('Prix incompréhensible : tape un nombre (ex. 2 ou 2,50).')
    return
  }
  saving.value = true
  try {
    const id = await buyItem(item, { price, place: brocante.place, media: buyMedia.value, condition: item.condition })
    putItem({ ...item, media: item.media ?? buyMedia.value, bought: { id, price } })
    buying.value = false
  } catch (e) {
    buyError.value = e instanceof Error ? t(e.message) : t('Ajout impossible.')
  } finally {
    saving.value = false
  }
}

// --- Liste d'envies : la même étoile que dans Mes manques, un 2e appui la retire ---
/** L'envie en cours (rien si elle a été retirée ici ou dans Mes envies). */
const wish = computed(() => activeWishes().find((w) => w.id === props.item.wish?.id))
/** Ajoutée à l'instant : l'étoile suffit, pas d'alerte en plus (le bouton ne bouge pas sous le doigt). */
const starred = ref(false)
async function toggleWish() {
  const item = props.item
  if (wish.value) {
    await removeWish(wish.value.id)
    putItem({ ...item, wish: undefined })
  } else if (item.draft && item.media) {
    starred.value = true
    putItem({ ...item, wish: await starWish(wishFromDraft(item.draft, item.media)) })
  }
}
</script>

<template>
  <article class="card stack result" :class="verdict.cls">
    <div class="row head">
      <CoverImage :urls="item.draft?.coverUrls ?? []" :photo="item.exact[0]?.coverPhoto" :label="item.draft?.title ?? '?'" :size="56" />
      <div class="grow stack-tight">
        <strong>{{ titleLine }}</strong>
        <span class="small muted">
          <Icon v-if="item.media" :name="mediaInfo(item.media).icon" /> {{ universeLabel(item.media)
          }}<template v-if="item.draft?.platform"> · {{ platformLabel(item.draft.platform) }}</template
          ><template v-if="item.draft?.year"> · {{ item.draft.year }}</template
          ><template v-if="item.code"> · {{ item.code }}</template>
        </span>
      </div>
    </div>

    <label v-if="lotOpen && !item.bought" class="row small in-lot">
      <input type="checkbox" :checked="inLot" @change="emit('toggleLot')" /> {{ t('Dans le lot') }}
    </label>
    <p v-if="item.state === 'recherche' && !item.exact.length" class="verdict small" :class="{ 'mwa-line': latest }">
      <Mwa v-if="latest" face="search" />
      <span>{{ t('Ce code n’est pas dans ta collection · recherche d’autres éditions…') }}</span>
    </p>
    <template v-else>
      <p class="verdict" :class="{ 'mwa-line': latest }">
        <Mwa v-if="latest" :face="verdict.face" /><Icon v-else :name="verdict.icon" /> <span>{{ t(verdict.text) }}</span>
      </p>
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
          @click="setCondition(c)"
        >
          {{ CONDITION_SHORT[c] }}
        </button>
      </div>
      <p v-if="versus" class="small versus" :class="versus.verdict">
        {{ t(VERSUS[versus.verdict], { mine: CONDITION_SHORT[versus.mine] }) }}
      </p>
    </div>
    <p v-if="wish && !item.bought && (!starred || wish.maxPrice != null || wish.note)" class="wish-alert">
      <Icon name="star" /> {{ t('Dans ta liste d’envies')
      }}<template v-if="wish.maxPrice != null"> · {{ t('prix max {price}', { price: money(wish.maxPrice) }) }}</template
      ><template v-if="wish.note"> · {{ wish.note }}</template>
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
    <p v-if="myValue" class="small">
      {{ t('Ta valeur :') }} <strong>{{ myValue }}</strong>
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
    <form v-else-if="buying" class="stack buy" @submit.prevent="confirmBuy">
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
          v-for="m in universeOrder"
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
        <button class="btn" type="button" @click="buying = false">{{ t('Annuler') }}</button>
        <button class="btn btn-primary grow" type="submit" :disabled="saving || item.state === 'recherche'">
          {{ saving ? t('Ajout…') : ownsObject(item) ? t('Ajouter un 2e exemplaire') : t('Ajouter à ma collection') }}
        </button>
      </div>
    </form>
    <div v-else class="row">
      <button class="btn btn-primary grow" :disabled="item.state === 'recherche'" @click="openBuy">
        <Icon name="cart" /> {{ t('Je l’achète') }}
      </button>
      <button
        v-if="wish || (item.draft && item.media && !ownsObject(item))"
        type="button"
        class="btn star"
        :class="{ on: wish }"
        :aria-pressed="!!wish"
        @click="toggleWish"
      >
        <Icon name="star" :filled="!!wish" /> {{ t('Mes envies') }}
      </button>
    </div>

    <!-- « Chercher chez… » (lot I) : boutiques et prix constatés dans un volet, un seul bouton sur la carte. -->
    <div v-if="saleLinks(item).length" class="links">
      <button type="button" class="btn btn-small" @click="emit('shops')"><Icon name="search" /> {{ t('Chercher chez…') }}</button>
    </div>
  </article>
</template>

<style scoped>
.star.on :deep(svg) {
  color: var(--accent);
}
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
