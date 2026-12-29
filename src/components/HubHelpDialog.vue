<script setup lang="ts">
import Mwa from './Mwa.vue'
import Icon from './Icon.vue'
import { computed, ref } from 'vue'
import { screenHelp } from '../services/screenHelp'
import { t } from '../i18n'

// L'aide des écrans de la Brocante (Brocante, Envies, Mes manques) et de ceux qui ont une aide courte
// (Statistiques, Prêtés, Réglages… : services/screenHelp.ts), ouverte par le bouton « ? » du bandeau.
// Même présentation que le tuto d'un univers (HelpDialog), mais propre à l'écran affiché.

const props = defineProps<{ screen: string }>()
/** « Mode d'emploi de MediaMwa » : le tuto général. */
const emit = defineEmits<{ guide: [] }>()
const short = computed(() => screenHelp(props.screen))

const dialog = ref<HTMLDialogElement>()
function open() {
  dialog.value?.showModal()
}
function close() {
  dialog.value?.close()
}
function openGuide() {
  close()
  emit('guide')
}
/** Un appui en dehors de la fenêtre (sur le fond grisé) la ferme. */
function onBackdrop(e: MouseEvent) {
  if (e.target === dialog.value) close()
}
defineExpose({ open })
</script>

<template>
  <dialog ref="dialog" class="help" :aria-label="t('Aide de cet écran')" @click="onBackdrop">
    <!-- La mascotte regarde par-dessus le bord : elle ne prend pas de place au texte. -->
    <div class="peek"><Mwa :size="76" /></div>
    <div class="stack inner">
      <div class="row head">
        <h2 v-if="short" class="grow"><Icon :name="short.icon" /> {{ short.title }}</h2>
        <h2 v-else-if="screen === 'brocante'" class="grow"><Icon name="bag" /> {{ t('Brocante : mode d’emploi') }}</h2>
        <h2 v-else-if="screen === 'envies'" class="grow"><Icon name="star" /> {{ t('Envies : mode d’emploi') }}</h2>
        <h2 v-else class="grow"><Icon name="puzzle" /> {{ t('Mes manques : mode d’emploi') }}</h2>
        <button type="button" class="btn btn-small close" :aria-label="t('Fermer')" @click="close"><Icon name="close" /></button>
      </div>

      <ol v-if="short" class="steps">
        <li v-for="s in short.steps" :key="s.title">
          <Icon :name="s.icon" />
          <span
            ><strong>{{ s.title }}</strong> {{ s.text }}</span
          >
        </li>
      </ol>

      <ol v-else-if="screen === 'brocante'" class="steps">
        <li>
          <Icon name="scan" />
          <span
            ><strong>{{ t('Scanne avant d’acheter') }}</strong>
            {{ t('Vise le code-barres (ou tape-le) : l’appli te dit tout de suite si tu l’as déjà. Tous les univers à la fois.') }}</span
          >
        </li>
        <li>
          <Icon name="search" />
          <span
            ><strong>{{ t('Pas de code-barres ?') }}</strong>
            {{ t('Cherche par titre, ou prends en photo une pochette ou toute une rangée de tranches (clé Anthropic).') }}</span
          >
        </li>
        <li>
          <Icon name="star" />
          <span
            ><strong>{{ t('Les bonnes surprises') }}</strong>
            {{ t('L’appli te prévient quand l’objet est dans tes envies, ou quand il complète une de tes séries.') }}</span
          >
        </li>
        <li>
          <Icon name="euro" />
          <span
            ><strong>{{ t('Le bon prix') }}</strong>
            {{
              t(
                'Pour les disques, la cote Discogs s’affiche (avec ton jeton Discogs). « Acheter un lot » dit si un prix pour plusieurs objets est une bonne affaire.',
              )
            }}</span
          >
        </li>
        <li>
          <Icon name="cart" />
          <span
            ><strong>{{ t('Je l’achète') }}</strong>
            {{
              t(
                'Rien n’entre dans ta collection sans toi : touche « Je l’achète », note le prix payé, et la fiche est créée. Sinon, « Mes envies » le garde pour plus tard.',
              )
            }}</span
          >
        </li>
      </ol>

      <ol v-else-if="screen === 'envies'" class="steps">
        <li>
          <Icon name="search" />
          <span
            ><strong>{{ t('Ajoute ce que tu cherches') }}</strong>
            {{
              t('Scanne son code-barres, lis une photo ou tape son titre, puis touche le bon résultat. Pas trouvé ? Ajoute-le tel quel.')
            }}</span
          >
        </li>
        <li>
          <Icon name="euro" />
          <span
            ><strong>{{ t('Fixe ton prix max') }}</strong>
            {{ t('Facultatif : le prix au-delà duquel tu n’achètes pas. Une note sert à préciser l’édition voulue.') }}</span
          >
        </li>
        <li>
          <Icon name="bag" />
          <span
            ><strong>{{ t('En brocante') }}</strong>
            {{ t('Quand tu scannes une de tes envies, l’appli te prévient avec ton prix max. Achetée, elle quitte la liste.') }}</span
          >
        </li>
        <li>
          <Icon name="gift" />
          <span
            ><strong>{{ t('Idées cadeaux') }}</strong>
            {{ t('Quand tu partages ta collection (Accueil, Partager), tes envies partent avec, comme idées de cadeaux.') }}</span
          >
        </li>
      </ol>

      <ol v-else class="steps">
        <li>
          <Icon name="puzzle" />
          <span
            ><strong>{{ t('Les trous de tes séries') }}</strong>
            {{ t('L’appli repère les numéros qui manquent : tomes de BD, films d’une saga, saisons d’une série TV.') }}</span
          >
        </li>
        <li>
          <Icon name="globe" />
          <span
            ><strong>{{ t('Chercher en ligne') }}</strong>
            {{
              t(
                'Le bouton trouve les jeux de tes séries (sur tes consoles), les albums studio des artistes dont tu as 2 albums ou plus, et le nombre de tomes des grandes séries de BD. Choisis d’abord un univers pour ne chercher que lui. La recherche continue si tu changes d’écran, et reprend toute seule après une coupure de connexion. Après des ajouts, elle part toute seule pour leurs séries et leurs artistes, sauf sur le réseau mobile. Touche ☆ pour mettre un titre dans tes envies, ✕ pour l’écarter ; pour une série numérotée, ☆ ouvre les numéros à choisir. La ✕ en haut d’une carte arrête de suivre toute la série ou l’artiste ; tu les retrouves en bas de l’écran.',
              )
            }}</span
          >
        </li>
        <li>
          <Icon name="pencil" />
          <span
            ><strong>{{ t('Pour qu’une série apparaisse') }}</strong>
            {{ t('Sur les fiches, remplis « Série » et « Tome » (livres) ou « Saga ou série TV » et « N° » (films).') }}</span
          >
        </li>
        <li>
          <Icon name="layers" />
          <span
            ><strong>{{ t('Indique le total') }}</strong>
            {{ t('Sans total, l’appli ne voit que les trous avant ton dernier numéro. Avec, elle voit aussi ceux de la fin.') }}</span
          >
        </li>
        <li>
          <Icon name="bag" />
          <span
            ><strong>{{ t('En brocante') }}</strong>
            {{ t('Un objet qui complète une de tes séries est signalé au scan. Consulte cette liste avant de partir.') }}</span
          >
        </li>
      </ol>

      <button v-if="short" type="button" class="btn" @click="openGuide"><Icon name="help" /> {{ t('Mode d’emploi de MediaMwa') }}</button>
      <p v-else class="small muted">
        {{ t('Brocante, Envies et Mes manques couvrent tous tes univers à la fois.') }}
      </p>
      <button type="button" class="btn" @click="close">{{ t('Fermer') }}</button>
    </div>
  </dialog>
