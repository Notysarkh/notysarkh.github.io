<script setup lang="ts">
import { currencySymbol } from '../lib/region'
import { computed, ref, watch } from 'vue'
import type { CdDraft, Purchase } from '../db/types'
import RatingInput from './RatingInput.vue'
import GameFields from './cdform/GameFields.vue'
import BoardFields from './cdform/BoardFields.vue'
import VideoFields from './cdform/VideoFields.vue'
import BookFields from './cdform/BookFields.vue'
import MusicFields from './cdform/MusicFields.vue'
import { toNumber } from '../lib/formInput'
import { mediaOf } from '../lib/media'
import { guessSortName } from '../lib/sortName'
import { invertPersonName } from '../services/books'
import { rulesFor, settings } from '../services/settings'
import { t } from '../i18n'

// Formulaire de fiche, utilisé pour la saisie manuelle et pour la modification.
// Le formulaire modifie directement l'objet `model` qu'on lui passe. Ici : la partie commune
// (achat, note, thème) ; les champs propres à chaque univers sont dans cdform/.
// En haut, l'essentiel (titre, artiste ou console, année, état, ma note, prix payé) ;
// le reste (code-barres, dimensions, thème, notes…) est replié dans « Plus de détails ».

const model = defineModel<CdDraft>({ required: true })
const isBook = computed(() => mediaOf(model.value) === 'livre')
const isVideo = computed(() => mediaOf(model.value) === 'video')
const isGame = computed(() => mediaOf(model.value) === 'jeu')
const isBoard = computed(() => mediaOf(model.value) === 'societe')

// Un code tapé : la case « Sans code-barres » n'a plus de sens.
watch(
  () => model.value.barcode,
  (code) => {
    if (code?.trim()) model.value.noBarcode = undefined
  },
)

// Mon achat : prix payé, date, lieu (vide partout = pas d'achat enregistré).
function setPurchase<K extends 'price' | 'date' | 'place'>(field: K, value: Purchase[K] | undefined) {
  const p: Purchase = { ...model.value.purchase, [field]: value }
  if (p[field] === undefined) delete p[field]
  model.value.purchase = Object.keys(p).length ? p : undefined
}
const purchaseDate = computed(() => {
  const d = model.value.purchase?.date
  if (!d) return ''
  const x = new Date(d)
  return `${x.getFullYear()}-${String(x.getMonth() + 1).padStart(2, '0')}-${String(x.getDate()).padStart(2, '0')}`
})
function setPurchaseDate(v: string) {
  const [y, m, d] = v.split('-').map(Number)
  setPurchase('date', y && m && d ? new Date(y, m - 1, d, 12).getTime() : undefined)
}
const themes = computed(() => rulesFor(mediaOf(model.value)).themes)

// Le nom de tri suit le nom d'artiste (ou d'auteur : « Albert Camus » → « Camus, Albert »)…
// tant que tu ne l'as pas modifié toi-même.
const autoSort = (name: string) =>
  isBook.value || isVideo.value ? invertPersonName(name.split(/\s*&\s*/)[0] ?? name) : guessSortName(name)
if (!model.value.artistSort) model.value.artistSort = autoSort(model.value.artist)
const sortTouched = ref(model.value.artistSort !== '' && model.value.artistSort !== autoSort(model.value.artist))
watch(
  () => model.value.artist,
  (artist) => {
    if (!sortTouched.value) model.value.artistSort = autoSort(artist)
  },
)

// Compilation perso (CD gravé, mix…) : pas d'artiste, seulement un nom (le titre).
// Elle est rangée à la fin du thème choisi.
const PERSO = 'Compilation perso'
function setPersonal(on: boolean) {
  model.value.personalCompilation = on || undefined
  if (on) {
    model.value.artist = PERSO
    model.value.artistSort = PERSO
    model.value.isCompilation = false
  } else if (model.value.artist === PERSO) {
    model.value.artist = ''
    model.value.artistSort = ''
  }
}
</script>

<template>
  <div class="form-grid">
    <BoardFields v-if="isBoard" v-model="model" part="main" />
    <GameFields v-else-if="isGame" v-model="model" part="main" />
    <VideoFields v-else-if="isVideo" v-model="model" part="main" />
    <BookFields v-else-if="isBook" v-model="model" v-model:sort-touched="sortTouched" part="main" />
    <MusicFields v-else v-model="model" v-model:sort-touched="sortTouched" part="main" />
    <div class="field full">
      {{ t('Ma note') }}
      <RatingInput v-model="model.rating" />
    </div>
    <label class="field">
      {{ t('Prix payé ({symbol})', { symbol: currencySymbol(settings.currency) }) }}
      <input
        :value="model.purchase?.price ?? ''"
        inputmode="decimal"
        @change="setPurchase('price', toNumber(($event.target as HTMLInputElement).value))"
      />
    </label>

    <details class="full more">
      <summary>{{ t('Plus de détails') }}</summary>
      <div class="form-grid">
        <div class="full row flags">
          <label v-if="!model.digital?.only" class="row small">
            <input
              type="checkbox"
              :checked="!!model.noBarcode"
              @change="model.noBarcode = ($event.target as HTMLInputElement).checked || undefined"
            />
            {{ isBook ? t('Sans ISBN / code-barres') : t('Sans code-barres') }}
          </label>
          <!-- Jeux : « Sans boîte » se choisit avec l'état (« En vrac »). -->
          <label v-if="!isBook && !isGame && !isBoard && !model.digital?.only" class="row small">
            <input
              type="checkbox"
              :checked="!!model.noBox"
              @change="model.noBox = ($event.target as HTMLInputElement).checked || undefined"
            />
            {{ t('Sans boîte (en vrac) : rangé à part') }}
          </label>
          <label v-if="!isBook && !isVideo && !isGame && !isBoard" class="row small">
            <input
              type="checkbox"
              :checked="!!model.personalCompilation"
              @change="setPersonal(($event.target as HTMLInputElement).checked)"
            />
            {{ t('Compilation perso (CD gravé, mix…)') }}
          </label>
          <label v-if="!model.digital?.only" class="row small">
            <input
              type="checkbox"
              :checked="!!model.forTrade"
              @change="model.forTrade = ($event.target as HTMLInputElement).checked || undefined"
            />
            {{ t('À échanger / à vendre') }}
          </label>
        </div>
        <div class="row full purchase">
          <label class="field grow">
            {{ t('Acheté le') }}
            <input type="date" :value="purchaseDate" @change="setPurchaseDate(($event.target as HTMLInputElement).value)" />
          </label>
          <label class="field grow">
            {{ t('Où') }}
            <input
              :value="model.purchase?.place ?? ''"
              :placeholder="t('ex. Brocante')"
              autocomplete="off"
              @change="setPurchase('place', ($event.target as HTMLInputElement).value.trim() || undefined)"
            />
          </label>
        </div>
        <label class="field">
          {{ t('Ma valeur ({symbol})', { symbol: currencySymbol(settings.currency) }) }}
          <input
            :value="model.myValue ?? ''"
            inputmode="decimal"
            :placeholder="t('estimation Discogs si vide')"
            @change="model.myValue = toNumber(($event.target as HTMLInputElement).value)"
          />
        </label>
        <label class="field full">
          {{ t('Thème') }}
          <select
            :value="model.themeOverride ?? ''"
            @change="model.themeOverride = ($event.target as HTMLSelectElement).value || undefined"
          >
            <option value="">
              {{
                model.personalCompilation
                  ? t('— à choisir —')
                  : isGame
                    ? t('Automatique (d’après la console)')
                    : isBoard
                      ? t('Automatique (d’après le type de jeu)')
                      : t('Automatique (d’après les genres)')
              }}
            </option>
            <option v-for="th in themes" :key="th.id" :value="th.id">{{ th.name }}</option>
          </select>
          <span v-if="model.personalCompilation" class="hint">{{
            t('Rangée à la fin de ce thème, par ordre alphabétique de son nom.')
          }}</span>
          <span v-else-if="model.themeOverride && isVideo" class="hint">{{
            t('S’applique à ce film (ou à toutes les saisons de la série).')
          }}</span>
          <span v-else-if="model.themeOverride && isBook" class="hint">
            {{ t('Vaut pour tous les livres de cet auteur ou de cette série.') }}
          </span>
          <span v-else-if="model.themeOverride && isBoard" class="hint">{{ t('S’applique à ce jeu et à ses extensions.') }}</span>
          <span v-else-if="model.themeOverride" class="hint">{{ t('Vaut pour tous les CD de cet artiste.') }}</span>
        </label>
        <BoardFields v-if="isBoard" v-model="model" part="more" />
        <GameFields v-else-if="isGame" v-model="model" part="more" />
        <VideoFields v-else-if="isVideo" v-model="model" part="more" />
        <BookFields v-else-if="isBook" v-model="model" v-model:sort-touched="sortTouched" part="more" />
        <MusicFields v-else v-model="model" v-model:sort-touched="sortTouched" part="more" />
      </div>
    </details>
  </div>
</template>

<style scoped>
.more > summary {
  cursor: pointer;
  font-weight: 600;
  padding: 6px 0;
}
.more > .form-grid {
  margin-top: 8px;
}
.flags {
  gap: 16px;
}
.hint {
  font-size: 0.8rem;
}
</style>