</template>

<style scoped>
.help {
  width: min(92vw, 30rem);
  overflow: visible;
  padding: 0;
  border: 0;
  border-radius: var(--radius);
  background: var(--surface);
  color: var(--text);
  box-shadow: 0 20px 60px rgba(0, 0, 0, 0.35);
}
.inner {
  max-height: 78vh;
  overflow-y: auto;
  overscroll-behavior: contain;
  padding: 18px 18px 16px;
}
.peek {
  position: absolute;
  bottom: 100%;
  right: 24px;
  height: 46px;
  overflow: hidden;
  pointer-events: none;
}
@media (orientation: landscape) and (max-height: 500px) {
  .help {
    width: min(92vw, 36rem);
  }
  .inner {
    max-height: 94vh;
  }
  .peek {
    display: none;
  }
}
.help::backdrop {
  background: rgba(10, 14, 24, 0.55);
}
.head {
  flex-wrap: nowrap;
  align-items: flex-start;
}
h2 {
  margin: 0;
  font-size: 1.2rem;
  display: flex;
  align-items: center;
  gap: 8px;
}
/* « .row > .btn » le rétrécirait à la largeur de sa croix. */
.head > .close {
  min-width: 40px;
  padding: 0;
}
.steps {
  margin: 0;
  padding: 0;
  list-style: none;
  display: flex;
  flex-direction: column;
  gap: 10px;
}
.steps li {
  font-size: 0.92rem;
  display: flex;
  gap: 10px;
  align-items: flex-start;
  line-height: 1.4;
}
.steps strong {
  display: block;
}
.steps li > :first-child {
  flex-shrink: 0;
  margin-top: 2px;
  color: var(--accent-text);
}
</style>
